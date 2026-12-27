// Veri kaynaklarının ortak biçimi. Yeni bir kaynak eklenince o da verisini bu biçime çevirir.
export type Currency = "€" | "£" | "$";
import type { ScreenSource, SourceId } from "./providers/sources";
export type { ScreenSource, SourceId };
// Census ve Comtrade ülkeyi menşeye göre yazar; Eurostat AB içinde, HMRC ise her zaman gönderen ülkeyi yazar.
export const byOrigin = (source: ScreenSource): boolean => source === "census" || source === "comtrade";
export type SideSource = ScreenSource | "turkiye"; // turkiye: Türkiye'nin kendi ihracatı (Eurostat DS-059341)
export type Mode = "sell" | "buy";

// Toplamın durumu. partial: bir parçası kaynakta yok, rakam olduğundan küçük olabilir. unavailable: hesaplanamadı veya kaynak cevap vermedi.
export type Completeness = {
  status: "complete" | "partial" | "unavailable";
  reason: "reportersMissing" | "flowMissing" | "partnerValueMissing" | "quantityMissing" | "noRecord" | "sourceFailed" | null;
  codes?: string[]; // eksik ülkeler, bölümler veya aylar
};

export type Supplier = {
  code: string;
  value: number; // ülkenin kendi para birimi: euro, sterlin veya dolar
  tonnes: number | null; // null: kaynakta miktar yok (sıfır değil)
  price: number | null; // kilo başına
  share: number | null; // yüzde, payda: seçilen ülkenin bu üründeki toplam ithalatı
  change: number | null; // önceki yıla göre yüzde
  values: (number | null)[]; // series ile aynı yıllar
  prices: (number | null)[]; // series ile aynı yıllar
};

export type YearPoint = {
  year: number;
  total: number | null;
  tonnes: number | null; // miktarı bilinmeyen pay yüksekse null
  price: number | null; // o yılın ortalama kilo fiyatı
  fromTR: number | null;
  tonnesPartial?: true; // bazı ülkelerin miktarı bilinmiyor, toplam miktar olduğundan küçük olabilir
};

// Satış modu: aynı ürünün bütün pazarları ve Türkiye'nin oradaki yeri
export type MarketRow = {
  code: string;
  currency: Currency;
  value: number;
  change: number | null;
  annual: number | null; // birkaç yıllık ortalama değişim, yüzde
  share: number | null; // AB ülkelerinin toplam ithalatı içindeki pay
  shareTR: number | null; // payda: o ülkenin toplam ithalatı
  priceTR: number | null;
};
export type Markets = { year: number | null; total: number | null; rows: MarketRow[]; withoutData: string[] };

// Alım modu: bu ürünü bütün AB'ye satan ülkeler
export type SourceRow = {
  code: string;
  value: number; // euro
  share: number | null; // payda: AB'nin toplam ithalatı (AB içi alımlar dahil)
  change: number | null;
  price: number | null;
  shareHere: number | null; // seçilen ülkenin ithalatındaki payı; kayıt yoksa null
};
export type Sources = { year: number | null; total: number | null; price: number | null; rows: SourceRow[]; incomplete?: string[] }; // incomplete: toplamda eksik kalan bölümler (AB içi, AB dışı)

// Satış modu: Türkiye'nin kendi bildirdiği ihracat (FOB, euro). İthalat rakamlarıyla toplanmaz.
export type ExportRow = {
  code: string; // varış ülkesi
  value: number | null; // null: kaynakta yok veya gizli
  tonnes: number | null;
  price: number | null; // FOB, kilo başına
  share: number | null; // payda: Türkiye'nin bu üründeki toplam ihracatı
  change: number | null;
  annual: number | null;
};
export type TurkiyeExports = { year: number | null; total: number | null; provisional: boolean; rows: ExportRow[]; updated: string | null; fetched: string; completeness?: Completeness };

// Aylık kart. values ve prices her zaman 12 aydır; kaydı olmayan ay null kalır, sıfır yazılmaz.
export type MonthlySource = "turkiye" | "census";
export type Monthly = {
  source: MonthlySource;
  currency: Currency;
  valuation: "FOB" | "CIF";
  years: { year: number; values: (number | null)[]; prices: (number | null)[]; provisional: boolean; incomplete?: number[] }[]; // incomplete: bazı ülkelerin değeri eksik olan aylar
  latest: { year: number; month: number } | null; // kaydı olan son ay
  completeness?: Completeness;
  partial: boolean; // son yılın kalan ayları henüz yayımlanmamış olabilir
  updated: string | null;
  fetched: string;
};

