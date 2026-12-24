// lib/eurostat.ts'yi ortak yapıya bağlar. Sorgu ve cevap denetimi orada kalır, burada yalnızca biçim değişir.
// Yöntem: Eurostat, ext_go_detail_sims. İthalat CIF; AB dışı alımda menşe ülkesi ve özel ticaret sistemi,
// AB içi alımda sevk ülkesi. AB içi ticaret genel veya özel sisteme göre derlenmez, bu yüzden "unknown" yazılır.
import { hundredKgToKg, isCountry, isProvisional } from "../calc";
import { EU } from "../countries";
import { QUANTITY, query, read, VALUE } from "../eurostat";
import { assertCovers, yearlyImport, yearlyImports, yearsOf } from "./common";
import type { PartnerBasis, TradeProvider, TradeRecord, TradeSystem } from "./types";

function basisOf(partner: string, year: number): { partnerBasis: PartnerBasis; tradeSystem: TradeSystem } {
  if (EU.includes(partner)) return { partnerBasis: "consignment", tradeSystem: "unknown" };
  // Toplam satırı iki tanımı karıştırır. Birleşik Krallık 2020 sonuna kadar AB içi sayılıyordu,
  // Kuzey İrlanda (XI) sonrasında ayrı kurala bağlı. Ülkesi belirtilmeyen satırlar da bilinmez.
  if (!isCountry(partner) || partner === "XI" || (partner === "GB" && year < 2021)) return { partnerBasis: "unknown", tradeSystem: "unknown" };
  return { partnerBasis: "origin", tradeSystem: "special" };
}

export const eurostatProvider: TradeProvider = {
  key: "eurostat_comext",
  // Eurostat büyük sorguyu reddeder. Yalnızca bugün kullandığımız iki boyut kabul edilir:
  // tek ülkenin bütün ortakları veya çok ülkenin en fazla iki ortağı.
  covers: (q) => yearlyImports(q) && q.reporters.every((r) => EU.includes(r)) && (q.reporters.length === 1 || (q.partners !== "all" && q.partners.length <= 2)),
  async fetch(q) {
    assertCovers(eurostatProvider, q);
    const { from, to } = yearsOf(q);
    const partners = q.partners === "all" ? null : q.partners;
    const { data, fetched } = await query(
      [
        ...q.reporters.map((r): [string, string] => ["reporter", r]), ...(partners ?? []).map((p): [string, string] => ["partner", p]),
        ["product", q.hs6], ["indicators", VALUE], ["indicators", QUANTITY], ["sinceTimePeriod", String(from)],
      ],
      { reporter: q.reporters, ...(partners ? { partner: partners } : {}), product: [q.hs6], indicators: [VALUE, QUANTITY] },
    );
    const today = new Date();
    // Bitmemiş yılın toplamı eksik olabilir, yıllık kayıt sayılmaz.
    const years = Object.keys(data.dimension.time.index).map(Number).filter((y) => y >= from && y <= to && y < today.getFullYear()).sort((a, b) => a - b);
    const codes = partners ?? Object.keys(data.dimension.partner.index).filter((code) => code.length === 2);
    const records = q.reporters.flatMap((reporter) => codes.flatMap((partner) => years.flatMap((year): TradeRecord[] => {
      const at = { reporter, partner, time: String(year) };
      const value = read(data, { ...at, indicators: VALUE });
      const netWeightKg = hundredKgToKg(read(data, { ...at, indicators: QUANTITY }));
      if (value === null && netWeightKg === null) return []; // kayıt yok, sıfır da yazılmaz
      return [{
        ...yearlyImport(q.hs6, year), source: "eurostat_comext", reporter, partner, ...basisOf(partner, year), currency: "EUR", value, netWeightKg,
        missingReason: value === null || netWeightKg === null ? "not_available" : null, status: isProvisional(year, today) ? "provisional" : "final",
      }];
    })));
    return { records, sourceUpdatedAt: data.updated, fetchedAt: fetched, missing: q.reporters.filter((r) => !records.some((x) => x.reporter === r)) };
  },
};
