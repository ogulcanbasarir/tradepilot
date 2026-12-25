// Bütün veri kaynaklarının ortak dili. Alanlar db/migrations/0001_init.sql içindeki trade_records ile eşleşir.
// Kaynağın söylemediği veya emin olmadığımız bilgi "unknown" yazılır, tahmin edilmez.
// eurostat_ds059341: AB dışı ülkelerin kendi bildirdiği ticaret (Türkiye), eurostat_comext: AB ülkelerininki (DS-045409)
export type SourceKey = "eurostat_comext" | "eurostat_ds059341" | "uk_hmrc" | "tr_tuik" | "us_census" | "un_comtrade";
export type Flow = "import" | "export";
export type FlowDetail = "total" | "general_imports" | "imports_for_consumption" | "domestic_exports" | "re_exports";
export type Valuation = "FOB" | "CIF" | "FAS" | "CUSTOMS" | "OTHER" | "UNKNOWN";
export type PartnerBasis = "origin" | "consignment" | "dispatch" | "destination" | "unknown";
export type TradeSystem = "general" | "special" | "unknown";
export type Freq = "A" | "M"; // yıllık, aylık

export type TradeRecord = {
  source: SourceKey;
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
};

export interface TradeProvider {
  key: SourceKey;
  covers(q: TradeQuery): boolean; // ağa gitmeden cevap verir
  fetch(q: TradeQuery): Promise<ProviderResult>; // covers false ise hata verir
}
