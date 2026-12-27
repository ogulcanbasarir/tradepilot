// Bütün hesaplar burada. Hepsi tests/calc.test.ts içinde sınanır.
// Kural: eksik veri null kalır, hiçbir zaman sıfır sayılmaz.
import type { Supplier, Warning } from "./types";

// Önceki yıla göre yüzde değişim. Önceki yıl yoksa veya sıfırsa oran hesaplanamaz.
export const growth = (now: number | null, before: number | null): number | null =>
  now !== null && before !== null && before > 0 ? (now / before - 1) * 100 : null;

export const shareOf = (part: number | null, total: number | null): number | null =>
  part !== null && total !== null && total > 0 ? (part / total) * 100 : null;

// Kilo fiyatı. Miktar yoksa veya sıfıra yuvarlanmışsa fiyat hesaplanmaz.
export const pricePerKg = (value: number | null, kg: number | null): number | null =>
  value !== null && kg !== null && kg > 0 ? value / kg : null;

export const hundredKgToKg = (q: number | null): number | null => (q === null ? null : q * 100);

// Değeri olan ama miktarı sıfır görünen satırda miktar bilinmiyor demektir.
export const tonnesOf = (value: number, kg: number | null): number | null =>
  kg === null || (kg === 0 && value > 0) ? null : kg / 1000;

// Kaynaklarda Q ile başlayan kodlar (Katar hariç) ülke değildir: belirtilmeyen veya gizli ticaret.
export const isCountry = (code: string): boolean => /^[A-Z]{2}$/.test(code) && (code[0] !== "Q" || code === "QA");

// Ülkenin tedarikçiler arasındaki sırası. Yalnızca gerçek ülkeler sayılır.
export function rankOf(suppliers: Supplier[], code: string): number | null {
  const mine = suppliers.find((s) => s.code === code);
  if (!mine || !isCountry(code)) return null;
  return 1 + suppliers.filter((s) => isCountry(s.code) && s.value > mine.value).length;
}

export const topSupplier = (suppliers: Supplier[]): Supplier | null =>
  suppliers.filter((s) => isCountry(s.code)).reduce<Supplier | null>((best, s) => (!best || s.value > best.value ? s : best), null);

// Çok küçük sevkiyatların fiyatı yanıltıcı olabildiği için payı %1'in altındakiler sayılmaz.
export const cheapestSupplier = (suppliers: Supplier[]): Supplier | null =>
  suppliers
    .filter((s) => isCountry(s.code) && s.price !== null && s.share !== null && s.share >= 1)
    .reduce<Supplier | null>((best, s) => (!best || s.price! < best.price! ? s : best), null);

const LIMIT = 1; // yüzde: bunun altındaki sapmalar uyarı üretmez

export type Trend = { from: number; to: number; annual: number; ups: number; steps: number };

// Birkaç yıllık eğilim: bileşik yıllık ortalama değişim. En çok 5, en az 3 yıllık aralık kullanılır.
// Yalnızca ilk ve son yıla bakar; bu yüzden kaç yılda artış olduğu (ups) ayrıca verilir.
export function trendOf(points: { year: number; value: number | null }[]): Trend | null {
  const known = points.filter((p): p is { year: number; value: number } => p.value !== null);
  const last = known.at(-1);
  if (!last || last.value <= 0 || last.year !== points.at(-1)!.year) return null;
  const first = known.find((p) => last.year - p.year <= 5 && p.value > 0);
  const years = first ? last.year - first.year : 0;
  if (!first || years < 3) return null;
  const inside = known.filter((p) => p.year >= first.year);
  const pairs = inside.slice(1).flatMap((p, i) => (p.year - inside[i].year === 1 ? [p.value > inside[i].value] : []));
  return { from: first.year, to: last.year, annual: ((last.value / first.value) ** (1 / years) - 1) * 100, ups: pairs.filter(Boolean).length, steps: pairs.length };
}

// Ortalama kilo fiyatı. Miktarı bilinmeyen satırların payı %1'i aşarsa ortalama yanıltır ve verilmez.
export function averagePrice(total: number | null, totalKg: number | null, suppliers: { value: number; tonnes: number | null }[]): { price: number | null; warning: Warning | null } {
  const unknown = shareOf(suppliers.filter((s) => s.tonnes === null).reduce((sum, s) => sum + s.value, 0), total);
  if (unknown !== null && unknown > LIMIT) return { price: null, warning: { type: "priceCoverage", percent: unknown } };
  return { price: pricePerKg(total, totalKg), warning: null };
}

// Toplam kilo satırlardan alınıyorsa fiyat yalnızca iki rakamı da bilinen satırlardan çıkar.
// Kilosu bilinmeyen satırın değeri paya girseydi fiyat olduğundan yüksek görünürdü.
export function averageOfRows(total: number | null, rows: { value: number; tonnes: number | null }[]): { price: number | null; tonnes: number | null; partial: boolean; warning: Warning | null } {
  const known = rows.flatMap((r) => (r.tonnes === null ? [] : [{ value: r.value, kg: r.tonnes * 1000 }]));
  const kg = known.reduce((sum, r) => sum + r.kg, 0), { price, warning } = averagePrice(total, kg, rows);
  if (price === null) return { price, tonnes: null, partial: false, warning };
  return { price: pricePerKg(known.length === rows.length ? total : known.reduce((sum, r) => sum + r.value, 0), kg), tonnes: kg / 1000, partial: known.length < rows.length, warning };
}

// Satırlar kaynağın toplamını tutuyor mu? Ülkesi belirsiz ticaret ne kadar?
export function checkRows(total: number | null, suppliers: Supplier[]): Warning[] {
  if (!total) return [];
  const warnings: Warning[] = [];
  const gap = (suppliers.reduce((sum, s) => sum + s.value, 0) / total - 1) * 100;
  if (Math.abs(gap) > LIMIT) warnings.push({ type: "sumMismatch", percent: Math.abs(gap) });
  const unspecified = suppliers.filter((s) => !isCountry(s.code)).reduce((sum, s) => sum + s.value, 0) / total * 100;
  if (unspecified > LIMIT) warnings.push({ type: "unspecified", percent: unspecified });
  return warnings;
}

// Kaydın ilk yılları boşsa grafiğin neden geç başladığı söylenir.
export function checkSeries(series: { year: number; total: number | null }[]): Warning[] {
  const first = series.find((s) => s.total !== null);
  return first && first.year > series[0].year ? [{ type: "seriesStart", year: first.year }] : [];
}

// Eurostat belgesine göre veriler genellikle izleyen yılın ekim ayında kesinleşir, ay ülkeye göre değişir.
// HMRC için böyle bir tarih doğrulanamadı, bu yüzden orada kullanılmaz.
export const isProvisional = (year: number, today: Date): boolean => today < new Date(year + 1, 9, 1);

// Yeni yılı ülkelerin çoğu henüz yayımlamadıysa bir önceki yıl kullanılır.
export function pickYear(years: number[], count: (year: number) => number): number | null {
  const withData = years.filter((y) => count(y) > 0).sort((a, b) => b - a);
  const [latest, previous] = withData;
  if (latest === undefined) return null;
  return previous === latest - 1 && count(latest) < count(previous) / 2 ? previous : latest;
}
