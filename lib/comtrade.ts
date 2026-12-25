// UN Comtrade ülkelerinin ekranı. Yalnızca sunucuda çalışır ve yalnızca kullanıcının seçtiği tek ülke için sorgu gönderir.
import { buildDetail, yearOf } from "./detail";
import { comtradeProvider } from "./providers/comtrade";
import type { TradeRecord } from "./providers/types";
import type { Detail, Warning } from "./types";

const YEARS = 8;
const kgOf = (r: TradeRecord | undefined) => r?.netWeightKg ?? null;

export function buildComtradeDetail(records: TradeRecord[], fetched: string, today: Date): Detail {
  const last = Math.max(...records.filter((r) => r.value! > 0).map(yearOf));
  const types = new Set(records.filter((r) => yearOf(r) === last).map((r) => r.valuation));
  const [valuation] = types;
  const known = types.size === 1 && (valuation === "CIF" || valuation === "FOB") ? valuation : "UNKNOWN";
  // CIF ve FOB yıllar aynı çizgiye konmaz: yalnızca son yılla aynı türde olanlar kalır.
  const main = known === "UNKNOWN" ? records.filter((r) => yearOf(r) === last) : records.filter((r) => r.valuation === known);
  const { detail } = buildDetail(main, kgOf, { source: "comtrade", currency: "$", fetched });
  if (detail.year === null) return detail;

  const warnings: Warning[] = [];
  // Ülkelerin çoğu bir yılın verisini izleyen yılın ağustosuna kadar bildirir.
  if (detail.year < today.getFullYear() - (today.getMonth() >= 8 ? 1 : 2)) warnings.push({ type: "oldRecord", year: detail.year });
  warnings.push(...detail.warnings);
  if (main.some((r) => r.value! > 0 && r.netWeightKg === null)) warnings.push({ type: "noQuantity" });
  return { ...detail, warnings, valuation: known };
}

export async function getComtradeDetail(hs: string, country: string): Promise<Detail> {
  const today = new Date(), last = today.getFullYear() - 1;
  const { records, fetchedAt } = await comtradeProvider.fetch({
    hs6: hs, reporters: [country], partners: "all", flow: "import", freq: "A", from: `${last - YEARS + 1}-01-01`, to: `${last}-01-01`,
  });
  return buildComtradeDetail(records, fetchedAt, today);
}
