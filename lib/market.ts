// Kaynakları birleştirir. Seçilen ülkenin ithalatı iki modda da gerekir; yanına satışta diğer pazarlar,
// alımda AB'ye satan ülkeler ayrı bir sorguyla eklenir. Satışta Türkiye'nin kendi FOB ihracatı da ayrı bir tablo olarak gelir. ABD ve UN Comtrade ülkeleri (dolar) yalnızca kendi sayfasında görünür,
// AB ve Birleşik Krallık'ın karşılaştırma tablosuna satır olarak girmez.
import { shareOf } from "./calc";
import { getUsDetail } from "./census";
import { completenessOf } from "./completeness";
import { getComtradeDetail } from "./comtrade";
import { getEurostatDetail, getEurostatMarkets, getEurostatSources } from "./eurostat";
import { getUkDetail, ukMarketRow } from "./hmrc";
import { descriptionsAgree } from "./hs";
import { importProviderOf, type ImportProvider } from "./providers/registry";
import { tariffOf } from "./tariff";
import { getTurkiyeExports } from "./turkiye";
import { SourceError, type Detail, type Market, type Markets, type Mode, type SideSource, type Sources } from "./types";

type Side = { description: string; markets: Markets | null; sources: Sources | null };

export function combine(hs: string, country: string, mode: Mode, detail: Detail, side: Side | null, uk: Detail | null, missing: SideSource[]): Market {
  const warnings = [...detail.warnings];
  const year = side?.markets?.year ?? side?.sources?.year ?? null;
  if (detail.year !== null && year !== null && detail.year < year && !warnings.some((w) => w.type === "oldRecord")) warnings.push({ type: "staleYear", year: detail.year, latest: year });
  if (side?.markets?.withoutData.length) warnings.push({ type: "importersIncomplete", codes: side.markets.withoutData });
  if (side?.sources?.incomplete) warnings.push({ type: "totalPartial" });
  if (side && detail.source === "hmrc" && !descriptionsAgree(side.description, detail.description)) warnings.push({ type: "descriptionMismatch" });

  // Eurostat cevap vermezse Birleşik Krallık satırı tek başına da gösterilir.
  let markets = side?.markets ?? null;
  const ukYear = markets?.year ?? uk?.year ?? null;
  const ukRow = mode === "sell" && uk && ukYear !== null ? ukMarketRow(uk, ukYear) : null;
  if (ukRow) markets = { ...(markets ?? { total: null, rows: [], withoutData: [] }), year: ukYear, rows: [...(markets?.rows ?? []), ukRow] };

  // Seçilen ülkedeki pay, AB geneliyle yalnızca aynı yılda karşılaştırılır.
  const here = new Map(detail.suppliers.map((s) => [s.code, s.value]));
  const sources = side?.sources && {
    ...side.sources,
    rows: side.sources.rows.map((r) => ({ ...r, shareHere: detail.year === side.sources!.year ? shareOf(here.get(r.code) ?? null, detail.value) : null })),
  };
  return { ...detail, mode, hs, country, missing, warnings, markets, sources: sources ?? null, description: side?.description || detail.description, tariff: tariffOf(hs) };
}

// Her sağlayıcının kayıtlarından ekranı kuran işlev. Hangi ülkenin hangi sağlayıcıya gideceğini lib/providers/registry.ts belirler.
const DETAIL: Record<ImportProvider, (hs: string, country: string) => Promise<Detail>> = {
  eurostat: getEurostatDetail, hmrc: getUkDetail, us_census: getUsDetail, un_comtrade: getComtradeDetail,
};

async function getSide(hs: string, mode: Mode): Promise<Side> {
  if (mode === "buy") {
    const { description, ...sources } = await getEurostatSources(hs);
    return { description, markets: null, sources };
  }
  const { description, ...markets } = await getEurostatMarkets(hs);
  return { description, markets, sources: null };
}

export async function getMarket(hs: string, country: string, mode: Mode): Promise<Market> {
  const provider = importProviderOf(country);
  if (!provider) throw new Error(`${country} için veri sağlayıcısı yok`);
  const isUk = provider === "hmrc";
  // Yan kaynak cevap vermezse sayfa yine açılır, ekranda eksik olduğu yazılır.
  const [detail, side, uk, turkiye] = await Promise.allSettled([
    DETAIL[provider](hs, country),
    getSide(hs, mode),
    !isUk && mode === "sell" ? getUkDetail(hs) : Promise.resolve(null),
    mode === "sell" ? getTurkiyeExports(hs) : Promise.resolve(null),
  ]);
  if (detail.status === "rejected") throw detail.reason;

  const unknown = side.status === "rejected" && side.reason instanceof SourceError && side.reason.kind === "noProduct";
  if (unknown && detail.value.year === null) throw side.reason;

  const missing: SideSource[] = [];
  if (side.status === "rejected" && !unknown) {
    console.error("Yan kaynak hatası:", side.reason);
    missing.push("eurostat");
  }
  if (uk.status === "rejected") {
    console.error("Yan kaynak hatası:", uk.reason);
    missing.push("hmrc");
  }
  if (turkiye.status === "rejected") {
    console.error("Yan kaynak hatası:", turkiye.reason);
    missing.push("turkiye");
  }
  const ukDetail = isUk ? detail.value : uk.status === "fulfilled" ? uk.value : null;
  const market = combine(hs, country, mode, detail.value, side.status === "fulfilled" ? side.value : null, ukDetail, missing);
  const page: Market = mode === "sell" ? { ...market, exports: turkiye.status === "fulfilled" ? turkiye.value : null } : market;
  return { ...page, completeness: completenessOf(page) };
}
