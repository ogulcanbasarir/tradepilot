// İlk temas e-postası taslağı. Hiçbir yere gönderilmez, yalnızca ekranda ve raporda gösterilir.
// Konu, selamlama, kişisel açılış, satıcıyı tanıtan cümle ve imza burada yazılır; yapay zekâ yalnızca pazar notunu ve çağrıyı yazar, onlar da aşağıdaki kurallardan geçer.
import { countryName } from "../countries";
import type { Lang } from "../i18n";
import { plainQuote, TERMS } from "./evidence";
import type { BuyerFinding, HookKind, MarketPick } from "./events";

export type DraftFacts = {
  hs: string; product: Record<Lang, string>; company: string | null; buyer: BuyerFinding; market: MarketPick | null;
  producer?: boolean; // satıcının kendi sitesinde üretici olduğu yazıyor
  site?: string | null; // satıcının sitesi, imzada görünür
};
export type DraftLang = "en" | "de" | "tr";
export type Letter = { subject: string; hook: string; value: string; cta: string };
export const WORDS = { least: 90, most: 150 };
export const SOURCE_NAME = { eurostat: "Eurostat", hmrc: "HM Revenue & Customs (UK)", census: "US Census Bureau", comtrade: "UN Comtrade" };

// Ürünün üç dildeki ticari adı. name: cümle içinde; von: Almanca "von" sonrası çekim; noun: taslakta mutlaka geçmesi gereken kelime.
type Goods = { en: string; de: string; von: string; tr: string; noun: Record<DraftLang, string> };
const g = (en: string, enNoun: string, de: string, von: string, deNoun: string, tr: string, trNoun: string): Goods => ({ en, de, von, tr, noun: { en: enNoun, de: deNoun, tr: trNoun } });
const GOODS: Record<string, Goods> = {
  "030284": g("fresh sea bass", "sea bass", "frischer Wolfsbarsch", "frischem Wolfsbarsch", "Wolfsbarsch", "taze levrek", "levrek"),
  "030384": g("frozen sea bass", "sea bass", "gefrorener Wolfsbarsch", "gefrorenem Wolfsbarsch", "Wolfsbarsch", "dondurulmuş levrek", "levrek"),
  "030285": g("fresh sea bream", "sea bream", "frische Dorade", "frischer Dorade", "Dorade", "taze çipura", "çipura"),
  "030211": g("fresh trout", "trout", "frische Forelle", "frischer Forelle", "Forelle", "taze alabalık", "alabalık"),
  "030617": g("frozen shrimp", "shrimp", "gefrorene Garnelen", "gefrorenen Garnelen", "Garnelen", "dondurulmuş karides", "karides"),
  "040900": g("natural honey", "honey", "Naturhonig", "Naturhonig", "Naturhonig", "doğal bal", "bal"),
  "150920": g("extra virgin olive oil", "olive oil", "natives Olivenöl extra", "nativem Olivenöl extra", "Olivenöl", "sızma zeytinyağı", "zeytinyağı"),
  "080420": g("figs", "figs", "Feigen", "Feigen", "Feigen", "incir", "incir"),
  "080222": g("shelled hazelnuts", "hazelnuts", "geschälte Haselnüsse", "geschälten Haselnüssen", "Haselnüsse", "iç fındık", "fındık"),
  "190219": g("pasta", "pasta", "Teigwaren", "Teigwaren", "Teigwaren", "makarna", "makarna"),
  "610910": g("cotton T-shirts", "T-shirts", "Baumwoll-T-Shirts", "Baumwoll-T-Shirts", "T-Shirts", "pamuklu tişört", "tişört"),
  "570242": g("woven pile carpets", "carpets", "gewebte Florteppiche", "gewebten Florteppichen", "teppich", "dokuma halı", "halı"),
  "420221": g("leather handbags", "handbags", "Lederhandtaschen", "Lederhandtaschen", "handtaschen", "deri el çantası", "çanta"),
  "940350": g("wooden bedroom furniture", "furniture", "Schlafzimmermöbel aus Holz", "Schlafzimmermöbeln aus Holz", "Schlafzimmermöbel", "ahşap yatak odası mobilyası", "mobilya"),
  "680291": g("worked marble and travertine", "marble", "bearbeiteter Marmor und Travertin", "bearbeitetem Marmor und Travertin", "Marmor", "işlenmiş mermer ve traverten", "mermer"),
  "690721": g("ceramic tiles", "tiles", "Keramikfliesen", "Keramikfliesen", "fliesen", "seramik karo", "seramik"),
  "870830": g("brake parts", "brake", "Bremsenteile", "Bremsenteilen", "Bremsenteile", "fren parçaları", "fren"),
};
const nameOfGoods = (f: DraftFacts, lang: DraftLang): string => GOODS[f.hs]?.[lang] ?? (lang === "tr" ? f.product.tr : f.product.en).replace(/^\p{Lu}(?=\p{Ll})/u, (c) => c.toLocaleLowerCase(lang));

