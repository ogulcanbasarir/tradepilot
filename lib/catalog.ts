// Bütün HS kodlarının adları ve arama. Yalnızca sunucuda çalışır.
// Türkçe adlar Türk Gümrük Tarife Cetveli'nden (lib/tariff.ts), İngilizce adlar HMRC'den gelir.
import { getLatestMonth, lastFullYear } from "./providers/hmrc";
import { checkHs, matchesOfficial } from "./hs";
import { getJson, inTurn, isObject, PAUSE } from "./http";
import { EVERYDAY, plain, PRODUCTS, sectorOf, shortName, type Product, type Sector } from "./products";
import { tariffCodes, tariffName, tariffPath, withoutExclusions } from "./tariff";
import { SourceError } from "./types";

const API = "https://api.uktradeinfo.com";
const ONE_WEEK = 60 * 60 * 24 * 7;

// words: aranabilen kelimeler ve uzaklıkları. Küçük sayı, kelimenin ürünü daha doğrudan anlattığını gösterir.
type Item = Product & { words: Map<string, number> };
const AT_ONCE = 3; // HMRC'ye aynı anda giden en fazla istek

// Adres ve filtre dışındaki satırlar ("03----" gibi gizlenmiş kayıtlar dahil) atlanır.
async function rows(path: string, apply: string): Promise<Record<string, unknown>[]> {
  const { body } = await getJson("hmrc", `${API}/${path}?$apply=${encodeURIComponent(apply)}`, ONE_WEEK);
  if (!isObject(body) || !Array.isArray(body.value) || body["@odata.nextLink"]) throw new SourceError("format", "hmrc", "ürün listesi okunamadı");
  return body.value.filter(isObject);
}

// Birleşik Krallık'ın son tam yılında ithalatı veya ihracatı kaydedilen kodlar.
// Bu yalnızca bir ticaret gözlemidir, kodun geçerliliği hakkında hüküm vermez: geçerli bir kodda o yıl
// ticaret olmamış, kayıt gizlenmiş veya işlemler düşük değerli olduğu için ayrılmamış olabilir.
// Bu yüzden kod silinmez ve "geçersiz" denmez.
async function tradedCodes(): Promise<Set<string> | null> {
  try {
    const year = lastFullYear(await getLatestMonth());
    const parts = await inTurn([..."0123456789"], AT_ONCE, (digit) =>
      rows("OTS", `filter(MonthId ge ${year}01 and MonthId le ${year}12 and startswith(Commodity/Hs6Code,'${digit}'))/groupby((Commodity/Hs6Code))`));
    const codes = new Set(parts.flat().map((r) => (isObject(r.Commodity) ? String(r.Commodity.Hs6Code) : "")).filter((hs) => checkHs(hs) === "ok"));
    return codes.size ? codes : null;
  } catch (error) {
    console.error("Güncel kod listesi alınamadı:", error);
    return null; // bilinmiyorsa hiçbir kod işaretlenmez
  }
}

export type CatalogRow = { hs: string; description: string; heading: string };

// Cetvel "makina" ve "meyva" yazar; iki yazım da aynı sayılır.
const simple = (s: string) => plain(s).replace(/makina/g, "makine").replace(/meyva/g, "meyve");

