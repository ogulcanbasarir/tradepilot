// Yıllık kayıtlardan tek ülkenin ekranını kurar. ABD (Census) ve UN Comtrade ülkeleri kullanır.
import { averagePrice, checkRows, checkSeries, growth, pricePerKg, shareOf, tonnesOf } from "./calc";
import type { TradeRecord } from "./providers/types";
import type { Detail, Supplier, Warning } from "./types";

// Eurostat ve HMRC Sırbistan için XS, Karadağ için XM yazar. Ülkeler ekranda aynı kodla eşleşsin diye ona uyulur.
const SAME: Record<string, string> = { RS: "XS", ME: "XM" };
const codeOf = (partner: string) => SAME[partner] ?? partner;
export const yearOf = (r: TradeRecord) => Number(r.period.start.slice(0, 4));
export const sumOf = (list: TradeRecord[]) => list.reduce((sum, r) => sum + r.value!, 0);

// main: her ülke ve yıl için tek kayıt. coverage: miktarı eksik olduğu için ortalama fiyat verilmediyse nedeni.
export function buildDetail(main: TradeRecord[], kgOf: (r: TradeRecord | undefined) => number | null, from: Pick<Detail, "source" | "currency" | "fetched">): { detail: Detail; coverage: Warning | null } {
  const years = [...new Set(main.map(yearOf))].sort((a, b) => a - b);
  const totals = new Map(years.map((y) => [y, sumOf(main.filter((r) => yearOf(r) === y))]));
  const year = years.filter((y) => totals.get(y)! > 0).at(-1) ?? null;
  const base = { ...from, description: "", updated: null, latestMonth: null };
  if (year === null) return { detail: { ...base, year, value: null, change: null, price: null, series: [], suppliers: [], warnings: [] }, coverage: null };

  const value = totals.get(year)!;
  const shown = Array.from({ length: year - years[0] + 1 }, (_, i) => years[0] + i);
  const cells = new Map(main.map((r) => [`${codeOf(r.partner)}-${yearOf(r)}`, r]));
  const cell = (code: string, y: number) => cells.get(`${code}-${y}`);
  const valueOf = (code: string, y: number) => cell(code, y)?.value ?? null;

  const suppliers = [...new Set(main.map((r) => codeOf(r.partner)))].flatMap((code): Supplier[] => {
    const now = valueOf(code, year);
    if (!now) return []; // o yıl ithalat değeri olmayan ülke listeye girmez
    const kg = kgOf(cell(code, year));
    return [{
      code, value: now, tonnes: tonnesOf(now, kg), price: pricePerKg(now, kg), share: shareOf(now, value), change: growth(now, valueOf(code, year - 1)),
      values: shown.map((y) => valueOf(code, y)), prices: shown.map((y) => pricePerKg(valueOf(code, y), kgOf(cell(code, y)))),
    }];
  }).sort((a, b) => b.value - a.value);

  const averageOf = (y: number) => {
    const rows = main.filter((r) => yearOf(r) === y);
    const kg = rows.reduce((sum, r) => sum + (kgOf(r) ?? 0), 0);
    return { kg, ...averagePrice(totals.get(y) ?? null, kg, rows.map((r) => ({ value: r.value!, tonnes: tonnesOf(r.value!, kgOf(r)) }))) };
  };
  const series = shown.map((y) => {
    const { price, kg } = averageOf(y);
    return { year: y, total: totals.get(y) ?? null, tonnes: price === null ? null : kg / 1000, price, fromTR: valueOf("TR", y) };
  });
  const average = averageOf(year);
  return {
    detail: { ...base, year, value, change: growth(value, totals.get(year - 1) ?? null), price: average.price, series, suppliers, warnings: [...checkRows(value, suppliers), ...checkSeries(series)] },
    coverage: average.warning,
  };
}
