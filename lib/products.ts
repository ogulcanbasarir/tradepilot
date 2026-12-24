// Günlük dildeki adlarıyla öne çıkan ürünler. Diğer bütün kodlar lib/catalog.ts içinden aranır.
// Kod: HS kodunun 6 hanesi, noktasız. Kod ile adın uyumu tests/products.test.ts içinde resmî tanımlarla sınanır.

import { included } from "./hs";

export type Sector = "sea" | "food" | "tex" | "home" | "mach" | "chem" | "other";

export const SECTORS: Record<Sector, { tr: string; en: string }> = {
  sea: { tr: "Su ürünleri (test grubu)", en: "Seafood (test group)" },
  food: { tr: "Tarım ve gıda", en: "Agriculture and food" },
  tex: { tr: "Tekstil, deri ve ayakkabı", en: "Textiles, leather and footwear" },
  home: { tr: "Mobilya, ahşap ve yapı", en: "Furniture, wood and building" },
  mach: { tr: "Makine, elektrik ve taşıt", en: "Machinery, electrical and vehicles" },
  chem: { tr: "Kimya, maden ve metal", en: "Chemicals, minerals and metals" },
  other: { tr: "Diğer", en: "Other" },
};

// Her ürünün sektörü, HS kodunun ilk iki hanesinden (fasıl) bulunur.
export function sectorOf(hs: string): Sector {
  const chapter = Number(hs.slice(0, 2));
  if (chapter === 3 || hs.startsWith("1604") || hs.startsWith("1605")) return "sea";
  if (chapter <= 24) return "food";
  if ((chapter >= 41 && chapter <= 43) || (chapter >= 50 && chapter <= 67)) return "tex";
  if ((chapter >= 44 && chapter <= 46) || (chapter >= 68 && chapter <= 70) || chapter === 94) return "home";
  if (chapter >= 84 && chapter <= 90) return "mach";
  if (chapter <= 40 || (chapter >= 72 && chapter <= 83)) return "chem";
  return "other"; // kâğıt, mücevher, saat, oyuncak, sanat eserleri
}

export type Product = {
  hs: string;
  tr: string;
  en: string;
  notInTariff?: boolean; // yüklenen Türk Gümrük Tarife Cetveli'nde yok; başka bir HS sürümüne ait olabilir
  noRecentTrade?: boolean; // Birleşik Krallık'ın son tam yıl kaydında görülmedi; kodun geçersiz olduğunu GÖSTERMEZ
};

// expect: resmî tanımda geçmesi gereken kelimeler. Kod başka bir ürüne aitse kısa adımız kullanılmaz.
export const PRODUCTS: (Product & { expect: string[] })[] = [
  { hs: "030284", tr: "Levrek, taze veya soğutulmuş", en: "Sea bass, fresh or chilled", expect: ["fresh or chilled", "sea bass"] },
  { hs: "030285", tr: "Çipura ve diğer izmaritgiller, taze veya soğutulmuş", en: "Sea bream (Sparidae family), fresh or chilled", expect: ["fresh or chilled", "sea bream"] },
  { hs: "030384", tr: "Levrek, dondurulmuş", en: "Sea bass, frozen", expect: ["frozen", "sea bass"] },
  { hs: "030211", tr: "Alabalık, taze veya soğutulmuş", en: "Trout, fresh or chilled", expect: ["fresh or chilled", "trout"] },
  { hs: "030617", tr: "Karides, dondurulmuş (soğuk su karidesi hariç)", en: "Shrimp, frozen (excluding cold-water shrimp)", expect: ["frozen", "shrimps"] },
  { hs: "150920", tr: "Sızma zeytinyağı", en: "Extra virgin olive oil", expect: ["extra virgin olive oil"] },
  { hs: "080420", tr: "İncir, taze veya kuru", en: "Figs, fresh or dried", expect: ["fresh or dried", "figs"] },
  { hs: "080222", tr: "Fındık, kabuksuz", en: "Hazelnuts, shelled", expect: ["hazelnuts", "shelled"] },
  { hs: "190219", tr: "Makarna, yumurtasız, pişmemiş", en: "Pasta, uncooked, without egg", expect: ["uncooked pasta", "not containing eggs"] },
  { hs: "610910", tr: "Pamuklu tişört ve atlet, örme", en: "Cotton T-shirts and vests, knitted", expect: ["t-shirts", "cotton"] },
  { hs: "570242", tr: "Dokuma halı, sentetik, havlı", en: "Woven pile carpets, man-made fibre", expect: ["carpets", "man-made", "pile"] },
  { hs: "420221", tr: "El çantası, dış yüzü deri", en: "Handbags, leather outer surface", expect: ["handbags", "leather"] },
  { hs: "940350", tr: "Ahşap yatak odası mobilyası", en: "Wooden bedroom furniture", expect: ["wooden furniture", "bedrooms"] },
  { hs: "680291", tr: "İşlenmiş mermer, traverten ve su mermeri", en: "Worked marble, travertine and alabaster", expect: ["marble", "travertine"] },
  { hs: "690721", tr: "Seramik karo, su emmesi en fazla %0,5", en: "Ceramic tiles, water absorption up to 0.5%", expect: ["ceramic", "0,5 %"] },
  { hs: "870830", tr: "Fren ve fren parçaları", en: "Brakes and brake parts", expect: ["brakes"] },
  { hs: "841810", tr: "Buzdolabı-dondurucu, ayrı kapılı", en: "Fridge-freezers, separate doors", expect: ["refrigerator-freezers", "separate external doors"] },
  { hs: "390210", tr: "Polipropilen, ilk şekillerde", en: "Polypropylene, in primary forms", expect: ["polypropylene", "primary forms"] },
  { hs: "760421", tr: "Alüminyum alaşımlı içi boş profil", en: "Hollow profiles of aluminium alloys", expect: ["hollow profiles", "aluminium alloys"] },
  { hs: "340250", tr: "Yıkama ve temizleme müstahzarları, perakende", en: "Washing and cleaning preparations, retail", expect: ["washing preparations", "retail sale"] },
];

// Tarifenin kullanmadığı günlük kelimeler. Anahtar, kodun ilk 4 veya 6 hanesidir. Yalnızca aramada kullanılır, ekranda resmî ad yazar.
export const EVERYDAY: Record<string, string> = {
  "8471": "bilgisayar",
  "847130": "laptop dizüstü notebook",
  "851713": "cep telefonu",
  "851714": "cep telefonu",
  "8703": "araba car",
  "8506": "battery pil",
  "8507": "battery akü",
  "8528": "televizyon",
  "3004": "ilaç",
  "4011": "lastik",
  "0407": "yumurta",
  "7323": "tencere tava",
  "7615": "tencere tava",
  "620342": "kot pantolon", // pamuklu erkek pantolonu
  "620462": "kot pantolon", // pamuklu kadın pantolonu
};

// Aramada "Çipura" yerine "cipura" yazılınca da bulunsun diye harfleri sadeleştirir.
export const plain = (s: string) =>
  s.toLocaleLowerCase("tr").replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "");

// Uzun resmî tanımın başlık olarak okunabilen kısmı: "(excl. ...)" bölümü ve fazlası atılır.
export function shortName(description: string): string {
  const s = included(description);
  return s.length > 110 ? `${s.slice(0, 107).trimEnd()}...` : s;
}
