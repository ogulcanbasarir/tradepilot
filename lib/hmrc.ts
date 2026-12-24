// Birleşik Krallık gümrük idaresi (HMRC) verisi: uktradeinfo.com. Yalnızca sunucuda çalışır.
// Değer sterlin (CIF), miktar kilogram. Ülke: sevkiyat ülkesi (country of dispatch), menşe değil.
// Lisans: Open Government Licence v3.0, kaynak gösterilir.

import { averagePrice, checkRows, checkSeries, growth, pricePerKg, shareOf, tonnesOf } from "./calc";
import { getJson, isObject } from "./http";
import { SourceError, type Detail, type Supplier, type Warning } from "./types";

const API = "https://api.uktradeinfo.com/OTS";
const ONE_DAY = 60 * 60 * 24;

export type Row = { month: number | null; country: string; suppressed: boolean; value: number; kg: number | null; description: string };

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
    let month: number | null = null;
    if (r.MonthId !== undefined) {
      const m = r.MonthId;
      if (typeof m !== "number" || !Number.isInteger(m) || m < from * 100 + 1 || m > to * 100 + 12 || m % 100 < 1 || m % 100 > 12) throw bad("dönem okunamadı");
      month = m;
    }
    const country = isObject(r.Country) ? r.Country : {};
    return {
      month, value: r.Value, kg: typeof r.NetMass === "number" ? r.NetMass : null, suppressed: !!r.SuppressionIndex,
      country: String(country.CountryCodeAlpha || country.CountryName || "QU"),
      description: typeof commodity.Hs6Description === "string" ? commodity.Hs6Description : "",
    };
  });
}

async function query(hs: string, from: number, to: number, group: string, extra = "") {
  // FlowTypeId 1: AB'den ithalat, 3: AB dışından ithalat.
  const filter = `MonthId ge ${from}01 and MonthId le ${to}12 and Commodity/Hs6Code eq '${hs}'${extra} and (FlowTypeId eq 1 or FlowTypeId eq 3)`;
  const apply = `filter(${filter})/groupby((${group},Commodity/Hs6Code,Commodity/Hs6Description),aggregate(Value with sum as Value,NetMass with sum as NetMass))`;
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

export function byYear(rows: Row[]): Map<number, number> {
  const sum = new Map<number, number>();
  for (const r of rows) {
    if (r.month === null) throw bad("dönem eksik");
    const y = Math.floor(r.month / 100);
    sum.set(y, (sum.get(y) ?? 0) + r.value);
  }
  return sum;
}

export function byCountry(rows: Row[]) {
  const map = new Map<string, { value: number; kg: number | null }>();
  for (const r of rows) {
    // Gizlenmiş veya eksik miktar toplama katılmaz: o ülkenin miktarı bilinmiyor sayılır.
    const kg = r.suppressed ? null : r.kg;
    const old = map.get(r.country);
    map.set(r.country, old ? { value: old.value + r.value, kg: old.kg === null || kg === null ? null : old.kg + kg } : { value: r.value, kg });
  }
  return map;
}

type Parts = { total: Row[]; fromTR: Row[]; now: Row[]; before: Row[]; year: number | null; from: number; latestMonth: number; fetched: string };

export function buildUkDetail(p: Parts): Detail {
  const base = {
    source: "hmrc", currency: "£", description: p.total[0]?.description ?? "", updated: null, latestMonth: p.latestMonth, fetched: p.fetched,
  } as const;
  const totals = byYear(p.total);
  const turkiye = byYear(p.fromTR);
  const year = p.year;
  if (year === null) return { ...base, year, value: null, change: null, price: null, series: [], suppliers: [], warnings: [] };

  const value = totals.get(year) ?? null;
  const previous = byCountry(p.before);
  const suppliers = [...byCountry(p.now)].map(([code, c]): Supplier => ({
    code, value: c.value, tonnes: tonnesOf(c.value, c.kg), price: pricePerKg(c.value, c.kg),
    share: shareOf(c.value, value), change: growth(c.value, previous.get(code)?.value ?? null),
  })).sort((a, b) => b.value - a.value);
  const series = Array.from({ length: year - p.from + 1 }, (_, i) => p.from + i)
    .map((y) => ({ year: y, total: totals.get(y) ?? null, fromTR: turkiye.get(y) ?? null }));

  const kg = suppliers.reduce((sum, s) => sum + (s.tonnes ?? 0) * 1000, 0);
  const average = averagePrice(value, kg, suppliers);
  const warnings: Warning[] = [...checkRows(value, suppliers), ...checkSeries(series)];
  if (p.now.some((r) => r.suppressed)) warnings.push({ type: "hiddenQuantity" });
  if (average.warning) warnings.push(average.warning);
  return { ...base, year, value, change: growth(value, totals.get(year - 1) ?? null), price: average.price, series, suppliers, warnings };
}

const BY_COUNTRY = "Country/CountryCodeAlpha,Country/CountryName,SuppressionIndex";

export async function getUkDetail(hs: string): Promise<Detail> {
  const latestMonth = await getLatestMonth();
  const last = lastFullYear(latestMonth);
  const from = last - 7;
  let [total, fromTR, now, before] = await Promise.all([
    query(hs, from, last, "MonthId"),
    query(hs, from, last, "MonthId", " and Country/CountryCodeAlpha eq 'TR'"),
    query(hs, last, last, BY_COUNTRY),
    query(hs, last - 1, last - 1, BY_COUNTRY),
  ]);
  const year = [...byYear(total.rows)].filter(([, v]) => v > 0).reduce<number | null>((max, [y]) => (max === null || y > max ? y : max), null);
  if (year !== null && year !== last) {
    [now, before] = await Promise.all([query(hs, year, year, BY_COUNTRY), query(hs, year - 1, year - 1, BY_COUNTRY)]);
  }
  return buildUkDetail({ total: total.rows, fromTR: fromTR.rows, now: now.rows, before: before.rows, year, from, latestMonth, fetched: total.fetched });
}

// Ülkeler listesindeki Birleşik Krallık satırı için, yalnızca tamamlanmış yılların toplamı.
export async function getUkTotals(hs: string): Promise<Map<number, number>> {
  const last = lastFullYear(await getLatestMonth());
  return byYear((await query(hs, last - 4, last, "MonthId")).rows);
}
