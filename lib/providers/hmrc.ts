// Birleşik Krallık ithalatı: HM Revenue & Customs, uktradeinfo.com. Sorguyu, denetimi ve kayda çevirmeyi bu dosya yapar. Yalnızca sunucuda çalışır.
// Değer sterlin (CIF), miktar kilogram. Ülke: sevkiyat ülkesi (country of dispatch), menşe değil.
// Yöntem: HMRC, Overseas trade in goods statistics methodology and quality report. Mayıs 2016'dan beri özel ticaret sistemi (bu yapı 2017'den başlar).
// Lisans: Open Government Licence v3.0, kaynak gösterilir.

import { getJson, isObject } from "../http";
import { SourceError } from "../types";
import { assertCovers, yearlyImport, yearlyImports, yearsOf } from "./common";
import type { ProviderResult, TradeProvider, TradeRecord } from "./types";

const API = "https://api.uktradeinfo.com/OTS";
const ONE_DAY = 60 * 60 * 24;

export type Row = { year: number; country: string; suppressed: boolean; value: number; kg: number | null; description: string };

const bad = (detail: string) => new SourceError("format", "hmrc", detail);

function rowsOf(body: unknown): Record<string, unknown>[] {
  if (!isObject(body) || !Array.isArray(body.value) || !body.value.every(isObject)) throw bad("satırlar okunamadı");
  // Cevap sayfalara bölündüyse eksik toplam göstermek yerine hata verilir.
  if (body["@odata.nextLink"]) throw bad("cevap sayfalara bölünmüş");
  return body.value;
}

// Her satırın istenen ürüne ve döneme ait olduğunu, rakamların gerçekten rakam olduğunu doğrular.
export function parseRows(body: unknown, hs: string, from: number, to: number): Row[] {
  return rowsOf(body).map((r) => {
    const commodity = isObject(r.Commodity) ? r.Commodity : {};
    if (commodity.Hs6Code !== hs) throw bad(`istenen ürün ${hs}, gelen ${String(commodity.Hs6Code)}`);
    if (typeof r.Value !== "number" || !Number.isFinite(r.Value)) throw bad("değer okunamadı");
    if (r.NetMass !== null && r.NetMass !== undefined && (typeof r.NetMass !== "number" || !Number.isFinite(r.NetMass))) throw bad("miktar okunamadı");
    const year = isObject(r.Date) ? r.Date.Year : undefined;
    if (typeof year !== "number" || !Number.isInteger(year) || year < from || year > to) throw bad("dönem okunamadı");
    const country = isObject(r.Country) ? r.Country : {};
    return {
      year, value: r.Value, kg: typeof r.NetMass === "number" ? r.NetMass : null, suppressed: !!r.SuppressionIndex,
      country: String(country.CountryCodeAlpha || country.CountryName || "QU"),
      description: typeof commodity.Hs6Description === "string" ? commodity.Hs6Description : "",
    };
  });
}

async function query(hs: string, from: number, to: number) {
  // FlowTypeId 1: AB'den ithalat, 3: AB dışından ithalat.
  const filter = `MonthId ge ${from}01 and MonthId le ${to}12 and Commodity/Hs6Code eq '${hs}' and (FlowTypeId eq 1 or FlowTypeId eq 3)`;
  const group = "Date/Year,Country/CountryCodeAlpha,Country/CountryName,SuppressionIndex,Commodity/Hs6Code,Commodity/Hs6Description";
  const apply = `filter(${filter})/groupby((${group}),aggregate(Value with sum as Value,NetMass with sum as NetMass))`;
  const { body, fetched } = await getJson("hmrc", `${API}?$apply=${encodeURIComponent(apply)}`, ONE_DAY);
  return { rows: parseRows(body, hs, from, to), fetched };
}

// Kaynağın yayımladığı son ay, örnek: 202610.
export async function getLatestMonth(): Promise<number> {
  const { body } = await getJson("hmrc", `${API}?$apply=${encodeURIComponent("aggregate(MonthId with max as LastMonth)")}`, ONE_DAY);
  const m = rowsOf(body)[0]?.LastMonth;
  if (typeof m !== "number" || !Number.isInteger(m) || m < 200001 || m % 100 < 1 || m % 100 > 12) throw bad("son ay okunamadı");
  return m;
}

// On iki ayı da yayımlanmış son yıl. Eksik yıl hiçbir zaman tam yıl gibi gösterilmez.
export const lastFullYear = (latestMonth: number): number => Math.floor(latestMonth / 100) - (latestMonth % 100 === 12 ? 0 : 1);

type Cell = { value: number; kg: number | null };

const add = (a: Cell | undefined, b: Cell): Cell => (a ? { value: a.value + b.value, kg: a.kg === null || b.kg === null ? null : a.kg + b.kg } : b);

// Ülke ve yıla göre toplamlar.
function table(rows: Row[]): Map<string, Map<number, Cell>> {
  const map = new Map<string, Map<number, Cell>>();
  for (const r of rows) {
    const years = map.get(r.country) ?? new Map<number, Cell>();
    // Gizlenmiş veya eksik miktar toplama katılmaz: o ülkenin miktarı bilinmiyor sayılır.
    years.set(r.year, add(years.get(r.year), { value: r.value, kg: r.suppressed ? null : r.kg }));
    map.set(r.country, years);
  }
  return map;
}

export function byYear(rows: Row[]): Map<number, number> {
  const sum = new Map<number, number>();
  for (const r of rows) sum.set(r.year, (sum.get(r.year) ?? 0) + r.value);
  return sum;
}

export function recordsOf(rows: Row[], hs6: string, about: { fetched: string; latestMonth: number }): ProviderResult {
  const hidden = new Set(rows.filter((r) => r.suppressed).map((r) => `${r.country}-${r.year}`));
  const records = [...table(rows)].flatMap(([partner, years]) => [...years].map(([year, cell]): TradeRecord => ({
    ...yearlyImport(hs6, year), source: "hmrc", dataset: "OTS", reporter: "GB", partner, partnerBasis: "dispatch", tradeSystem: "special", currency: "GBP",
    value: cell.value, netWeightKg: cell.kg,
    missingReason: hidden.has(`${partner}-${year}`) ? "suppressed" : cell.kg === null ? "not_available" : null,
    status: "unknown", // HMRC'nin kesinleşme tarihi doğrulanamadı
  })));
  return { records, sourceUpdatedAt: null, fetchedAt: about.fetched, missing: records.length ? [] : ["GB"], latestMonth: about.latestMonth, description: rows[0]?.description ?? "" };
}

export const hmrcProvider: TradeProvider = {
  key: "hmrc", source: "hmrc",
  // HMRC toplam satırı vermez; WORLD istenirse uydurmak yerine kapsam dışı sayılır.
  covers: (q) => yearlyImports(q) && q.reporters.every((r) => r === "GB") && !q.partners.includes("WORLD"),
  async fetch(q) {
    assertCovers(hmrcProvider, q);
    const { from, to } = yearsOf(q);
    const latestMonth = await getLatestMonth();
    const last = Math.min(to, lastFullYear(latestMonth)); // eksik yıl hiçbir zaman tam yıl gibi verilmez
    if (last < from) return { records: [], sourceUpdatedAt: null, fetchedAt: new Date().toISOString(), missing: ["GB"], latestMonth };
    const { rows, fetched } = await query(q.hs6, from, last);
    return recordsOf(q.partners === "all" ? rows : rows.filter((r) => q.partners.includes(r.country)), q.hs6, { fetched, latestMonth });
  },
};
