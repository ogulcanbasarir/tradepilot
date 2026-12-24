// Bir ziyaretçinin bir dakikada gönderebileceği istek sayısını sınırlar. Yalnızca sunucuda çalışır.
// Sayaç bellektedir: sunucu yeniden başlayınca sıfırlanır ve birden çok sunucu kopyası sayacı paylaşmaz.
// Adres "x-forwarded-for" başlığından okunur. Yayına alırken bu başlığı güvenilir bir ara sunucu yazmalıdır.
import { NextResponse } from "next/server";

const MINUTE = 60_000;
const MOST_VISITORS = 10_000;

export function createLimit(perMinute: number) {
  const visitors = new Map<string, { count: number; until: number }>();

  // Sınır aşılmadıysa null, aşıldıysa kaç saniye bekleneceği döner.
  return (who: string, now: number): number | null => {
    if (visitors.size >= MOST_VISITORS) {
      for (const [key, v] of visitors) if (v.until <= now) visitors.delete(key);
      if (visitors.size >= MOST_VISITORS) visitors.clear(); // bellek dolmasın
    }
    const seen = visitors.get(who);
    if (!seen || seen.until <= now) {
      visitors.set(who, { count: 1, until: now + MINUTE });
      return null;
    }
    seen.count++;
    return seen.count > perMinute ? Math.ceil((seen.until - now) / 1000) : null;
  };
}

// Listenin sonundaki adresi bize en yakın ara sunucu yazar; öncekileri ziyaretçi uydurabilir.
export const visitorOf = (request: Request): string => request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "bilinmiyor";

export function tooMany(limit: ReturnType<typeof createLimit>, request: Request): NextResponse | null {
  const wait = limit(visitorOf(request), Date.now());
  return wait === null ? null : NextResponse.json({ error: "tooMany" }, { status: 429, headers: { "Retry-After": String(wait) } });
}