// Yerel dil yalnızca ürünün o dildeki adını biliyorsak kullanılır; yoksa taslak karışık dilde kalmasın diye İngilizce yazılır.
export const languageOf = (country: string, hs: string): DraftLang => (["DE", "AT"].includes(country) && GOODS[hs] ? "de" : country === "TR" ? "tr" : "en");

const COUNTRY_EN: Record<string, string> = { GB: "the United Kingdom", US: "the United States", NL: "the Netherlands", CZ: "Czechia" };
const nameIn = (country: string, lang: DraftLang) => (lang === "en" ? COUNTRY_EN[country] ?? countryName(country, "en") : lang === "tr" ? countryName(country, "tr") : new Intl.DisplayNames(["de"], { type: "region" }).of(country) ?? country);
const DE_COUNTRY: Record<string, string> = { NL: "importierten die Niederlande", US: "importierten die USA", GB: "importierte das Vereinigte Königreich", SK: "importierte die Slowakei" };

// Taslakta geçebilecek bütün ticaret rakamları buradan gelir. Bilinmeyen değer cümleye hiç girmez, sıfır yazılmaz.
// UN Comtrade verisi yeniden dağıtım izni olmadığı için hiçbir taslağa yazılmaz.
export function marketSentence({ market: m }: DraftFacts, lang: DraftLang): string {
  // Yuvarlanınca "0,0 milyon" veya "%0,0" görünecek değer cümleye alınmaz.
  if (!m || m.data === "comtrade" || m.value < 50_000) return "";
  const num = (v: number) => v.toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const value = num(m.value / 1e6), share = m.shareTR === null || m.shareTR < 0.05 ? null : num(m.shareTR), source = SOURCE_NAME[m.data];
  if (lang === "de") return `Laut ${source} ${DE_COUNTRY[m.code] ?? `importierte ${nameIn(m.code, "de")}`} ${m.year} diese Ware im Wert von ${value} Mio. ${m.currency}${share ? `; ${share} % davon kamen aus der Türkei` : ""}.`;
  if (lang === "tr") return `${source} verisine göre ${nameIn(m.code, "tr")} ${m.year} yılında bu üründen ${value} milyon ${m.currency} ithalat yaptı${share ? `; bunun %${share} kadarı Türkiye'den geldi` : ""}.`;
  return `According to ${m.data === "census" ? "the " : ""}${source}, ${nameIn(m.code, "en")} imported ${m.currency}${value} million of this product in ${m.year}${share ? `, of which ${share}% came from Türkiye` : ""}.`;
}

