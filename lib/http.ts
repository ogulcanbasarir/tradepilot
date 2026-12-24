// Dış kaynaklara giden bütün istekler buradan geçer. Hatalar türüne göre ayrılır.
import { SourceError, type SourceId } from "./types";

export type Reply = { body: unknown; fetched: string };

// HMRC dakikada 60 istek kabul eder. "Çok fazla istek" (429) derse bir süre ona yeni istek gönderilmez,
// yoksa her deneme engeli uzatır. Eurostat bu kurala bağlı değildir.
export const PAUSE = 60_000;
const LONGEST_PAUSE = 10 * 60_000;

// Sayfaların kodu ayrı ayrı yüklenebildiği için durum, sunucunun ortak alanında tutulur.
type State = { pausedUntil: number; answered: Map<string, number> };
const shared = globalThis as typeof globalThis & { tradepilotHttp?: State };
const state = (shared.tradepilotHttp ??= { pausedUntil: 0, answered: new Map() });

// Kaynak ne kadar beklenmesini istediğini yazdıysa ona uyulur (saniye veya tarih), yazmadıysa bir dakika beklenir.
export function pauseOf(retryAfter: string | null, now: number): number {
  const asked = retryAfter === null ? NaN : /^\d+$/.test(retryAfter.trim()) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - now;
  return Number.isNaN(asked) ? PAUSE : Math.min(Math.max(asked, PAUSE), LONGEST_PAUSE);
}

// Aynı anda en fazla `limit` iş yürütür. Biri hata verirse sıradakiler hiç başlatılmaz.
export async function inTurn<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  let next = 0, failed = false;
  await Promise.all(Array.from({ length: limit }, async () => {
    while (!failed && next < items.length) {
      const at = next++;
      try {
        results[at] = await work(items[at]);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  }));
  return results;
}

export async function getJson(source: SourceId | "census", url: string, revalidate: number): Promise<Reply> {
  const now = Date.now();
  // Bekleme sırasında yalnızca cevabı zaten saklanmış olan sorular geçer, onlar kaynağa gitmez.
  if (source === "hmrc" && now < state.pausedUntil && now >= (state.answered.get(url) ?? 0)) {
    throw new SourceError("busy", source, "istek sınırı doldu, bekleniyor");
  }
  let res: Response;
  try {
    // Aynı soru süresi dolana kadar tekrar sorulmaz, saklanan cevap kullanılır.
    res = await fetch(url, { next: { revalidate }, signal: AbortSignal.timeout(30_000) } as RequestInit);
  } catch (error) {
    throw new SourceError("source", source, `bağlantı kurulamadı (${error instanceof Error ? error.name : "bilinmeyen"})`);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    // Bizim sorgularımız her zaman küçüktür. Eurostat ancak ürün kodunu tanımayıp
    // filtreyi yok saydığında "çok büyük" der.
    if (source === "eurostat" && res.status === 413 && text.includes("EXTRACTION_TOO_BIG")) {
      throw new SourceError("noProduct", source, "ürün kodu tanınmadı");
    }
    if (source === "hmrc" && res.status === 429) {
      state.pausedUntil = Math.max(state.pausedUntil, Date.now() + pauseOf(res.headers.get("retry-after"), Date.now()));
    }
    throw new SourceError(res.status === 429 ? "busy" : "source", source, `HTTP ${res.status}`);
  }
  let body: unknown;
  try {
    body = res.status === 204 ? null : await res.json(); // 204: Census'ta "kayıt yok"
  } catch {
    throw new SourceError("format", source, "cevap JSON değil");
  }
  const date = new Date(res.headers.get("date") ?? "");
  const sent = Number.isNaN(date.getTime()) ? new Date(now) : date;
  if (source === "hmrc") {
    if (state.answered.size > 5000) for (const [key, until] of state.answered) if (until <= now) state.answered.delete(key);
    state.answered.set(url, sent.getTime() + revalidate * 1000);
  }
  return { body, fetched: sent.toISOString() };
}

export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
