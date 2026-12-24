// HS kodu ve ürün tanımı kontrolleri. Hepsi tests/hs.test.ts içinde sınanır.

// ok: biçimi uygun, aranabilir (geçerli bir kod olduğu anlamına gelmez).
// format: 6 hane değil. unsupported: HS'te ortak ürün karşılığı olmayan fasıl.
export function checkHs(hs: string): "ok" | "format" | "unsupported" {
  if (!/^\d{6}$/.test(hs)) return "format";
  const chapter = Number(hs.slice(0, 2));
  // 77 boş bırakılmıştır, 98 ve 99 ülkelerin kendi kullanımına ayrılmıştır.
  return chapter === 0 || chapter === 77 || chapter >= 98 ? "unsupported" : "ok";
}

// Tanımın "(excl. ...)" ile başlayan, kapsam dışını anlatan bölümü atılır.
export const included = (description: string): string => description.split(/\s*\(excl/i)[0].trim();

export type Form = "live" | "fresh" | "chilled" | "frozen" | "dried" | "salted" | "smoked" | "fillet" | "prepared";

const FORM_WORDS: [Form, RegExp][] = [
  ["live", /\blive\b/i],
  ["fresh", /\bfresh\b/i],
  ["chilled", /\bchilled\b/i],
  ["frozen", /\bfrozen\b/i],
  ["dried", /\bdried\b/i],
  ["salted", /\bsalted\b/i],
  ["smoked", /\bsmoked\b/i],
  ["fillet", /\bfillets?\b/i],
  ["prepared", /\bprepared or preserved\b/i],
];

// Ürünün formu yalnızca resmî tanımdaki kelimelerden okunur, tahmin edilmez.
export function formsOf(description: string): Form[] {
  const text = included(description).replace(/\b(not|non|neither|nor)[\s-]+\w+/gi, "");
  return FORM_WORDS.filter(([, word]) => word.test(text)).map(([form]) => form);
}

// 0302 ve 0303 bütün balık içindir; fileto ayrı bir pozisyondadır (0304).
export const excludesFillet = (hs: string): boolean => hs.startsWith("0302") || hs.startsWith("0303");

// Bizim kısa adımız resmî tanımla uyuşuyor mu? Beklenen kelimelerin hepsi tanımda geçmeli.
export const matchesOfficial = (expected: string[], description: string): boolean => {
  const text = included(description).toLowerCase();
  return expected.every((word) => text.includes(word));
};

const wordsOf = (s: string) => new Set(s.toLowerCase().replace(/[^a-z ]+/g, " ").split(/\s+/).filter((w) => w.length > 3));

// İki kaynağın aynı kod için verdiği tanımlar aynı ürünü mü anlatıyor?
// Yazım ve uzunluk farkları normaldir; kısa olanın kelimelerinin yarısı ortak değilse uyuşmuyor sayılır.
export function descriptionsAgree(a: string, b: string): boolean {
  const [x, y] = [wordsOf(a), wordsOf(b)];
  const smaller = Math.min(x.size, y.size);
  if (!smaller) return true; // karşılaştıracak tanım yok
  return [...x].filter((w) => y.has(w)).length / smaller >= 0.5;
}
