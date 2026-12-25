// Pilot firma listesi. data/buyers-pilot.json elle hazırlandı ve her kaydın kaynak sayfası açılıp kontrol edildi.
// Yeni kayıt eklerken: kaynak sayfası firmayı ve ürünü göstermeli; kişi adı, e-posta ve telefon yazılmaz.
import data from "../data/buyers-pilot.json";
import type { Lang } from "./i18n";

export type Region = "europe" | "northAmerica" | "middleEast";
export type Buyer = {
  name: string;
  country: string;
  city?: string;
  region: Region;
  hs: string[];
  role: Record<Lang, string>;
  note: Record<Lang, string>; // kaynak sayfasında ne yazdığı
  source: string;
};

export const BUYERS = data.buyers as Buyer[];
export const CHECKED = data.checked; // kaynakların kontrol edildiği gün

// Önce seçili ülkenin firmaları, sonra aynı ürünün diğer ülkeleri. Listede olmayan üründe ikisi de boştur.
export function buyersFor(hs: string, country: string): { here: Buyer[]; others: Buyer[] } {
  const list = BUYERS.filter((b) => b.hs.includes(hs));
  return { here: list.filter((b) => b.country === country), others: list.filter((b) => b.country !== country) };
}
