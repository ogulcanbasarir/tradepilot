import { isCountry } from "./calc";
import type { Lang } from "./i18n";

// Eurostat'a ithalat beyanı veren 27 AB ülkesi.
export const EU = [
  "AT", "BE", "BG", "CY", "CZ", "DE", "DK", "EE", "ES", "FI", "FR", "GR", "HR", "HU",
  "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PL", "PT", "RO", "SE", "SI", "SK",
];

// Alıcı ülke olarak seçilebilenler: AB ve kendi kaynağı olan Birleşik Krallık ile ABD.
export const MARKETS = [...EU, "GB", "US"];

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
};

export function countryName(code: string, lang: Lang): string {
  if (SPECIAL[code]) return SPECIAL[code][lang];
  // Q ile başlayan kodlar ülke değildir: gizli tutulan veya belirtilmeyen ticaret.
  if (/^Q[A-Z]$/.test(code) && !isCountry(code)) return lang === "tr" ? `Belirtilmemiş (${code})` : `Not specified (${code})`;
  try {
    return new Intl.DisplayNames([lang], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}
