// Kanıt kuralları. Hepsi sayfanın kendi metnine bakar; yapay zekânın yorumu etiketi değiştiremez.
import type { BusinessType } from "../buyers";
import { linkKind } from "../badges";
import type { Contact, Hook, HookKind, Label } from "./events";
import type { Page } from "./siteReader";

// Ürünün farklı dillerdeki adları. HS eşleştirmede ve anahtar yokken kanıt aramada kullanılır.
export const TERMS: Record<string, string[]> = {
  "030284": ["sea bass", "seabass", "branzino", "wolfsbarsch", "loup de mer", "zeebaars", "spigola", "lubina", "levrek", "levreğ"],
  "030285": ["sea bream", "seabream", "dorade", "dorada", "orata", "goudbrasem", "çipura"],
  "030211": ["trout", "forelle", "truite", "trota", "trucha", "alabalık", "alabalığ"],
  "030617": ["shrimp", "prawn", "garnele", "crevette", "gamber", "karides"],
  "040900": ["honey", "honig", "miel", "miele", "honing", "bal", "süzme bal", "çiçek balı", "çam balı"],
  "150920": ["olive oil", "olivenöl", "huile d'olive", "olio d'oliva", "olio extra vergine", "aceite de oliva", "olijfolie", "zeytinyağ"],
  "080420": ["dried fig", "figs", "feigen", "figues", "fichi", "incir"],
  "080222": ["hazelnut", "haselnuss", "haselnüsse", "noisette", "nocciol", "fındık", "fındığ"],
  "190219": ["pasta", "nudeln", "pâtes", "makarna"],
  "610910": ["t-shirt", "tişört"],
  "570242": ["carpet", "teppich", "tapis", "tappet", "halı"],
  "420221": ["handbag", "handtasche", "sac à main", "el çantası"],
  "940350": ["bedroom furniture", "schlafzimmermöbel", "yatak odası"],
  "680291": ["marble", "travertin", "marmor", "marbre", "mermer", "traverten"],
  "690721": ["ceramic tile", "fliesen", "carrelage", "seramik karo", "karo seramik"],
  "841810": ["refrigerator", "fridge", "kühlschrank", "buzdolab"],
  "390210": ["polypropylene", "polypropylen", "polipropilen"],
  "760421": ["aluminium profile", "aluminum profile", "aluminiumprofil", "alüminyum profil"],
  "340250": ["detergent", "waschmittel", "deterjan"],
  "870830": ["brake pad", "brake disc", "bremsbeläge", "bremsscheibe", "fren balata", "fren diski"],
};
TERMS["030384"] = TERMS["030284"];

const ROLES = [
  "importer", "we import", "directly import", "importing", "wholesale", "wholesaler", "distributor", "foodservice supplier",
  "importeur", "großhandel", "großhändler", "grosshandel", "importateur", "grossiste", "importatore", "ingrosso", "grossista",
  "importador", "mayorista", "groothandel", "ithalatçı", "toptan",
];

// Kelime başından aranır; kısa kelimeler tam eşleşmelidir ("bal" kelimesi "balık" içinde sayılmaz).
// Türkçe büyük harflerde ("ÇİPURA", "ALABALIK") i harfleri eşleşsin diye iki taraf da aynı harfe çevrilir; metnin uzunluğu değişmez.
const same = (s: string) => s.replace(/[İIı]/g, "i");
const wordOf = (term: string) => new RegExp(`(?<![\\p{L}\\p{N}])${same(term).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}${term.length < 5 ? "(?![\\p{L}\\p{N}])" : ""}`, "giu");
export const countOf = (text: string, terms: string[]): number => terms.reduce((n, t) => n + (same(text).match(wordOf(t))?.length ?? 0), 0);

// Alıntı sayfadan harfi harfine kesilir, düzeltilmez ve çevrilmez. Adres satırı kanıt sayılmaz.
const LONGEST = 220;
// Uzun paragraflar cümlelere bölünür; adres, telif ve çerez satırları kanıt sayılmaz.
const BOILERPLATE = /https?:\/\/|www\.|©|copyright|all rights reserved|alle rechte|cookie|privacy|datenschutz/i;
const sentencesOf = (text: string): string[] => text.split("\n").map((l) => l.trim().replace(/^["“„](.*)["”“]$/, "$1")).filter((l) => !BOILERPLATE.test(l))
  .flatMap((l) => (l.length <= LONGEST ? [l] : l.split(/(?<=[.!?])\s+(?=\p{Lu})/u)));
