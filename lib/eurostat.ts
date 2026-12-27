// Eurostat'tan veri çeken ve sadeleştiren dosya. Bu dosya yalnızca sunucuda çalışır.
// Kaynak: DS-045409, AB dış ticareti, yıllık. Değer euro (CIF), miktar 100 kg olarak gelir.
// Ülke: AB dışından ithalatta menşe ülkesi, AB içi alımda sevk ülkesi (country of consignment).

import { averagePrice, checkRows, checkSeries, growth, hundredKgToKg, isCountry, isProvisional, pickYear, pricePerKg, shareOf, tonnesOf, trendOf } from "./calc";
import { EU } from "./countries";
import { getJson, isObject } from "./http";
import { SourceError, type Detail, type MarketRow, type Markets, type Sources, type SourceRow, type Supplier, type Warning } from "./types";

const API = "https://ec.europa.eu/eurostat/api/comext/dissemination/statistics/1.0/data/DS-045409";
const ONE_DAY = 60 * 60 * 24;
export const VALUE = "VALUE_IN_EUROS";
export const QUANTITY = "QUANTITY_IN_100KG";

// Eurostat'ın "JSON-stat" biçimi: bütün rakamlar tek bir listede durur,
// hangi rakamın nerede olduğu id ve size alanlarından hesaplanır.
export type JsonStat = {
  value: Record<string, number>;
  updated: string | null;
  id: string[];
  size: number[];
  dimension: Record<string, { index: Record<string, number>; label: Record<string, string> }>;
};

const bad = (detail: string) => new SourceError("format", "eurostat", detail);

// Cevabın biçimini ve gerçekten bizim sorduğumuz şeye ait olduğunu doğrular.
// Eurostat tanımadığı bir filtreyi sessizce yok sayabildiği için bu kontrol şarttır.
export function parseJsonStat(body: unknown, asked: Record<string, string[]>, period = /^\d{4}$/): JsonStat {
  if (!isObject(body)) throw bad("cevap bir nesne değil");
  const { id, size, dimension, value } = body;
  if (!Array.isArray(id) || !Array.isArray(size) || id.length !== size.length || !isObject(dimension)) throw bad("boyut bilgisi eksik");
  if (!isObject(value) && !Array.isArray(value)) throw bad("rakamlar eksik");

  const dims: JsonStat["dimension"] = {};
  id.forEach((name, i) => {
    const d = dimension[name];
    const category = isObject(d) ? d.category : null;
    const index = isObject(category) ? category.index : null;
    if (!isObject(index)) throw bad(`${name} boyutu okunamadı`);
    const places = Object.values(index);
    if (places.length !== size[i] || places.some((p) => !Number.isInteger(p) || (p as number) < 0 || (p as number) >= (size[i] as number))) {
      throw bad(`${name} boyutunun uzunluğu tutmuyor`);
    }
    dims[name] = { index: index as Record<string, number>, label: (isObject(category) && isObject(category.label) ? category.label : {}) as Record<string, string> };
  });
  for (const name of ["reporter", "partner", "product", "flow", "indicators", "time"]) if (!dims[name]) throw bad(`${name} boyutu yok`);
  for (const [name, codes] of Object.entries(asked)) {
    const got = Object.keys(dims[name]?.index ?? {});
    if (got.length !== codes.length || !codes.every((c) => got.includes(c))) throw bad(`${name} için istenen ${codes.join(",")}, gelen ${got.slice(0, 3).join(",") || "boş"}`);
  }
  if (!Object.keys(dims.time.index).every((y) => period.test(y))) throw bad("dönemler okunamadı");
  return {
    value: value as Record<string, number>, id: id as string[], size: size as number[], dimension: dims,
    updated: typeof body.updated === "string" && !Number.isNaN(Date.parse(body.updated)) ? body.updated : null,
  };
}

// Örnek: read(data, { partner: "TR", time: "2025", indicators: ... }). Rakam yoksa null döner, tahmin yapılmaz.
export function read(data: JsonStat, where: Record<string, string>): number | null {
  let position = 0;
  for (let i = 0; i < data.id.length; i++) {
    const { index } = data.dimension[data.id[i]];
    const wanted = where[data.id[i]];
    // Seçim yapılmamış bir boyutta birden çok kayıt varsa rastgele birini okumak yerine hata verilir.
    if (wanted === undefined && data.size[i] !== 1) throw bad(`${data.id[i]} seçilmeden okunamaz`);
    const at = wanted === undefined ? 0 : index[wanted];
    if (at === undefined) return null;
    position = position * data.size[i] + at;
  }
  const v = data.value[position];
  if (v === undefined || v === null) return null;
  if (typeof v !== "number" || !Number.isFinite(v)) throw bad("rakam yerine başka bir şey geldi");
  return v;
}

export async function query(params: [string, string][], asked: Record<string, string[]>) {
  const url = `${API}?${new URLSearchParams([["format", "JSON"], ["lang", "EN"], ["freq", "A"], ["flow", "1"], ...params])}`;
  const { body, fetched } = await getJson("eurostat", url, ONE_DAY);
  return { data: parseJsonStat(body, { flow: ["1"], ...asked }), fetched };
}

// İçinde bulunulan yılın toplamı eksik olabilir, yalnızca bitmiş yıllar kullanılır.
const yearsOf = (data: JsonStat, today: Date) => Object.keys(data.dimension.time.index).map(Number).filter((y) => y < today.getFullYear()).sort((a, b) => a - b);

