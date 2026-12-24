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

// Ortalama kilo fiyatı. Miktarı bilinmeyen satırların payı %1'i aşarsa ortalama yanıltır ve verilmez.
export function averagePrice(total: number | null, totalKg: number | null, suppliers: Supplier[]): { price: number | null; warning: Warning | null } {
  const unknown = shareOf(suppliers.filter((s) => s.tonnes === null).reduce((sum, s) => sum + s.value, 0), total);
  if (unknown !== null && unknown > LIMIT) return { price: null, warning: { type: "priceCoverage", percent: unknown } };
  return { price: pricePerKg(total, totalKg), warning: null };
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