export function findQuote(text: string, terms: string[]): string | null {
  const has = (l: string) => terms.some((t) => wordOf(t).test(same(l)));
  const parts = sentencesOf(text).filter(has);
  // Tek kelimelik menü yazısı yerine cümle gibi bir satır tercih edilir.
  const line = parts.find((l) => l.length >= 40 && !l.endsWith(":")) ?? [...parts].sort((a, b) => b.length - a.length)[0];
  if (!line || line.length <= LONGEST) return line ?? null;
  const at = Math.min(...terms.map((t) => same(line).search(wordOf(t))).filter((i) => i >= 0));
  const start = at <= 70 ? 0 : line.indexOf(" ", at - 70) + 1;
  const end = start + LONGEST >= line.length ? line.length : line.lastIndexOf(" ", start + LONGEST);
  return line.slice(start, end).trim();
}
// E-postada atıf yapılacak ayrıntı. Sıra önem sırasıdır; bulunamazsa ürünün geçtiği cümle kullanılır.
const HOOKS: [HookKind, RegExp][] = [
  ["origin", /\b(origin|herkunft|ursprung|product of)\b[^.]{0,40}\b(turkey|türkiye|türkei)\b/iu],
  ["privateLabel", /\bprivate[- ]label|\b(eigenmarke|handelsmarke)/iu],
  ["import", /\b(direct(ly)? import|we import|importing directly|direktimport|wir importieren)/iu],
  ["bulk", /\bbulk\b|\bgroßgebinde\b|\bfassware\b/iu],
  ["farmed", /\b(farmed|farm[- ]raised|aus zucht|zuchtfisch)/iu],
  ["wild", /\b(wild[- ]caught|wildfang)/iu],
];
export function findHook(text: string, terms: string[]): Hook | null {
  const lines = sentencesOf(text).filter((l) => l.length >= 8 && l.length <= LONGEST && !l.endsWith(":") && !l.endsWith("?"));
  const full = (l: string, kind: HookKind) => kind === "origin" || l.split(/\s+/).length >= 4; // menü yazısı atıf için yetersizdir
  const near = (l: string) => (terms.some((t) => wordOf(t).test(same(l))) ? 2 : 0) + (l.length >= 30 ? 1 : 0); // ürünle aynı cümlede geçen ve cümle gibi olan önce gelir
  for (const [kind, find] of HOOKS) {
    const best = lines.filter((l) => find.test(l) && full(l, kind)).sort((a, b) => near(b) - near(a))[0];
    // Bu ayrıntılar ancak ürünün adının geçtiği cümledeyse bu ürüne aittir; menşe ve özel marka firmanın geneli için de yazılabilir.
    if (best && (near(best) >= 2 || !["farmed", "wild", "import", "bulk"].includes(kind))) return { kind, quote: best };
  }
  return null;
}
// Uzun cümleden, ürünün geçtiği anlamlı bölüm alınır; öyle bir bölüm yoksa virgülden veya kelime sonundan kısaltılır. Kelimeler değişmez.
export function plainQuote(quote: string, most: number, terms: string[] = []): string {
  const clean = (x: string) => x.trim().replace(/[.;,:\s–-]+$/, ""), count = (x: string) => x.trim().split(/\s+/).length;
  if (count(quote) <= most) return clean(quote);
  const part = quote.split(/\s[–—-]\s|-\s|[;,:(]|\.\s/).map(clean).find((x) => count(x) >= 3 && count(x) <= most && terms.some((t) => wordOf(t).test(same(x))));
  if (part) return part;
  const cut = quote.trim().split(/\s+/).slice(0, most).join(" "), comma = cut.lastIndexOf(",");
  return clean(comma > cut.length / 2 ? cut.slice(0, comma) : cut);
}
// Satıcının kendi sitesinde üretici olduğunu söyleyen cümle; yoksa taslakta yalnızca "ihracatçı" yazılır.
const MAKER = /üretiyoruz|üreticisi(yiz)?|üretimimiz|üretim tesis|yetiştiriciliği|yetiştiriyoruz|kendi üretim|\bwe (produce|manufacture|grow|farm)\b|\bour (own )?(production|factory|factories|farms|hatcher)|\b(producer|manufacturer) of\b/iu;
export const findMaker = (text: string): string | null => sentencesOf(text).find((l) => l.length <= LONGEST && l.length >= 12 && MAKER.test(l)) ?? null;
// "Müşterilerimiz ithalatçılar" cümlesi firmanın kendisini anlatmaz, bu yüzden sayılmaz.
const ABOUT_CUSTOMERS = /(?<!\p{L})(?:(?:customers?|clients?|buyers|kunden|klanten|müşteri\p{L}*)(?!\p{L})[^.\n]{0,40}|(?:for|to|für|voor)(?!\p{L})[^.\n]{0,15})$/iu;
export const findRole = (text: string): string | null => {
  for (const r of ROLES) for (const m of same(text).matchAll(wordOf(r)))
    if (!ABOUT_CUSTOMERS.test(text.slice(Math.max(0, m.index - 60), m.index))) return text.slice(m.index, m.index + m[0].length);
  return null;
};
// Firmanın türü, yalnızca firmanın kendi sayfasında kendisi için "biz" diyerek yazdığı cümleden okunur. Bulunamazsa "Unknown" kalır:
// ürünü satması, sayfada "importer" kelimesinin geçmesi veya genel bir pazar cümlesi yetmez.
const WE = "(?:we are|we're|wir sind|wij zijn|nous sommes|siamo|somos)";
const weAre = (nouns: string) => new RegExp(`(?<!\\p{L})${WE} ((?:(?!\\b(?:for|to|by|with|from|für|voor|pour|per|para|von)\\b)[^.;:!?]){0,80}?)(?<!\\p{L})(?:${nouns})(?!\\p{L})`, "iu");
const TYPES: [Exclude<BusinessType, "Unknown">, RegExp[]][] = [
  ["Importer", [weAre("importers?|importeure?|importateurs?|importatori|importadores"), /\b(we (?:also |directly )?import|directly importing|wir importieren|nous importons|importiamo|importamos)\b/iu, /ithal (ediyoruz|etmekteyiz)|ithalatçıyız/iu]],
  ["Producer", [weAre("producers?|growers?|(?:fish )?farmers?|beekeepers?|produzenten?|erzeuger"), /\bwe (produce|farm|grow|breed)\b|\bour own (production|farms?|hatcher(y|ies)|nurseries)\b|\bwir (produzieren|züchten)\b/iu]],
  ["Processor", [weAre("processors?|packers?|verarbeiter"), /\bwe (process|pack|fillet|smoke|bottle)\b|\bour own processing\b|\bwir verarbeiten\b/iu]],
  ["Wholesaler", [weAre("wholesalers?|(?:fish |seafood |food )?wholesale (?:company|business|supplier)|großhändler|großhandel|grossistes?|grossisti|mayoristas?|groothandel")]],
  ["Distributor", [weAre("distributors?|distributeurs?|distributori|distribuidores"), /\bwe distribute\b/iu]],
  ["Seafood trader", [weAre("(?:fish|seafood) (?:traders?|trading company|merchants?)|fishmongers?|fischhändler")]],
  ["Retailer", [weAre("retailers?|online shop|einzelhändler")]],
];
const NOT = /(?<!\p{L})(not|never|no longer|nicht|kein\p{L}*|niet|geen|değil\p{L}*)(?!\p{L})|n't\b/iu;
export function findBusinessType(text: string): { type: BusinessType; quote: string } | null {
  const lines = sentencesOf(text).filter((l) => l.length <= LONGEST && !l.endsWith("?") && !NOT.test(l));
  for (const [type, finds] of TYPES) {
    const quote = lines.find((l) => finds.some((f) => f.test(l)));
    if (quote) return { type, quote };
  }
  return null;
}
// Kendi üretimi Türkiye'de olan firma alıcıdan çok rakip veya ortak olabilir. Ürünün menşeinin Türkiye olması buna girmez;
// bu yüzden "bizim" veya "kendi" anlamında bir kelime aranır.
export const producesInTurkiye = (text: string): boolean =>
  /\b(our|own|unsere[nrms]?|eigene[nrms]?|onze|eigen)\b[^.\n]{0,60}\b(farms?|production|factory|factories|nurser\w+|produktion|fabrik|productie)\b[^.\n]{0,80}\b(turkey|türkiye|türkei|turkije)\b/iu.test(text);

export function labelOf(e: { opened: boolean; ownSite: boolean; quote: string | null; roleWord: string | null; producesInTurkiye: boolean }): Label {
  if (!e.opened || !e.ownSite || !e.quote) return "candidate";
  return e.roleWord && !e.producesInTurkiye ? "verified" : "likely";
}
// Aramadan gelen adres, ancak alan adında firmanın adı geçiyorsa firmanın kendi sitesi sayılır; dizin ve haber siteleri böyle elenir.
export function ownSite(url: string, name?: string): boolean {
  if (linkKind(url) !== "website") return false;
  if (name === undefined) return true;
  const host = letters(siteOf(url));
  return name.split(/[\s&.,/-]+/).map(letters).some((w) => w.length >= 4 && !COMMON.test(w) && host.includes(w)) || (letters(name).length >= 4 && host.includes(letters(name)));
}
const letters = (s: string) => s.replace(/ß/g, "ss").replace(/ı/g, "i").normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g, "");
const COMMON = /^(gmbh|company|group|gruppe|import|imports|importer|importers|export|trading|trade|food|foods|fish|seafood|honey|wholesale|international|global|limited|corp|distribution|products|europe|deutschland|france|italia|espana)$/;