const SELLER = "[SELLER]"; // cümlelerde satıcının adının yeri
const YOU = { en: "[Your company]", de: "[Ihre Firma]", tr: "[Firma adınız]" };
export function assemble(letter: Letter, f: DraftFacts, lang: DraftLang): { lang: DraftLang; subject: string; body: string } {
  const me = f.company ?? YOU[lang], put = (s: string) => s.replaceAll(SELLER, me).replace(/\s+/g, " ").trim();
  const open = { en: `Dear ${f.buyer.name} team,`, de: `Guten Tag an das Team von ${f.buyer.name},`, tr: `Merhaba ${f.buyer.name} ekibi,` }[lang];
  const close = { en: "Kind regards,\n[Your name]", de: "Mit freundlichen Grüßen\n[Ihr Name]", tr: "Saygılarımla,\n[Adınız]" }[lang];
  const phone = { en: "[Phone]", de: "[Telefon]", tr: "[Telefon]" }[lang];
  return { lang, subject: put(letter.subject), body: [open, put(letter.hook), put(letter.value), put(letter.cta), [close, me, phone, f.site].filter(Boolean).join("\n")].join("\n\n") };
}

// Kancanın giriş cümlesi, sayfada bulunan ayrıntının türüne göre seçilir. Ayrıntı her zaman aynen alıntılanır.
const LEAD: Record<DraftLang, Record<HookKind | "quote", string>> = {
  en: {
    origin: "Your website names Türkiye as an origin", privateLabel: "Your website mentions private label", import: "Your website says that you import directly", bulk: "Your website refers to bulk supply",
    farmed: "Your website specifies farmed fish", wild: "Your website specifies wild-caught fish", quote: "One line on your website prompted this message",
  },
  de: {
    origin: "Auf Ihrer Website ist die Türkei als Herkunft genannt", privateLabel: "Auf Ihrer Website sprechen Sie Eigenmarken an", import: "Auf Ihrer Website steht, dass Sie selbst importieren", bulk: "Auf Ihrer Website geht es auch um Großgebinde",
    farmed: "Auf Ihrer Website nennen Sie ausdrücklich Zuchtfisch", wild: "Auf Ihrer Website nennen Sie ausdrücklich Wildfang", quote: "Eine Stelle auf Ihrer Website ist der Anlass für diese Nachricht",
  },
  tr: {
    origin: "Sitenizde menşe olarak Türkiye geçiyor", privateLabel: "Sitenizde özel markalı üretimden söz ediyorsunuz", import: "Sitenizde doğrudan ithalat yaptığınızı yazıyorsunuz", bulk: "Sitenizde dökme tedarikten söz ediyorsunuz",
    farmed: "Sitenizde çiftlik balığını özellikle belirtiyorsunuz", wild: "Sitenizde doğal av balığını özellikle belirtiyorsunuz", quote: "Bu mesajı yazmamın nedeni sitenizdeki bir cümle",
  },
};
// Yalnızca firmanın kendi sitesindeki cümle kişisel atıf olarak kullanılır.
export const hookOf = (b: BuyerFinding): { kind: HookKind | "quote"; quote: string } | null =>
  b.source.kind !== "website" ? null : b.hook ?? (b.quote ? { kind: "quote", quote: b.quote } : null);

const cap = (s: string, lang: DraftLang) => s.replace(/^\p{Ll}/u, (c) => c.toLocaleUpperCase(lang));
const subjectOf = (f: DraftFacts, lang: DraftLang): string => {
  const goods = nameOfGoods(f, lang);
  return { en: `${cap(goods, lang)} from Türkiye (HS ${f.hs}): supply discussion`, de: `${cap(goods, lang)} aus der Türkei (HS ${f.hs}): Gespräch zur Belieferung`, tr: `Türkiye'den ${goods} (HS ${f.hs}) tedarik görüşmesi` }[lang];
};
// Satıcı hakkında söylenen tek şey budur: adı, sitesinde yazıyorsa üretici olduğu, ihracatçı olduğu ve ürünü.
const sellerOf = (f: DraftFacts, lang: DraftLang): string => {
  const goods = nameOfGoods(f, lang);
  return {
    en: `I am writing for ${SELLER}, ${f.producer ? "a producer and exporter" : "an exporter"} in Türkiye. We supply ${goods} and would like to know whether it fits your purchasing plans.`,
    de: `Ich schreibe Ihnen im Namen von ${SELLER}, ${f.producer ? "einem Hersteller und Exporteur" : "einem Exporteur"} aus der Türkei. Wir liefern ${goods.replace(/^(frisch|gefroren|bearbeitet)er /, "$1en ")} und möchten gern erfahren, ob das zu Ihrer Einkaufsplanung passt.`,
    tr: `Size Türkiye'de ${f.producer ? "üretici ve ihracatçı" : "ihracatçı"} olan ${SELLER} adına yazıyorum. ${cap(goods, lang)} tedarik ediyoruz ve bu ürünün satın alma planınıza uyup uymadığını öğrenmek istiyorum.`,
  }[lang];
};

