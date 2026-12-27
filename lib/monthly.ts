// "Aylık eğilim ve mevsimsellik" kartı. Yalnızca sunucuda çalışır ve ana sayfadan ayrı istenir, onu bekletmez.
// Türkiye'nin ihracatı FOB euro, ABD'nin ithalatı CIF dolardır. İkisi hiçbir zaman aynı seride birleşmez.
// Eurostat DS-045409 ve HMRC aylık verisi burada yoktur: Eurostat'ta ülke başına ek sorgu, HMRC'de istek sınırı ister.
import { averagePrice, isProvisional, tonnesOf } from "./calc";
import { complete, partial, unavailable } from "./completeness";
import { inTurn } from "./http";
import { censusProvider } from "./providers/census";
import { turkiyeProvider } from "./providers/eurostatTurkiye";
import type { TradeRecord } from "./providers/types";
import { SourceError, type Monthly, type MonthlySource } from "./types";

const YEARS = 3;
const PUBLISHED_AFTER = 4; // ay: yeni yılın ilk verisi yayımlanmadan pencere kaymaz, iki tam yıl ekranda kalır
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);
const ABOUT = { turkiye: { currency: "€", valuation: "FOB" }, census: { currency: "$", valuation: "CIF" } } as const;

export function yearsShown(today: Date): number[] {
  const last = new Date(today.getFullYear(), today.getMonth() - PUBLISHED_AFTER, 1).getFullYear();
  return Array.from({ length: YEARS }, (_, i) => last - YEARS + 1 + i);
}

// Miktar yalnızca kilogramsa kullanılır.
const kgOf = (r: TradeRecord) => r.netWeightKg ?? (r.quantity?.unit === "KG" ? r.quantity.amount : null);

function monthOf(rows: TradeRecord[]): { value: number | null; price: number | null; incomplete?: true } {
  const known = rows.filter((r) => r.value !== null);
  if (!known.length) return { value: null, price: null }; // kayıt yok: sıfır değil
  const value = known.reduce((sum, r) => sum + r.value!, 0);
  // Tek bir satırın değeri veya kilosu bile eksikse o ayın kilo fiyatı verilmez. Değeri eksik olan varsa ayın toplamı da kısmidir.
  if (known.length < rows.length) return { value, price: null, incomplete: true };
  if (known.some((r) => r.value! > 0 && kgOf(r) === null)) return { value, price: null };
  const kg = rows.reduce((sum, r) => sum + (kgOf(r) ?? 0), 0);
  return { value, price: averagePrice(value, kg, known.map((r) => ({ value: r.value!, tonnes: tonnesOf(r.value!, kgOf(r)) }))).price };
}

export function buildMonthly(source: MonthlySource, records: TradeRecord[], updated: string | null, fetched: string, today: Date): Monthly {
  // Census aynı ithalatı dört ölçüyle verir. Yıllık ekranla aynı ölçü seçilir: genel ithalat, CIF.
  const main = source === "census" ? records.filter((r) => r.flowDetail === "general_imports" && r.valuation === "CIF") : records;
  const groups = new Map<string, TradeRecord[]>();
  for (const r of main) {
    const key = r.period.start.slice(0, 7);
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const all = [...new Set([...groups.keys()].map((k) => Number(k.slice(0, 4))))].sort((a, b) => a - b).map((year) => {
    const months = MONTHS.map((m) => monthOf(groups.get(`${year}-${String(m).padStart(2, "0")}`) ?? []));
    return { year, values: months.map((m) => m.value), prices: months.map((m) => m.price), provisional: source === "turkiye" && isProvisional(year, today),
      ...(months.some((m) => m.incomplete) && { incomplete: MONTHS.filter((m) => months[m - 1].incomplete) }) };
  });
  const years = all.filter((y) => y.values.some((v) => v !== null));
  const last = years.at(-1);
  const month = last ? Math.max(...MONTHS.filter((m) => last.values[m - 1] !== null)) : 0;
  const short = years.flatMap((y) => (y.incomplete ?? []).map((m) => `${y.year}-${String(m).padStart(2, "0")}`));
  return {
    completeness: !last ? unavailable("noRecord") : short.length ? partial("partnerValueMissing", short) : complete,
    source, ...ABOUT[source], years, updated, fetched,
    latest: last ? { year: last.year, month } : null,
    // Aralık verisi izleyen yılın nisanına kadar gelmemiş olabilir. Sonrasında boş ay "yayımlanmadı" sayılmaz.
    partial: !!last && month < 12 && today < new Date(last.year + 1, 3, 1),
  };
}

export async function getMonthly(hs: string, source: MonthlySource, today = new Date()): Promise<Monthly> {
  const years = yearsShown(today);
  const ask = { hs6: hs, partners: "all", freq: "M" } as const;
  try {
    if (source === "turkiye") {
      const r = await turkiyeProvider.fetch({ ...ask, reporters: ["TR"], flow: "export", from: `${years[0]}-01-01`, to: `${years.at(-1)}-12-01` });
      return buildMonthly(source, r.records, r.sourceUpdatedAt, r.fetchedAt, today);
    }
    // Census büyük sorguda yavaşlıyor: her yıl ayrı istenir, aynı anda en çok ikisi. Biri gelmezse kart hiç gösterilmez.
    const parts = await inTurn(years, 2, (y) => censusProvider.fetch({ ...ask, reporters: ["US"], flow: "import", from: `${y}-01-01`, to: `${y}-12-01` }));
    return buildMonthly(source, parts.flatMap((p) => p.records), null, parts.map((p) => p.fetchedAt).sort()[0], today);
  } catch (error) {
    if (error instanceof SourceError && error.kind === "noProduct") return buildMonthly(source, [], null, today.toISOString(), today);
    throw error;
  }
}
