// Eurostat'ın "JSON-stat" biçimi: bütün rakamlar tek bir listede durur, hangi rakamın nerede olduğu id ve size alanlarından hesaplanır.
// İki Eurostat sağlayıcısı da (AB ülkeleri ve Türkiye) bu denetimden geçer.
import { isObject } from "./http";
import { SourceError } from "./types";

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
