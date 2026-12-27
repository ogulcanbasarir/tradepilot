// Claude API istemcisi. Yalnızca sunucuda çalışır. Anahtar .env.local içindeki ANTHROPIC_API_KEY'den okunur,
// yalnızca istek başlığında gönderilir; hata mesajlarına ve kayıtlara yazılmaz.
import { AiError, type Answer, type Ask, type Provider } from "./provider";

const API = "https://api.anthropic.com/v1/messages";
const VERSION = "2026-10-21";
const MODEL = "claude-sonnet-5-6"; // ANTHROPIC_MODEL ile değiştirilebilir
const TIMEOUT = 120_000;
const MOST_TURNS = 4;

export const hasClaudeKey = (): boolean => !!process.env.ANTHROPIC_API_KEY?.trim();

type Block = { type: string; text?: string; name?: string; input?: { query?: unknown }; content?: unknown };

export async function askClaude({ system, user, schema, searches = 0, signal }: Ask): Promise<Answer> {
  const messages: { role: string; content: unknown }[] = [{ role: "user", content: user }];
  const found: string[] = [], queries: string[] = [];
  let searched = false, refused: string | null = null;
  for (let turn = 0; turn < MOST_TURNS; turn++) {
    let res: Response;
    try {
      res = await fetch(API, {
        method: "POST", cache: "no-store", signal: AbortSignal.any([AbortSignal.timeout(TIMEOUT), ...(signal ? [signal] : [])]),
        headers: { "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY?.trim() ?? "", "anthropic-version": VERSION },
        body: JSON.stringify({
          model: process.env.ANTHROPIC_MODEL?.trim() || MODEL, max_tokens: 12_000, system, messages,
          output_config: { effort: "low", format: { type: "json_schema", schema } },
          ...(searches && { tools: [{ type: "web_search_20260318", name: "web_search", max_uses: searches, allowed_callers: ["direct"] }] }),
        }),
      });
    } catch {
      throw new AiError("failed", "yapay zekâ servisine ulaşılamadı");
    }
    if (!res.ok) throw new AiError(res.status === 401 || res.status === 403 ? "keyRefused" : res.status === 429 || res.status === 529 ? "busy" : "failed", `HTTP ${res.status}`, res.status);
    const body = await res.json().catch(() => null) as { content?: Block[]; stop_reason?: string } | null;
    if (!Array.isArray(body?.content)) throw new AiError("failed", "cevap okunamadı");
    for (const b of body.content) {
      if (b.type === "server_tool_use" && typeof b.input?.query === "string") queries.push(b.input.query);
      if (b.type !== "web_search_tool_result") continue;
      // Arama hatası HTTP 200 içinde gelir: liste yerine tek bir hata nesnesi. Boş liste ise "sonuç yok" demektir.
      if (Array.isArray(b.content)) { searched = true; for (const r of b.content) if (typeof r?.url === "string") found.push(r.url); }
      else refused = String((b.content as { error_code?: unknown } | null)?.error_code ?? "bilinmeyen").slice(0, 40);
    }
    if (body.stop_reason === "pause_turn") { messages.push({ role: "assistant", content: body.content }); continue; }
    if (body.stop_reason !== "end_turn") throw new AiError("failed", `cevap yarım kaldı (${body.stop_reason})`);
    // Hiçbir arama çalışmadıysa "firma bulunamadı" denmez, arama yapılamadı denir.
    if (searches && !searched && refused) throw new AiError(refused === "too_many_requests" ? "busy" : "failed", `arama yapılamadı (${refused})`);
    const last = body.content.filter((b) => b.type === "text").at(-1)?.text ?? "";
    try { return { data: JSON.parse(last), found, queries }; } catch { throw new AiError("failed", "cevap JSON değil"); }
  }
  throw new AiError("failed", "arama bitmedi");
}
export const claude: Provider = { id: "claude", can: { siteAnalysis: true, analysis: true, drafting: true, webResearch: true }, ask: askClaude };
