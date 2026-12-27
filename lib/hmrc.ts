// Birleşik Krallık ekranı: HMRC kayıtlarını (lib/providers/hmrc.ts) ekranın kullandığı biçime çevirir. Yalnızca sunucuda çalışır.
// Değer sterlin (CIF). Ülke: sevkiyat ülkesi (country of dispatch), menşe değil.
import { averageOfRows, checkRows, checkSeries, growth, pricePerKg, shareOf, tonnesOf, trendOf } from "./calc";
import { yearOf } from "./detail";
import { getLatestMonth, hmrcProvider, lastFullYear, recordsOf, type Row } from "./providers/hmrc";
import type { ProviderResult } from "./providers/types";
import type { Detail, MarketRow, Supplier, Warning } from "./types";

const YEARS = 8;

export function ukDetailFrom(result: ProviderResult, from: number): Detail {
  const { records } = result;
  const base = {
    source: "hmrc", currency: "£", description: result.description ?? "", updated: null, latestMonth: result.latestMonth ?? null, fetched: result.fetchedAt,
  } as const;
  const totals = new Map<number, number>();
  for (const r of records) totals.set(yearOf(r), (totals.get(yearOf(r)) ?? 0) + r.value!); // HMRC kaydında değer her zaman vardır
  const year = [...totals].filter(([, v]) => v > 0).reduce<number | null>((max, [y]) => (max === null || y > max ? y : max), null);
  if (year === null) return { ...base, year, value: null, change: null, price: null, series: [], suppliers: [], warnings: [] };

  const countries = new Map<string, Map<number, { value: number; kg: number | null }>>();
  for (const r of records) countries.set(r.partner, (countries.get(r.partner) ?? new Map()).set(yearOf(r), { value: r.value!, kg: r.netWeightKg }));
  const shown = Array.from({ length: year - from + 1 }, (_, i) => from + i);
  const value = totals.get(year)!;
  const averageOf = (y: number) => {
    const cells = [...countries.values()].flatMap((c) => c.get(y) ?? []);
    return averageOfRows(totals.get(y) ?? null, cells.map((c) => ({ value: c.value, tonnes: tonnesOf(c.value, c.kg) })));
  };
  const suppliers = [...countries].flatMap(([code, years]): Supplier[] => {
    const now = years.get(year);
    if (!now) return [];
    return [{
      code, value: now.value, tonnes: tonnesOf(now.value, now.kg), price: pricePerKg(now.value, now.kg),
      share: shareOf(now.value, value), change: growth(now.value, years.get(year - 1)?.value ?? null),
      values: shown.map((y) => years.get(y)?.value ?? null), prices: shown.map((y) => pricePerKg(years.get(y)?.value ?? null, years.get(y)?.kg ?? null)),
    }];
  }).sort((a, b) => b.value - a.value);
  const series = shown.map((y) => {
    const { price, tonnes, partial } = averageOf(y);
    return { year: y, total: totals.get(y) ?? null, tonnes, price, fromTR: countries.get("TR")?.get(y)?.value ?? null, ...(partial && { tonnesPartial: true as const }) };
  });

  const average = averageOf(year);
  const warnings: Warning[] = [...checkRows(value, suppliers), ...checkSeries(series)];
  if (records.some((r) => r.missingReason === "suppressed" && yearOf(r) === year)) warnings.push({ type: "hiddenQuantity" });
  if (average.warning) warnings.push(average.warning);
  return { ...base, year, value, change: growth(value, totals.get(year - 1) ?? null), price: average.price, series, suppliers, warnings };
}

export async function getUkDetail(hs: string): Promise<Detail> {
  const last = lastFullYear(await getLatestMonth());
  return ukDetailFrom(await hmrcProvider.fetch({ hs6: hs, reporters: ["GB"], partners: "all", flow: "import", freq: "A", from: `${last - YEARS + 1}-01-01`, to: `${last}-01-01` }), last - YEARS + 1);
}

// Pazar karşılaştırmasındaki Birleşik Krallık satırı. Sterlindir, bu yüzden AB payı hesaplanmaz.
// Yalnızca AB ülkeleriyle aynı yılın verisi varsa eklenir.
export function ukMarketRow(d: Detail, year: number): MarketRow | null {
  if (d.year !== year || d.value === null) return null;
  const tr = d.suppliers.find((s) => s.code === "TR");
  return {
    code: "GB", currency: "£", value: d.value, change: d.change, share: null,
    annual: trendOf(d.series.map((s) => ({ year: s.year, value: s.total })))?.annual ?? null,
    shareTR: tr?.share ?? null, priceTR: tr?.price ?? null,
  };
}

// Köprü: ham HMRC satırlarını da kabul eder. Eski testler böylece hiç değişmeden sağlayıcının kayıt yolundan geçer.
export { byYear, lastFullYear, parseRows, type Row } from "./providers/hmrc";
export const buildUkDetail = (p: { rows: Row[]; from: number; latestMonth: number; fetched: string }): Detail => ukDetailFrom(recordsOf(p.rows, "", p), p.from);
