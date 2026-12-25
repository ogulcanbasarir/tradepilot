// Pazar değerlendirmesi. Bütün sonuçlar ekrandaki rakamlardan, aşağıdaki sabit kurallarla çıkar; tahmin içermez.
// Kurallar ekranda da yazar (lib/i18n.ts içindeki "rules"). Birini değiştirirsen metnini de değiştir.
import { cheapestSupplier, isCountry, shareOf, topSupplier, trendOf, type Trend } from "./calc";
import { EU } from "./countries";
import { byOrigin, type Market, type Supplier } from "./types";

export const RULES = { trend: 3, sharePoints: 1, leader: 50, topMarkets: 5, regularYears: 5, minShare: 1, regularMin: 3 };

export type Verdict = "good" | "neutral" | "watch";
export type Finding = { verdict: Verdict } & (
  | { type: "trend"; value: Trend; quantity: Trend | null; change: number | null }
  | { type: "size"; rank: number; of: number; share: number }
  | { type: "position"; share: number; rank: number; before: number | null }
  | { type: "noPosition" }
  | { type: "priceTR"; price: number; diff: number }
  | { type: "leader"; code: string; share: number; top3: number }
  | { type: "cheapest"; code: string; price: number; diff: number; regular: boolean }
  | { type: "priceTrend"; value: Trend }
  | { type: "regular"; codes: string[] }
  | { type: "alternative"; code: string; share: number; price: number | null; shareHere: number | null }
);

export const percentDiff = (a: number, b: number) => (a / b - 1) * 100;

// Son 5 yılın her birinde kaydı olan tedarikçi. Kaynakta 5 yıllık veri yoksa bilinemez.
export function isRegular(s: Supplier): boolean | null {
  const last = s.values.slice(-RULES.regularYears);
  return last.length < RULES.regularYears ? null : last.every((v) => v !== null && v > 0);
}

const direction = (annual: number): Verdict => (annual >= RULES.trend ? "good" : annual <= -RULES.trend ? "watch" : "neutral");

export function shareBefore(m: Market, code: string): number | null {
  const at = m.series.length - 2;
  const s = m.suppliers.find((x) => x.code === code);
  return at < 0 || !s ? null : shareOf(s.values[at], m.series[at].total);
}

function leader(m: Market): Finding | null {
  const top = topSupplier(m.suppliers);
  // Ülkesi belirtilmeyen ticaret en büyük ülkeden fazlaysa birincinin kim olduğu bilinemez.
  const hidden = m.warnings.find((w) => w.type === "unspecified");
  if (!top || top.share === null || (hidden && hidden.percent >= top.share)) return null;
  const top3 = m.suppliers.filter((s) => isCountry(s.code)).slice(0, 3).reduce((sum, s) => sum + (s.share ?? 0), 0);
  const own = m.mode === "sell" && top.code === "TR";
  return { type: "leader", code: top.code, share: top.share, top3, verdict: !own && top.share > RULES.leader ? "watch" : top3 < RULES.leader ? "good" : "neutral" };
}

function trend(m: Market): Finding | null {
  const value = trendOf(m.series.map((s) => ({ year: s.year, value: s.total })));
  if (!value) return null;
  const quantity = trendOf(m.series.map((s) => ({ year: s.year, value: s.tonnes })));
  const long = direction(value.annual);
  // Uzun dönem ile son yıl ters yöndeyse kesin hüküm verilmez.
  const mixed = m.change !== null && ((long === "good" && m.change < 0) || (long === "watch" && m.change > 0));
  // Alıcı için pazarın büyümesi tek başına iyi veya kötü değildir.
  return { type: "trend", value, quantity: quantity?.from === value.from ? quantity : null, change: m.change, verdict: m.mode === "buy" || mixed ? "neutral" : long };
}

function forSeller(m: Market): (Finding | null)[] {
  const eu = m.markets?.rows.filter((r) => r.share !== null) ?? [];
  const at = eu.findIndex((r) => r.code === m.country);
  const size: Finding | null = at < 0 ? null : { type: "size", rank: at + 1, of: eu.length, share: eu[at].share!, verdict: at < RULES.topMarkets ? "good" : "neutral" };

  const tr = m.suppliers.find((s) => s.code === "TR");
  let position: Finding = { type: "noPosition", verdict: "neutral" };
  if (tr && tr.share !== null) {
    const before = shareBefore(m, "TR");
    const points = before === null ? 0 : tr.share - before;
    const rank = 1 + m.suppliers.filter((s) => isCountry(s.code) && s.value > tr.value).length;
    position = { type: "position", share: tr.share, rank, before, verdict: points >= RULES.sharePoints ? "good" : points <= -RULES.sharePoints ? "watch" : "neutral" };
  }
  const price: Finding | null = tr?.price && m.price ? { type: "priceTR", price: tr.price, diff: percentDiff(tr.price, m.price), verdict: "neutral" } : null;
  return [size, trend(m), position, price, leader(m)];
}

function forBuyer(m: Market): (Finding | null)[] {
  const low = cheapestSupplier(m.suppliers);
  const cheapest: Finding | null = low?.price && m.price
    ? { type: "cheapest", code: low.code, price: low.price, diff: percentDiff(low.price, m.price), regular: isRegular(low) === true, verdict: "neutral" } : null;

  const prices = trendOf(m.series.map((s) => ({ year: s.year, value: s.price })));
  const priceTrend: Finding | null = prices && { type: "priceTrend", value: prices, verdict: prices.annual >= RULES.trend ? "watch" : prices.annual <= -RULES.trend ? "good" : "neutral" };

  const main = m.suppliers.filter((s) => isCountry(s.code) && (s.share ?? 0) >= RULES.minShare);
  const codes = main.filter((s) => isRegular(s)).map((s) => s.code);
  const known = main.length > 0 && main.every((s) => isRegular(s) !== null);
  const regular: Finding | null = known ? { type: "regular", codes, verdict: codes.length >= RULES.regularMin ? "good" : codes.length ? "neutral" : "watch" } : null;

  // AB'nin önemli bir tedarikçisi olup seçilen ülkede payı %1'in altında kalan veya kaydı olmayan ülke
  // Census ve Comtrade menşe ülkesini, Eurostat ise AB üyelerinde sevk ülkesini yazar. Tanımlar farklı olduğu için o ekranlarda AB üyeleri önerilmez.
  const skip = byOrigin(m.source) ? EU : [];
  const other = m.sources && m.sources.year === m.year
    ? m.sources.rows.find((r) => r.code !== m.country && !skip.includes(r.code) && (r.share ?? 0) >= RULES.minShare && (r.shareHere ?? 0) < RULES.minShare) : undefined;
  const alternative: Finding | null = other ? { type: "alternative", code: other.code, share: other.share!, price: other.price, shareHere: other.shareHere, verdict: "neutral" } : null;
  return [leader(m), cheapest, priceTrend, regular, alternative, trend(m)];
}

export function evaluate(m: Market): Finding[] {
  if (m.year === null || m.value === null) return [];
  return (m.mode === "buy" ? forBuyer(m) : forSeller(m)).filter((f) => f !== null);
}
