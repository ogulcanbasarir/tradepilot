// ABD ekranı: Census kayıtlarını ekranın kullandığı biçime çevirir. Yalnızca sunucuda çalışır.
// Ana rakam genel ithalatın CIF değeridir, çünkü AB ve Birleşik Krallık ekranları da CIF gösterir.
// Gümrük değeri ve tüketim için ithalat ayrı satırlarda verilir; hiçbiri birbiriyle toplanmaz.
import { buildDetail, sumOf, yearOf } from "./detail";
import { PROVIDERS } from "./providers/registry";
import type { TradeRecord } from "./providers/types";
import type { Detail, Measure, Warning } from "./types";

const YEARS = 8;
const MEASURES: Pick<Measure, "flowDetail" | "valuation">[] = [
  { flowDetail: "general_imports", valuation: "CIF" }, { flowDetail: "general_imports", valuation: "CUSTOMS" },
  { flowDetail: "imports_for_consumption", valuation: "CIF" }, { flowDetail: "imports_for_consumption", valuation: "CUSTOMS" },
];
// Miktar yalnızca birimi kilogramsa kullanılır. Düzine, adet gibi birimler kiloya çevrilmez.
const kgOf = (r: TradeRecord | undefined) => (r?.quantity?.unit === "KG" ? r.quantity.amount : null);

export function buildUsDetail(records: TradeRecord[], fetched: string): Detail {
  const main = records.filter((r) => r.flowDetail === "general_imports" && r.valuation === "CIF");
  const { detail, coverage } = buildDetail(main, kgOf, { source: "census", currency: "$", fetched });
  const { year } = detail;
  if (year === null) return detail;

  const units = new Set(main.filter((r) => yearOf(r) === year && r.value! > 0).map((r) => r.quantity?.unit ?? null));
  const [unit] = units;
  const warnings: Warning[] = [...detail.warnings];
  if (units.size === 1 && unit && unit !== "KG") warnings.push({ type: "otherUnit", unit });
  else if (coverage) warnings.push(coverage);
  if (detail.price !== null) warnings.push({ type: "redactedQuantity" });

  const measures = MEASURES.map((m): Measure => {
    const list = records.filter((r) => yearOf(r) === year && r.flowDetail === m.flowDetail && r.valuation === m.valuation);
    return { ...m, value: sumOf(list), fromTR: list.find((r) => r.partner === "TR")?.value ?? null };
  });
  return { ...detail, warnings, measures };
}

// Aralık ayı yayımlanmamış yıl için Census kayıt döndürmez, bu yüzden eksik yıl tam yıl gibi görünmez.
export async function getUsDetail(hs: string): Promise<Detail> {
  const last = new Date().getFullYear() - 1;
  const { records, fetchedAt } = await PROVIDERS.us_census.fetch({
    hs6: hs, reporters: ["US"], partners: "all", flow: "import", freq: "A", from: `${last - YEARS + 1}-01-01`, to: `${last}-01-01`,
  });
  return buildUsDetail(records, fetchedAt);
}
