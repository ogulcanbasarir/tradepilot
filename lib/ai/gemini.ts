// Gemini API istemcisi. Yalnızca sunucuda çalışır. Anahtar .env.local içindeki GEMINI_API_KEY'den okunur,
// yalnızca istek başlığında gönderilir; adrese, hata mesajlarına ve kayıtlara yazılmaz.
// Google araması bilerek yok: ücretsiz katmanda kapalı, ayrıca kullanım şartları arama sonucundaki bağlantıların
// programla toplanmasını ve o sayfaların taranmasını yasaklıyor. Ajan ise bulduğu her sayfayı açıp kanıt arar.
// Şartlar: https://ai.google.dev/gemini-api/terms (Grounding with Google Search)
import { AiError, type Answer, type Ask, type Provider } from "./provider";

const API = "https://generativelanguage.googleapis.com/v1beta/models";
const MODEL = "gemini-3.8-flash"; // GEMINI_MODEL ile değiştirilebilir
const SPARE = "gemini-3.5-flash-lite"; // ilk model yoğunsa veya kotası dolduysa bir kez bununla denenir
const TIMEOUT = 40_000; // her deneme için
const RETRY = 1_500;

export const hasGeminiKey = (): boolean => !!process.env.GEMINI_API_KEY?.trim();

type Reply = { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[] };

// Google geçersiz anahtara 401 yerine 400 döner; ayrıntıdaki sabit neden kodundan ayırt edilir.
async function errorOf(res: Response): Promise<AiError> {
  const text = await res.text().catch(() => "");
  const kind = res.status === 401 || res.status === 403 || text.includes("API_KEY_INVALID") ? "keyRefused" : res.status === 429 || res.status === 503 ? "busy" : "failed";
  return new AiError(kind, `HTTP ${res.status}`, res.status);
}

export async function askGemini({ system, user, schema, searches = 0, signal }: Ask): Promise<Answer> {
  if (searches) throw new AiError("failed", "Gemini ile web araması yapılmaz");
  const chosen = process.env.GEMINI_MODEL?.trim();
  // null: cevap gelmedi; yoğunluk gibi sayılır ve bir kez daha denenir.
  const send = async (model: string): Promise<Response | null> => {
    try {
      return await fetch(`${API}/${encodeURIComponent(model)}:generateContent`, {
        method: "POST", cache: "no-store", signal: AbortSignal.any([AbortSignal.timeout(TIMEOUT), ...(signal ? [signal] : [])]),
        headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY?.trim() ?? "" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          // Google'ın rehberi "application/json" yazar ama REST adresi onu 400 ile reddeder; API sözlüğündeki değer budur.
          generationConfig: { maxOutputTokens: 16_000, thinkingConfig: { thinkingLevel: "LOW" }, responseFormat: { text: { mimeType: "APPLICATION_JSON", schema } } },
        }),
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      return null;
    }
  };
  let res = await send(chosen || MODEL);
  if (!res || res.status === 429 || res.status === 503) {
    await new Promise((done) => setTimeout(done, RETRY));
    signal?.throwIfAborted();
    res = await send(chosen || SPARE);
  }
  if (!res) throw new AiError("failed", "yapay zekâ servisine ulaşılamadı");
  if (!res.ok) throw await errorOf(res);
  const first = (await res.json().catch(() => null) as Reply | null)?.candidates?.[0];
  if (first?.finishReason !== "STOP") throw new AiError("failed", `cevap yok veya yarım kaldı (${first?.finishReason ?? "boş"})`);
  const answer = (first.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? "").join("");
  try { return { data: JSON.parse(answer), found: [], queries: [] }; } catch { throw new AiError("failed", "cevap JSON değil"); }
}
export const gemini: Provider = { id: "gemini", can: { siteAnalysis: true, analysis: true, drafting: true, webResearch: false }, ask: askGemini };
