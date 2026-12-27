// AB ekranı: Eurostat kayıtlarını (lib/providers/eurostat.ts) ekranın kullandığı biçime çevirir. Yalnızca sunucuda çalışır.
// Ülke: AB dışından ithalatta menşe ülkesi, AB içi alımda sevk ülkesi (country of consignment).
import { averagePrice, checkRows, checkSeries, growth, isCountry, isProvisional, pickYear, pricePerKg, shareOf, tonnesOf, trendOf } from "./calc";
import { EU } from "./countries";
import { yearOf } from "./detail";
import type { JsonStat } from "./jsonStat";
import { EU_PARTS, EU_TOTAL, eurostatProvider, recordsOf } from "./providers/eurostat";
import type { ProviderResult, TradeQuery } from "./providers/types";
import type { Detail, MarketRow, Markets, Sources, SourceRow, Supplier, Warning } from "./types";

const YEARS = 8;
// Yalnızca bitmiş yıllar istenir; içinde bulunulan yılın toplamı eksik olabilir.
function ask(hs6: string, reporters: string[], partners: TradeQuery["partners"]): TradeQuery {
  const now = new Date().getFullYear();
  return { hs6, reporters, partners, flow: "import", freq: "A", from: `${now - YEARS}-01-01`, to: `${now - 1}-01-01` };
}

// Tek raporlayanın rakamları. Kaynağın toplam satırları (WORLD, AB içi, AB dışı) da okunur ama ülke listesine girmez.
function cellsOf({ records, totals = [], years = [] }: ProviderResult) {
  const cells = new Map([...records, ...totals].map((r) => [`${r.partner}-${yearOf(r)}`, r]));
  return {
    years, codes: [...new Set(records.map((r) => r.partner))],
    value: (partner: string, y: number) => cells.get(`${partner}-${y}`)?.value ?? null,
    kg: (partner: string, y: number) => cells.get(`${partner}-${y}`)?.netWeightKg ?? null,
  };
}

export function detailFrom(result: ProviderResult, today: Date): Detail {
  const { value, kg, codes, years } = cellsOf(result);

  const base = {
    source: "eurostat", currency: "€", description: result.description ?? "",
    updated: result.sourceUpdatedAt, latestMonth: null, fetched: result.fetchedAt,
  } as const;
  const year = [...years].reverse().find((y) => value("WORLD", y) !== null) ?? null;
  if (year === null) return { ...base, year, value: null, change: null, price: null, series: [], suppliers: [], warnings: [] };

  const total = value("WORLD", year);
  const shown = years.filter((y) => y <= year);
  const suppliers = codes
    .flatMap((code): Supplier[] => {
      const now = value(code, year);
      if (now === null) return [];
      const q = kg(code, year);
      return [{ code, value: now, tonnes: tonnesOf(now, q), price: pricePerKg(now, q), share: shareOf(now, total), change: growth(now, value(code, year - 1)),
        values: shown.map((y) => value(code, y)), prices: shown.map((y) => pricePerKg(value(code, y), kg(code, y))) }];
    })
    .sort((a, b) => b.value - a.value);
  const series = shown.map((y) => {
    const all = value("WORLD", y), allKg = kg("WORLD", y);
    // Miktarı bilinmeyen pay yüksekse o yılın ortalama fiyatı ve toplam miktarı verilmez.
    const { price } = averagePrice(all, allKg, codes.flatMap((code) => {
      const v = value(code, y);
      return v === null ? [] : [{ value: v, tonnes: tonnesOf(v, kg(code, y)) }];
    }));
    return { year: y, total: all, tonnes: price === null ? null : allKg! / 1000, price, fromTR: value("TR", y) };
  });
  const average = averagePrice(total, kg("WORLD", year), suppliers);
  const warnings: Warning[] = [...checkRows(total, suppliers), ...checkSeries(series)];
  if (average.warning) warnings.push(average.warning);
  if (isProvisional(year, today)) warnings.push({ type: "provisional", year });

  return { ...base, year, value: total, change: growth(total, value("WORLD", year - 1)), price: average.price, series, suppliers, warnings };
}

// Seçilen AB ülkesi bu ürünü kimlerden alıyor?
export async function getEurostatDetail(hs: string, country: string): Promise<Detail> {
  return detailFrom(await eurostatProvider.fetch(ask(hs, [country], "all")), new Date());
}

type Side<T> = T & { description: string };

