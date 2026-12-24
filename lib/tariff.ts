// Türk Gümrük Tarife Cetveli'nin 6 haneli kodları ve Türkçe tanımları. Dosya büyük olduğu için yalnızca sunucuda kullanılır.
// Veriyi tools/tarife.py üretir; tanımlar resmî metindir, değiştirilmez.
import data from "@/data/tariff-tr.json";
import type { Tariff } from "./types";

const HEADINGS = data.headings as Record<string, string>;
const CODES = data.codes as Record<string, string[]>;

export const tariffCodes = (): string[] => Object.keys(CODES);

// "(... hariç)" ile verilen kapsam dışı bölümler atılır. Parantezin içinde bir parantez daha olabilir.
export const withoutExclusions = (text: string): string =>
  text.replace(/\s*\([^()]*hariç[^()]*\)/gi, "").replace(/\s*\((?:[^()]|\([^()]*\))*hariç(?:[^()]|\([^()]*\))*\)/gi, "").trim();

const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 3).replace(/\s+\S*$/, "")}...` : s);
// Tanımları ayıran bilgi ("taze", "dondurulmuş") çoğunlukla sonda durduğu için burada orta bölüm atılır.
const cutMiddle = (s: string, max: number) => (s.length > max ? `${s.slice(0, max / 2).replace(/\s+\S*$/, "")} ... ${s.slice(-max / 2).replace(/^\S*\s+/, "")}` : s);
// Pozisyondan ürüne kadar resmî tanımın bütün basamakları. Kod cetvelde yoksa null.
export function tariffPath(hs: string): string[] | null {
  const own = Object.hasOwn(CODES, hs) ? CODES[hs] : null;
  return own && [HEADINGS[hs.slice(0, 4)], ...own];
}

// "Diğer balıklar" gibi, ürünün adı zaten sonda yazıyorsa bilgi eklemeyen ara basamak
const filler = (s: string) => /^diğer/i.test(s) && s.length <= 25;

function nameOf(hs: string, skip: boolean, max: number): string {
  const path = tariffPath(hs)!.map((s) => withoutExclusions(s) || s);
  const last = path.length - 1;
  // "Diğerleri" gibi adlar tek başına anlamsızdır, bu yüzden üst basamaklarla birlikte yazılır.
  const parts = skip ? path.filter((s, i) => i === 0 || i === last || !filler(s) || filler(path[last])) : path;
  const texts = parts.map((s) => (skip ? cut : cutMiddle)(s, last ? max : 2 * max));
  return texts.filter((s, i) => s !== texts[i - 1]).join(" › "); // cetvel bazen aynı metni iki basamakta yazar
}

// Kısaltınca iki kod aynı ada düşüyorsa ("taze" ile "dondurulmuş" gibi) adları ayrışana kadar uzatılır.
const NAMES = new Map(tariffCodes().map((hs) => [hs, nameOf(hs, true, 70)]));
for (const max of [70, 120, 200, 1000]) {
  const uses = new Map<string, number>();
  for (const name of NAMES.values()) uses.set(name, (uses.get(name) ?? 0) + 1);
  for (const [hs, name] of NAMES) if (uses.get(name)! > 1) NAMES.set(hs, nameOf(hs, false, max));
}

// Listede ve başlıkta okunacak ad. Tam resmî metin ekranda ayrıca gösterilir.
export const tariffName = (hs: string): string | null => NAMES.get(hs) ?? null;

export function tariffOf(hs: string): Tariff {
  const path = tariffPath(hs);
  return { date: data.date, name: tariffName(hs), text: path && path.join(" › ") };
}
