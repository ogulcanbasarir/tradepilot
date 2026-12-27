// UN Comtrade: ülkelerin Birleşmiş Milletler'e bildirdiği yıllık ithalat, dolar. Yalnızca sunucuda çalışır.
// Anahtar .env.local dosyasındaki COMTRADE_API_KEY'den okunur ve yalnızca istek başlığında gönderilir.
// Aynı ticaret ikinci ortak, gümrük rejimi ve taşıma türüne göre de ayrı satırlarda gelebilir. Yalnızca toplam satırları istenir,
// gelen her satır ayrıca denetlenir ve ülkelerin toplamı kaynağın dünya toplamıyla karşılaştırılır.
// BM, veriyi izinsiz yeniden yayımlamaya kapatır: uygulama yayına alınmadan önce UNSD'den izin gerekir.
import partners from "../../data/comtrade-partners.json"; // BM kodu -> ISO
import { COMTRADE } from "../countries";
import { getJson, isObject } from "../http";
import { SourceError } from "../types";
import { assertCovers, yearlyImports, yearsOf } from "./common";
import type { TradeProvider, TradeQuery, TradeRecord, Valuation } from "./types";

const API = "https://comtradeapi.un.org/data/v1/get/C/A/HS";
const WEEK = 60 * 60 * 24 * 7; // yıllık veri seyrek değişir, günlük istek hakkı korunur
const MOST_YEARS = 12;
const ISO: Record<string, string> = partners;
// Bazı ülkeler yeni baskıya geç geçer: Katar 2019, Suudi Arabistan 2020 verisini HS 2012 ile bildirdi.
const EDITION: Record<string, number> = { H4: 2012, H5: 2017, H6: 2022, H7: 2028 };
const TOTAL = { partner2Code: 0, customsCode: "C00", motCode: 0, mosCode: "0" };

const bad = (detail: string) => new SourceError("format", "un_comtrade", detail);
type Row = { year: number; partner: string; version: number; value: number; valuation: Valuation; kg: number | null };

// Ülke olmayan bölge kodları (ör. 490 "Other Asia, nes") ülke gibi yazılmaz, C490 olarak kalır.
const partnerOf = (code: number) => (code === 0 ? "WORLD" : ISO[code] ?? `C${code}`);
const amount = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);

export function parseComtrade(body: unknown, reporter: number, hs6: string, from: number, to: number): Row[] {
  if (!isObject(body) || !Array.isArray(body.data) || body.error) throw bad("cevap beklenen biçimde değil");
  if (body.count !== body.data.length) throw bad("satırların tamamı gelmedi");
  const seen = new Set<string>();
  const rows = body.data.map((r: unknown): Row => {
    if (!isObject(r)) throw bad("satır okunamadı");
    const year = Number(r.period);
    if (r.reporterCode !== reporter || r.cmdCode !== hs6 || r.flowCode !== "M" || r.freqCode !== "A" || !(year >= from && year <= to)) throw bad("başka bir sorgunun satırı geldi");
    // Bazı eski yıllarda kodun sonunda boşluk var ("0 "), anlamı aynıdır.
    for (const [name, total] of Object.entries(TOTAL)) if (String(r[name]).trim() !== String(total)) throw bad(`toplam olmayan satır geldi (${name})`);
    const value = amount(r.primaryValue), version = EDITION[String(r.classificationCode)];
    if (typeof r.partnerCode !== "number" || value === null) throw bad("ülke veya değer okunamadı");
    if (!version) throw bad(`tanınmayan HS baskısı ${r.classificationCode}`);
    const partner = partnerOf(r.partnerCode);
    if (seen.has(`${partner}-${year}`)) throw bad(`${year} ${partner} iki kez geldi`);
    seen.add(`${partner}-${year}`);
    // Ana değer, ülkenin bildirdiği türdür: çoğu ülkede CIF; Kanada, Meksika ve Güney Afrika'da FOB.
    const valuation = amount(r.cifvalue) === value ? "CIF" : amount(r.fobvalue) === value ? "FOB" : "UNKNOWN";
    // BM'nin tahmin ettiği ağırlık birim değerden türetilir; ondan kilo fiyatı çıkarmak kendi kendini doğrulamak olur.
    const net = r.isNetWgtEstimated === false ? amount(r.netWgt) : null;
    return { year, partner, version, value, valuation, kg: net === 0 && value > 0 ? null : net };
  });
  for (const year of new Set(rows.map((r) => r.year))) {
    const mine = rows.filter((r) => r.year === year), world = mine.find((r) => r.partner === "WORLD");
    const sum = mine.reduce((total, r) => total + (r.partner === "WORLD" ? 0 : r.value), 0);
    // Her satır üç haneye yuvarlanmıştır.
    if (!world || Math.abs(world.value - sum) > 1 + mine.length * 0.01) throw bad(`${year} ülke satırları toplamı tutmuyor`);
  }
  return rows;
}

