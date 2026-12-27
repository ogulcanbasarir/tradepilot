// Güvenlik: başlıklar, yönlendirme denetimi ve hata cevaplarında sızıntı. Ağa çıkılmaz, anahtarlar sahtedir.
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, mock, test } from "node:test";
import { POST as research } from "../app/api/ai/research/route";
import { GET as market } from "../app/api/market/route";
import { GET as mirror } from "../app/api/mirror/route";
import { GET as monthly } from "../app/api/monthly/route";
import { GET as products } from "../app/api/products/route";
import { GET as providers } from "../app/api/providers/route";
import { createGet, createReader, safeLookup, SiteError } from "../lib/ai/siteReader";
import type { NextConfig } from "next";

const real = globalThis.fetch, KEYS = ["CENSUS_API_KEY", "COMTRADE_API_KEY", "GEMINI_API_KEY", "ANTHROPIC_API_KEY"], before = KEYS.map((k) => process.env[k]);
const SECRET = "COK-GIZLI-ANAHTAR";
beforeEach(() => { for (const k of KEYS) process.env[k] = `${SECRET}-${k}`; });
afterEach(() => { mock.restoreAll(); globalThis.fetch = real; KEYS.forEach((k, i) => { if (before[i] === undefined) delete process.env[k]; else process.env[k] = before[i]; }); });
const kindOf = (kind: string) => (e: unknown) => e instanceof SiteError && e.kind === kind;

test("güvenlik başlıkları bütün adreslere eklenir", async () => {
  (globalThis as Record<string, unknown>).__dirname ??= "."; // Next.js bunu kendisi sağlar, test ortamı sağlamaz
  const file = new URL("../next.config.ts", import.meta.url).href, { default: config } = await import(file) as { default: NextConfig };
  const [rule] = await config.headers!();
  assert.equal(rule.source, "/:path*");
  const at = Object.fromEntries(rule.headers.map((h) => [h.key, h.value]));
  assert.deepEqual([at["X-Content-Type-Options"], at["Referrer-Policy"], at["X-Frame-Options"]], ["nosniff", "strict-origin-when-cross-origin", "SAMEORIGIN"]);
  assert.match(at["Permissions-Policy"], /camera=\(\).*microphone=\(\).*geolocation=\(\)/);
  assert.doesNotMatch(at["Permissions-Policy"], /clipboard/); // kopyalama düğmeleri çalışmaya devam eder
});

test("yönlendirmenin her türü ve her adımı denetlenir", async () => {
  const bad: [string, string][] = [
    ["http://localhost/", "private"], ["http://127.0.0.1/admin", "private"], ["http://10.1.2.3/", "private"], ["http://192.168.0.1/", "private"], ["http://169.254.169.254/latest/", "private"], ["http://[::1]/", "private"],
    ["//localhost/x", "private"], ["https://firma.com:8443/", "private"], ["file:///etc/passwd", "invalid"], ["ftp://firma.com/", "invalid"], ["javascript:alert(1)", "invalid"], ["data:text/html,x", "invalid"], ["https://a:b@firma.com/", "invalid"],
  ];
  for (const status of [301, 302, 303, 307, 308]) for (const [location, kind] of bad) {
    const opened: string[] = [];
    // İlk adım zararsız bir siteye, ikinci adım yasak adrese gider.
    const read = createReader(async (url) => { opened.push(url.href); return { status, headers: { location: opened.length === 1 ? "https://www.firma.com/a" : location }, body: Buffer.alloc(0) }; });
    await assert.rejects(read("firma.com"), kindOf(kind), `${status} ${location}`);
    assert.deepEqual(opened, ["https://firma.com/", "https://www.firma.com/a"]); // yasak adrese istek hiç gitmez
  }
});

test("yönlenen alan adı iç ağa çözülüyorsa bağlantı kurulmaz", async () => {
  let hits = 0;
  const server = http.createServer((_, res) => { hits++; res.end("gizli"); }).listen(0);
  const { port } = server.address() as AddressInfo;
  const get = createGet(safeLookup((_, done) => done(null, [{ address: "127.0.0.1", family: 4 }])));
  const read = createReader(async (url, signal) => (url.hostname === "firma.com" ? { status: 302, headers: { location: "http://ic.firma.com/" }, body: Buffer.alloc(0) } : get(new URL(`http://${url.hostname}:${port}/`), signal)));
  await assert.rejects(read("firma.com"), kindOf("private"));
  assert.equal(hits, 0);
  server.close();
});

test("hata cevaplarında anahtar, yığın izi veya iç ayrıntı bulunmaz", async () => {
  const logs: string[] = [];
  mock.method(console, "error", (...x: unknown[]) => { logs.push(x.map((v) => (v instanceof Error ? `${v.stack} ${JSON.stringify(v)}` : String(v))).join(" ")); });
  const get = (path: string) => new Request(`http://x${path}`);
  const post = () => new Request("http://x/api/ai/research", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ hs: "030284", lang: "tr" }) });
  const calls: [string, () => Promise<Response>][] = [
    ["market DE", () => market(get("/api/market?hs=030284&country=DE&mode=sell"))], ["market US", () => market(get("/api/market?hs=030284&country=US&mode=sell"))], ["market KW", () => market(get("/api/market?hs=030284&country=KW&mode=buy"))],
    ["monthly", () => monthly(get("/api/monthly?hs=030284&source=census"))], ["mirror", () => mirror(get("/api/mirror?hs=030284"))], ["products", () => products(get("/api/products?q=zzzz&sector="))],
    ["providers", () => providers(get("/api/providers?source=us_census&hs=030284&reporter=US&freq=A&from=2025-01-01&to=2025-01-01"))], ["research", () => research(post())],
  ];
  const failures: [string, (url: string) => Response][] = [
    ["ağ hatası", (url) => { throw new Error(`bağlantı ${url} ${SECRET} at /home/x/.env.local`); }],
    ["kaynak hatası", (url) => new Response(`${SECRET} ${url} Error at foo (/srv/app.js:1:1)`, { status: 500 })],
    ["anahtar reddi", () => new Response(JSON.stringify({ message: SECRET }), { status: 401 })],
  ];
  for (const [why, answer] of failures) for (const [name, call] of calls) {
    globalThis.fetch = (async (u: string) => answer(String(u))) as typeof fetch;
    const text = await (await call()).text();
    assert.doesNotMatch(text, /COK-GIZLI|\.env|node_modules|\bat .+:\d+:\d+|stack|api\.census|comtradeapi/i, `${name}, ${why}`);
  }
  assert.doesNotMatch(logs.join("\n"), /COK-GIZLI/); // sunucu kaydına da yazılmaz
});

test("deneme adresi yayında kapalıdır", async () => {
  const env = process.env as Record<string, string | undefined>, old = env.NODE_ENV;
  env.NODE_ENV = "production";
  try { assert.equal((await providers(new Request("http://x/api/providers?source=us_census"))).status, 404); } finally { if (old === undefined) delete env.NODE_ENV; else env.NODE_ENV = old; }
});