function addWords(words: Map<string, number>, text: string, base: number) {
  let depth = 0, place = 0;
  const set = (word: string, cost: number) => cost < (words.get(word) ?? Infinity) && words.set(word, cost);
  for (const [part, after] of simple(text).matchAll(/[()]|[a-z0-9]+(\s*[^a-z0-9\s]|$)?/g)) {
    if (part === "(") depth++;
    else if (part === ")") depth = Math.max(0, depth - 1);
    else {
      const word = part.match(/^[a-z0-9]+/)![0];
      // Tarife, ürünün kendisini çoğul veya tamlama ekiyle yazar: "ayakkabılar", "Portland çimentosu".
      // Yalın yazılan kelime çoğunlukla başka bir ürünü niteler: "ayakkabı boyası".
      const stem = word.match(/^(.{2,})(?:lari|leri|lar|ler)$/)?.[1] ?? word.match(/^(.{5,})(?:si|su)$/)?.[1];
      const alone = after !== undefined;
      const whole = place === 0 && !depth && alone && (after === "" || after.endsWith("(")); // tanım yalnızca bu kelime: "Domates (taze ...)"
      // Baştaki kelime ürünü daha doğrudan anlatır; sonda veya parantez içinde kalan çoğunlukla ayrıntıdır.
      const cost = base + Math.min(place++, 8) + (depth ? 6 : 0) - (stem || whole ? 4 : 0) - (alone ? 1 : 0);
      set(word, cost);
      if (stem) set(stem, cost);
      if (after?.endsWith("(")) depth++;
      if (after?.endsWith(")")) depth = Math.max(0, depth - 1);
    }
  }
}

export function buildCatalog(list: CatalogRow[], traded: Set<string> | null): Item[] {
  // Kısaltınca aynı ada düşen farklı kodlarda resmî tanımın tamamı gösterilir.
  const names = new Map<string, number>();
  for (const row of list) names.set(shortName(row.description), (names.get(shortName(row.description)) ?? 0) + 1);
  const english = new Map(list.filter((row) => checkHs(row.hs) === "ok" && row.description).map((row) => [row.hs, row]));

  return [...new Set([...tariffCodes(), ...english.keys()])].sort().map((hs) => {
    const row = english.get(hs);
    const path = tariffPath(hs);
    const listed = PRODUCTS.find((p) => p.hs === hs);
    const own = listed && (!row || matchesOfficial(listed.expect, row.description)) ? listed : undefined;
    const short = row && shortName(row.description);
    const turkish = tariffName(hs);
    const en = own?.en ?? (short && (names.get(short)! > 1 ? row.description : short)) ?? turkish ?? hs;

    const words = new Map([[hs, 0]]);
    if (own) for (const name of [own.tr, own.en]) addWords(words, name, -4);
    for (const text of path ?? []) addWords(words, withoutExclusions(text), 0);
    for (const text of [EVERYDAY[hs], EVERYDAY[hs.slice(0, 4)]]) if (text) addWords(words, text, -5);
    if (row) {
      addWords(words, short!, 0);
      addWords(words, shortName(row.heading), 3);
    }
    return {
      hs, tr: own?.tr ?? turkish ?? en, en, words,
      ...(path ? {} : { notInTariff: true }),
      ...(traded && !traded.has(hs) ? { noRecentTrade: true } : {}),
    };
  });
}

async function englishNames(): Promise<CatalogRow[]> {
  // Liste büyük olduğu için kodun ilk hanesine göre on parçada alınır.
  const parts = await inTurn([..."0123456789"], AT_ONCE, (digit) =>
    rows("Commodity", `filter(startswith(Hs6Code,'${digit}'))/groupby((Hs6Code,Hs6Description,Hs4Description))`));
  const list = parts.flat().map((r) => ({ hs: String(r.Hs6Code), description: String(r.Hs6Description ?? ""), heading: String(r.Hs4Description ?? "") }));
  if (!list.length) throw new SourceError("format", "hmrc", "ürün listesi boş geldi");
  return list;
}

// Ekler ve ünsüz yumuşaması yüzünden değişen biçimler: levrek/levreği, dolap/dolabı, shoes/shoe.
function variants(word: string): string[] {
  if (/\d/.test(word)) return [];
  const bases = [word];
  for (const end of ["lari", "leri", "lar", "ler", "si", "su", "i", "u", "es", "s"]) {
    if (word.endsWith(end) && word.length - end.length >= (end === "s" ? 3 : 4)) bases.push(word.slice(0, -end.length));
  }
  const soft: Record<string, string> = { k: "g", g: "k", p: "b", b: "p", t: "d", d: "t" };
  const softened = bases.filter((b) => b.length >= 4 && soft[b.at(-1)!]).map((b) => b.slice(0, -1) + soft[b.at(-1)!]);
  return [...bases.slice(1), ...softened];
}