const snippetOf = (quote: string, hs: string) => plainQuote(quote, 16, TERMS[hs]); // taslakta görünen alıntı

const MARKS: Record<DraftLang, [string, string]> = { en: ["“", "”"], de: ["„", "“"], tr: ["“", "”"] };
const hookParagraph = (f: DraftFacts, lang: DraftLang): string => {
  const hook = hookOf(f.buyer), [open, close] = MARKS[lang];
  return `${hook ? `${LEAD[lang][hook.kind]}: ${open}${snippetOf(hook.quote, f.hs)}${close}. ` : ""}${sellerOf(f, lang)}`;
};
export const aiDraft = (part: { value: string; cta: string }, f: DraftFacts) => {
  const lang = languageOf(f.buyer.country, f.hs);
  return assemble({ subject: subjectOf(f, lang), hook: hookParagraph(f, lang), ...part }, f, lang);
};

export function templateDraft(f: DraftFacts): { lang: DraftLang; subject: string; body: string } {
  const lang = languageOf(f.buyer.country, f.hs), von = GOODS[f.hs]?.von ?? nameOfGoods(f, lang), data = marketSentence(f, lang);
  const letter: Record<DraftLang, () => Letter> = {
    en: () => ({
      subject: subjectOf(f, lang),
      hook: hookParagraph(f, lang),
      value: data ? `A short note on the market: ${data} These are import values including freight and insurance, not a price offer from us.` : "To make a comparison with your present sources easy, we can set out the product specification, packing details and delivery terms for your destination on one page.",
      cta: "Would a 15-minute call in the next two weeks suit you? If you prefer to see details first, I can send our current technical specification and price list, with a sample as the next step. If a colleague handles this purchasing, could you point me in the right direction?",
    }),
    de: () => ({
      subject: subjectOf(f, lang),
      hook: hookParagraph(f, lang),
      value: data ? `Kurz zum Markt: ${data} Das sind Einfuhrwerte einschließlich Fracht und Versicherung, kein Preisangebot von uns.` : `Damit Sie leicht mit Ihren heutigen Bezugsquellen vergleichen können, stellen wir Ihnen Spezifikation, Verpackung und Lieferbedingungen von ${von} gern auf einer Seite zusammen.`,
      cta: "Passt Ihnen in den nächsten zwei Wochen ein Telefonat von 15 Minuten? Wenn Sie lieber zuerst die Unterlagen sehen, sende ich Ihnen unsere aktuelle technische Spezifikation und die Preisliste; ein Muster wäre der nächste Schritt. Falls jemand anderes den Einkauf dieser Ware betreut, freue ich mich über einen kurzen Hinweis.",
    }),
    tr: () => ({
      subject: subjectOf(f, lang),
      hook: hookParagraph(f, lang),
      value: data ? `Pazarla ilgili kısa bir not: ${data} Bu rakamlar navlun ve sigorta dahil ithalat değeridir, bizim fiyat teklifimiz değildir.` : "Mevcut kaynaklarınızla kolayca karşılaştırabilmeniz için ürün şartnamesini, paketleme bilgisini ve teslim koşullarını tek sayfada toplayıp iletebiliriz. Böylece görüşmeden önce elinizde net bir çerçeve olur.",
      cta: "Önümüzdeki iki hafta içinde 15 dakikalık kısa bir telefon görüşmesi size uyar mı? Önce ayrıntıları görmek isterseniz güncel teknik şartnamemizi ve fiyat listemizi gönderebilirim, ardından numune konusunu birlikte konuşabiliriz. Bu ürünün satın almasıyla başka bir arkadaşınız ilgileniyorsa mesajımı kendisine iletmenizi rica ederim.",
    }),
  };
  return assemble(letter[lang](), f, lang);
}

