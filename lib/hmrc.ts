// Birleşik Krallık gümrük idaresi (HMRC) verisi: uktradeinfo.com. Yalnızca sunucuda çalışır.
// Değer sterlin (CIF), miktar kilogram. Ülke: sevkiyat ülkesi (country of dispatch), menşe değil.
// Lisans: Open Government Licence v3.0, kaynak gösterilir.

import { averagePrice, checkRows, checkSeries, growth, pricePerKg, shareOf, tonnesOf, trendOf } from "./calc";
import { getJson, isObject } from "./http";
import { SourceError, type Detail, type MarketRow, type Supplier, type Warning } from "./types";

const API = "https://api.uktradeinfo.com/OTS";
const ONE_DAY = 60 * 60 * 24;

export type Row = { year: number; country: string; suppressed: boolean; value: number; kg: number | null; description: string };

const bad = (detail: string) => new SourceError("format", "hmrc", detail);

function rowsOf(body: unknown): Record<string, unknown>[] {
  if (!isObject(body) || !Array.isArray(body.value) || !body.value.every(isObject)) throw bad("satırlar okunamadı");
  // Cevap sayfalara bölündüyse eksik toplam göstermek yerine hata verilir.
  if (body["@odata.nextLink"]) throw bad("cevap sayfalara bölünmüş");
  return body.value;
}

// Her satırın istenen ürüne ve döneme ait olduğunu, rakamların gerçekten rakam olduğunu doğrular.
export function parseRows(body: unknown, hs: string, from: number, to: number): Row[] {
  return rowsOf(body).map((r) => {
    const commodity = isObject(r.Commodity) ? r.Commodity : {};
    if (commodity.Hs6Code !== hs) throw bad(`istenen ürün ${hs}, gelen ${String(commodity.Hs6Code)}`);
    if (typeof r.Value !== "number" || !Number.isFinite(r.Value)) throw bad("değer okunamadı");
    if (r.NetMass !== null && r.NetMass !== undefined && (typeof r.NetMass !== "number" || !Number.isFinite(r.NetMass))) throw bad("miktar okunamadı");
    const year = isObject(r.Date) ? r.Date.Year : undefined;
    if (typeof year !== "number" || !Number.isInteger(year) || year < from || year > to) throw bad("dönem okunamadı");
    const country = isObject(r.Country) ? r.Country : {};
    return {
      year, value: r.Value, kg: typeof r.NetMass === "number" ? r.NetMass : null, suppressed: !!r.SuppressionIndex,
      country: String(country.CountryCodeAlpha || country.CountryName || "QU"),
      description: typeof commodity.Hs6Description === "string" ? commodity.Hs6Description : "",
    };
  });
}

export async function query(hs: string, from: number, to: number) {
  // FlowTypeId 1: AB'den ithalat, 3: AB dışından ithalat.
  const filter = `MonthId ge ${from}01 and MonthId le ${to}12 and Commodity/Hs6Code eq '${hs}' and (FlowTypeId eq 1 or FlowTypeId eq 3)`;
  const group = "Date/Year,Country/CountryCodeAlpha,Country/CountryName,SuppressionIndex,Commodity/Hs6Code,Commodity/Hs6Description";
  const apply = `filter(${filter})/groupby((${group}),aggregate(Value with sum as Value,NetMass with sum as NetMass))`;
  const { body, fetched } = await getJson("hmrc", `${API}?$apply=${encodeURIComponent(apply)}`, ONE_DAY);
  return { rows: parseRows(body, hs, from, to), fetched };
}

// Kaynağın yayımladığı son ay, örnek: 202610.
export async function getLatestMonth(): Promise<number> {
  const { body } = await getJson("hmrc", `${API}?$apply=${encodeURIComponent("aggregate(MonthId with max as LastMonth)")}`, ONE_DAY);
  const m = rowsOf(body)[0]?.LastMonth;
  if (typeof m !== "number" || !Number.isInteger(m) || m < 200001 || m % 100 < 1 || m % 100 > 12) throw bad("son ay okunamadı");
  return m;
}

// On iki ayı da yayımlanmış son yıl. Eksik yıl hiçbir zaman tam yıl gibi gösterilmez.
export const lastFullYear = (latestMonth: number): number => Math.floor(latestMonth / 100) - (latestMonth % 100 === 12 ? 0 : 1);

type Cell = { value: number; kg: number | null };

const add = (a: Cell | undefined, b: Cell): Cell => (a ? { value: a.value + b.value, kg: a.kg === null || b.kg === null ? null : a.kg + b.kg } : b);

// Ülke ve yıla göre toplamlar.
export function table(rows: Row[]): Map<string, Map<number, Cell>> {
  const map = new Map<string, Map<number, Cell>>();
  for (const r of rows) {
    const years = map.get(r.country) ?? new Map<number, Cell>();
    // Gizlenmiş veya eksik miktar toplama katılmaz: o ülkenin miktarı bilinmiyor sayılır.
    years.set(r.year, add(years.get(r.year), { value: r.value, kg: r.suppressed ? null : r.kg }));
    map.set(r.country, years);
  }
  return map;
}

export function byYear(rows: Row[]): Map<number, number> {
  const sum = new Map<number, number>();
  for (const r of rows) sum.set(r.year, (sum.get(r.year) ?? 0) + r.value);
  return sum;
}

type Parts = { rows: Row[]; from: number; latestMonth: number; fetched: string };

export function buildUkDetail(p: Parts): Detail {
  const base = {
    source: "hmrc", currency: "£", description: p.rows[0]?.description ?? "", updated: null, latestMonth: p.latestMonth, fetched: p.fetched,
  } as const;
  const totals = byYear(p.rows);
  const year = [...totals].filter(([, v]) => v > 0).reduce<number | null>((max, [y]) => (max === null || y > max ? y : max), null);
  if (year === null) return { ...base, year, value: null, change: null, price: null, series: [], suppliers: [], warnings: [] };

  const countries = table(p.rows);
  const shown = Array.from({ length: year - p.from + 1 }, (_, i) => p.from + i);
  const value = totals.get(year)!;
  const averageOf = (y: number) => {
    const cells = [...countries.values()].flatMap((c) => c.get(y) ?? []);
    const kg = cells.reduce((sum, c) => sum + (c.kg ?? 0), 0);
    return { kg, ...averagePrice(totals.get(y) ?? null, kg, cells.map((c) => ({ value: c.value, tonnes: tonnesOf(c.value, c.kg) }))) };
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
    const { price, kg } = averageOf(y);
    return { year: y, total: totals.get(y) ?? null, tonnes: price === null ? null : kg / 1000, price, fromTR: countries.get("TR")?.get(y)?.value ?? null };
  });

  const average = averageOf(year);
  const warnings: Warning[] = [...checkRows(value, suppliers), ...checkSeries(series)];
  if (p.rows.some((r) => r.suppressed && r.year === year)) warnings.push({ type: "hiddenQuantity" });
  if (average.warning) warnings.push(average.warning);
  return { ...base, year, value, change: growth(value, totals.get(year - 1) ?? null), price: average.price, series, suppliers, warnings };
}

export async function getUkDetail(hs: string): Promise<Detail> {
  const latestMonth = await getLatestMonth();
  const last = lastFullYear(latestMonth);
  const { rows, fetched } = await query(hs, last - 7, last);
  return buildUkDetail({ rows, from: last - 7, latestMonth, fetched });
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
