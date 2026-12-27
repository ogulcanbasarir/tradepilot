// İki kaydın değerleri yan yana konabilir mi? Farklı temeldeki rakamlar (FOB ile CIF gibi) sessizce karşılaştırılmaz.
// Yalnızca ölçüm temeline bakar. Aynı ürün ve aynı dönemin seçilmesi çağıranın işidir.
import type { TradeRecord } from "./types";

type Basis = Pick<TradeRecord, "source" | "dataset" | "valuation" | "currency" | "flow" | "flowDetail" | "tradeSystem" | "partnerBasis">;
export type Comparison = { ok: true } | { ok: false; reason: "valuation" | "currency" | "flowDetail" | "tradeSystem" | "partnerBasis" };

// Birden çok fark varsa bu sıradaki ilki bildirilir.
export function comparable(a: Basis, b: Basis): Comparison {
  // Bilinmeyen iki temel aynı sayılmaz. Yalnızca aynı veri seti aynı kuralı uygular: Eurostat'ın AB ve Türkiye veri setleri bu yüzden ayrı tutulur.
  const same = (x: string, y: string) => x === y && (x !== "unknown" || (a.source === b.source && a.dataset === b.dataset));
  if (a.valuation !== b.valuation || a.valuation === "UNKNOWN") return { ok: false, reason: "valuation" };
  if (a.currency !== b.currency) return { ok: false, reason: "currency" };
  if (a.flow !== b.flow || a.flowDetail !== b.flowDetail) return { ok: false, reason: "flowDetail" };
  if (!same(a.tradeSystem, b.tradeSystem)) return { ok: false, reason: "tradeSystem" };
  if (!same(a.partnerBasis, b.partnerBasis)) return { ok: false, reason: "partnerBasis" };
  return { ok: true };
}