// Yalnızca bölüm adresleri gösterilir. "ad.soyad@" gibi kişisel görünen adresler sayılır ama yazılmaz.
const MAILBOX = /^(info|sales|export|import|contact|contacts|kontakt|contacto|contatti|office|mail|email|hello|hallo|service|support|enquir(y|ies)|inquir(y|ies)|verkauf|vertrieb|einkauf|purchasing|procurement|buying|buyer|orders?|bestellung(en)?|commercial|commerciale|acquisti|ventas|compras|ventes|achats?|inkoop|verkoop|satis|satinalma|ihracat|ithalat|iletisim|bilgi|trade|wholesale|zentrale|customerservice|customercare)([._-]?[a-z]{0,3}\d{0,2})?$/;
export function contactOf(page: Page): Contact {
  const mine = page.emails.filter((m) => MAILBOX.test(m.split("@")[0]));
  const links = page.links.filter((l) => sameSite(l.url, page.url) && !NOT_CONTACT.test(`${l.url} ${l.text}`));
  // Önce adresi "iletişim" diye biten sayfa, sonra yalnızca "İletişim" yazan bağlantı.
  const form = (links.find((l) => CONTACT.test(new URL(l.url).pathname.replace(/\/$/, "").split("/").at(-1) ?? "")) ?? links.find((l) => l.text.length <= 20 && CONTACT.test(l.text)))?.url ?? (page.hasForm ? page.url : null);
  const seen = new Set<string>();
  const phones = page.phones.filter((p) => { const d = p.replace(/\D/g, ""), end = d.slice(-9); return d.length <= 15 && !seen.has(end) && seen.add(end); });
  return { emails: mine.slice(0, 3), phones: phones.slice(0, 2), form, page: page.url, hidden: page.emails.length - mine.length };
}
const NOT_CONTACT = /career|jobs?\b|karriere|kariyer|join-|team|sprechstunde|datenschutz|privacy/i;
const CONTACT = /contact|kontakt|contatt|iletisim|iletişim|get-in-touch/i;
const siteOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");
export const sameSite = (a: string, b: string): boolean => siteOf(a) === siteOf(b);

// Yapay zekânın önerdiği kod, resmî tanımda ürünün asıl adı geçiyorsa kabul edilir: "sea bream" için somon kodu elenir.
const VAGUE = /^(fresh|frozen|chilled|dried|smoked|live|raw|whole|natural|organic|premium|processed|turkish|mediterranean|product|food|fish|seafood|fillet|item|good|other|and|with|for|the)$/;
const stems = (s: string) => (s.toLowerCase().match(/[a-z]+/g) ?? []).map((w) => (w.length > 4 ? w.replace(/(?<=ss|x|ch|sh)es$|(?<!s)s$/, "") : w)).filter((w) => w.length >= 3 && !VAGUE.test(w));
export function codeFits(english: string, official: string): boolean {
  const words = stems(english), known = new Set(stems(official));
  return words.length > 0 && known.has(words.at(-1)!) && words.filter((w) => known.has(w)).length * 2 >= words.length;
}
