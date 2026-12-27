// Bütün veri kaynaklarının ortak dili. Alanlar db/migrations/0001_init.sql içindeki trade_records ile eşleşir.
// Kaynağın söylemediği veya emin olmadığımız bilgi "unknown" yazılır, tahmin edilmez.
import type { Dataset, SourceId } from "./sources";

export type Flow = "import" | "export";
export type FlowDetail = "total" | "general_imports" | "imports_for_consumption" | "domestic_exports" | "re_exports";
export type Valuation = "FOB" | "CIF" | "FAS" | "CUSTOMS" | "OTHER" | "UNKNOWN";
export type PartnerBasis = "origin" | "consignment" | "dispatch" | "destination" | "unknown";
export type TradeSystem = "general" | "special" | "unknown";
export type Freq = "A" | "M"; // yıllık, aylık

export type TradeRecord = {
  source: SourceId; // kurum: lib/providers/sources.ts
  dataset: Dataset; // aynı kurumun veri setleri farklı kurallara bağlı olabilir
  reporter: string;
  partner: string; // ülke kodu; "WORLD" yalnızca açıkça istenirse gelir
  partnerBasis: PartnerBasis;
  product: { system: "HS" | "CN" | "GTIP" | "HTS" | "SCHEDULE_B"; version: number; code: string; hs6: string | null };
  flow: Flow;
  flowDetail: FlowDetail;
  tradeSystem: TradeSystem;
  period: { freq: Freq; start: string }; // dönemin ilk günü: "2025-01-01"
  valuation: Valuation;
  currency: "EUR" | "GBP" | "USD" | "TRY";
  value: number | null; // bilinmiyorsa null, hiçbir zaman 0 yazılmaz
  netWeightKg: number | null;
  grossWeightKg: number | null;
  quantity: { amount: number; unit: string } | null;
  missingReason: "suppressed" | "not_reported" | "not_available" | null; // değer veya net ağırlık neden yok
  status: "provisional" | "final" | "unknown";
};

export type TradeQuery = {
  hs6: string;
  reporters: string[];
  partners: string[] | "all"; // "all": bütün ülke satırları, toplam satırları olmadan
  flow: Flow;
  freq: Freq;
  from: string; // ilk ve son dönemin ilk günü, ikisi de dahil
  to: string;
};

export type ProviderResult = {
  records: TradeRecord[];
  sourceUpdatedAt: string | null;
  fetchedAt: string;
  missing: string[]; // istenip hiç kaydı gelmeyen raporlayan ülkeler
  // Kaynağın ayrıca söyledikleri. Söylemediyse alan yoktur.
  totals?: TradeRecord[]; // kaynağın kendi toplam satırları (WORLD, AB içi, AB dışı); ülke kayıtlarıyla toplanmaz
  years?: number[]; // cevapta yer alan bitmiş yıllar, kaydı boş olanlar dahil
  description?: string; // resmî ürün tanımı
  latestMonth?: number; // yayımlanan son ay, örnek: 202610
};

// Sağlayıcı, bir kaynağın tek bir sorgu türüdür. Eurostat ve UN Comtrade'in ikişer sağlayıcısı vardır ama kaynak kimlikleri tektir.
export type ProviderKey = SourceId | "eurostatTurkiye" | "un_comtrade_russia";
export interface TradeProvider {
  key: ProviderKey;
  source: SourceId;
  covers(q: TradeQuery): boolean; // ağa gitmeden cevap verir
  fetch(q: TradeQuery): Promise<ProviderResult>; // covers false ise hata verir
}