export function marketsFrom(result: ProviderResult): Side<Markets> {
  const cells = new Map(result.records.map((r) => [`${r.reporter}-${r.partner}-${yearOf(r)}`, r]));
  const value = (reporter: string, partner: string, y: number) => cells.get(`${reporter}-${partner}-${y}`)?.value ?? null;
  const kg = (reporter: string, partner: string, y: number) => cells.get(`${reporter}-${partner}-${y}`)?.netWeightKg ?? null;
  const { years = [], description = "" } = result;
  const year = pickYear(years, (y) => EU.filter((c) => value(c, "WORLD", y) !== null).length);
  if (year === null) return { year, total: null, rows: [], withoutData: [], description };

  const total = EU.reduce((sum, c) => sum + (value(c, "WORLD", year) ?? 0), 0);
  const rows = EU.flatMap((code): MarketRow[] => {
    const now = value(code, "WORLD", year);
    if (now === null) return [];
    const tr = value(code, "TR", year);
    return [{
      code, currency: "€", value: now, change: growth(now, value(code, "WORLD", year - 1)),
      annual: trendOf(years.filter((y) => y <= year).map((y) => ({ year: y, value: value(code, "WORLD", y) })))?.annual ?? null,
      share: shareOf(now, total), shareTR: shareOf(tr, now), priceTR: pricePerKg(tr, kg(code, "TR", year)),
    }];
  }).sort((a, b) => b.value - a.value);
  // Bir önceki yıl kaydı olup bu yıl olmayanlar: sıfır sayılmaz, ekranda belirtilir.
  const withoutData = EU.filter((c) => value(c, "WORLD", year) === null && value(c, "WORLD", year - 1) !== null);
  return { year, total, rows, withoutData, description };
}

// Satış: bütün AB ülkeleri bu üründen ne kadar alıyor, Türkiye oralarda nerede?
export async function getEurostatMarkets(hs: string): Promise<Side<Markets>> {
  return marketsFrom(await eurostatProvider.fetch(ask(hs, EU, ["WORLD", "TR"])));
}

export function sourcesFrom(result: ProviderResult): Side<Sources> {
  const { value, kg, codes, years } = cellsOf(result);
  const totalOf = (y: number) => {
    const parts = EU_PARTS.map((p) => value(p, y)).filter((v) => v !== null);
    return parts.length ? parts.reduce((a, b) => a + b, 0) : null;
  };
  const description = result.description ?? "";
  const year = [...years].reverse().find((y) => totalOf(y) !== null) ?? null;
  if (year === null) return { year, total: null, price: null, rows: [], description };

  const total = totalOf(year);
  // Toplamı gelmeyen bölüm başka bir yılda varsa veya o bölümün ülkelerinde değer varsa, eksik olduğu kesindir. Payda bilinmediği için pay ve ortalama fiyat verilmez.
  // Hiçbir izi yoksa ürün o yoldan alınmamış demektir, kalan bölüm toplamın kendisidir.
  const incomplete = EU_PARTS.filter((p, i) => value(p, year) === null && (years.some((y) => (value(p, y) ?? 0) > 0)
    || codes.some((c) => isCountry(c) && EU.includes(c) === (i === 0) && (value(c, year) ?? 0) > 0)));
  const rows = codes.filter(isCountry).flatMap((code): SourceRow[] => {
    const now = value(code, year);
    return now === null ? [] : [{ code, value: now, share: incomplete.length ? null : shareOf(now, total), change: growth(now, value(code, year - 1)), price: pricePerKg(now, kg(code, year)), shareHere: null }];
  }).sort((a, b) => b.value - a.value);
  // Ülkesi belirtilmeyen satırlar listede yoktur ama ortalama fiyatın denetimine girer.
  const known = codes.flatMap((code) => {
    const v = value(code, year);
    return v === null ? [] : [{ value: v, tonnes: tonnesOf(v, kg(code, year)) }];
  });
  // Değeri olan bir bölümün miktarı bilinmiyorsa toplam miktar da bilinmez, ortalama fiyat hesaplanmaz.
  const kgs = EU_PARTS.filter((p) => value(p, year) !== null).map((p) => kg(p, year));
  const allKg = kgs.reduce<number | null>((sum, q) => (sum === null || q === null ? null : sum + q), 0);
  return { year, total, price: incomplete.length ? null : averagePrice(total, allKg, known).price, rows, ...(incomplete.length && { incomplete }), description };
}

// Alım: AB'nin tamamı bu ürünü hangi ülkelerden alıyor?
export async function getEurostatSources(hs: string): Promise<Side<Sources>> {
  return sourcesFrom(await eurostatProvider.fetch(ask(hs, [EU_TOTAL], "all")));
}

// Köprü: ham Eurostat cevabını da kabul eder. Eski testler böylece hiç değişmeden sağlayıcının kayıt yolundan geçer.
export { parseJsonStat, read } from "./jsonStat";
const reporters = (data: JsonStat) => Object.keys(data.dimension.reporter.index);
export const buildDetail = (data: JsonStat, hs: string, fetched: string, today: Date): Detail => detailFrom(recordsOf(data, { hs6: hs, reporters: reporters(data), partners: "all" }, fetched, today), today);
export const buildMarkets = (data: JsonStat, hs: string, today = new Date()): Side<Markets> => marketsFrom(recordsOf(data, { hs6: hs, reporters: EU, partners: ["WORLD", "TR"] }, "", today));
export const buildSources = (data: JsonStat, hs: string, today: Date): Side<Sources> => sourcesFrom(recordsOf(data, { hs6: hs, reporters: reporters(data), partners: "all" }, "", today));
