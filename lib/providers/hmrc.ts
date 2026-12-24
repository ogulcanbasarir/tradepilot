// lib/hmrc.ts'yi ortak yapıya bağlar. Sorgu ve cevap denetimi orada kalır, burada yalnızca biçim değişir.
// Yöntem: HMRC, Overseas trade in goods statistics methodology and quality report. İthalat CIF;
// Mayıs 2016'dan beri özel ticaret sistemi (bu yapı 2017'den başlar). Ülke, sevkiyat ülkesidir.
import { getLatestMonth, lastFullYear, query, table } from "../hmrc";
import { assertCovers, yearlyImport, yearlyImports, yearsOf } from "./common";
import type { TradeProvider, TradeRecord } from "./types";

export const hmrcProvider: TradeProvider = {
  key: "uk_hmrc",
  // HMRC toplam satırı vermez; WORLD istenirse uydurmak yerine kapsam dışı sayılır.
  covers: (q) => yearlyImports(q) && q.reporters.every((r) => r === "GB") && !q.partners.includes("WORLD"),
  async fetch(q) {
    assertCovers(hmrcProvider, q);
    const { from, to } = yearsOf(q);
    const last = Math.min(to, lastFullYear(await getLatestMonth())); // eksik yıl hiçbir zaman tam yıl gibi verilmez
    if (last < from) return { records: [], sourceUpdatedAt: null, fetchedAt: new Date().toISOString(), missing: ["GB"] };
    const { rows, fetched } = await query(q.hs6, from, last);
    const hidden = new Set(rows.filter((r) => r.suppressed).map((r) => `${r.country}-${r.year}`));
    const records = [...table(rows)].flatMap(([partner, years]) => (q.partners !== "all" && !q.partners.includes(partner) ? [] : [...years].map(([year, cell]): TradeRecord => ({
      ...yearlyImport(q.hs6, year), source: "uk_hmrc", reporter: "GB", partner, partnerBasis: "dispatch", tradeSystem: "special", currency: "GBP",
      value: cell.value, netWeightKg: cell.kg,
      missingReason: hidden.has(`${partner}-${year}`) ? "suppressed" : cell.kg === null ? "not_available" : null,
      status: "unknown", // HMRC'nin kesinleşme tarihi doğrulanamadı
    }))));
    return { records, sourceUpdatedAt: null, fetchedAt: fetched, missing: records.length ? [] : ["GB"] };
  },
};
