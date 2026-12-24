// Eurostat'tan veri çeken ve sadeleştiren dosya. Bu dosya yalnızca sunucuda çalışır.
// Kaynak: DS-045409, AB dış ticareti, yıllık. Değer euro (CIF), miktar 100 kg olarak gelir.
// Ülke: AB dışından ithalatta menşe ülkesi, AB içi alımda sevk ülkesi (country of consignment).

import { averagePrice, checkRows, checkSeries, growth, hundredKgToKg, isProvisional, pickYear, pricePerKg, shareOf, tonnesOf } from "./calc";
import { EU } from "./countries";
import { getJson, isObject } from "./http";
import { SourceError, type Detail, type Importer, type Supplier, type Warning } from "./types";

const API = "https://ec.europa.eu/eurostat/api/comext/dissemination/statistics/1.0/data/DS-045409";
const ONE_DAY = 60 * 60 * 24;
const VALUE = "VALUE_IN_EUROS";
const QUANTITY = "QUANTITY_IN_100KG";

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
export function parseJsonStat(body: unknown, asked: Record<string, string[]>): JsonStat {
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
  if (!Object.keys(dims.time.index).every((y) => /^\d{4}$/.test(y))) throw bad("yıllar okunamadı");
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

async function query(params: [string, string][], asked: Record<string, string[]>) {
  const url = `${API}?${new URLSearchParams([["format", "JSON"], ["lang", "EN"], ["freq", "A"], ["flow", "1"], ...params])}`;
  const { body, fetched } = await getJson("eurostat", url, ONE_DAY);
  return { data: parseJsonStat(body, { flow: ["1"], ...asked }), fetched };
}

const yearsOf = (data: JsonStat) => Object.keys(data.dimension.time.index).map(Number).sort((a, b) => a - b);

export function buildDetail(data: JsonStat, hs: string, fetched: string, today: Date): Detail {
  const value = (partner: string, y: number) => read(data, { partner, time: String(y), indicators: VALUE });
  const kg = (partner: string, y: number) => hundredKgToKg(read(data, { partner, time: String(y), indicators: QUANTITY }));

  const base = {
    source: "eurostat", currency: "€", description: data.dimension.product.label[hs] ?? "",
    updated: data.updated, latestMonth: null, fetched,
  } as const;
  const years = yearsOf(data);
  const year = [...years].reverse().find((y) => value("WORLD", y) !== null) ?? null;
  if (year === null) return { ...base, year, value: null, change: null, price: null, series: [], suppliers: [], warnings: [] };

  const total = value("WORLD", year);
  const suppliers = Object.keys(data.dimension.partner.index)
    .filter((code) => code.length === 2) // WORLD, EXT_EU gibi toplam satırları dışarıda bırakır
    .flatMap((code): Supplier[] => {
      const now = value(code, year);
      if (now === null) return [];
      const q = kg(code, year);
      return [{ code, value: now, tonnes: tonnesOf(now, q), price: pricePerKg(now, q), share: shareOf(now, total), change: growth(now, value(code, year - 1)) }];
    })
    .sort((a, b) => b.value - a.value);
  const series = years.filter((y) => y <= year).map((y) => ({ year: y, total: value("WORLD", y), fromTR: value("TR", y) }));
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

export type EuImporters = { year: number | null; description: string; importers: Importer[]; withoutData: string[] };

export function buildImporters(data: JsonStat, hs: string): EuImporters {
  const value = (reporter: string, y: number) => read(data, { reporter, time: String(y), indicators: VALUE });
  const year = pickYear(yearsOf(data), (y) => EU.filter((c) => value(c, y) !== null).length);
  const importers = year === null ? [] : EU.flatMap((code): Importer[] => {
    const now = value(code, year);
    return now === null ? [] : [{ code, value: now, change: growth(now, value(code, year - 1)), currency: "€" }];
  }).sort((a, b) => b.value - a.value);
  // Bir önceki yıl kaydı olup bu yıl olmayanlar: sıfır sayılmaz, ekranda belirtilir.
  const withoutData = year === null ? [] : EU.filter((c) => value(c, year) === null && value(c, year - 1) !== null);
  return { year, description: data.dimension.product.label[hs] ?? "", importers, withoutData };
}

// Bütün AB ülkeleri bu üründen ne kadar alıyor?
export async function getEurostatImporters(hs: string): Promise<EuImporters> {
  const { data } = await query(
    [["partner", "WORLD"], ["product", hs], ["indicators", VALUE], ["sinceTimePeriod", String(new Date().getFullYear() - 4)]],
    { partner: ["WORLD"], product: [hs], indicators: [VALUE] },
  );
  return buildImporters(data, hs);
}
