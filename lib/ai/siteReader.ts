// Verilen web sayfasını güvenli biçimde açar ve metnini çıkarır. Yalnızca sunucuda çalışır.
// Adres kullanıcıdan veya aramadan geldiği için sunucunun iç ağına yönlendirilebilir (SSRF). Bu yüzden:
// yalnızca http/https ve olağan portlar açılır, iç ağ adresleri reddedilir, IP kontrolü bağlantının kurulduğu anda yapılır
// (sonradan başka IP'ye çevrilen alan adı da yakalanır) ve her yönlendirme baştan denetlenir.
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import type { Readable } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";

const TIMEOUT = 9_000; // yönlendirmeler dahil toplam süre
const MOST_BYTES = 1_500_000; // açılmış boyut; fazlası okunmaz
const MOST_REDIRECTS = 4;
const MOST_TEXT = 40_000;
const AGENT = "Mozilla/5.0 (compatible; TradePilot/0.1; trade research on user request)";

export type SiteErrorKind = "invalid" | "private" | "blocked" | "timeout" | "type" | "unreachable";
export class SiteError extends Error {
  kind: SiteErrorKind;
  constructor(kind: SiteErrorKind, detail: string) { super(detail); this.kind = kind; }
}

const closed = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) closed.addSubnet(net, bits, "ipv4");
const open6 = new BlockList();
open6.addSubnet("2000::", 3, "ipv6"); // internete açık IPv6 aralığı; geri kalanı (::1, fc00::, fe80::, ::ffff: ...) kapalıdır
const closed6 = new BlockList();
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) closed6.addSubnet(net, bits, "ipv6"); // tüneller ve örnek adresler

export function isPublicIp(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) return !closed.check(ip, "ipv4");
  return kind === 6 && open6.check(ip, "ipv6") && !closed6.check(ip, "ipv6");
}