export const comtradeProvider: TradeProvider = {
  key: "un_comtrade", source: "un_comtrade",
  // İstek hakkı sınırlı olduğu için her seferinde tek ülke sorulur.
  covers: (q: TradeQuery) => yearlyImports(q) && q.reporters.length === 1 && Object.hasOwn(COMTRADE, q.reporters[0]) && yearsOf(q).to - yearsOf(q).from < MOST_YEARS,
  async fetch(q) {
    assertCovers(comtradeProvider, q);
    const key = process.env.COMTRADE_API_KEY?.trim();
    if (!key) throw new SourceError("noKey", "un_comtrade", "COMTRADE_API_KEY tanımlı değil");
    const [reporter] = q.reporters, { from, to } = yearsOf(q);
    const { partner2Code, customsCode, motCode } = TOTAL;
    const url = `${API}?${new URLSearchParams({
      reporterCode: String(COMTRADE[reporter]), period: Array.from({ length: to - from + 1 }, (_, i) => from + i).join(","), cmdCode: q.hs6, flowCode: "M",
      partner2Code: String(partner2Code), customsCode, motCode: String(motCode),
    })}`;
    const { body, fetched } = await getJson("un_comtrade", url, WEEK, { "Ocp-Apim-Subscription-Key": key });
    const records = parseComtrade(body, COMTRADE[reporter], q.hs6, from, to)
      .filter((r) => (q.partners === "all" ? r.partner !== "WORLD" : q.partners.includes(r.partner)))
      .map((r): TradeRecord => ({
        source: "un_comtrade", dataset: "C/A/HS", reporter, partner: r.partner,
        partnerBasis: "unknown", // BM menşe ülkesini ister, ülkenin buna uyduğu cevapta yazmaz
        product: { system: "HS", version: r.version, code: q.hs6, hs6: q.hs6 },
        flow: "import", flowDetail: "total", tradeSystem: "unknown", period: { freq: "A", start: `${r.year}-01-01` },
        valuation: r.valuation, currency: "USD", value: r.value, netWeightKg: r.kg, grossWeightKg: null, quantity: null,
        missingReason: r.kg === null ? "not_available" : null, status: "unknown",
      }));
    return { records, sourceUpdatedAt: null, fetchedAt: fetched, missing: records.length ? [] : [reporter] };
  },
};

// Yalnızca Rusya ayna verisi için: seçili ülkelerin Rusya'ya bildirdiği ihracat. İthalat sorgusundan ayrıdır, onun kurallarını değiştirmez.
// Bütün ülkeler tek istekte sorulur, günlük istek hakkı korunur. "Dünya" satırı da istenir: ülke o yıl bu üründe ihracat bildirmiş
// ama Rusya satırı yoksa bu, ülkenin hiç bildirim yapmamasından ayırt edilir. Ortaklar süzüldüğü için toplam denetimi burada yapılamaz.
const RUSSIA = 643;