// Kelimenin bu üründeki en iyi karşılığı. Tam kelime önce, kelime başı sonra, ek almış biçim en sonra gelir.
function costOf(words: Map<string, number>, word: string, others: string[]): number {
  let best = words.get(word) ?? Infinity;
  for (const [w, place] of words) {
    if (place >= best) continue;
    if (w.startsWith(word)) best = Math.min(best, place + 5 + Math.min(w.length - word.length, 6));
    else for (const o of others) if (w.startsWith(o)) best = Math.min(best, place + 6 + Math.min(w.length - o.length, 6));
  }
  return best;
}

export function searchItems(items: Item[], text: string, sector: Sector | ""): Product[] {
  const digits = text.replace(/[.\s]/g, "");
  // 8, 10 veya 12 haneli tarife kodunda ilk 6 hane aranır.
  const query = /^\d+$/.test(digits) ? digits.slice(0, 6) : simple(text);
  const words = (query.match(/[a-z0-9]+/g) ?? []).map((w) => ({ w, others: variants(w) }));
  if (!words.length) return [];
  const byCode = /^\d+$/.test(query);
  return items
    .flatMap((p) => {
      if (sector && sectorOf(p.hs) !== sector) return [];
      // Türk cetvelinde olmayan kod, adla aramada önerilmez; kodu yazan yine de bulur.
      if (byCode ? !p.hs.startsWith(query) : p.notInTariff) return [];
      const fit = byCode ? 0 : words.reduce((sum, { w, others }) => sum + costOf(p.words, w, others), 0);
      // Ticaret kaydı yalnızca aynı uygunluktaki kodlar arasında sırayı etkiler.
      return fit === Infinity ? [] : [{ p, score: fit * 2 + (p.noRecentTrade && !byCode ? 1 : 0) }];
    })
    .sort((a, b) => a.score - b.score || a.p.hs.localeCompare(b.p.hs))
    .slice(0, 40)
    .map(({ p: { words: _, ...product } }) => product);
}

// Katalog iki adımda kurulur: önce İngilizce adlar, sonra "son yıl ticareti var mı" işaretleri.
// Eksik kalan adım en erken bir dakika sonra yeniden denenir; arama bu sırada eldeki listeyle çalışır.
export function createCatalog() {
  let list: CatalogRow[] | null = null;
  let items: Item[] | null = null;
  let complete = false;
  let retryAt = 0;
  let loading: Promise<void> | null = null; // adların gelmesi
  let busy = false; // iki adımdan biri sürüyor

  async function load(): Promise<void> {
    if (!list) {
      try {
        list = await englishNames();
        items = buildCatalog(list, null);
      } catch (error) {
        // Türkçe ad ve kodlar bizde kayıtlı olduğu için HMRC cevap vermese de arama çalışır.
        console.error("İngilizce ürün adları alınamadı:", error);
        items ??= buildCatalog([], null);
        retryAt = Date.now() + PAUSE;
        busy = false;
        return;
      }
    }
    void marks(list);
  }

  async function marks(names: CatalogRow[]): Promise<void> {
    const traded = await tradedCodes();
    if (traded) {
      items = buildCatalog(names, traded);
      complete = true;
    } else retryAt = Date.now() + PAUSE;
    busy = false;
  }

  return async (text: string, sector: Sector | ""): Promise<Product[]> => {
    if (!complete && !busy && Date.now() >= retryAt) {
      busy = true;
      loading = load();
    }
    if (!items) await loading;
    return searchItems(items ?? [], text, sector);
  };
}

export const searchCatalog = createCatalog();