// Rusya'nın ayna verisi. Türkiye euro, diğer ülkeler dolar; ikisi hiçbir yerde birleşmez. null: kaynakta yok, sıfır değil.
export type MirrorPartner = {
  code: string; year: number | null; // ülkenin bu üründe ihracat bildirdiği son yıl
  state: "reported" | "noRow" | "noReport"; // noRow: ihracat bildirmiş ama Rusya satırı yok. noReport: bu üründe hiç bildirimi yok
  value: number | null; tonnes: number | null; price: number | null; change: number | null; valuation: "FOB" | "UNKNOWN" | null;
};
export type Mirror = {
  hs: string;
  turkiye: { status: "failed" } | { status: "ok"; year: number | null; value: number | null; tonnes: number | null; price: number | null; share: number | null; change: number | null; annual: number | null; provisional: boolean; updated: string | null; fetched: string; completeness?: Completeness };
  monthly: Monthly | null; // yalnızca Türkiye'den Rusya'ya
  partners: { status: "noKey" | "busy" | "failed" } | { status: "ok"; fetched: string; rows: MirrorPartner[] };
};

// Ekranda gösterilen veri uyarıları
export type Warning =
  | { type: "staleYear"; year: number; latest: number } // bu ülkenin verisi diğerlerinden eski
  | { type: "provisional"; year: number } // yılın verisi henüz kesinleşmedi
  | { type: "seriesStart"; year: number } // kodun kaydı bu yılda başlıyor
  | { type: "sumMismatch"; percent: number } // satırların toplamı, kaynağın toplamını tutmuyor
  | { type: "hiddenQuantity" } // kaynak bazı miktarları gizlemiş
  | { type: "priceCoverage"; percent: number } // miktarı bilinmeyen pay yüksek, ortalama fiyat verilmedi
  | { type: "otherUnit"; unit: string } // kaynak miktarı kilogramla vermiyor
  | { type: "redactedQuantity" } // kaynak bazı miktarları işaretlemeden silmiş olabilir
  | { type: "noQuantity" } // kaynak bazı miktarları vermiyor veya kendisi tahmin ediyor
  | { type: "oldRecord"; year: number } // ülke bu ürünü yıllardır bildirmemiş
  | { type: "unspecified"; percent: number } // ülkesi belirtilmeyen ticaretin payı
  | { type: "importersIncomplete"; codes: string[] } // o yıl kaydı olmayan ülkeler
  | { type: "totalPartial" } // AB toplamının bir bölümü kaynakta yok, paylar hesaplanmadı
  | { type: "descriptionMismatch" }; // iki kaynağın ürün tanımı uyuşmuyor

// Aynı ithalatın farklı ölçüleri (yalnızca ABD). Yan yana gösterilir, toplanmaz.
export type Measure = { flowDetail: "general_imports" | "imports_for_consumption"; valuation: "CIF" | "CUSTOMS"; value: number; fromTR: number | null };

// Tek bir ülkenin tek bir üründeki ithalatı
export type Detail = {
  source: ScreenSource;
  currency: Currency;
  description: string; // kaynaktaki resmî ürün tanımı (İngilizce)
  year: number | null; // verisi olan son tam yıl
  value: number | null;
  change: number | null;
  price: number | null;
  series: YearPoint[];
  suppliers: Supplier[];
  warnings: Warning[];
  updated: string | null; // kaynağın bildirdiği son güncelleme
  latestMonth: number | null; // yayımlanan son ay, örnek: 202610
  fetched: string; // bizim çektiğimiz an
  measures?: Measure[]; // kaynak birden çok ölçü veriyorsa
  valuation?: "CIF" | "FOB" | "UNKNOWN"; // yalnızca Comtrade: değerleme ülkeden ülkeye değişir
};

// Kodun Türk Gümrük Tarife Cetveli'ndeki karşılığı. name ve text null ise kod o cetvelde yok.
export type Tariff = { date: string; name: string | null; text: string | null };

export type Market = Detail & {
  mode: Mode;
  hs: string;
  country: string;
  markets: Markets | null; // yalnızca satış modunda istenir
  sources: Sources | null; // yalnızca alım modunda istenir
  completeness?: { quantity: Completeness; markets?: Completeness; sources?: Completeness; exports?: Completeness };
  tariff: Tariff;
  missing: SideSource[]; // şu an ulaşılamayan yan kaynaklar
  exports?: TurkiyeExports | null; // yalnızca satış modunda; null: kaynak cevap vermedi
};

// noProduct: kaynak bu ürün kodunu tanımıyor. busy: kaynağın istek sınırı doldu.
// noKey: sunucuda kaynağın anahtarı yok. format: cevap beklediğimiz biçimde değil. source: kaynağa ulaşılamıyor.
export type ErrorKind = "noProduct" | "busy" | "noKey" | "format" | "source";

export class SourceError extends Error {
  kind: ErrorKind;
  source: SourceId;
  constructor(kind: ErrorKind, source: SourceId, detail: string) {
    super(`${source}: ${detail}`);
    this.kind = kind;
    this.source = source;
  }
}
