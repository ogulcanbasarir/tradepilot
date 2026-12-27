// Yapay zekâ sağlayıcılarının ortak arayüzü. Yeni bir sağlayıcı aynı biçimde sorar ve aynı biçimde cevap verir.
export type AiErrorKind = "keyRefused" | "busy" | "failed";
export class AiError extends Error {
  kind: AiErrorKind;
  status: number | null; // servisin HTTP cevabı; ekranda nedeni anlamaya yarar
  constructor(kind: AiErrorKind, detail: string, status: number | null = null) { super(detail); this.kind = kind; this.status = status; }
}
export type Ask = { system: string; user: string; schema: object; searches?: number; signal?: AbortSignal };
// found: aramanın gerçekten döndürdüğü adresler. Modelin yazdığı bir adres burada yoksa kullanılmaz.
export type Answer = { data: unknown; found: string[]; queries: string[] };
export type ProviderId = "gemini" | "claude";
export const PROVIDER_NAME: Record<ProviderId, string> = { gemini: "Gemini", claude: "Claude" };
// canSearch: false ise alıcı araması yapılmaz, pilot liste kullanılır.
export type Provider = { id: ProviderId; canSearch: boolean; ask: (question: Ask) => Promise<Answer> };
