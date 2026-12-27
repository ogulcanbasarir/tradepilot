import { isCountry } from "./calc";
import type { Lang } from "./i18n";

// Eurostat'a ithalat beyanı veren 27 AB ülkesi.
export const EU = [
  "AT", "BE", "BG", "CY", "CZ", "DE", "DK", "EE", "ES", "FI", "FR", "GR", "HR", "HU",
  "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PL", "PT", "RO", "SE", "SI", "SK",
];

// UN Comtrade'den okunan ülkeler ve BM kodları. 25 ve 27.12.2026'da canlı denendi (levrek, bal, zeytinyağı, tişört).
// Son yılı: AU, BR, CA, CH, CN, EG, ID, IN, JP, KR, KW, MX, NO, SA, ZA 2025; MA, QA, UA 2024; AE 2023. Rusya alınmadı: 2021'den beri veri bildirmiyor.
export const COMTRADE: Record<string, number> = {
  AE: 784, AU: 36, BR: 76, CA: 124, CH: 757, CN: 156, EG: 818, ID: 360, IN: 699, JP: 392, KR: 410, KW: 414, MA: 504, MX: 484, NO: 579, QA: 634, SA: 682, UA: 804, ZA: 710,
};

// Alıcı ülke olarak seçilebilenler.
export const MARKETS = [...EU, "GB", "US", ...Object.keys(COMTRADE)];

// Kendi ithalatını bildirmeyen, yalnızca ayna veriyle gösterilen ülke. MARKETS sayısına girmez, listede ayrı grupta durur.
export const MIRROR_MARKET = "RU";
// Ayna veri yalnızca satış içindir: Rusya seçilince satışa geçilir, Rusya'dayken alım seçilirse doğrudan bildirilen bir pazara dönülür.
export function settleMirror<S extends { country: string; mode: "sell" | "buy" }>(search: S, changed: Partial<S>, fallback: string): S {
  if (search.country !== MIRROR_MARKET || search.mode !== "buy") return search;
  return changed.mode === "buy" && changed.country === undefined ? { ...search, country: fallback } : { ...search, mode: "sell" };
}

// Kaynakların standarttan farklı kullandığı kodlar.
const SPECIAL: Record<string, { tr: string; en: string }> = {
  TR: { tr: "Türkiye", en: "Türkiye" },
  XS: { tr: "Sırbistan", en: "Serbia" },
  XM: { tr: "Karadağ", en: "Montenegro" },
  XK: { tr: "Kosova", en: "Kosovo" },
  GB: { tr: "Birleşik Krallık", en: "United Kingdom" },
  XC: { tr: "Ceuta", en: "Ceuta" },
  XL: { tr: "Melilla", en: "Melilla" },
  XB: { tr: "Kanarya Adaları", en: "Canary Islands" },
  AE: { tr: "BAE", en: "UAE" },
  C490: { tr: "Diğer Asya (kaynakta ayrılmamış)", en: "Other Asia (not separated in the source)" },
};

export function countryName(code: string, lang: Lang): string {
  if (SPECIAL[code]) return SPECIAL[code][lang];
  // Q ile başlayan kodlar ülke değildir: gizli tutulan veya belirtilmeyen ticaret.
  if (/^Q[A-Z]$/.test(code) && !isCountry(code)) return lang === "tr" ? `Belirtilmemiş (${code})` : `Not specified (${code})`;
  // UN Comtrade'in ülke olmayan bölge kodları
  if (/^C\d+$/.test(code)) return lang === "tr" ? `Belirtilmemiş (${code.slice(1)})` : `Not specified (${code.slice(1)})`;
  try {
    return new Intl.DisplayNames([lang], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}
