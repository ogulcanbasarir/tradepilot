// Kaynak rozetleri: ekrandaki her bilginin nereden geldiğini gösterir. Görünümleri app/globals.css içindeki .src sınıflarıdır.
// provider: resmî veri kaynağından olduğu gibi; website: firmanın kendi sitesinden;
// external: rapor veya firma dizini gibi üçüncü bir siteden; inference: hesaplanmış veya yorumlanmış sonuç.
export type SourceKind = "provider" | "website" | "external" | "inference";

// Firmanın kendi sitesi olmayan kaynaklar. Buradan gelen bilgi "firma sitesinden doğrulandı" sayılmaz.
const THIRD_PARTY = ["cbi.eu", "bestfoodimporters.com"];

export const hostOf = (url: string): string => new URL(url).hostname.replace(/^www\./, "");
export const linkKind = (url: string): SourceKind => (THIRD_PARTY.includes(hostOf(url)) ? "external" : "website");