export function buildDetail(data: JsonStat, hs: string, fetched: string, today: Date): Detail {
  const value = (partner: string, y: number) => read(data, { partner, time: String(y), indicators: VALUE });
  const kg = (partner: string, y: number) => hundredKgToKg(read(data, { partner, time: String(y), indicators: QUANTITY }));

  const base = {
    source: "eurostat", currency: "€", description: data.dimension.product.label[hs] ?? "",
    updated: data.updated, latestMonth: null, fetched,
  } as const;
  const years = yearsOf(data, today);
  const year = [...years].reverse().find((y) => value("WORLD", y) !== null) ?? null;
  if (year === null) return { ...base, year, value: null, change: null, price: null, series: [], suppliers: [], warnings: [] };

  const total = value("WORLD", year);
  const shown = years.filter((y) => y <= year);
  const partners = Object.keys(data.dimension.partner.index).filter((code) => code.length === 2); // WORLD, EXT_EU gibi toplam satırları dışarıda bırakır
  const suppliers = partners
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
    const { price } = averagePrice(all, allKg, partners.flatMap((code) => {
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
  const { data, fetched } = await query(
    [["reporter", country], ["product", hs], ["indicators", VALUE], ["indicators", QUANTITY], ["sinceTimePeriod", String(new Date().getFullYear() - 8)]],
    { reporter: [country], product: [hs], indicators: [VALUE, QUANTITY] },
  );
  return buildDetail(data, hs, fetched, new Date());
}

const PAIR = { indicators: [VALUE, QUANTITY] };
const SINCE = (): [string, string] => ["sinceTimePeriod", String(new Date().getFullYear() - 8)];
const BOTH: [string, string][] = [["indicators", VALUE], ["indicators", QUANTITY]];
type Side<T> = T & { description: string };

export function buildMarkets(data: JsonStat, hs: string, today = new Date()): Side<Markets> {
  const value = (reporter: string, partner: string, y: number) => read(data, { reporter, partner, time: String(y), indicators: VALUE });
  const kg = (reporter: string, partner: string, y: number) => hundredKgToKg(read(data, { reporter, partner, time: String(y), indicators: QUANTITY }));
  const years = yearsOf(data, today);
  const description = data.dimension.product.label[hs] ?? "";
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
  const { data } = await query([["partner", "WORLD"], ["partner", "TR"], ["product", hs], ...BOTH, SINCE()], { partner: ["WORLD", "TR"], product: [hs], ...PAIR });
  return buildMarkets(data, hs);
}

const EU_TOTAL = "EU27_2020";
const PARTS = ["INT_EU27_2020", "EXT_EU27_2020"]; // AB içi ve AB dışı; ikisinin toplamı AB'nin bütün ithalatıdır

export function buildSources(data: JsonStat, hs: string, today: Date): Side<Sources> {
  const value = (partner: string, y: number) => read(data, { partner, time: String(y), indicators: VALUE });
  const kg = (partner: string, y: number) => hundredKgToKg(read(data, { partner, time: String(y), indicators: QUANTITY }));
  const totalOf = (y: number) => {
    const parts = PARTS.map((p) => value(p, y)).filter((v) => v !== null);
    return parts.length ? parts.reduce((a, b) => a + b, 0) : null;
  };
  const description = data.dimension.product.label[hs] ?? "";
  const year = yearsOf(data, today).reverse().find((y) => totalOf(y) !== null) ?? null;
  if (year === null) return { year, total: null, price: null, rows: [], description };

  const total = totalOf(year);
  // Toplamı gelmeyen bölüm başka bir yılda varsa veya o bölümün ülkelerinde değer varsa, eksik olduğu kesindir. Payda bilinmediği için pay ve ortalama fiyat verilmez.
  // Hiçbir izi yoksa ürün o yoldan alınmamış demektir, kalan bölüm toplamın kendisidir.
  const incomplete = PARTS.filter((p, i) => value(p, year) === null && (yearsOf(data, today).some((y) => (value(p, y) ?? 0) > 0)
    || Object.keys(data.dimension.partner.index).some((c) => isCountry(c) && EU.includes(c) === (i === 0) && (value(c, year) ?? 0) > 0)));
  const rows = Object.keys(data.dimension.partner.index).filter(isCountry).flatMap((code): SourceRow[] => {
    const now = value(code, year);
    return now === null ? [] : [{ code, value: now, share: incomplete.length ? null : shareOf(now, total), change: growth(now, value(code, year - 1)), price: pricePerKg(now, kg(code, year)), shareHere: null }];
  }).sort((a, b) => b.value - a.value);
  // Ülkesi belirtilmeyen satırlar listede yoktur ama ortalama fiyatın denetimine girer.
  const known = Object.keys(data.dimension.partner.index).filter((code) => code.length === 2).flatMap((code) => {
    const v = value(code, year);
    return v === null ? [] : [{ value: v, tonnes: tonnesOf(v, kg(code, year)) }];
  });
  // Değeri olan bir bölümün miktarı bilinmiyorsa toplam miktar da bilinmez, ortalama fiyat hesaplanmaz.
  const kgs = PARTS.filter((p) => value(p, year) !== null).map((p) => kg(p, year));
  const allKg = kgs.reduce<number | null>((sum, q) => (sum === null || q === null ? null : sum + q), 0);
  return { year, total, price: incomplete.length ? null : averagePrice(total, allKg, known).price, rows, ...(incomplete.length && { incomplete }), description };
}

// Alım: AB'nin tamamı bu ürünü hangi ülkelerden alıyor?
export async function getEurostatSources(hs: string): Promise<Side<Sources>> {
  const { data } = await query([["reporter", EU_TOTAL], ["product", hs], ...BOTH, SINCE()], { reporter: [EU_TOTAL], product: [hs], ...PAIR });
  return buildSources(data, hs, new Date());
}
