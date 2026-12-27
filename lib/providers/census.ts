// ABD dış ticareti: US Census Bureau, International Trade API. Yalnızca sunucuda çalışır.
// Değer dolardır. İthalatta iki değerleme gelir: gümrük değeri (navlun ve sigorta hariç) ve CIF. İhracat FAS'tır.
// Anahtar .env.local dosyasındaki CENSUS_API_KEY'den okunur; tarayıcıya, cevaba ve hata yazısına konmaz.
// Census'un zorunlu tuttuğu "onaylanmamıştır" metni ekranda gösterilir (lib/i18n.ts, CENSUS_NOTICE).
import countries from "../../data/census-countries.json"; // Census Schedule C kodu -> ISO; Gazze ve Batı Şeria: PS
import { checkHs } from "../hs";
import { getJson } from "../http";
import { SourceError } from "../types";
import { assertCovers, hsEdition } from "./common";
import type { Flow, FlowDetail, TradeProvider, TradeQuery, TradeRecord, Valuation } from "./types";

const API = "https://api.census.gov/data/timeseries/intltrade";
const ONE_DAY = 60 * 60 * 24;
const ISO: Record<string, string> = countries;
const FIRST_YEAR = 2017;
const MOST = { A: 10, M: 24 }; // Census büyük sorguda zaman aşımına uğruyor

type Measure = { flowDetail: FlowDetail; valuation: Valuation; value: string; quantity: string; df?: string };
const imports = (code: "GEN" | "CON", flowDetail: FlowDetail, end: string): Measure[] => [
  { flowDetail, valuation: "CUSTOMS", value: `${code}_VAL_${end}`, quantity: `${code}_QY1_${end}` },
  { flowDetail, valuation: "CIF", value: `${code}_CIF_${end}`, quantity: `${code}_QY1_${end}` },
];
const exported = (df: string, flowDetail: FlowDetail, end: string): Measure => ({ flowDetail, valuation: "FAS", value: `ALL_VAL_${end}`, quantity: `QTY_1_${end}`, df });

// Yıllık rakam, aralık ayının "yıl başından beri" toplamıdır. Aralık yayımlanmadıysa Census kayıt döndürmez.
const measuresOf = (flow: Flow, freq: "A" | "M"): Measure[] => {
  const end = freq === "A" ? "YR" : "MO";
  return flow === "import"
    ? [...imports("GEN", "general_imports", end), ...imports("CON", "imports_for_consumption", end)]
    : [exported("-", "total", end), exported("1", "domestic_exports", end), exported("2", "re_exports", end)];
};

const bad = (detail: string) => new SourceError("format", "us_census", detail);
type Row = Record<string, string>;

// İlk satır sütun adlarıdır. Her satırın sorduğumuz ürüne ve döneme ait olduğu doğrulanır.
export function parseCensus(body: unknown, flow: Flow, hs6: string, wanted: (time: string) => boolean): Row[] {
  if (body === null) return []; // kayıt yok
  if (!Array.isArray(body) || !body.every((r) => Array.isArray(r) && r.length === body[0].length)) throw bad("cevap tablo değil");
  const [names, ...lines] = body as unknown[][];
  return lines.map((line) => {
    if (!line.every((v) => typeof v === "string")) throw bad("satır okunamadı");
    const row: Row = Object.fromEntries(line.map((v, i) => [String(names[i]), v as string]));
    const code = row[flow === "import" ? "I_COMMODITY" : "E_COMMODITY"];
    if (!/^\d{10}$/.test(code ?? "") || !code.startsWith(hs6)) throw bad(`istenen ürün ${hs6}, gelen ${code}`);
    if (row.SUMMARY_LVL !== "DET" || !wanted(row.time)) throw bad("istenmeyen satır geldi");
    if (row.CTY_CODE !== "-" && !ISO[row.CTY_CODE]) throw bad(`tanınmayan ülke kodu ${row.CTY_CODE}`);
    return row;
  });
}

const amount = (row: Row, name: string): number => {
  if (!/^\d+$/.test(row[name] ?? "")) throw bad(`${name} okunamadı`);
  return Number(row[name]);
};

// Altı haneli düzeyde Census miktar vermez. On haneli satırlar toplanır; birimleri farklıysa miktar bilinmez.
function sum(rows: Row[], m: Measure): { value: number; quantity: TradeRecord["quantity"] } {
  const value = rows.reduce((total, r) => total + amount(r, m.value), 0);
  const used = rows.filter((r) => amount(r, m.value) > 0 || amount(r, m.quantity) > 0);
  const counted = used.length ? used : rows;
  const unit = counted[0].UNIT_QY1;
  const known = /^[A-Z0-9]{2,}$/.test(unit) && counted.every((r) => r.UNIT_QY1 === unit && r[`${m.quantity}_FLAG`] === "-");
  return { value, quantity: known ? { amount: counted.reduce((total, r) => total + amount(r, m.quantity), 0), unit } : null };
}