// ---------- Kurallar: hem hazır şablon hem yapay zekâ taslağı bunlardan geçer ----------
// Satıcı hakkında bize söylenmeyen iddialar: kalite, tecrübe, tesis, belge, kapasite... Alıcının kendi sitesinden alınan cümle bunun dışındadır.
const CLAIMS = /qualit|kwaliteit|calidad|premium|high-end|certif|zertifi|sustainab|nachhaltig|facilit|factory|fabrik|leading|führend|leader|market.?leader|world.?class|experience|expertise|erfahrung|erfahrene|capacity|kapazit|competitive|wettbewerb|reliab|zuverlässig|trusted|renowned|international|unique|einzigartig|haccp|\biso\b|\bbrc\b|\bifs\b|kalite|lider|öncü|tecrübe|deneyim|kapasite|sertifika|güvenilir|sürdürülebilir|rekabetçi|benzersiz|tesisimiz|tesislerimiz/i;
// "Pazarınızı yakından izliyoruz", "yıllardır çalışıyoruz" gibi, hakkında bilgimiz olmayan alışkanlık ve durum cümleleri.
const HABITS = /\b(we|i|our (team|company))\s+(\w+ly\s+)?(follow|monitor|track|watch|observe|work|speciali[sz]e|serve|have|are|offer|know|understand|focus|ship|deliver to)\b|\bwir\s+(\p{L}+\s+)?(verfolgen|beobachten|arbeiten|haben|sind|verfügen|kennen|beliefern|bieten)\b|(takip ediyoruz|izliyoruz|çalışıyoruz|sahibiz|biliyoruz|hizmet veriyoruz)/iu;
const FOREIGN: Record<DraftLang, RegExp> = { de: /\b(exporter|producer|supplier|supply|türkiye|turkey)\b/iu, tr: /\b(exporter|producer|supplier|turkey)\b/iu, en: /\b(exporteur|hersteller|türkei|ihracatçı)\b/iu };
const GENERIC = /dear sir|sir or madam|to whom it may|sehr geehrte damen und herren|sayın yetkili|iş birliği teklifi|işbirliği teklifi|cooperation|collaboration|partnership|kooperation|zusammenarbeit|i hope this (e-?mail|message) finds/i;
const CTA = /15|call|anruf|telefon|gespräch|görüşme|price list|preisliste|fiyat liste|specification|spezifikation|şartname|sample|muster|numune/i;
const COMMON: Record<DraftLang, RegExp> = {
  en: /\b(the|and|of|for|with|we|you|your|this|that|would|are|from)\b/giu,
  de: /(?<!\p{L})(und|der|die|das|wir|für|mit|ist|sie|ihnen|ihrer|zu|aus|von|den)(?!\p{L})/giu,
  tr: /(?<!\p{L})(ve|bir|için|ile|bu|size|olan|adına|göre|sitenizde|bizim|ardından)(?!\p{L})/giu,
};
const digits = (s: string) => (s.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/\D/g, ""));
export const wordsIn = (s: string): number => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
export const mainOf = (body: string): string[] => body.split("\n\n").slice(1, -1); // selamlama ve imza dışındaki paragraflar

