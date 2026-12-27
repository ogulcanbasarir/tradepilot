// İlk temas e-postası taslağı. Hiçbir yere gönderilmez, yalnızca ekranda gösterilir.
import { countryName } from "../countries";
import type { Lang } from "../i18n";
import type { BuyerFinding, MarketPick } from "./events";

export type DraftFacts = { hs: string; product: Record<Lang, string>; company: string | null; buyer: BuyerFinding; market: MarketPick | null };
const LANGUAGE: Record<string, string> = { DE: "de", AT: "de", FR: "fr", IT: "it", ES: "es", NL: "nl", PT: "pt", PL: "pl" };
export const languageOf = (country: string): string => LANGUAGE[country] ?? "en";
const GERMAN: Record<string, string> = { "030284": "Wolfsbarsch, frisch oder gekühlt", "030384": "Wolfsbarsch, gefroren", "040900": "Naturhonig" };
export const SOURCE_NAME = { eurostat: "Eurostat", hmrc: "HM Revenue & Customs (UK)", census: "US Census Bureau", comtrade: "UN Comtrade" };

const nameIn = (country: string, lang: string) => { try { return new Intl.DisplayNames([lang], { type: "region" }).of(country) ?? country; } catch { return country; } };
const num = (v: number, lang: string) => v.toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// Taslakta geçebilecek bütün rakamlar buradan gelir. Bilinmeyen değer cümleye hiç girmez, sıfır yazılmaz.
export function marketSentence({ market: m }: DraftFacts, lang: "en" | "de"): string {
  // Yuvarlanınca "0,0 milyon" veya "%0,0" görünecek değer cümleye alınmaz.
  if (!m || m.value < 50_000) return "";
  const value = num(m.value / 1e6, lang), share = m.shareTR === null || m.shareTR < 0.05 ? null : num(m.shareTR, lang), source = SOURCE_NAME[m.data];
  if (lang === "de") return `Laut ${source} importierte ${nameIn(m.code, "de")} ${m.year} diese Ware im Wert von ${value} Mio. ${m.currency}${share ? `; ${share} % davon kamen aus der Türkei` : ""}.`;
  const country = m.code === "GB" ? "the United Kingdom" : m.code === "US" ? "the United States" : countryName(m.code, "en");
  return `According to ${m.data === "census" ? "the " : ""}${source}, ${country} imported ${m.currency}${value} million of this product in ${m.year}${share ? `, of which ${share}% came from Türkiye` : ""}.`;
}

export function templateDraft(facts: DraftFacts): { lang: string; subject: string; body: string } {
  const { buyer, hs, product } = facts;
  const code = `${hs.slice(0, 4)}.${hs.slice(4)}`;
  const quote = buyer.quote && buyer.source.kind === "website" ? buyer.quote : null;
  if (languageOf(buyer.country) === "de") {
    const goods = GERMAN[hs] ?? product.en;
    const me = facts.company ?? "[Ihre Firma]";
    return {
      lang: "de", subject: `Lieferant aus der Türkei: ${goods} (HS ${code})`,
      body: [
        `Sehr geehrte Damen und Herren bei ${buyer.name},`,
        `${quote ? `auf Ihrer Website haben wir gelesen: „${quote}“ (${buyer.url}).\n\nWir` : "wir"} sind ${me}, ein Exporteur aus der Türkei, und liefern: ${goods} (HS ${code}).`,
        marketSentence(facts, "de"),
        "Falls Sie diese Ware aus dem Ausland beziehen: Dürfen wir Ihnen Preisliste und Spezifikation senden? Wer ist bei Ihnen für den Einkauf zuständig?",
        `Mit freundlichen Grüßen\n[Ihr Name]\n${me}\n[Telefon]`,
      ].filter(Boolean).join("\n\n"),
    };
  }
  const me = facts.company ?? "[Your company]";
  return {
    lang: "en", subject: `Supplier from Türkiye: ${product.en} (HS ${code})`,
    body: [
      `Dear ${buyer.name} team,`,
      quote && `On your website we read: “${quote}” (${buyer.url}).`,
      `We are ${me}, an exporter from Türkiye, and we supply: ${product.en} (HS ${code}).`,
      marketSentence(facts, "en"),
      "If you buy this product from abroad, may we send you our price list and specifications? Who is responsible for purchasing in your team?",
      `Kind regards,\n[Your name]\n${me}\n[Phone]`,
    ].filter(Boolean).join("\n\n"),
  };
}

const digits = (s: string) => (s.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/\D/g, ""));
// Satıcı hakkında bize söylenmeyen iddialar: kalite, tecrübe, tesis, belge, kapasite... Alıcının kendi sitesinden alınan cümle bunun dışındadır.
const CLAIMS = /qualit|kwaliteit|calidad|jako[śs]|premium|certif|zertifi|gecertific|sustainab|nachhaltig|durab|duurza|sostenib|facilit|factory|fabrik|usine|stabiliment|leading|führend|leader|líder|toonaangevend|experience|expertise|erfahr|expérience|esperienz|experiencia|ervaring|capacity|kapazit|capacité|competitive|wettbewerb|compétitif|competitiv|reliab|zuverlässig|fiab|affidabil|trusted|renowned|international|haccp|\biso\b|\bbrc\b|\bifs\b/i;
// Yapay zekânın yazdığı taslak, bu iddialardan birini veya verilmeyen bir rakam, adres veya e-posta içeriyorsa kullanılmaz.
export function draftIsClean(text: string, facts: DraftFacts, given: string): boolean {
  if (CLAIMS.test(facts.buyer.quote ? text.replaceAll(facts.buyer.quote, "") : text) || !text.includes("\n\n")) return false;
  const known = new Set(digits(`${given} ${facts.buyer.url} ${facts.hs}`));
  if (digits(text).some((d) => !known.has(d))) return false;
  if ((text.match(/https?:\/\/[^\s)>\]”"]+/g) ?? []).some((u) => u.replace(/[.,;]+$/, "") !== facts.buyer.url)) return false;
  return !/[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(text);
}