export function parseExportsToRussia(body: unknown, reporters: string[], hs6: string, from: number, to: number): (Row & { reporter: string })[] {
  if (!isObject(body) || !Array.isArray(body.data) || body.error) throw bad("cevap beklenen biçimde değil");
  if (body.count !== body.data.length) throw bad("satırların tamamı gelmedi");
  const seen = new Set<string>();
  return body.data.map((r: unknown) => {
    if (!isObject(r)) throw bad("satır okunamadı");
    const year = Number(r.period), reporter = reporters.find((c) => COMTRADE[c] === r.reporterCode);
    if (!reporter || r.cmdCode !== hs6 || r.flowCode !== "X" || r.freqCode !== "A" || !(year >= from && year <= to) || (r.partnerCode !== RUSSIA && r.partnerCode !== 0)) throw bad("başka bir sorgunun satırı geldi");
    for (const [name, total] of Object.entries(TOTAL)) if (String(r[name]).trim() !== String(total)) throw bad(`toplam olmayan satır geldi (${name})`);
    const value = amount(r.primaryValue), version = EDITION[String(r.classificationCode)];
    if (value === null) throw bad("değer okunamadı");
    if (!version) throw bad(`tanınmayan HS baskısı ${r.classificationCode}`);
    const partner = r.partnerCode === 0 ? "WORLD" : "RU";
    if (seen.has(`${reporter}-${partner}-${year}`)) throw bad(`${year} ${reporter} iki kez geldi`);
    seen.add(`${reporter}-${partner}-${year}`);
    const net = r.isNetWgtEstimated === false ? amount(r.netWgt) : null;
    return { reporter, year, partner, version, value, valuation: amount(r.fobvalue) === value ? "FOB" : "UNKNOWN", kg: net === 0 && value > 0 ? null : net };
  });
}

export const comtradeRussiaProvider: TradeProvider = {
  key: "un_comtrade_russia", source: "un_comtrade",
  covers: (q) => q.flow === "export" && yearlyImports({ ...q, flow: "import" }) && Array.isArray(q.partners) && q.partners.every((p) => p === "RU" || p === "WORLD")
    && q.reporters.every((c) => Object.hasOwn(COMTRADE, c)) && yearsOf(q).to - yearsOf(q).from < MOST_YEARS,
  async fetch(q) {
    assertCovers(comtradeRussiaProvider, q);
    const key = process.env.COMTRADE_API_KEY?.trim();
    if (!key) throw new SourceError("noKey", "un_comtrade", "COMTRADE_API_KEY tanımlı değil");
    const { from, to } = yearsOf(q), { partner2Code, customsCode, motCode } = TOTAL;
    const url = `${API}?${new URLSearchParams({
      reporterCode: q.reporters.map((c) => COMTRADE[c]).join(","), period: Array.from({ length: to - from + 1 }, (_, i) => from + i).join(","), cmdCode: q.hs6, flowCode: "X",
      partnerCode: `0,${RUSSIA}`, partner2Code: String(partner2Code), customsCode, motCode: String(motCode),
    })}`;
    const { body, fetched } = await getJson("un_comtrade", url, WEEK, { "Ocp-Apim-Subscription-Key": key });
    const rows = parseExportsToRussia(body, q.reporters, q.hs6, from, to);
    const records = rows.filter((r) => q.partners.includes(r.partner)).map((r): TradeRecord => ({
      source: "un_comtrade", dataset: "C/A/HS", reporter: r.reporter, partner: r.partner, partnerBasis: "unknown",
      product: { system: "HS", version: r.version, code: q.hs6, hs6: q.hs6 },
      flow: "export", flowDetail: "total", tradeSystem: "unknown", period: { freq: "A", start: `${r.year}-01-01` },
      valuation: r.valuation, currency: "USD", value: r.value, netWeightKg: r.kg, grossWeightKg: null, quantity: null,
      missingReason: r.kg === null ? "not_available" : null, status: "unknown",
    }));
    return { records, sourceUpdatedAt: null, fetchedAt: fetched, missing: q.reporters.filter((c) => !rows.some((r) => r.reporter === c)) };
  },
};