// Boş liste: taslak kurallara uyuyor. given: bu taslak için verilen bilgiler; başka rakam geçemez.
export function problemsOf(draft: { lang: DraftLang; subject: string; body: string }, f: DraftFacts, given = `${marketSentence(f, draft.lang)}`): string[] {
  const { lang } = draft, hook = hookOf(f.buyer), quotes = [f.buyer.quote, f.buyer.hook?.quote].filter((q): q is string => !!q);
  const main = mainOf(draft.body), all = `${draft.subject}\n${main.join("\n")}`, problems: string[] = [];
  // Alıcının sitesinden birebir alınan bölümler ve özel adlar dil ve iddia denetimine girmez.
  let own = all.replace(/[“„"«]([^”“"»\n]+)[”“"»]/g, (whole, inside: string) => (quotes.some((q) => q.includes(inside.replace(/[.,;:…\s]+$/, ""))) ? " " : whole));
  for (const n of [f.buyer.name, f.company, f.site, f.buyer.url]) if (n) own = own.replaceAll(n, " ");
  const count = wordsIn(main.join(" "));
  if (count < WORDS.least || count > WORDS.most) problems.push(`uzunluk ${count}`);
  if (main.length !== 3) problems.push("paragraf");
  if (draft.subject.length < 15 || draft.subject.length > 90 || !draft.subject.includes(f.hs) || GENERIC.test(all)) problems.push("genel konu");
  if (CLAIMS.test(own) || HABITS.test(own)) problems.push("iddia");
  if (!CTA.test(main.at(-1) ?? "")) problems.push("çağrı");
  const known = new Set([...digits(`${given} ${quotes.join(" ")} ${f.company ?? ""}`), f.hs, "15"]);
  if (digits(all).some((d) => !known.has(d))) problems.push("rakam");
  if ((all.match(/https?:\/\/[^\s)>\]”"]+/g) ?? []).some((u) => u.replace(/[.,;]+$/, "") !== f.buyer.url) || /[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(all)) problems.push("adres");
  if (hook && !(main[0] ?? "").includes(snippetOf(hook.quote, f.hs))) problems.push("kanca");
  const goods = GOODS[f.hs], low = own.toLocaleLowerCase(lang);
  if (goods && !all.toLocaleLowerCase(lang).includes(goods.noun[lang].toLocaleLowerCase(lang))) problems.push("ürün adı");
  if (goods && (["en", "de", "tr"] as const).some((l) => l !== lang && !goods.noun[lang].toLowerCase().includes(goods.noun[l].toLowerCase()) && new RegExp(`(?<!\\p{L})${goods.noun[l].toLowerCase()}`, "iu").test(low))) problems.push("karma dil");
  const score = (l: DraftLang) => own.match(COMMON[l])?.length ?? 0;
  if ((["en", "de", "tr"] as const).some((l) => l !== lang && score(l) >= score(lang)) || FOREIGN[lang].test(own)) problems.push("dil");
  return problems;
}
// ---------- Yapay zekâya verilen yönerge ----------
export const factsFor = (f: DraftFacts): string => {
  const lang = languageOf(f.buyer.country, f.hs);
  return JSON.stringify({ id: f.buyer.id, language: { en: "English", de: "German", tr: "Turkish" }[lang], buyer: f.buyer.name, product: nameOfGoods(f, lang), marketFact: marketSentence(f, lang) || null });
};
export const DRAFT_SYSTEM = `You are an experienced export manager writing parts of a first-contact e-mail to a buyer. Tone: calm, direct, specific, one professional to another; natural, varied sentences; no filler, no flattery, no exclamation marks. Use only the given facts.
For each item return "value" and "cta", entirely in the given language. The subject, the greeting, the personal opening, the sentences that introduce the seller and the product, and the signature are added by software; do not write them. Vary the wording between items.
- value: 1 or 2 sentences, 22 to 40 words. If there is a market fact, copy its source, year and figures unchanged and add that these are import values including freight and insurance, not a price offer. If there is none, say that the product specification, packing details and delivery terms can be put on one page for an easy comparison.
- cta: 2 or 3 sentences, 35 to 45 words. Propose a 15-minute call within the next two weeks; as an alternative offer the current technical specification and price list, with a sample as a later step; politely ask who handles purchasing.
Never state what the sender does, follows, knows, has or is. Nothing about quality, experience, facilities, certificates, capacity, reliability, sustainability, prices, markets served or references. Do not claim that the buyer is currently buying. Never mix languages. No URLs, e-mail addresses, phone numbers or personal names. No figures other than the given ones and "15".`;
