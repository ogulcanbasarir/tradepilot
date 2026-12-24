// ABD ekranı: Census kayıtlarını ekranın kullandığı biçime çevirir. Yalnızca sunucuda çalışır.
// Ana rakam genel ithalatın CIF değeridir, çünkü AB ve Birleşik Krallık ekranları da CIF gösterir.
// Gümrük değeri ve tüketim için ithalat ayrı satırlarda verilir; hiçbiri birbiriyle toplanmaz.
import { averagePrice, checkRows, checkSeries, growth, pricePerKg, shareOf, tonnesOf } from "./calc";
import { censusProvider } from "./providers/census";
import type { TradeRecord } from "./providers/types";
import type { Detail, Measure, Supplier, Warning } from "./types";

const YEARS = 8;
const MEASURES: Pick<Measure, "flowDetail" | "valuation">[] = [
  { flowDetail: "general_imports", valuation: "CIF" }, { flowDetail: "general_imports", valuation: "CUSTOMS" },
  { flowDetail: "imports_for_consumption", valuation: "CIF" }, { flowDetail: "imports_for_consumption", valuation: "CUSTOMS" },
];
// Eurostat ve HMRC Sırbistan için XS yazar. Ülkeler ekranda aynı kodla eşleşsin diye ona uyulur.
const codeOf = (partner: string) => (partner === "RS" ? "XS" : partner);
const yearOf = (r: TradeRecord) => Number(r.period.start.slice(0, 4));
const sumOf = (list: TradeRecord[]) => list.reduce((sum, r) => sum + r.value!, 0);
// Miktar yalnızca birimi kilogramsa kullanılır. Düzine, adet gibi birimler kiloya çevrilmez.
const kgOf = (r: TradeRecord | undefined) => (r?.quantity?.unit === "KG" ? r.quantity.amount : null);

export function buildUsDetail(records: TradeRecord[], fetched: string): Detail {
  const main = records.filter((r) => r.flowDetail === "general_imports" && r.valuation === "CIF");
  const years = [...new Set(main.map(yearOf))].sort((a, b) => a - b);
  const totals = new Map(years.map((y) => [y, sumOf(main.filter((r) => yearOf(r) === y))]));
  const year = years.filter((y) => totals.get(y)! > 0).at(-1) ?? null;
  const base = { source: "census", currency: "$", description: "", updated: null, latestMonth: null, fetched } as const;
  if (year === null) return { ...base, year, value: null, change: null, price: null, series: [], suppliers: [], warnings: [] };

  const value = totals.get(year)!;
  const shown = Array.from({ length: year - years[0] + 1 }, (_, i) => years[0] + i);
  const cells = new Map(main.map((r) => [`${codeOf(r.partner)}-${yearOf(r)}`, r]));
  const cell = (code: string, y: number) => cells.get(`${code}-${y}`);
  const valueOf = (code: string, y: number) => cell(code, y)?.value ?? null;

  const suppliers = [...new Set(main.map((r) => codeOf(r.partner)))].flatMap((code): Supplier[] => {
    const now = valueOf(code, year);
    if (!now) return []; // yalnızca tüketim için ithalatı olan ülke genel ithalat listesine girmez
    const kg = kgOf(cell(code, year));
    return [{
      code, value: now, tonnes: tonnesOf(now, kg), price: pricePerKg(now, kg), share: shareOf(now, value), change: growth(now, valueOf(code, year - 1)),
      values: shown.map((y) => valueOf(code, y)), prices: shown.map((y) => pricePerKg(valueOf(code, y), kgOf(cell(code, y)))),
    }];
  }).sort((a, b) => b.value - a.value);

  const averageOf = (y: number) => {
    const rows = main.filter((r) => yearOf(r) === y);
    const kg = rows.reduce((sum, r) => sum + (kgOf(r) ?? 0), 0);
    return { kg, ...averagePrice(totals.get(y) ?? null, kg, rows.map((r) => ({ value: r.value!, tonnes: tonnesOf(r.value!, kgOf(r)) }))) };
  };
  const series = shown.map((y) => {
    const { price, kg } = averageOf(y);
    return { year: y, total: totals.get(y) ?? null, tonnes: price === null ? null : kg / 1000, price, fromTR: valueOf("TR", y) };
  });

  const average = averageOf(year);
  const units = new Set(main.filter((r) => yearOf(r) === year && r.value! > 0).map((r) => r.quantity?.unit ?? null));
  const [unit] = units;
  const warnings: Warning[] = [...checkRows(value, suppliers), ...checkSeries(series)];
  if (units.size === 1 && unit && unit !== "KG") warnings.push({ type: "otherUnit", unit });
  else if (average.warning) warnings.push(average.warning);
  if (average.price !== null) warnings.push({ type: "redactedQuantity" });

  const measures = MEASURES.map((m): Measure => {
    const list = records.filter((r) => yearOf(r) === year && r.flowDetail === m.flowDetail && r.valuation === m.valuation);
    return { ...m, value: sumOf(list), fromTR: list.find((r) => r.partner === "TR")?.value ?? null };
  });
  return { ...base, year, value, change: growth(value, totals.get(year - 1) ?? null), price: average.price, series, suppliers, warnings, measures };
}

// Aralık ayı yayımlanmamış yıl için Census kayıt döndürmez, bu yüzden eksik yıl tam yıl gibi görünmez.
export async function getUsDetail(hs: string): Promise<Detail> {
  const last = new Date().getFullYear() - 1;
  const { records, fetchedAt } = await censusProvider.fetch({
    hs6: hs, reporters: ["US"], partners: "all", flow: "import", freq: "A", from: `${last - YEARS + 1}-01-01`, to: `${last}-01-01`,
  });
  return buildUsDetail(records, fetchedAt);
}
