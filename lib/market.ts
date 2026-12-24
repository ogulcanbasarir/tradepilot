// Kaynakları birleştirir: seçilen ülkeye göre doğru kaynağa gider, ülkeler listesini tamamlar.
import { growth } from "./calc";
import { getEurostatDetail, getEurostatImporters, type EuImporters } from "./eurostat";
import { getUkDetail, getUkTotals } from "./hmrc";
import { descriptionsAgree } from "./hs";
import { tariffOf } from "./tariff";
import { SourceError, type Detail, type Importer, type Market, type SourceId } from "./types";

export function combine(hs: string, country: string, detail: Detail, eu: EuImporters | null, uk: Map<number, number> | null, missing: SourceId[]): Market {
  const year = eu?.year ?? null;
  const warnings = [...detail.warnings];
  if (detail.year !== null && year !== null && detail.year < year) warnings.push({ type: "staleYear", year: detail.year, latest: year });
  if (eu?.withoutData.length) warnings.push({ type: "importersIncomplete", codes: eu.withoutData });
  if (eu && detail.source === "hmrc" && !descriptionsAgree(eu.description, detail.description)) warnings.push({ type: "descriptionMismatch" });

  // Birleşik Krallık satırı ancak aynı yılın tam verisi varsa eklenir.
  const ukYear = year ?? detail.year;
  const ukValue = ukYear === null ? undefined : uk?.get(ukYear);
  const ukRow: Importer[] = ukYear !== null && ukValue !== undefined
    ? [{ code: "GB", value: ukValue, change: growth(ukValue, uk?.get(ukYear - 1) ?? null), currency: "£" }]
    : [];
  return {
    ...detail, hs, country, missing, warnings,
    description: eu?.description || detail.description,
    importers: [...(eu?.importers ?? []), ...ukRow],
    importersYear: ukYear,
    tariff: tariffOf(hs),
  };
}

export async function getMarket(hs: string, country: string): Promise<Market> {
  const isUk = country === "GB";
  // Yan kaynak cevap vermezse sayfa yine açılır, ekranda eksik olduğu yazılır.
  const [detail, eu, uk] = await Promise.allSettled([
    isUk ? getUkDetail(hs) : getEurostatDetail(hs, country),
    getEurostatImporters(hs),
    isUk ? Promise.resolve(null) : getUkTotals(hs),
  ]);
  if (detail.status === "rejected") throw detail.reason;

  const unknown = eu.status === "rejected" && eu.reason instanceof SourceError && eu.reason.kind === "noProduct";
  if (unknown && detail.value.year === null) throw eu.reason;

  const missing: SourceId[] = [];
  if (eu.status === "rejected" && !unknown) {
    console.error("Yan kaynak hatası:", eu.reason);
    missing.push("eurostat");
  }
  if (uk.status === "rejected") {
    console.error("Yan kaynak hatası:", uk.reason);
    missing.push("hmrc");
  }
  const ukTotals = isUk
    ? new Map(detail.value.series.flatMap((s) => (s.total === null ? [] : [[s.year, s.total] as [number, number]])))
    : uk.status === "fulfilled" ? uk.value : null;
  return combine(hs, country, detail.value, eu.status === "fulfilled" ? eu.value : null, ukTotals, missing);
}
