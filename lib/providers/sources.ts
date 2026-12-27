// Veri kaynaklarının tek kimlik kaydı. Ad, adres, veri seti ve atıf metni yalnızca burada yazılır; ekran, rapor ve sağlayıcılar buradan okur.
// Bu dosya yalnızca bilgi taşır, tarayıcıya da gidebilir. Veriyi çeken sağlayıcılar lib/providers/registry.ts içindedir.
// Türkiye'nin ihracat ve ithalatı da Eurostat'tan (DS-059341) alınır. Bu yüzden kaynağı "eurostat"tır; TÜİK diye bir kaynağımız yoktur.
export const SOURCES = {
  eurostat: {
    screen: "eurostat", short: "Eurostat", name: "Eurostat", credit: "Eurostat, DS-045409", datasets: ["DS-045409", "DS-059341"],
    url: "https://ec.europa.eu/eurostat/databrowser/view/ds-045409/default/table?lang=en",
  },
  hmrc: {
    screen: "hmrc", short: "HMRC", name: "HM Revenue & Customs (UK)", credit: "HM Revenue & Customs, uktradeinfo.com", datasets: ["OTS"],
    url: "https://www.uktradeinfo.com/trade-data/ots-custom-table/",
  },
  us_census: {
    screen: "census", short: "US Census", name: "US Census Bureau", credit: "US Census Bureau, International Trade API", datasets: ["intltrade"],
    url: "https://www.census.gov/foreign-trade/reference/definitions/",
  },
  un_comtrade: {
    screen: "comtrade", short: "UN Comtrade", name: "UN Comtrade", credit: "UN Comtrade", datasets: ["C/A/HS"],
    url: "https://comtrade.un.org/en/trade-statistics",
  },
} as const;

export type SourceId = keyof typeof SOURCES;
export type Dataset = (typeof SOURCES)[SourceId]["datasets"][number];
// API cevaplarındaki ad. "census" ve "comtrade" eskiden beri böyle yayımlandığı için değiştirilmez.
export type ScreenSource = (typeof SOURCES)[SourceId]["screen"];

export const sourceIds = Object.keys(SOURCES) as SourceId[];
// Kaynakların bir alanını, API cevabındaki ada göre dizer. Örnek: byScreen("url").census
export const byScreen = (field: "short" | "name" | "credit" | "url"): Record<ScreenSource, string> =>
  Object.fromEntries(sourceIds.map((id) => [SOURCES[id].screen, SOURCES[id][field]])) as Record<ScreenSource, string>;

// Türkiye'nin kendi bildirimi: kaynak yine Eurostat, veri seti farklı.
export const TURKIYE = { source: "eurostat", dataset: "DS-059341", url: "https://ec.europa.eu/eurostat/databrowser/view/ds-059341/default/table?lang=en" } as const;
