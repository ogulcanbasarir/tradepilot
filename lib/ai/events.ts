// Araştırma ajanının ekrana gönderdiği olaylar. Hem sunucu hem tarayıcı kullanır; burada ağ veya anahtar kullanılmaz.
import type { SourceKind } from "../badges";
import type { Lang } from "../i18n";
import type { BuyerFacts } from "../buyers";
import type { Currency, ScreenSource } from "../types";
import type { AiErrorKind, ProviderId } from "./provider";

export const STEPS = [1, 2, 3, 4, 5, 6] as const;
export type Step = (typeof STEPS)[number];

// Her bulgu kaynağını taşır. Web sayfasından gelen bilginin adresi, veri sağlayıcının adı zorunludur.
export type Source = { kind: SourceKind; label: string; url?: string };

// verified: firmanın kendi sitesinde ürün VE ithalatçı/toptancı ifadesi birebir geçiyor. likely: yalnızca ürün geçiyor.
// candidate: site açılamadı veya kanıt bulunamadı. Hiçbiri "alım yapıyor" anlamına gelmez.
export type Label = "verified" | "likely" | "candidate";

export type Profile = { company: string | null; site: string | null; summary: string; products: string[]; producer: string | null; source: Source }; // producer: sitede üretici olduğunu söyleyen cümle
export type HsOption = { hs: string; name: Record<Lang, string>; why: string; source: Source };
export type Reason = "size" | "growing" | "lastYear" | "room" | "strong" | "ownCurrency";
export type MarketPick = {
  code: string; year: number; currency: Currency; data: ScreenSource;
  value: number; change: number | null; annual: number | null;
  shareTR: number | null; rankTR: number | null; priceTR: number | null; price: number | null; // null: kaynakta yok, sıfır değil
  reasons: Reason[]; source: Source;
};
export type Season = { months: number[]; years: number[]; source: Source };
export type Contact = { emails: string[]; phones: string[]; form: string | null; page: string; hidden: number }; // hidden: kişisel göründüğü için gösterilmeyen adres
// Alıcının kendi sayfasında geçen ve e-postada atıf yapılabilecek tek ayrıntı.
export type HookKind = "origin" | "privateLabel" | "import" | "bulk" | "farmed" | "wild";
export type Hook = { kind: HookKind; quote: string };
export type BuyerFinding = {
  id: string; name: string; country: string; countryKnown: boolean; url: string; from: "pilot" | "search";
  label: Label; note: Record<Lang, string> | null;
  quote: string | null; hook: Hook | null; roleWord: string | null; producesInTurkiye: boolean;
  opened: boolean; contact: Contact | null; source: Source;
} & Partial<BuyerFacts>; // sınıflandırma alanları sonradan eklendi, olmayabilir
export type Draft = { buyer: string; name: string; lang: string; subject: string; body: string; by: "template" | ProviderId; sources: Source[] };

export type LogCode =
  | "siteRead" | "siteBlocked" | "siteEmpty" | "siteInvalid" | "siteRefused" | "textUsed" | "hsFound" | "hsNone"
  | "marketsRead" | "marketsFailed" | "usFailed" | "season"
  | "pilotUsed" | "pilotNone" | "query" | "found" | "dropped" | "searchOff" | "searchFailed"
  | "openFailed" | "evidence" | "noEvidence"
  | "contactFound" | "contactNone" | "noPeople"
  | "draftReady" | "draftRejected" | "draftNone";
// Sunucunun o anda gerçekten yaptığı iş. Ekrandaki canlı satır yalnızca bundan yazılır.
export type NowCode = "open" | "data" | "read" | "search" | "write";
export type DemoReason = "noKey" | AiErrorKind;

export type AgentEvent =
  | { type: "mode"; mode: "ai"; provider: ProviderId; search?: ProviderId } // search: canlı aramayı başka bir sağlayıcı yapıyorsa
  | { type: "mode"; mode: "demo"; reason: DemoReason; status?: number }
  | { type: "step"; step: Step; status: "active" | "done" | "empty" }
  | { type: "now"; step: Step; code: NowCode; name: string; country?: string }
  | { type: "log"; step: Step; code: LogCode; name?: string; n?: number }
  | { type: "profile"; profile: Profile }
  | { type: "hs"; options: HsOption[] }
  | { type: "needText"; reason: "siteInvalid" | "siteRefused" | "siteBlocked" | "siteEmpty" | "hsNone" }
  | { type: "markets"; hs: string; picks: MarketPick[]; season: Season | null }
  | { type: "buyers"; buyers: BuyerFinding[] } // aynı firma güncellenince liste yeniden gönderilir
  | { type: "drafts"; drafts: Draft[] }
  | { type: "error"; code: "hs" | "markets" | "app" }
  | { type: "end" };

export function isSource(s: unknown): s is Source {
  if (typeof s !== "object" || s === null) return false;
  const { kind, label, url } = s as Record<string, unknown>;
  if (!["provider", "website", "external", "inference"].includes(String(kind)) || typeof label !== "string" || !label.trim()) return false;
  if (url === undefined) return kind === "provider" || kind === "inference";
  return typeof url === "string" && /^https?:\/\/[^\s]+$/.test(url);
}

// Kaynağı eksik bulgu ekrana hiç gönderilmez.
export function sourcesOf(e: AgentEvent): unknown[] {
  switch (e.type) {
    case "profile": return [e.profile.source];
    case "hs": return e.options.map((o) => o.source);
    case "markets": return [...e.picks.map((p) => p.source), ...(e.season ? [e.season.source] : [])];
    case "buyers": return e.buyers.map((b) => b.source);
    case "drafts": return e.drafts.flatMap((d) => (d.sources.length ? d.sources : [null]));
    default: return [];
  }
}

export const toSse = (e: AgentEvent): string => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`;

// Gelen metni olaylara ayırır; yarım kalan son parça "rest" içinde bir sonraki okumaya kalır.
export function readSse(buffer: string): { events: AgentEvent[]; rest: string } {
  const parts = buffer.split("\n\n");
  const rest = parts.pop() ?? "";
  const events = parts.flatMap((part) => {
    const data = part.split("\n").find((l) => l.startsWith("data: "));
    return data ? [JSON.parse(data.slice(6)) as AgentEvent] : [];
  });
  return { events, rest };
}
