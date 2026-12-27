// AB ülkelerinin ithalatı: Eurostat DS-045409, yıllık. Sorguyu, denetimi ve kayda çevirmeyi bu dosya yapar. Yalnızca sunucuda çalışır.
// Değer euro (CIF), miktar 100 kg olarak gelir.
// Yöntem: Eurostat, ext_go_detail_sims. İthalat CIF; AB dışı alımda menşe ülkesi ve özel ticaret sistemi,
// AB içi alımda sevk ülkesi. AB içi ticaret genel veya özel sisteme göre derlenmez, bu yüzden "unknown" yazılır.
import { hundredKgToKg, isCountry, isProvisional } from "../calc";
import { EU } from "../countries";
import { getJson } from "../http";
import { parseJsonStat, read, type JsonStat } from "../jsonStat";
import { assertCovers, yearlyImport, yearlyImports, yearsOf } from "./common";
import type { PartnerBasis, ProviderResult, TradeProvider, TradeRecord, TradeSystem } from "./types";

const API = "https://ec.europa.eu/eurostat/api/comext/dissemination/statistics/1.0/data/DS-045409";
const ONE_DAY = 60 * 60 * 24;
const VALUE = "VALUE_IN_EUROS";
const QUANTITY = "QUANTITY_IN_100KG";
export const EU_TOTAL = "EU27_2020"; // AB'nin tamamı, tek raporlayan gibi sorulabilir
export const EU_PARTS = ["INT_EU27_2020", "EXT_EU27_2020"]; // AB içi ve AB dışı; ikisinin toplamı AB'nin bütün ithalatıdır
const TOTALS = ["WORLD", ...EU_PARTS];

function basisOf(partner: string, year: number): { partnerBasis: PartnerBasis; tradeSystem: TradeSystem } {
  if (EU.includes(partner)) return { partnerBasis: "consignment", tradeSystem: "unknown" };
  // Toplam satırı iki tanımı karıştırır. Birleşik Krallık 2020 sonuna kadar AB içi sayılıyordu,
  // Kuzey İrlanda (XI) sonrasında ayrı kurala bağlı. Ülkesi belirtilmeyen satırlar da bilinmez.
  if (!isCountry(partner) || partner === "XI" || (partner === "GB" && year < 2021)) return { partnerBasis: "unknown", tradeSystem: "unknown" };
  return { partnerBasis: "origin", tradeSystem: "special" };
}

type Asked = { hs6: string; reporters: string[]; partners: string[] | "all"; from?: number; to?: number };

export function recordsOf(data: JsonStat, asked: Asked, fetched: string, today: Date): ProviderResult {
  const { hs6, reporters, from = -Infinity, to = Infinity } = asked;
  // Bitmemiş yılın toplamı eksik olabilir, yıllık kayıt sayılmaz.
  const years = Object.keys(data.dimension.time.index).map(Number).filter((y) => y >= from && y <= to && y < today.getFullYear()).sort((a, b) => a - b);
  const given = Object.keys(data.dimension.partner.index);
  const rows = (codes: string[]) => reporters.flatMap((reporter) => codes.flatMap((partner) => years.flatMap((year): TradeRecord[] => {
    const at = { reporter, partner, time: String(year) };
    const value = read(data, { ...at, indicators: VALUE });
    const netWeightKg = hundredKgToKg(read(data, { ...at, indicators: QUANTITY }));
    if (value === null && netWeightKg === null) return []; // kayıt yok, sıfır da yazılmaz
    return [{
      ...yearlyImport(hs6, year), source: "eurostat", dataset: "DS-045409", reporter, partner, ...basisOf(partner, year), currency: "EUR", value, netWeightKg,
      missingReason: value === null || netWeightKg === null ? "not_available" : null, status: isProvisional(year, today) ? "provisional" : "final",
    }];
  })));
  const records = rows(asked.partners === "all" ? given.filter((code) => code.length === 2) : asked.partners);
  return {
    records, sourceUpdatedAt: data.updated, fetchedAt: fetched, missing: reporters.filter((r) => !records.some((x) => x.reporter === r)),
    years, description: data.dimension.product.label[hs6] ?? "",
    ...(asked.partners === "all" && { totals: rows(TOTALS.filter((t) => given.includes(t))) }),
  };
}

export const eurostatProvider: TradeProvider = {
  key: "eurostat", source: "eurostat",
  // Eurostat büyük sorguyu reddeder. Yalnızca bugün kullandığımız iki boyut kabul edilir:
  // tek ülkenin (veya AB'nin tamamının) bütün ortakları ya da çok ülkenin en fazla iki ortağı.
  covers: (q) => yearlyImports(q) && (q.reporters.every((r) => EU.includes(r)) || (q.reporters.length === 1 && q.reporters[0] === EU_TOTAL))
    && (q.reporters.length === 1 || (q.partners !== "all" && q.partners.length <= 2)),
  async fetch(q) {
    assertCovers(eurostatProvider, q);
    const { from, to } = yearsOf(q);
    const partners = q.partners === "all" ? null : q.partners;
    // Bütün AB ülkeleri istendiğinde ülke süzgeci gönderilmez: kaydı olmayan ülke cevapta hiç yer almayabilir, bu bir hata değildir.
    const all = EU.every((c) => q.reporters.includes(c));
    const url = `${API}?${new URLSearchParams([
      ["format", "JSON"], ["lang", "EN"], ["freq", "A"], ["flow", "1"],
      ...(all ? [] : q.reporters.map((r) => ["reporter", r])), ...(partners ?? []).map((p) => ["partner", p]),
      ["product", q.hs6], ["indicators", VALUE], ["indicators", QUANTITY], ["sinceTimePeriod", String(from)],
    ])}`;
    const { body, fetched } = await getJson("eurostat", url, ONE_DAY);
    const data = parseJsonStat(body, { flow: ["1"], ...(all ? {} : { reporter: q.reporters }), ...(partners ? { partner: partners } : {}), product: [q.hs6], indicators: [VALUE, QUANTITY] });
    return recordsOf(data, { hs6: q.hs6, reporters: q.reporters, partners: q.partners, from, to }, fetched, new Date());
  },
};
