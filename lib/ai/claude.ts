// Claude API istemcisi. Yalnızca sunucuda çalışır. Anahtar .env.local içindeki ANTHROPIC_API_KEY'den okunur,
// yalnızca istek başlığında gönderilir; hata mesajlarına ve kayıtlara yazılmaz.
const API = "https://api.anthropic.com/v1/messages";
const VERSION = "2026-10-21";
const MODEL = "claude-sonnet-5-6"; // ANTHROPIC_MODEL ile değiştirilebilir
const TIMEOUT = 120_000;
const MOST_TURNS = 4;

export type ClaudeErrorKind = "keyRefused" | "busy" | "failed";
export class ClaudeError extends Error {
  kind: ClaudeErrorKind;
  constructor(kind: ClaudeErrorKind, detail: string) { super(detail); this.kind = kind; }
}
export const hasKey = (): boolean => !!process.env.ANTHROPIC_API_KEY?.trim();

type Block = { type: string; text?: string; name?: string; input?: { query?: unknown }; content?: unknown };
type Ask = { system: string; user: string; schema: object; searches?: number; signal?: AbortSignal };
// found: aramanın gerçekten döndürdüğü adresler. Modelin yazdığı bir adres burada yoksa kullanılmaz.
export type Answer = { data: unknown; found: string[]; queries: string[] };

export async function askClaude({ system, user, schema, searches = 0, signal }: Ask): Promise<Answer> {
  const messages: { role: string; content: unknown }[] = [{ role: "user", content: user }];
  const found: string[] = [], queries: string[] = [];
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
      throw new ClaudeError("failed", "yapay zekâ servisine ulaşılamadı");
    }
    if (!res.ok) throw new ClaudeError(res.status === 401 || res.status === 403 ? "keyRefused" : res.status === 429 || res.status === 529 ? "busy" : "failed", `HTTP ${res.status}`);
    const body = await res.json().catch(() => null) as { content?: Block[]; stop_reason?: string } | null;
    if (!Array.isArray(body?.content)) throw new ClaudeError("failed", "cevap okunamadı");
    for (const b of body.content) {
      if (b.type === "server_tool_use" && typeof b.input?.query === "string") queries.push(b.input.query);
      if (b.type === "web_search_tool_result" && Array.isArray(b.content)) for (const r of b.content) if (typeof r?.url === "string") found.push(r.url);
    }
    if (body.stop_reason === "pause_turn") { messages.push({ role: "assistant", content: body.content }); continue; }
    if (body.stop_reason !== "end_turn") throw new ClaudeError("failed", `cevap yarım kaldı (${body.stop_reason})`);
    const last = body.content.filter((b) => b.type === "text").at(-1)?.text ?? "";
    try { return { data: JSON.parse(last), found, queries }; } catch { throw new ClaudeError("failed", "cevap JSON değil"); }
  }
  throw new ClaudeError("failed", "arama bitmedi");
}
