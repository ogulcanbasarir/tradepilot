// Dış kaynaklara giden bütün istekler buradan geçer. Hatalar türüne göre ayrılır.
import { SourceError, type SourceId } from "./types";

export type Reply = { body: unknown; fetched: string };

export async function getJson(source: SourceId, url: string, revalidate: number): Promise<Reply> {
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
    throw new SourceError(res.status === 429 ? "busy" : "source", source, `HTTP ${res.status}`);
  }
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new SourceError("format", source, "cevap JSON değil");
  }
  const sent = new Date(res.headers.get("date") ?? "");
  return { body, fetched: (Number.isNaN(sent.getTime()) ? new Date() : sent).toISOString() };
}

export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
