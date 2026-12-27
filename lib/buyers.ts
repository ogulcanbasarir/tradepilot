// Pilot firma listesi. data/buyers-pilot.json elle hazırlandı ve her kaydın kaynak sayfası açılıp kontrol edildi.
// Yeni kayıt eklerken: kaynak sayfası firmayı ve ürünü göstermeli; kişi adı, e-posta ve telefon yazılmaz.
// Bir ürünü satmak ithalatçı olmak demek değildir, ithalatçı olmak da Türkiye'den alıyor demek değildir.
// "Importer" yalnızca firmanın kendi sayfası doğrudan ithalat yaptığını yazıyorsa kullanılır. Rapor ve dizin bilgisi yetmez, o zaman "Unknown" yazılır.
import data from "../data/buyers-pilot.json";
import { linkKind } from "./badges";
import type { Lang } from "./i18n";

export const BUSINESS_TYPES = ["Importer", "Wholesaler", "Distributor", "Retailer", "Producer", "Processor", "Seafood trader", "Unknown"] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];
export type ResearchMethod = "pilot" | "live_web_research";
export type BuyerFacts = {
  businessType: BusinessType;
  productRelevance: Record<Lang, string> | null; // ürünle ilgili kaynakta yazan bilgi
  evidenceDescription: Record<Lang, string> | null; // firma türü için kaynakta yazan; canlı araştırmada sayfadan aynen alınan cümle
  lastVerifiedDate: string | null; // YYYY-AA-GG; bilinmiyorsa null
  researchMethod: ResearchMethod;
};

export type Region = "europe" | "northAmerica" | "middleEast";
export type Buyer = BuyerFacts & {
  name: string;
  country: string;
  city?: string;
  region: Region;
  hs: string[];
  source: string;
};

const realDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
// Kaydın kurallara uymayan yerleri. Boş liste: kayıt uygun.
export function problemsOfBuyer(b: Buyer): string[] {
  const both = (x: Record<Lang, string> | null) => !!x && x.tr.trim().length > 3 && x.en.trim().length > 3;
  return [
    !BUSINESS_TYPES.includes(b.businessType) && "businessType",
    !both(b.productRelevance) && "productRelevance",
    !both(b.evidenceDescription) && "evidenceDescription",
    !(b.lastVerifiedDate === null || (typeof b.lastVerifiedDate === "string" && realDate(b.lastVerifiedDate))) && "lastVerifiedDate",
    b.researchMethod !== "pilot" && "researchMethod",
    !/^https:\/\//.test(b.source) && "source",
    b.businessType === "Importer" && (linkKind(b.source) !== "website" || !/\bimports?\b/i.test(b.evidenceDescription?.en ?? "") || /\bnot\b[^.]*\bimport/i.test(b.evidenceDescription?.en ?? "")) && "importerWithoutEvidence",
  ].filter((p) => p !== false);
}

export const BUYERS = data.buyers as Buyer[]; // tests/buyers.test.ts her kaydı problemsOfBuyer ile denetler

// Önce seçili ülkenin firmaları, sonra aynı ürünün diğer ülkeleri. Listede olmayan üründe ikisi de boştur.
export function buyersFor(hs: string, country: string): { here: Buyer[]; others: Buyer[] } {
  const list = BUYERS.filter((b) => b.hs.includes(hs));
  return { here: list.filter((b) => b.country === country), others: list.filter((b) => b.country !== country) };
}
