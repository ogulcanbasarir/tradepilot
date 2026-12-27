// Bir toplamın bütün parçaları kaynakta var mı? Eksik parça sıfır sayılmaz, toplam tam gibi gösterilmez; durum ve nedeni birlikte verilir.
// Kaydı hiç olmayan ülke eksik sayılmaz: kaynaklar yalnızca bildirilen ticareti yazar, "ticaret yok" ile "bildirilmedi" her zaman ayrılamaz.
import type { Completeness, Market, SideSource } from "./types";

export const complete: Completeness = { status: "complete", reason: null };
export const unavailable = (reason: Completeness["reason"]): Completeness => ({ status: "unavailable", reason });
export const partial = (reason: Completeness["reason"], codes?: string[]): Completeness => ({ status: "partial", reason, ...(codes && { codes }) });

export function completenessOf(m: Omit<Market, "completeness">): NonNullable<Market["completeness"]> {
  const failed = (id: SideSource) => m.missing.includes(id);
  const unknown = m.suppliers.filter((s) => s.tonnes === null).map((s) => s.code);
  const quantity = m.year === null ? unavailable("noRecord") : m.price === null ? unavailable("quantityMissing") : unknown.length ? partial("quantityMissing", unknown) : complete;
  const { markets, sources, exports } = m;
  return {
    quantity,
    ...(m.mode === "sell" && {
      markets: failed("eurostat") ? unavailable("sourceFailed") : !markets || markets.total === null ? unavailable("noRecord") : markets.withoutData.length ? partial("reportersMissing", markets.withoutData) : complete,
      ...(exports !== undefined && { exports: failed("turkiye") || !exports ? unavailable("sourceFailed") : exports.completeness ?? complete }),
    }),
    ...(m.mode === "buy" && {
      sources: failed("eurostat") ? unavailable("sourceFailed") : !sources || sources.total === null ? unavailable("noRecord") : sources.incomplete ? partial("flowMissing", sources.incomplete) : complete,
    }),
  };
}
