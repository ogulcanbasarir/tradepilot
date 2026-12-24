// Veri kaynaklarının ortak biçimi. Yeni bir kaynak eklenince o da verisini bu biçime çevirir.
export type Currency = "€" | "£";
export type SourceId = "eurostat" | "hmrc";

export type Supplier = {
  code: string;
  value: number; // ülkenin kendi para birimi: euro veya sterlin
  tonnes: number | null; // null: kaynakta miktar yok (sıfır değil)
  price: number | null; // kilo başına
  share: number | null; // yüzde
  change: number | null; // önceki yıla göre yüzde
};
export type Importer = { code: string; value: number; change: number | null; currency: Currency };

// Ekranda gösterilen veri uyarıları
export type Warning =
  | { type: "staleYear"; year: number; latest: number } // bu ülkenin verisi diğerlerinden eski
  | { type: "provisional"; year: number } // yılın verisi henüz kesinleşmedi
  | { type: "seriesStart"; year: number } // kodun kaydı bu yılda başlıyor
  | { type: "sumMismatch"; percent: number } // satırların toplamı, kaynağın toplamını tutmuyor
  | { type: "hiddenQuantity" } // kaynak bazı miktarları gizlemiş
  | { type: "priceCoverage"; percent: number } // miktarı bilinmeyen pay yüksek, ortalama fiyat verilmedi
  | { type: "unspecified"; percent: number } // ülkesi belirtilmeyen ticaretin payı
  | { type: "importersIncomplete"; codes: string[] } // o yıl kaydı olmayan ülkeler
  | { type: "descriptionMismatch" }; // iki kaynağın ürün tanımı uyuşmuyor

// Tek bir ülkenin tek bir üründeki ithalatı
export type Detail = {
  source: SourceId;
  currency: Currency;
  description: string; // kaynaktaki resmî ürün tanımı (İngilizce)
  year: number | null; // verisi olan son tam yıl
  value: number | null;
  change: number | null;
  price: number | null;
  series: { year: number; total: number | null; fromTR: number | null }[];
  suppliers: Supplier[];
  warnings: Warning[];
  updated: string | null; // kaynağın bildirdiği son güncelleme
  latestMonth: number | null; // yayımlanan son ay, örnek: 202610
  fetched: string; // bizim çektiğimiz an
};

// Kodun Türk Gümrük Tarife Cetveli'ndeki karşılığı. name ve text null ise kod o cetvelde yok.
export type Tariff = { date: string; name: string | null; text: string | null };

export type Market = Detail & {
  hs: string;
  country: string;
  importers: Importer[];
  importersYear: number | null;
  tariff: Tariff;
  missing: SourceId[]; // şu an ulaşılamayan yan kaynaklar
};

// noProduct: kaynak bu ürün kodunu tanımıyor. busy: kaynağın istek sınırı doldu.
// format: cevap beklediğimiz biçimde değil. source: kaynağa ulaşılamıyor.
export type ErrorKind = "noProduct" | "busy" | "format" | "source";

export class SourceError extends Error {
  kind: ErrorKind;
  source: SourceId;
  constructor(kind: ErrorKind, source: SourceId, detail: string) {
    super(`${source}: ${detail}`);
    this.kind = kind;
    this.source = source;
  }
}
