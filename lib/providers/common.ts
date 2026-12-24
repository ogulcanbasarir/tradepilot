// Yıllık ve HS6 düzeyindeki kaynakların ortak yardımcıları.
import { checkHs } from "../hs";
import type { TradeProvider, TradeQuery, TradeRecord } from "./types";

// HS'in yürürlüğe girdiği yıllar. Kod aynı kalsa bile kapsamı baskıdan baskıya değişebilir.
const HS_EDITIONS = [2028, 2022, 2017];
export const hsEdition = (year: number): number => {
  const edition = HS_EDITIONS.find((e) => e <= year);
  if (edition === undefined) throw new Error(`${year} için HS baskısı tanımlı değil`);
  return edition;
};

const yearOf = (start: string): number | null => (/^\d{4}-01-01$/.test(start) ? Number(start.slice(0, 4)) : null);
export const yearsOf = (q: TradeQuery) => ({ from: yearOf(q.from)!, to: yearOf(q.to)! });

export function yearlyImports(q: TradeQuery): boolean {
  const from = yearOf(q.from), to = yearOf(q.to);
  return q.flow === "import" && q.freq === "A" && checkHs(q.hs6) === "ok" && q.reporters.length > 0 && q.partners.length > 0
    && from !== null && to !== null && from <= to && from >= HS_EDITIONS.at(-1)!;
}

export function assertCovers(provider: TradeProvider, q: TradeQuery): void {
  if (!provider.covers(q)) throw new Error(`${provider.key} bu sorguyu karşılamıyor`);
}

// İki kaynağın kayıtlarında da aynı olan alanlar.
export const yearlyImport = (hs6: string, year: number) => ({
  product: { system: "HS", version: hsEdition(year), code: hs6, hs6 },
  flow: "import", flowDetail: "total", period: { freq: "A", start: `${year}-01-01` },
  valuation: "CIF", grossWeightKg: null, quantity: null,
} as const satisfies Partial<TradeRecord>);
