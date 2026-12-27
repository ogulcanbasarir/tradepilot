// Satış modundaki "Türkiye bu ürünü hangi ülkelere satıyor?" tablosu. Yalnızca sunucuda çalışır.
// Rakamlar Türkiye'nin bildirdiği FOB ihracattır. Hedef ülkenin CIF ithalatıyla toplanmaz, aynı sütuna konmaz.
import { growth, isProvisional, pricePerKg, shareOf, tonnesOf, trendOf } from "./calc";
import { complete, partial, unavailable } from "./completeness";
import { turkiyeProvider } from "./providers/eurostatTurkiye";
import type { ProviderResult } from "./providers/types";
import { SourceError, type ExportRow, type TurkiyeExports } from "./types";

const YEARS = 8;
const LONGEST_WAIT = 10_000; // yan bilgi olduğu için sayfayı bundan uzun bekletmez

export function buildExports({ records, sourceUpdatedAt, fetchedAt }: ProviderResult, today: Date): TurkiyeExports {
  const yearOf = (start: string) => Number(start.slice(0, 4));
  const known = records.filter((r) => r.value !== null);
  const year = known.length ? Math.max(...known.map((r) => yearOf(r.period.start))) : null;
  const base = { updated: sourceUpdatedAt, fetched: fetchedAt };
  if (year === null) return { ...base, year, total: null, provisional: false, rows: [], completeness: unavailable("noRecord") };

  const cells = new Map(records.map((r) => [`${r.partner}-${yearOf(r.period.start)}`, r]));
  const valueOf = (code: string, y: number) => cells.get(`${code}-${y}`)?.value ?? null;
  const years = [...new Set(records.map((r) => yearOf(r.period.start)))].filter((y) => y <= year);
  const span = Array.from({ length: year - Math.min(...years) + 1 }, (_, i) => Math.min(...years) + i);
  const total = known.filter((r) => yearOf(r.period.start) === year).reduce((sum, r) => sum + r.value!, 0);

  // O yıl satırı olan her ülke listelenir. Değeri veya miktarı gizli olan boş kalır, sıfır yazılmaz.
  const rows = records.filter((r) => yearOf(r.period.start) === year).map((r): ExportRow => ({
    code: r.partner, value: r.value, tonnes: r.value === null ? (r.netWeightKg === null ? null : r.netWeightKg / 1000) : tonnesOf(r.value, r.netWeightKg),
    price: pricePerKg(r.value, r.netWeightKg), share: shareOf(r.value, total), change: growth(r.value, valueOf(r.partner, year - 1)),
    annual: trendOf(span.map((y) => ({ year: y, value: valueOf(r.partner, y) })))?.annual ?? null,
  })).sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
  const hidden = rows.filter((r) => r.value === null).map((r) => r.code);
  return { ...base, completeness: hidden.length ? partial("partnerValueMissing", hidden) : complete, year, total, provisional: isProvisional(year, today), rows };
}

export async function getTurkiyeExports(hs: string, wait = LONGEST_WAIT): Promise<TurkiyeExports> {
  const today = new Date();
  const last = today.getFullYear() - 1; // bitmemiş yılın toplamı kullanılmaz
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      turkiyeProvider.fetch({ hs6: hs, reporters: ["TR"], partners: "all", flow: "export", freq: "A", from: `${last - YEARS + 1}-01-01`, to: `${last}-01-01` }),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new SourceError("source", "eurostat", "Türkiye ihracatı zamanında gelmedi")), wait); }),
    ]);
    return buildExports(result, today);
  } catch (error) {
    // Kod bu veri setinde yoksa kayıt yoktur; bu bir kaynak arızası değildir.
    if (error instanceof SourceError && error.kind === "noProduct") return buildExports({ records: [], sourceUpdatedAt: null, fetchedAt: today.toISOString(), missing: ["TR"] }, today);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