export function parseSiteUrl(input: string, base?: string): URL {
  const text = input.trim();
  let url: URL;
  try {
    // "firma.com" yazılabilir; "javascript:", "file:" gibi başka bir şema varsa olduğu gibi okunur ve aşağıda reddedilir.
    url = base ? new URL(text, base) : new URL(/^[a-z][a-z0-9+.-]*:(?!\d+(\/|$))/i.test(text) ? text : `https://${text}`);
  } catch {
    throw new SiteError("invalid", "adres okunamadı");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new SiteError("invalid", "yalnızca http ve https");
  if (url.username || url.password) throw new SiteError("invalid", "adreste kullanıcı adı olamaz");
  if (url.port && url.port !== "80" && url.port !== "443") throw new SiteError("private", "olağan dışı port");
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (isIP(host)) {
    if (!isPublicIp(host)) throw new SiteError("private", "iç ağ adresi");
  } else if (/(^|\.)(localhost|local|internal|intranet|lan|home|corp|test|example|invalid|arpa|onion)$/.test(host)) throw new SiteError("private", "iç ağ adı");
  else if (!host.includes(".")) throw new SiteError("invalid", "alan adı eksik");
  url.hash = "";
  return url;
}

type Resolve = (host: string, done: (error: Error | null, list: LookupAddress[]) => void) => void;
// Bağlantıyı kuran kodun kullandığı IP burada verilir: denetlenen adres ile bağlanılan adres aynıdır.
export const safeLookup = (resolve: Resolve = (host, done) => dnsLookup(host, { all: true }, done)): LookupFunction => (host, options, done) =>
  resolve(host, (error, list) => {
    if (error) return done(error, "", 0);
    if (!list.length || list.some((a) => !isPublicIp(a.address))) return done(new SiteError("private", "alan adı iç ağa çıkıyor"), "", 0);
    if (options.all) return (done as unknown as (e: null, l: LookupAddress[]) => void)(null, list);
    done(null, list[0].address, list[0].family);
  });

export type Reply = { status: number; headers: Record<string, string | string[] | undefined>; body: Buffer };
export type Get = (url: URL, signal: AbortSignal) => Promise<Reply>;

export const createGet = (lookup: LookupFunction = safeLookup()): Get => (url, signal) => new Promise((done, fail) => {
  const lib = url.protocol === "https:" ? https : http;
  const request = lib.request(url, {
    agent: false, signal, lookup,
    headers: { "user-agent": AGENT, accept: "text/html,application/xhtml+xml", "accept-language": "en,tr;q=0.8,*;q=0.5", "accept-encoding": "gzip, deflate, br" },
  }, (res) => {
    const packed = { gzip: createGunzip, br: createBrotliDecompress, deflate: createInflate }[String(res.headers["content-encoding"] ?? "")];
    const stream: Readable = packed ? res.pipe(packed()) : res;
    const chunks: Buffer[] = [];
    let size = 0;
    const finish = () => { request.destroy(); done({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }); };
    stream.on("data", (chunk: Buffer) => {
      size += chunk.length;
      chunks.push(size > MOST_BYTES ? chunk.subarray(0, Math.max(0, chunk.length - (size - MOST_BYTES))) : chunk);
      if (size >= MOST_BYTES) { stream.removeAllListeners("data"); finish(); }
    });
    stream.on("end", finish);
    stream.on("error", fail);
    res.on("error", fail);
  });
  request.on("error", fail);
  request.end();
});

export type Page = { url: string; title: string; description: string; lang: string; text: string; links: { url: string; text: string }[]; emails: string[]; phones: string[]; hasForm: boolean };

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", auml: "ä", ouml: "ö", uuml: "ü", Auml: "Ä", Ouml: "Ö", Uuml: "Ü", szlig: "ß", eacute: "é", egrave: "è", agrave: "à", ccedil: "ç", Ccedil: "Ç", ntilde: "ñ", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", bull: "•", middot: "·", reg: "®", copy: "©", trade: "™", euro: "€", pound: "£", hellip: "…", shy: "" };
const decode = (s: string) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, code: string) => {
  if (code[0] !== "#") return NAMED[code] ?? all;
  const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1));
  return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : " ";
});
const inline = (html: string) => decode(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
const attribute = (tag: string, name: string) => decode(tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"))?.slice(1).find((v) => v !== undefined) ?? "").trim();

export function readHtml(html: string, url: string): Page {
  const metas = html.match(/<meta\b[^>]*>/gi) ?? [];
  const meta = (key: string) => metas.filter((m) => (attribute(m, "name") || attribute(m, "property")).toLowerCase() === key).map((m) => attribute(m, "content"))[0] ?? "";
  const visible = html
    .replace(/<!--[\s\S]*?(-->|$)/g, " ")
    .replace(/<(script|style|noscript|svg|template|iframe|head)\b[\s\S]*?(<\/\1\s*>|$)/gi, " ");
  const text = decode(visible.replace(/<\/?(p|div|li|ul|ol|h[1-6]|br|tr|td|th|table|section|article|header|footer|nav|main|a|button|option|dt|dd|figcaption)\b[^>]*>/gi, "\n").replace(/<[^>]*>/g, " "))
    .split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n").slice(0, MOST_TEXT);
  const links: Page["links"] = [], emails = new Set<string>(), phones = new Set<string>();
  for (const [, tag, label] of visible.matchAll(/(<a\b[^>]*>)([\s\S]*?)<\/a\s*>/gi)) {
    const href = attribute(tag, "href");
    if (/^mailto:/i.test(href)) emails.add(safeDecode(href.slice(7).split("?")[0]).trim().toLowerCase());
    else if (/^tel:/i.test(href)) phones.add(safeDecode(href.slice(4)).replace(/[^\d+()\s/-]/g, "").trim());
    else if (href && links.length < 400) {
      try {
        const to = new URL(href, url);
        if (/^https?:$/.test(to.protocol)) { to.hash = ""; links.push({ url: to.href, text: inline(label).slice(0, 80) }); }
      } catch { /* bozuk bağlantı atlanır */ }
    }
  }
  for (const [mail] of text.matchAll(/[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi)) emails.add(mail.toLowerCase());
  return {
    url, text, links, hasForm: /<form\b[\s\S]*?<textarea\b/i.test(visible),
    title: inline(html.match(/<title\b[^>]*>([\s\S]*?)<\/title/i)?.[1] ?? "").slice(0, 200),
    description: (meta("description") || meta("og:description")).slice(0, 400),
    lang: attribute(html.match(/<html\b[^>]*>/i)?.[0] ?? "", "lang").slice(0, 2).toLowerCase(),
    emails: [...emails].filter((m) => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(m)), phones: [...phones].filter((p) => p.replace(/\D/g, "").length >= 7),
  };
}
function safeDecode(s: string): string { try { return decodeURIComponent(s); } catch { return s; } }

function decodeBody(body: Buffer, type: string): string {
  const charset = type.match(/charset=["']?([\w-]+)/i)?.[1] ?? body.subarray(0, 2048).toString("latin1").match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] ?? "utf-8";
  try { return new TextDecoder(charset).decode(body); } catch { return new TextDecoder().decode(body); }
}

export type OpenPage = (url: string, signal?: AbortSignal) => Promise<Page>;
export const createReader = (get: Get = createGet()): OpenPage => async (input, signal) => {
  const limit = AbortSignal.any([AbortSignal.timeout(TIMEOUT), ...(signal ? [signal] : [])]);
  let url = parseSiteUrl(input);
  for (let hop = 0; hop <= MOST_REDIRECTS; hop++) {
    let reply: Reply;
    try {
      reply = await get(url, limit);
    } catch (error) {
      if (error instanceof SiteError) throw error;
      throw new SiteError(limit.aborted ? "timeout" : "unreachable", "sayfa açılamadı");
    }
    const { status, headers, body } = reply;
    if (status >= 300 && status < 400 && typeof headers.location === "string") { url = parseSiteUrl(headers.location, url.href); continue; }
    if (status < 200 || status >= 300) throw new SiteError([401, 403, 406, 429, 451, 503].includes(status) ? "blocked" : "unreachable", `HTTP ${status}`);
    const type = String(headers["content-type"] ?? "text/html");
    if (!/text\/html|application\/xhtml/i.test(type)) throw new SiteError("type", "sayfa HTML değil");
    return readHtml(decodeBody(body, type), url.href);
  }
  throw new SiteError("unreachable", "çok fazla yönlendirme");
};
export const openPage = createReader();

// Şirketin sitesini okur. Site açılmaz veya boş dönerse hata fırlatılmaz: kullanıcının yazdığı metinle devam edilir.
export type SiteRead = { page: Page | null; text: string; problem: "siteInvalid" | "siteRefused" | "siteBlocked" | "siteEmpty" | null };
export async function readSite(url: string, fallbackText: string, open: OpenPage = openPage, signal?: AbortSignal): Promise<SiteRead> {
  const extra = fallbackText.trim();
  if (!url.trim()) return { page: null, text: extra, problem: null };
  try {
    const page = await open(url, signal);
    const text = [page.title, page.description, page.text].filter(Boolean).join("\n");
    // Yalnızca JavaScript ile dolan veya bot denetimi gösteren sayfada okunacak metin kalmaz.
    if (text.length < 80) return { page: null, text: extra, problem: "siteEmpty" };
    return { page, text: [extra, text].filter(Boolean).join("\n"), problem: null };
  } catch (error) {
    if (signal?.aborted) throw error;
    const kind = error instanceof SiteError ? error.kind : "unreachable";
    return { page: null, text: extra, problem: kind === "invalid" ? "siteInvalid" : kind === "private" ? "siteRefused" : "siteBlocked" };
  }
}
