// Araştırma ajanının yayını. POST ile iki tür istek alır ve olayları SSE biçiminde akıtır:
// { url, text, lang } siteyi okur ve ürün kodu önerir; { hs, company, site, producer, lang } onaylanan kodla kalan adımları yürütür.
import { NextResponse } from "next/server";
import { analyseSite, realDeps, research, type Emit } from "@/lib/ai/agent";
import { toSse } from "@/lib/ai/events";
import { checkHs } from "@/lib/hs";
import { createLimit, tooMany } from "@/lib/rateLimit";

export const maxDuration = 300;
const PING = 15_000; // uzun süren aramada bağlantı kapanmasın
const limit = createLimit(6); // her istek birçok sayfa açar ve anahtar varsa ücretlidir

export async function POST(request: Request) {
  // Başka bir sitedeki form bu adresi kullanamasın: JSON başlığı tarayıcıda önceden izin ister.
  if (!request.headers.get("content-type")?.startsWith("application/json")) return NextResponse.json({ error: "badRequest" }, { status: 415 });
  const refused = tooMany(limit, request);
  if (refused) return refused;
  const body = await request.text().then((t) => (t.length > 8_000 ? null : JSON.parse(t)), () => null).catch(() => null) as Record<string, unknown> | null;
  const field = (name: string, most: number) => (typeof body?.[name] === "string" && (body[name] as string).length <= most ? (body[name] as string).trim() : "");
  const lang = body?.lang === "en" ? "en" : "tr";
  const hs = field("hs", 6), url = field("url", 500), text = field("text", 2_000), company = field("company", 120), link = field("site", 500), site = /^https?:\/\/\S+$/.test(link) ? link : "";
  if (hs ? checkHs(hs) !== "ok" : !url && !text) return NextResponse.json({ error: "badRequest" }, { status: 400 });

  const stop = new AbortController();
  const signal = AbortSignal.any([request.signal, stop.signal]);
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder();
      const write = (s: string) => { if (!signal.aborted) controller.enqueue(encoder.encode(s)); };
      const emit: Emit = (e) => write(toSse(e));
      const ping = setInterval(() => write(": ping\n\n"), PING);
      try {
        await (hs ? research({ hs, company, site, producer: body?.producer === true, lang }, realDeps(), emit, signal) : analyseSite({ url, text, lang }, realDeps(), emit, signal));
      } catch (error) {
        if (!signal.aborted) {
          console.error("Araştırma hatası:", error);
          emit({ type: "error", code: "app" });
        }
      } finally {
        clearInterval(ping);
        try { controller.close(); } catch { /* ziyaretçi sayfayı kapattı */ }
      }
    },
    cancel() { stop.abort(); },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" } });
}