export function buildRecords(rows: Row[], q: TradeQuery): TradeRecord[] {
  const records: TradeRecord[] = [];
  for (const time of [...new Set(rows.map((r) => r.time))].sort()) {
    const year = Number(time.slice(0, 4));
    for (const m of measuresOf(q.flow, q.freq)) {
      const here = rows.filter((r) => r.time === time && (m.df === undefined || r.DF === m.df));
      const groups = new Map<string, Row[]>();
      for (const r of here) {
        const partner = r.CTY_CODE === "-" ? "WORLD" : ISO[r.CTY_CODE];
        groups.set(partner, [...(groups.get(partner) ?? []), r]);
      }
      // Ülkelerin toplamı Census'un kendi toplamını tutmuyorsa eksik satır vardır, sonuç verilmez.
      const world = groups.get("WORLD");
      const all = [...groups].reduce((total, [p, list]) => (p === "WORLD" ? total : total + sum(list, m).value), 0);
      if (here.length && (!world || sum(world, m).value !== all)) throw bad(`${time} ülke satırları toplamı tutmuyor`);
      for (const [partner, list] of groups) {
        if (q.partners === "all" ? partner === "WORLD" : !q.partners.includes(partner)) continue;
        records.push({
          source: "us_census", dataset: "intltrade", reporter: "US", partner, partnerBasis: q.flow === "import" ? "origin" : "destination",
          // ABD yeni HS baskısına yıl başından birkaç hafta sonra geçebilir; geçiş yılının ocak ayında eski baskı olabilir.
          product: { system: "HS", version: hsEdition(year), code: q.hs6, hs6: q.hs6 },
          flow: q.flow, flowDetail: m.flowDetail, tradeSystem: m.flowDetail === "general_imports" ? "general" : "unknown",
          period: { freq: q.freq, start: q.freq === "A" ? `${year}-01-01` : `${time}-01` },
          valuation: m.valuation, currency: "USD", ...sum(list, m),
          // Census'un taşıma ağırlıkları brüttür ve yalnızca deniz ile havayı kapsar, bu yüzden hiç kullanılmaz.
          netWeightKg: null, grossWeightKg: null, missingReason: "not_available", status: "unknown",
        });
      }
    }
  }
  return records;
}

const monthsBetween = (from: string, to: string) => (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));

export const censusProvider: TradeProvider = {
  key: "us_census", source: "us_census",
  covers(q) {
    const start = q.freq === "A" ? /^\d{4}-01-01$/ : /^\d{4}-(0[1-9]|1[0-2])-01$/;
    if (!start.test(q.from) || !start.test(q.to) || q.from > q.to || Number(q.from.slice(0, 4)) < FIRST_YEAR) return false;
    const length = monthsBetween(q.from, q.to) / (q.freq === "A" ? 12 : 1) + 1;
    return length <= MOST[q.freq] && checkHs(q.hs6) === "ok" && q.reporters.length > 0 && q.reporters.every((r) => r === "US") && q.partners.length > 0;
  },
  async fetch(q) {
    assertCovers(censusProvider, q);
    const key = process.env.CENSUS_API_KEY?.trim();
    if (!key) throw new SourceError("noKey", "us_census", "CENSUS_API_KEY tanımlı değil");

    const [first, last] = [q.from.slice(0, 7), q.to.slice(0, 7)];
    // Yıllıkta her yılın yalnızca aralık ayı istenir; hepsi tek sorguda gelir.
    const [from, to] = q.freq === "A" ? [`${first.slice(0, 4)}-12`, `${last.slice(0, 4)}-12`] : [first, last];
    const wanted = (time: string) => /^\d{4}-\d{2}$/.test(time) && time >= from && time <= to && (q.freq === "M" || time.endsWith("-12"));
    const names = [...new Set(measuresOf(q.flow, q.freq).flatMap((m) => [m.value, m.quantity, `${m.quantity}_FLAG`]))];
    const [path, product] = q.flow === "import" ? ["imports", "I_COMMODITY"] : ["exports", "E_COMMODITY"];

    const reply = await getJson("us_census", `${API}/${path}/hs?${new URLSearchParams({
      get: ["CTY_CODE", ...(q.flow === "export" ? ["DF"] : []), "UNIT_QY1", ...names].join(","),
      SUMMARY_LVL: "DET", COMM_LVL: "HS10", [product]: `${q.hs6}*`,
      ...(q.freq === "A" ? { MONTH: "12" } : {}), time: from === to ? from : `from ${from} to ${to}`, key,
    })}`, ONE_DAY);
    const records = buildRecords(parseCensus(reply.body, q.flow, q.hs6, wanted), q);
    return { records, sourceUpdatedAt: null, fetchedAt: reply.fetched, missing: records.length ? [] : ["US"] };
  },
};
