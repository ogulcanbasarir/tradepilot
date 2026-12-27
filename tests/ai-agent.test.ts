import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { acceptFound, analyseSite, availableProviders, chooseMarkets, companyOf, matchHs, chooseProvider, research, seasonOf, withoutContacts, type Deps } from "../lib/ai/agent";
import { askClaude, claude } from "../lib/ai/claude";
import { languageOf, mainOf, marketSentence, problemsOf, templateDraft, WORDS, wordsIn, type DraftFacts } from "../lib/ai/drafts";
import { mailtoOf } from "../lib/ai/mail";
import { buildReport } from "../lib/ai/report";
import { askGemini, gemini } from "../lib/ai/gemini";
import { AiError, type Provider } from "../lib/ai/provider";
import { isSource, readSse, sourcesOf, toSse, type AgentEvent, type BuyerFinding, type HookKind, type MarketPick } from "../lib/ai/events";
import { codeFits, contactOf, findBusinessType, findHook, findMaker, findQuote, findRole, plainQuote, labelOf, ownSite, producesInTurkiye, TERMS } from "../lib/ai/evidence";
import { createGet, createReader, isPublicIp, parseSiteUrl, readHtml, readSite, safeLookup, SiteError, type OpenPage, type Page } from "../lib/ai/siteReader";
import { BUYERS } from "../lib/buyers";
import { SourceError, type Market, type MarketRow, type Monthly, type Supplier } from "../lib/types";

const kindOf = (kind: string) => (e: unknown) => e instanceof SiteError && e.kind === kind;

test("SSRF: yalnızca http/https açılır, iç ağ adları ve portlar reddedilir", () => {
  assert.equal(parseSiteUrl("firma.com.tr/urunler").href, "https://firma.com.tr/urunler");
  assert.equal(parseSiteUrl("http://firma.com").href, "http://firma.com/");
  for (const u of ["ftp://firma.com", "file:///etc/passwd", "javascript:alert(1)", "data:text/html,x", "gopher://a.com", "", "firma", "https://ali:sifre@firma.com"]) assert.throws(() => parseSiteUrl(u), kindOf("invalid"), u);
  for (const u of ["localhost", "http://localhost:3000", "firma.com:8080", "https://firma.com:22", "http://a.localhost", "http://db.internal", "http://nas.local.", "http://127.0.0.1", "http://2130706433", "http://0x7f.1", "http://0177.0.0.1", "http://10.0.0.5", "http://172.20.1.1", "http://192.168.1.1", "http://169.254.169.254/latest/meta-data", "http://100.64.0.1", "http://0.0.0.0", "http://[::1]", "http://[::ffff:127.0.0.1]", "http://[fd00::1]", "http://[fe80::1]", "http://[64:ff9b::7f00:1]", "http://[2002:7f00:1::]"]) assert.throws(() => parseSiteUrl(u), kindOf("private"), u);
  assert.equal(isPublicIp("8.8.8.8"), true);
  assert.equal(isPublicIp("2606:4700::1111"), true);
  assert.equal(isPublicIp("172.32.0.1"), true);
  assert.equal(isPublicIp("bozuk"), false);
});

test("SSRF: alan adının bir IP'si bile iç ağdaysa bağlantı kurulmaz", async () => {
  const look = (list: { address: string; family: number }[]) => new Promise<{ error: unknown; address: unknown }>((done) => safeLookup((_, cb) => cb(null, list))("firma.com", {}, (error, address) => done({ error, address })));
  assert.ok(kindOf("private")((await look([{ address: "8.8.8.8", family: 4 }, { address: "10.0.0.1", family: 4 }])).error));
  assert.ok(kindOf("private")((await look([])).error));
  assert.equal((await look([{ address: "8.8.8.8", family: 4 }])).address, "8.8.8.8");
  // Gerçek bağlantı yolu: iç ağa çözülen alan adı sunucuya hiç ulaşmaz.
  let hits = 0;
  const server = http.createServer((_, res) => { hits++; res.end("x"); }).listen(0);
  const { port } = server.address() as AddressInfo;
  await assert.rejects(createGet(safeLookup((_, cb) => cb(null, [{ address: "127.0.0.1", family: 4 }])))(new URL(`http://firma.com:${port}/`), AbortSignal.timeout(2000)), kindOf("private"));
  assert.equal(hits, 0);
  server.close();
});

test("SSRF: yönlendirme de denetlenir, sonsuz yönlendirme kesilir", async () => {
  const to = (location: string) => createReader(async () => ({ status: 302, headers: { location }, body: Buffer.alloc(0) }));
  await assert.rejects(to("http://169.254.169.254/")("firma.com"), kindOf("private"));
  await assert.rejects(to("file:///etc/passwd")("firma.com"), kindOf("invalid"));
  await assert.rejects(to("/tekrar")("firma.com"), kindOf("unreachable"));
});

test("boyut sınırı, sıkıştırma ve süre sınırı gerçek bağlantıda çalışır", async () => {
  const server = http.createServer((req, res) => {
    if (req.url === "/zip") { res.setHeader("content-encoding", "gzip"); return res.end(gzipSync("<p>merhaba</p>")); }
    if (req.url === "/bomba") { res.setHeader("content-encoding", "gzip"); return res.end(gzipSync(Buffer.alloc(30_000_000, 97))); }
    if (req.url === "/bekle") return;
    res.end();
  }).listen(0);
  const { port } = server.address() as AddressInfo;
  const local = createGet(((_h: string, o: { all?: boolean }, cb: (...a: unknown[]) => void) => (o.all ? cb(null, [{ address: "127.0.0.1", family: 4 }]) : cb(null, "127.0.0.1", 4))) as never);
  const get = (path: string, ms = 3000) => local(new URL(`http://firma.com:${port}${path}`), AbortSignal.timeout(ms));
  assert.equal((await get("/zip")).body.toString(), "<p>merhaba</p>");
  assert.equal((await get("/bomba")).body.length, 1_500_000);
  await assert.rejects(get("/bekle", 150));
  server.closeAllConnections();
  server.close();
});

const HTML = `<!doctype html><html lang="en"><head><title>Ege Balık | Premium fish</title><meta name="description" content="We export frozen sea bass &amp; sea bream."><style>.x{}</style></head>
<body><script>var a="gizli sea bass"</script><nav><a href="/contact">Contact</a></nav><p>We are an importer of whole sea bass from Greece and T&uuml;rkiye for restaurants.</p>
<a href="mailto:info@egebalik.com?subject=x">Yaz</a><a href="mailto:ali.veli@egebalik.com">Ali</a><a href="tel:+49 40 1234567">Ara</a></body></html>`;
const page = (html = HTML, url = "https://www.egebalik.com/"): Page => readHtml(html, url);

test("sayfa metni temizlenir, betik ve stil okunmaz", () => {
  const p = page();
  assert.equal(p.title, "Ege Balık | Premium fish");
  assert.equal(p.description, "We export frozen sea bass & sea bream.");
  assert.doesNotMatch(p.text, /gizli|\.x\{/);
  assert.match(p.text, /Türkiye/);
  assert.equal(companyOf(p), "Ege Balık");
  assert.equal(companyOf(page(HTML, "https://baska.com/")), null);
});

test("site açılmazsa hata yerine kullanıcının yazdığı metin kullanılır", async () => {
  const blocked = createReader(async () => ({ status: 403, headers: {}, body: Buffer.alloc(0) }));
  assert.deepEqual(await readSite("firma.com", " levrek ", blocked), { page: null, text: "levrek", problem: "siteBlocked" });
  const script = createReader(async () => ({ status: 200, headers: { "content-type": "text/html" }, body: Buffer.from("<div id=root></div><script>x</script>") }));
  assert.equal((await readSite("firma.com", "", script)).problem, "siteEmpty");
  assert.equal((await readSite("http://10.0.0.1", "levrek", blocked)).problem, "siteRefused");
  assert.equal((await readSite("", "levrek", blocked)).problem, null);
});

const noProducts = async () => [];
test("HS6 eşleştirme: site kelimeleri mevcut kodlara bağlanır", async () => {
  const codes = async (site: string, typed = "") => (await matchHs(site, typed, noProducts)).map((o) => o.hs);
  assert.equal((await codes("", "dondurulmuş levrek"))[0], "030384");
  assert.equal((await codes("Fresh sea bass, fresh sea bream"))[0], "030284");
  assert.equal((await codes("Frozen sea bass fillets"))[0], "030384");
  assert.equal((await codes("Doğal çiçek balı ve çam balı üretiyoruz"))[0], "040900");
  assert.deepEqual(await codes("Taze balık satıyoruz"), []); // "bal", "balık" içinde sayılmaz
  assert.deepEqual(await codes("Danışmanlık hizmeti"), []);
  const [first] = await matchHs("Biz dondurulmuş levrek ihraç ediyoruz.", "", noProducts);
  assert.equal(first.why, "Biz dondurulmuş levrek ihraç ediyoruz.");
  assert.equal(first.source.kind, "inference");
});

test("HS6 eşleştirme: listede olmayan ürün katalogdan aranır", async () => {
  const options = await matchHs("", "buğday unu", async (q) => (q === "buğday unu" ? [{ hs: "110100", tr: "Buğday unu", en: "Wheat flour" }] : []));
  assert.deepEqual(options.map((o) => o.hs), ["110100"]);
});

test("kaynak etiketi: türü, adı ve adresi olmayan bulgu geçerli sayılmaz", () => {
  assert.ok(isSource({ kind: "website", label: "a.com", url: "https://a.com/" }));
  assert.ok(isSource({ kind: "inference", label: "HS6" }));
  for (const bad of [null, {}, { kind: "website", label: "a.com" }, { kind: "external", label: "x" }, { kind: "tahmin", label: "x" }, { kind: "provider", label: "" }, { kind: "website", label: "x", url: "javascript:alert(1)" }]) assert.equal(isSource(bad), false);
  assert.deepEqual(sourcesOf({ type: "drafts", drafts: [{ buyer: "1", name: "a", lang: "en", subject: "", body: "", by: "claude", sources: [] }] }), [null]);
});

test("olaylar SSE biçiminde gider, bölünmüş gelse de okunur", () => {
  const e: AgentEvent = { type: "log", step: 1, code: "siteRead", name: "satır\n\nsonu" };
  const all = toSse(e) + ": ping\n\n" + toSse({ type: "end" });
  const first = readSse(all.slice(0, 40));
  assert.equal(first.events.length, 0);
  assert.deepEqual(readSse(first.rest + all.slice(40)).events, [e, { type: "end" }]);
});

test("etiketler yalnızca firmanın kendi sayfasındaki kanıta göre verilir", () => {
  const e = { opened: true, ownSite: true, quote: "sea bass", roleWord: "importer", producesInTurkiye: false };
  assert.equal(labelOf(e), "verified");
  assert.equal(labelOf({ ...e, roleWord: null }), "likely");
  assert.equal(labelOf({ ...e, producesInTurkiye: true }), "likely");
  for (const x of [{ ...e, quote: null }, { ...e, ownSite: false }, { ...e, opened: false }]) assert.equal(labelOf(x), "candidate");
  assert.ok(producesInTurkiye("We have our own fish farms in Turkey."));
  assert.equal(producesInTurkiye("We import from Turkey."), false);
  assert.equal(producesInTurkiye("Farm raised. Production method: farmed, origin Turkey"), false); // ürünün menşei
  assert.equal(ownSite("https://www.deutschesee.de/x", "Deutsche See GmbH"), true);
  assert.equal(ownSite("https://www.europages.de/deutsche-see", "Deutsche See GmbH"), false);
  assert.equal(ownSite("https://www.food-directory.com/x", "Ocean Food GmbH"), false);
});

test("alıntı sayfada harfi harfine geçer", () => {
  const { text } = page();
  const quote = findQuote(text, TERMS["030284"])!;
  assert.ok(text.includes(quote));
  assert.match(quote, /sea bass/);
  const long = `${"kelime ".repeat(60)}sea bass ${"kelime ".repeat(60)}`;
  const cut = findQuote(long, ["sea bass"])!;
  assert.ok(long.includes(cut) && cut.includes("sea bass") && cut.length <= 220);
  assert.equal(findQuote(text, ["honey"]), null);
  assert.equal(findQuote("https://firma.de/wolfsbarsch/\nWolfsbarsch", TERMS["030284"]), "Wolfsbarsch");
  assert.equal(findQuote(`${"Uzun bir giriş cümlesi var. ".repeat(10)}We directly import sea bass. Son.`, ["sea bass"]), "We directly import sea bass.");
});

test("iletişim: yalnızca sayfadaki bölüm adresleri alınır, kişisel adres gösterilmez", () => {
  const c = contactOf(page());
  assert.deepEqual(c.emails, ["info@egebalik.com"]);
  assert.equal(c.hidden, 1);
  assert.deepEqual(c.phones, ["+49 40 1234567"]);
  assert.equal(c.form, "https://www.egebalik.com/contact");
  const links = contactOf(page(`<a href="/contact/join-our-team/">Contact</a><a href="/contact-us/">Get in touch</a><a href="tel:+13055130904">a</a><a href="tel:305-513-0904">b</a><a href="tel:+49222588304922258830">c</a>`));
  assert.equal(links.form, "https://www.egebalik.com/contact-us/");
  assert.deepEqual(links.phones, ["+13055130904"]);
  assert.deepEqual(contactOf(page("<p>Bize ulaşın</p>")), { emails: [], phones: [], form: null, page: "https://www.egebalik.com/", hidden: 0 });
});

const row = (code: string, value: number, x: Partial<MarketRow> = {}): MarketRow => ({ code, currency: "€", value, change: null, annual: null, share: null, shareTR: null, priceTR: null, ...x });
test("pazar seçimi: sterlin ve dolar AB sıralamasına girmez", () => {
  const picks = chooseMarkets([row("GB", 900, { currency: "£" }), row("IT", 100), row("DE", 60, { annual: 12, shareTR: 8 }), row("FR", 50), row("MT", 1)]);
  assert.deepEqual(picks.map((p) => p.code), ["DE", "IT", "FR"]);
  assert.deepEqual(picks[0].reasons, ["size", "growing", "room"]);
  assert.deepEqual(chooseMarkets([]), []);
});

test("mevsim: eksik ay sıfır sayılmaz, o yıl hesaba girmez", () => {
  const year = (y: number, values: (number | null)[]) => ({ year: y, values, prices: values, provisional: false });
  const m = (years: Monthly["years"]) => seasonOf({ source: "turkiye", currency: "€", valuation: "FOB", years, latest: null, partial: false, updated: null, fetched: "" });
  const peak = [9, 9, 9, 1, 1, 1, 1, 1, 1, 1, 1, 1];
  assert.deepEqual(m([year(2024, peak), year(2025, peak), year(2026, [1, null, ...peak.slice(2)])])?.years, [2024, 2025]);
  assert.deepEqual(m([year(2024, peak), year(2025, peak)])?.months, [1, 2, 3]);
  assert.equal(m([year(2025, peak)]), null);
  assert.equal(m([year(2024, Array(12).fill(5)), year(2025, Array(12).fill(5))]), null);
});

test("arama: adresi arama sonucunda olmayan firma atılır", () => {
  const list = acceptFound({ companies: [
    { name: "Nordfisch", country: "de", url: "https://nordfisch.de/import/" }, { name: "Uydurma", country: "DE", url: "https://uydurma.de/" },
    { name: "Nordfisch 2", country: "DE", url: "https://nordfisch.de/import" }, { name: "Başka ülke", country: "BR", url: "https://x.com/a" },
    { name: "Fjord Import", country: "DE", url: "https://kompass.com/fjord" },
  ] }, ["https://www.nordfisch.de/import", "https://x.com/a", "https://kompass.com/fjord"], ["DE"]);
  assert.deepEqual(list.map((b) => [b.name, b.source.kind]), [["Nordfisch", "website"], ["Fjord Import", "external"]]);
  assert.equal(list[0].countryKnown, false);
  assert.deepEqual(acceptFound(null, [], ["DE"]), []);
});

const supplier = (code: string, value: number, price: number | null): Supplier => ({ code, value, tonnes: null, price, share: value, change: null, values: [], prices: [] });
const market = (country: string): Market => ({
  source: country === "GB" ? "hmrc" : country === "US" ? "census" : "eurostat", currency: country === "GB" ? "£" : country === "US" ? "$" : "€", description: "", year: 2025, value: 12_300_000, change: 4, price: 7.5, series: [],
  suppliers: country === "NL" ? [supplier("GR", 90, 7)] : [supplier("GR", 78.8, 7), supplier("TR", 21.2, 6)], warnings: [], updated: null, latestMonth: null, fetched: "", mode: "sell", hs: "030284", country,
  markets: { year: 2025, total: null, rows: [row("DE", 12_300_000, { shareTR: 21.2 }), row("NL", 9_000_000)], withoutData: [] }, sources: null, tariff: { date: "", name: null, text: null }, missing: [],
});
const deps = (x: Partial<Deps> = {}): Deps => ({
  open: createReader(async (url) => (url.hostname.includes("deutschesee") ? { status: 200, headers: { "content-type": "text/html" }, body: Buffer.from("<p>Wolfsbarsch frisch vom Großhandel für die Gastronomie in ganz Deutschland</p><a href='mailto:info@deutschesee.de'>x</a>") } : { status: 403, headers: {}, body: Buffer.alloc(0) })),
  products: noProducts, market: async (_, c) => market(c), monthly: async () => { throw new Error("yok"); }, ai: null, ...x,
});
const collect = async (work: (emit: (e: AgentEvent) => void) => Promise<void>) => { const list: AgentEvent[] = []; await work((e) => list.push(e)); return list; };
const last = <T extends AgentEvent["type"]>(list: AgentEvent[], type: T) => list.filter((e) => e.type === type).at(-1) as Extract<AgentEvent, { type: T }>;

test("anahtar yokken akış önizleme modunda altı adımı bitirir ve uydurma bilgi üretmez", async () => {
  const one = await collect((emit) => analyseSite({ url: "", text: "taze levrek", lang: "tr" }, deps(), emit));
  assert.deepEqual(one[0], { type: "mode", mode: "demo", reason: "noKey" });
  assert.equal(last(one, "hs").options[0].hs, "030284");
  assert.equal(last(one, "profile").profile.company, null);

  const two = await collect((emit) => research({ hs: "030284", company: "", lang: "tr" }, deps(), emit));
  assert.deepEqual(two.filter((e) => e.type === "step" && e.status !== "active").map((e) => e.type === "step" && e.step), [2, 3, 4, 5, 6]);
  assert.equal(two.at(-1)!.type, "end");
  assert.ok(two.flatMap(sourcesOf).every(isSource));
  const { picks } = last(two, "markets");
  assert.deepEqual(picks.map((p) => [p.code, p.currency, p.shareTR]), [["DE", "€", 21.2], ["NL", "€", null], ["GB", "£", 21.2], ["US", "$", 21.2]]);
  const { buyers } = last(two, "buyers");
  assert.deepEqual(buyers.map((b) => b.name).sort(), BUYERS.filter((b) => b.hs.includes("030284")).map((b) => b.name).sort());
  assert.equal(buyers[0].name, "Deutsche See GmbH");
  assert.equal(buyers[0].label, "verified");
  assert.deepEqual(buyers[0].contact?.emails, ["info@deutschesee.de"]);
  assert.ok(buyers.slice(1).every((b) => b.label === "candidate" && b.quote === null && b.contact === null));
  const { drafts } = last(two, "drafts");
  assert.equal(drafts.length, 1); // kanıtlı firma varken aday firmaya taslak yazılmaz
  assert.equal(drafts[0].lang, "de");
  assert.match(drafts[0].body, /„Wolfsbarsch frisch vom Großhandel[\s\S]*12,3 Mio\. €; 21,2 % davon/);
  assert.ok(two.some((e) => e.type === "now" && e.step === 4 && e.name === "deutschesee.de")); // canlı satır gerçekten açılan siteyi yazar
});

test("pilot listede olmayan üründe firma ve taslak uydurulmaz", async () => {
  const list = await collect((emit) => research({ hs: "870830", company: "", lang: "tr" }, deps(), emit));
  assert.deepEqual(last(list, "buyers").buyers, []);
  assert.equal(list.some((e) => e.type === "drafts"), false);
  assert.equal(last(list, "step").status, "empty");
});

test("veri kaynağı cevap vermezse araştırma durur ve nedeni yazılır", async () => {
  const list = await collect((emit) => research({ hs: "030284", company: "", lang: "tr" }, deps({ market: async () => { throw new SourceError("busy", "eurostat", "x"); } }), emit));
  assert.equal(last(list, "error").code, "markets");
  assert.equal(list.some((e) => e.type === "markets"), false);
});

test("yapay zekâ servisi hata verirse aynı akış önizleme modunda tamamlanır", async () => {
  const list = await collect((emit) => research({ hs: "030284", company: "", lang: "tr" }, deps({ ai: { ...claude, ask: async () => { throw new AiError("keyRefused", "HTTP 401"); } } }), emit));
  assert.deepEqual(list.filter((e) => e.type === "mode"), [{ type: "mode", mode: "ai", provider: "claude" }, { type: "mode", mode: "demo", reason: "keyRefused" }]);
  assert.equal(last(list, "drafts").drafts[0].by, "template");
});

test("yapay zekânın verdiği kod katalogda, alıntı sitede yoksa kullanılmaz", async () => {
  const ask: Provider["ask"] = async () => ({ found: [], queries: [], data: { company: "Uydurma AŞ", summary: "Balık ihraç eder.", products: [
    { name: "Levrek", english: "frozen sea bass", quote: "dondurulmuş levrek", hs: ["999999", "030384"] }, { name: "Bal", english: "honey", quote: "süzme bal satarız", hs: ["040900"] },
  ] } });
  const list = await collect((emit) => analyseSite({ url: "", text: "Biz dondurulmuş levrek satarız", lang: "tr" }, deps({ ai: { ...claude, ask } }), emit));
  assert.deepEqual(last(list, "hs").options.map((o) => o.hs), ["030384", "030284"]);
  assert.equal(last(list, "profile").profile.company, null);
  assert.equal(last(list, "profile").profile.source.kind, "inference");
});

const buyer: BuyerFinding = {
  id: "p0", name: "Nordfisch", country: "DE", countryKnown: true, url: "https://nordfisch.de/bass", from: "pilot", label: "verified", note: null, quote: "Wolfsbarsch 400/600 g, frisch auf Eis", hook: null,
  roleWord: "Importeur", producesInTurkiye: false, opened: true, contact: null, source: { kind: "website", label: "nordfisch.de", url: "https://nordfisch.de/bass" },
};
const pick: MarketPick = { code: "DE", year: 2025, currency: "€", data: "eurostat", value: 21_300_000, change: 4, annual: null, shareTR: 0.8, rankTR: 9, priceTR: null, price: 7.5, reasons: [], source: { kind: "provider", label: "Eurostat", url: "https://ec.europa.eu/" } };
const facts: DraftFacts = { hs: "030284", product: { tr: "Levrek", en: "Sea bass, fresh or chilled" }, company: "Ege Balık", buyer, market: pick };
const inLand = (country: string, x: Partial<BuyerFinding> = {}): DraftFacts => ({ ...facts, buyer: { ...buyer, country, ...x }, market: { ...pick, code: country } });

test("hazır şablon üç dilde ve her durumda bütün taslak kurallarından geçer", () => {
  const kinds: (HookKind | null)[] = [null, "origin", "privateLabel", "import", "bulk", "farmed", "wild"];
  const long = `${"kelime ".repeat(34)}son.`;
  for (const country of ["DE", "GB", "US", "NL", "TR"]) for (const hs of ["030284", "030384", "040900", "570242", "110100"]) for (const kind of kinds) for (const market of [true, false]) for (const producer of [true, false]) for (const quote of ["Private label", long]) {
    const base = inLand(country, { quote, hook: kind && { kind, quote } });
    const f = { ...base, hs, product: { tr: "Buğday unu", en: "Wheat flour" }, producer, market: market ? base.market : null };
    const d = templateDraft(f);
    assert.deepEqual(problemsOf(d, f), [], `${country} ${hs} ${kind} ${market}\n${d.subject}\n${d.body}`);
    const count = wordsIn(mainOf(d.body).join(" "));
    assert.ok(count >= WORDS.least && count <= WORDS.most && mainOf(d.body).length === 3);
  }
});

test("taslak dili: ürün adı o dilde yazılır, adı bilinmeyen ürün İngilizceye döner", () => {
  assert.equal(languageOf("DE", "040900"), "de");
  assert.equal(languageOf("DE", "110100"), "en");
  assert.equal(languageOf("FR", "040900"), "en");
  assert.equal(languageOf("TR", "040900"), "tr");
  const honey = (country: string) => templateDraft({ ...inLand(country, { quote: null }), hs: "040900" });
  assert.equal(honey("DE").subject, "Naturhonig aus der Türkei (HS 040900): Gespräch zur Belieferung");
  assert.equal(honey("GB").subject, "Natural honey from Türkiye (HS 040900): supply discussion");
  assert.equal(honey("TR").subject, "Türkiye'den doğal bal (HS 040900) tedarik görüşmesi");
  assert.doesNotMatch(honey("DE").body, /honey|doğal/i);
  const mixed = honey("DE");
  assert.ok(problemsOf({ ...mixed, body: mixed.body.replace("Wir liefern Naturhonig", "Wir liefern Natural honey") }, { ...inLand("DE", { quote: null }), hs: "040900" }).includes("karma dil"));
  assert.ok(problemsOf({ ...honey("GB"), lang: "de" }, { ...inLand("DE", { quote: null }), hs: "040900" }).includes("dil"));
});

test("taslak kuralları: uydurma iddia, rakam, adres, genel konu ve uzunluk reddedilir", () => {
  const f = inLand("GB", { quote: "Our premium sea bass, 400/600 g" }), good = templateDraft(f);
  assert.deepEqual(problemsOf(good, f), []); // "premium" alıcının kendi cümlesinde serbesttir
  const withText = (x: string) => problemsOf({ ...good, body: good.body.replace("We supply", `${x} We supply`) }, f);
  for (const claim of ["We are a leading exporter.", "Our fish is premium.", "We have ISO documents.", "We offer high capacity.", "Our facilities are modern.", "We are certified.", "We follow your product category closely.", "We monitor developments in this sector regularly."]) assert.ok(withText(claim).includes("iddia"), claim);
  assert.ok(withText("We ship 500 tonnes.").includes("rakam"));
  assert.ok(withText("See https://baska.com now.").includes("adres"));
  assert.ok(withText("Write to ali@ege.com.").includes("adres"));
  assert.ok(withText("word ".repeat(70)).some((p) => p.startsWith("uzunluk")));
  assert.ok(problemsOf({ ...good, body: ["Dear team,", "Hello.", "x", "call", "Bye"].join("\n\n") }, f).some((p) => p.startsWith("uzunluk")));
  for (const subject of ["Cooperation proposal", "Partnership proposal for sea bass (HS 030284)", "Sea bass"]) assert.ok(problemsOf({ ...good, subject }, f).includes("genel konu"), subject);
  assert.ok(problemsOf(good, inLand("GB", { quote: "Completely different sentence here" })).includes("kanca"));
});

test("taslakta bilinmeyen değer ve UN Comtrade verisi yazılmaz", () => {
  const f = { ...facts, company: null, market: null, buyer: { ...buyer, country: "AE" } };
  assert.match(templateDraft(f).body, /\[Your company\]/);
  assert.doesNotMatch(templateDraft(f).body, /According to|null|undefined|NaN/);
  assert.equal(marketSentence({ ...facts, market: { ...pick, value: 30_000 } }, "en"), "");
  assert.equal(marketSentence({ ...facts, market: { ...pick, data: "comtrade" } }, "en"), "");
  assert.doesNotMatch(marketSentence({ ...facts, market: { ...pick, shareTR: null } }, "en"), /came from/);
  // Dizin sayfasından alınan cümleye "sitenizde" diye atıf yapılmaz.
  assert.doesNotMatch(templateDraft({ ...f, buyer: { ...f.buyer, source: { ...buyer.source, kind: "external" } } }).body, /Your website|One line/);
  assert.match(templateDraft({ ...f, producer: true }).body, /a producer and exporter/);
});

test("mailto bağlantısı boş alıcıyla ve güvenli kodlanmış açılır", () => {
  const link = mailtoOf("Bal & honey?\r\nBcc: x@y.com", "Merhaba,\n\n%100 & #1 ş=ğ");
  assert.ok(link.startsWith("mailto:?subject="));
  assert.doesNotMatch(link, /[\s#]|%0D%0ABcc/i);
  const query = new URLSearchParams(link.slice("mailto:?".length));
  assert.deepEqual([...query.keys()], ["subject", "body"]);
  assert.equal(query.get("subject"), "Bal & honey? Bcc: x@y.com");
  assert.equal(query.get("body"), "Merhaba,\r\n\r\n%100 & #1 ş=ğ");
});

test("kanca ve üretici ifadesi sayfadan aynen alınır", () => {
  const text = "We offer Private Label packing for sea bass.\nCountry of origin: Turkey\nFarmed salmon from Norway.";
  assert.deepEqual(findHook(text, TERMS["030284"]), { kind: "origin", quote: "Country of origin: Turkey" });
  assert.deepEqual(findHook(text.replace("Turkey", "Greece"), TERMS["030284"]), { kind: "privateLabel", quote: "We offer Private Label packing for sea bass." });
  assert.equal(findHook("Farmed salmon from Norway, delivered daily.", TERMS["030284"]), null); // başka ürünün ayrıntısı
  assert.equal(findMaker("Hakkımızda\n1990'dan beri levrek yetiştiriciliği yapıyoruz."), "1990'dan beri levrek yetiştiriciliği yapıyoruz.");
  assert.equal(findQuote("© 2017 Dutch Gold Honey, All Rights Reserved. Site by someone\nContact us about bulk honey:", TERMS["040900"]), "Contact us about bulk honey:");
  assert.equal(findHook("Order Bulk Maple Syrup today", TERMS["040900"]), null);
  assert.equal(plainQuote("NETUNO’s Whole Branzino – also referred to as Bronzini or Mediterranean Sea Bass- is premium quality, certified and fully cleaned.", 16, TERMS["030284"]), "NETUNO’s Whole Branzino");
  assert.equal(plainQuote("We directly import sea bass.", 16), "We directly import sea bass");
  assert.equal(findHook("Private Label", TERMS["030284"]), null); // yalnızca menü yazısı
  assert.equal(findMaker("Balık ihracatı yapıyoruz."), null);
});

test("rapor: para birimleri ayrı tabloda, bilinmeyen değer sıfır değil, uyarılar yerinde", () => {
  const money = (code: string, currency: MarketPick["currency"], data: MarketPick["data"]): MarketPick => ({ ...pick, code, currency, data });
  const input = {
    lang: "tr" as const, today: new Date(2026, 11, 27), company: null, site: null, hs: "030284", product: "Levrek", provider: null, season: null, drafts: [{ ...templateDraft(facts), subject: "Düzenlenmiş konu", by: "template" as const, buyer: "p0", name: "Nordfisch", sources: [] }],
    picks: [money("US", "$", "census"), { ...money("DE", "€", "eurostat"), shareTR: null, rankTR: null }, money("GB", "£", "hmrc"), money("AE", "$", "comtrade")], buyers: [buyer, { ...buyer, id: "p1", name: "Kapalı", label: "candidate" as const, quote: null, opened: false }],
  };
  const r = buildReport(input);
  assert.deepEqual(r.markets.map((m) => [m.currency, m.rows.map((x) => x.country)]), [["€", ["Almanya"]], ["£", ["Birleşik Krallık"]], ["$", ["Amerika Birleşik Devletleri"]]]); // Comtrade satırı rapora girmez
  assert.deepEqual(r.markets[0].rows[0].cells.slice(0, 5), ["2025", "21,3 milyon €", "+%4,0", "-", "-"]);
  assert.equal(r.mode, "Önizleme");
  assert.equal(buildReport({ ...input, provider: "gemini" }).mode, "Gemini AI");
  assert.equal(r.file, "TradePilot-ihracat-raporu-030284-2026-12-27");
  assert.equal(r.company, "Doğrulanmadı");
  assert.deepEqual(r.firms.map((x) => [x.labelName, x.quote, x.person]), [["Doğrulandı", buyer.quote, "Doğrulanmadı"], ["Aday alıcı", null, "Doğrulanmadı"]]);
  assert.equal(r.drafts[0].subject, "Düzenlenmiş konu");
  assert.ok(r.notes.some((n) => /Census Bureau Data API/.test(n)) && r.notes.some((n) => /UNSD/.test(n)));
  assert.ok(!buildReport({ ...input, picks: [pick] }).notes.some((n) => /Census Bureau Data API/.test(n)));
  assert.ok(r.markets.flatMap((m) => m.rows.map((x) => x.source)).every(isSource));
});

test("Claude istemcisi: anahtar yalnızca başlıkta gider, hatada yazılmaz; duraklayan arama sürdürülür", async () => {
  const before = [globalThis.fetch, process.env.ANTHROPIC_API_KEY] as const;
  process.env.ANTHROPIC_API_KEY = "gizli-deneme";
  const sent: { headers: Record<string, string>; body: string }[] = [];
  const replies = [
    { stop_reason: "pause_turn", content: [{ type: "server_tool_use", name: "web_search", input: { query: "Wolfsbarsch Importeur" } }, { type: "web_search_tool_result", content: [{ type: "web_search_result", url: "https://a.de/" }] }] },
    { stop_reason: "end_turn", content: [{ type: "text", text: "arama notu" }, { type: "text", text: "{\"a\":1}" }] },
  ];
  try {
    globalThis.fetch = (async (_: string, init: { headers: Record<string, string>; body: string }) => { sent.push(init); return Response.json(replies[sent.length - 1]); }) as never;
    assert.deepEqual(await askClaude({ system: "s", user: "u", schema: {}, searches: 2 }), { data: { a: 1 }, found: ["https://a.de/"], queries: ["Wolfsbarsch Importeur"] });
    assert.equal(sent.length, 2);
    assert.equal(sent[0].headers["x-api-key"], "gizli-deneme");
    assert.ok(sent.every((s) => !s.body.includes("gizli-deneme")));
    assert.equal(JSON.parse(sent[1].body).messages.at(-1).role, "assistant");
    globalThis.fetch = (async () => new Response("gizli-deneme", { status: 401 })) as never;
    await assert.rejects(askClaude({ system: "", user: "", schema: {} }), (e: AiError) => e.kind === "keyRefused" && !String(e).includes("gizli"));
    globalThis.fetch = (async () => Response.json({ stop_reason: "max_tokens", content: [{ type: "text", text: "{" }] })) as never;
    await assert.rejects(askClaude({ system: "", user: "", schema: {} }), (e: AiError) => e.kind === "failed");
  } finally {
    globalThis.fetch = before[0];
    if (before[1] === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = before[1];
  }
});

const withEnv = async (values: Record<string, string | undefined>, work: () => unknown) => {
  const names = ["GEMINI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_MODEL"], before = names.map((n) => process.env[n]), fetchBefore = globalThis.fetch;
  const set = (n: string, v: string | undefined) => { if (v === undefined) delete process.env[n]; else process.env[n] = v; };
  names.forEach((n) => set(n, values[n]));
  try { await work(); } finally { names.forEach((n, i) => set(n, before[i])); globalThis.fetch = fetchBefore; }
};
const geminiReply = (data: unknown, finishReason = "STOP") => Response.json({ candidates: [{ finishReason, content: { parts: [{ text: "düşünce", thought: true }, { text: JSON.stringify(data) }] } }] });

test("sağlayıcı önceliği: önce Gemini, sonra Claude, ikisi de yoksa önizleme", async () => {
  await withEnv({ GEMINI_API_KEY: "a", ANTHROPIC_API_KEY: "b" }, () => assert.equal(chooseProvider()?.id, "gemini"));
  await withEnv({ ANTHROPIC_API_KEY: "b" }, () => assert.equal(chooseProvider()?.id, "claude"));
  await withEnv({ GEMINI_API_KEY: "  " }, () => assert.equal(chooseProvider(), null));
});

test("Gemini istemcisi: anahtar yalnızca başlıkta gider, arama aracı hiç istenmez", () => withEnv({ GEMINI_API_KEY: "gizli-deneme" }, async () => {
  const sent: { url: string; init: { headers: Record<string, string>; body: string } }[] = [];
  globalThis.fetch = (async (url: string, init: never) => { sent.push({ url, init }); return geminiReply({ a: 1 }); }) as never;
  assert.deepEqual(await askGemini({ system: "s", user: "u", schema: { type: "object" } }), { data: { a: 1 }, found: [], queries: [] });
  assert.equal(sent[0].init.headers["x-goog-api-key"], "gizli-deneme");
  assert.equal(JSON.parse(sent[0].init.body).generationConfig.responseFormat.text.mimeType, "APPLICATION_JSON");
  assert.doesNotMatch(sent[0].url + sent[0].init.body, /gizli|google_?search/i);
  await assert.rejects(askGemini({ system: "", user: "", schema: {}, searches: 3 }), AiError);
  assert.equal(sent.length, 1);
}));

test("Gemini istemcisi: model yoğunsa yedek model denenir", () => withEnv({ GEMINI_API_KEY: "x" }, async () => {
  const urls: string[] = [];
  globalThis.fetch = (async (url: string) => { urls.push(url); return urls.length === 1 ? new Response("", { status: 503 }) : geminiReply({ a: 2 }); }) as never;
  assert.deepEqual((await askGemini({ system: "", user: "", schema: {} })).data, { a: 2 });
  assert.equal(new Set(urls).size, 2);
}));

test("Gemini istemcisi: hatalar doğru türe ayrılır ve anahtarı yazmaz", () => withEnv({ GEMINI_API_KEY: "gizli-deneme" }, async () => {
  const kind = async (make: () => Response) => {
    let calls = 0;
    globalThis.fetch = (async () => { calls++; return make(); }) as never;
    const e = await askGemini({ system: "", user: "", schema: {} }).then(() => null, (x: AiError) => x);
    assert.ok(e instanceof AiError && !String(e).includes("gizli"));
    return [e.kind, calls];
  };
  const fail = (status: number, reason = "") => () => Response.json({ error: { message: "gizli-deneme", details: [{ reason }] } }, { status });
  assert.deepEqual(await kind(fail(400, "API_KEY_INVALID")), ["keyRefused", 1]);
  assert.deepEqual(await kind(fail(400)), ["failed", 1]);
  assert.deepEqual(await kind(fail(403)), ["keyRefused", 1]);
  assert.deepEqual(await kind(fail(429)), ["busy", 2]); // bir kez yeniden denenir
  assert.deepEqual(await kind(() => geminiReply({}, "MAX_TOKENS")), ["failed", 1]);
  assert.deepEqual(await kind(() => Response.json({ promptFeedback: { blockReason: "SAFETY" } })), ["failed", 1]);
}));

type Part = { value: string; cta: string };
const letterFor = (x: { marketFact: string | null }): Part => ({
  value: `${x.marketFact} Das sind Einfuhrwerte einschließlich Fracht und Versicherung und kein Preisangebot von uns.`,
  cta: "Passt Ihnen in der nächsten Woche ein Telefonat von 15 Minuten? Wenn Sie zuerst die Unterlagen sehen möchten, sende ich Ihnen gern die technische Spezifikation und die Preisliste. Wer ist in Ihrem Haus für den Einkauf dieser Ware zuständig, damit ich mich dort melden kann?",
});
const draftsWith = (change: (l: Part) => Part): Provider["ask"] => async ({ user }) => ({ found: [], queries: [], data: { drafts: (JSON.parse(user) as (Parameters<typeof letterFor>[0] & { id: string })[]).map((x) => ({ id: x.id, ...change(letterFor(x)) })) } });
const goodDraft = draftsWith((l) => l);
test("Gemini modu: arama yapılmaz, pilot liste notla kullanılır, taslağı Gemini yazar", async () => {
  const asked: (number | undefined)[] = [];
  const ai: Provider = { ...gemini, ask: (q) => { asked.push(q.searches); return goodDraft(q); } };
  const list = await collect((emit) => research({ hs: "030284", company: "Kılıç Deniz", lang: "tr" }, deps({ ai }), emit));
  assert.deepEqual(list.filter((e) => e.type === "mode"), [{ type: "mode", mode: "ai", provider: "gemini" }]);
  assert.deepEqual(asked, [undefined]);
  assert.ok(list.some((e) => e.type === "log" && e.code === "searchOff"));
  assert.ok(last(list, "buyers").buyers.every((b) => b.from === "pilot"));
  assert.equal(last(list, "drafts").drafts[0].by, "gemini");
  assert.match(last(list, "drafts").drafts[0].body, /„Wolfsbarsch frisch vom[\s\S]*im Namen von Kılıç Deniz, einem Exporteur/); // adı kod yerleştirir
  assert.ok(list.flatMap(sourcesOf).every(isSource));
});

test("yalnızca arama başarısızsa pilot listeye düşülür, yapay zekâ taslakta çalışmaya devam eder", async () => {
  const ai: Provider = { ...claude, ask: async (q) => { if (q.searches) throw new AiError("busy", "HTTP 429"); return goodDraft(q); } };
  const list = await collect((emit) => research({ hs: "030284", company: "", lang: "tr" }, deps({ ai }), emit));
  assert.equal(list.filter((e) => e.type === "mode").length, 1);
  assert.ok(list.some((e) => e.type === "log" && e.code === "searchFailed"));
  assert.equal(last(list, "drafts").drafts[0].by, "claude");
});

test("Gemini taslağı kurallara uymazsa şablona dönülür", async () => {
  const bad: ((l: Part) => Part)[] = [
    (l) => ({ ...l, cta: `${l.cta} Kapazität 750 Tonnen.` }), (l) => ({ ...l, value: `${l.value} Wir beobachten Ihren Markt.` }), (l) => ({ ...l, value: "Der Markt ist groß." }),
    (l) => ({ ...l, value: l.value.replace("12,3", "12,8") }), (l) => ({ ...l, cta: "Danke." }), (l) => ({ ...l, cta: l.cta.replace("dieser Ware", "von sea bass") }), (l) => ({ ...l, value: `${l.value} Wir schreiben als exporter.` }),
  ];
  for (const change of bad) {
    const list = await collect((emit) => research({ hs: "030284", company: "Ege", lang: "tr" }, deps({ ai: { ...gemini, ask: draftsWith(change) } }), emit));
    assert.equal(last(list, "drafts").drafts[0].by, "template", String(change));
    assert.ok(list.some((e) => e.type === "log" && e.code === "draftRejected"));
  }
});

test("dış servise giden metinden e-posta ve telefon çıkarılır", () => {
  assert.equal(withoutContacts("Ali: ali.veli@firma.com, +90 232 123 45 67. HS 030284, 400/600 g"), "Ali: [...], [...]. HS 030284, 400/600 g");
});

test("yapay zekânın önerdiği kod resmî tanımla uyuşmazsa elenir", async () => {
  assert.equal(codeFits("fresh sea bream", "Fresh or chilled Atlantic salmon \"Salmo salar\" and Danube salmon"), false);
  assert.equal(codeFits("sea bass", "Fresh or chilled fish, n.e.s."), false);
  assert.equal(codeFits("wheat flour", "Wheat or meslin flour"), true);
  assert.equal(codeFits("bluefin tuna", "Fresh or chilled Atlantic and Pacific bluefin tunas"), true);
  assert.equal(codeFits("fresh fish", "Fresh or chilled fish, n.e.s."), false);
  const names: Record<string, string> = { "030214": "Fresh or chilled Atlantic salmon", "110100": "Wheat or meslin flour" };
  const products: Deps["products"] = async (q) => (names[q] ? [{ hs: q, tr: names[q], en: names[q] }] : []);
  const ask: Provider["ask"] = async () => ({ found: [], queries: [], data: { company: "", summary: "", products: [
    { name: "Çipura", english: "sea bream", quote: "AKDENİZ ÇİPURASI", hs: ["030214"] }, { name: "Un", english: "wheat flour", quote: "BUĞDAY UNU", hs: ["030214", "110100"] },
  ] } });
  const list = await collect((emit) => analyseSite({ url: "", text: "AKDENİZ ÇİPURASI ve BUĞDAY UNU", lang: "tr" }, deps({ products, ai: { ...gemini, ask } }), emit));
  assert.deepEqual(last(list, "hs").options.map((o) => o.hs), ["030285", "110100"]);
});

test("büyük harfli Türkçe metinde de ürün bulunur", async () => {
  assert.deepEqual((await matchHs("AKDENİZ ÇİPURASI\nSOMON ALABALIK", "", noProducts)).map((o) => o.hs).sort(), ["030211", "030285"]);
  assert.equal(findQuote("AKDENİZ ÇİPURASI", TERMS["030285"]), "AKDENİZ ÇİPURASI");
});

// ---------- Yetenek bazlı sağlayıcı seçimi ----------
test("sağlayıcı görevin yeteneğine göre seçilir: canlı arama Gemini'ye hiç verilmez", async () => {
  const picks = () => [availableProviders().map((p) => p.id), chooseProvider(["siteAnalysis", "analysis"])?.id, chooseProvider(["drafting"])?.id, chooseProvider(["webResearch"])?.id];
  assert.equal(gemini.can.webResearch, false);
  await withEnv({ GEMINI_API_KEY: "a" }, () => assert.deepEqual(picks(), [["gemini"], "gemini", "gemini", undefined]));
  await withEnv({ ANTHROPIC_API_KEY: "b" }, () => assert.deepEqual(picks(), [["claude"], "claude", "claude", "claude"]));
  await withEnv({ GEMINI_API_KEY: "a", ANTHROPIC_API_KEY: "b" }, () => assert.deepEqual(picks(), [["gemini", "claude"], "gemini", "gemini", "claude"]));
  await withEnv({}, () => assert.deepEqual(picks(), [[], undefined, undefined, undefined]));
});

type Fail = { gemini?: AiError; search?: AiError; claudeText?: AiError };
const pair = (fail: Fail = {}) => {
  const asked: string[] = [];
  const g: Provider = { ...gemini, ask: async (q) => { asked.push(q.searches ? "gemini:arama" : "gemini:metin"); if (fail.gemini) throw fail.gemini; return goodDraft(q); } };
  const c: Provider = { ...claude, ask: async (q) => {
    asked.push(q.searches ? "claude:arama" : "claude:metin");
    if (!q.searches) { if (fail.claudeText) throw fail.claudeText; return goodDraft(q); }
    if (fail.search) throw fail.search;
    return { data: { terms: [], companies: [{ name: "Deutsche See Nord", country: "DE", url: "https://deutschesee-nord.de/fisch" }] }, found: ["https://deutschesee-nord.de/fisch"], queries: ["Wolfsbarsch Importeur"] };
  } };
  return { asked, ai: [g, c] as Provider[] };
};
const run = async (ai: Deps["ai"]) => collect((emit) => research({ hs: "030284", company: "Ege", lang: "tr" }, deps({ ai }), emit));
const modes = (l: AgentEvent[]) => l.filter((e) => e.type === "mode");
const codes = (l: AgentEvent[]) => l.flatMap((e) => (e.type === "log" ? [e.code] : []));

test("ikisi birden: aramayı Claude, taslağı Gemini yapar; pilot ile canlı firma ayrılır", async () => {
  const { asked, ai } = pair(), list = await run(ai);
  assert.deepEqual(asked, ["claude:arama", "gemini:metin"]);
  assert.deepEqual(modes(list), [{ type: "mode", mode: "ai", provider: "gemini", search: "claude" }]);
  const { buyers } = last(list, "buyers");
  assert.deepEqual(buyers.filter((b) => b.from === "search").map((b) => b.name), ["Deutsche See Nord"]);
  assert.ok(buyers.some((b) => b.from === "pilot"));
  assert.equal(codes(list).includes("searchOff"), false);
  assert.equal(last(list, "drafts").drafts[0].by, "gemini");
  const { firms } = buildReport({ lang: "tr", today: new Date(), company: null, site: null, hs: "030284", product: "x", provider: "gemini", picks: [], season: null, buyers, drafts: [] });
  assert.ok(firms.every((f, i) => f.country.includes(buyers[i].from === "pilot" ? "pilot kayıt" : "canlı araştırma")));
});

test("yalnızca Gemini aramayı denemez ve bunu yazar, yalnızca Claude her işi yapar", async () => {
  const one = pair(), g = await run(one.ai[0]);
  assert.deepEqual([one.asked, codes(g).includes("searchOff"), last(g, "buyers").buyers.every((b) => b.from === "pilot")], [["gemini:metin"], true, true]);
  const two = pair(), c = await run([two.ai[1]]);
  assert.deepEqual([two.asked, modes(c)], [["claude:arama", "claude:metin"], [{ type: "mode", mode: "ai", provider: "claude" }]]);
  assert.deepEqual(modes(await run([])), [{ type: "mode", mode: "demo", reason: "noKey" }]);
});

test("arama hatası sessiz kalmaz: pilot listeye düşüldüğü yazılır, metin işleri sürer", async () => {
  for (const kind of ["busy", "failed", "keyRefused"] as const) {
    const { asked, ai } = pair({ search: new AiError(kind, "x") }), list = await run(ai);
    assert.deepEqual([asked, codes(list).includes("searchFailed")], [["claude:arama", "gemini:metin"], true], kind);
    assert.ok(last(list, "buyers").buyers.every((b) => b.from === "pilot"));
    assert.equal(last(list, "drafts").drafts[0].by, "gemini");
    const end = modes(list).at(-1);
    assert.deepEqual(end, { type: "mode", mode: "ai", provider: "gemini", ...(kind !== "keyRefused" && { search: "claude" }) });
  }
});

test("Gemini yoğunsa ücretli sağlayıcıya geçilmez, anahtarı reddedilirse yok sayılıp Claude kullanılır", async () => {
  const busy = pair({ gemini: new AiError("busy", "HTTP 429", 429) }), a = await run(busy.ai);
  assert.deepEqual(busy.asked, ["claude:arama", "gemini:metin"]);
  assert.deepEqual([modes(a).at(-1), last(a, "drafts").drafts[0].by], [{ type: "mode", mode: "demo", reason: "busy", status: 429 }, "template"]);
  const refused = pair({ gemini: new AiError("keyRefused", "HTTP 403", 403) }), b = await run(refused.ai);
  assert.deepEqual(refused.asked, ["claude:arama", "gemini:metin", "claude:metin"]);
  assert.deepEqual([modes(b).at(-1), last(b, "drafts").drafts[0].by], [{ type: "mode", mode: "ai", provider: "claude" }, "claude"]);
  const both = pair({ gemini: new AiError("keyRefused", "x"), search: new AiError("keyRefused", "x") }), c = await run(both.ai);
  assert.deepEqual([modes(c).at(-1), last(c, "drafts").drafts[0].by], [{ type: "mode", mode: "demo", reason: "keyRefused" }, "template"]);
});

test("Claude araması HTTP 200 içinde hata dönerse 'sonuç yok' sanılmaz", () => withEnv({ ANTHROPIC_API_KEY: "x" }, async () => {
  const answer = (...content: unknown[]) => { globalThis.fetch = (async () => Response.json({ stop_reason: "end_turn", content: [...content.map((c) => ({ type: "web_search_tool_result", content: c })), { type: "text", text: "{}" }] })) as never; return askClaude({ system: "", user: "", schema: {}, searches: 2 }); };
  const error = (error_code: string) => ({ type: "web_search_tool_result_error", error_code });
  await assert.rejects(answer(error("unavailable")), (e: AiError) => e.kind === "failed");
  await assert.rejects(answer(error("too_many_requests")), (e: AiError) => e.kind === "busy");
  assert.deepEqual((await answer([])).found, []); // gerçekten sonuç yok
  assert.deepEqual((await answer([{ url: "https://a.de/" }], error("max_uses_exceeded"))).found, ["https://a.de/"]); // bulunanlar atılmaz
}));

test("firma türü yalnızca firmanın kendisi için yazdığı cümleden okunur", () => {
  const type = (s: string) => findBusinessType(s)?.type ?? null;
  for (const [s, want] of [
    ["We are a leading importer of fresh fish.", "Importer"], ["We directly import sea bass from several countries.", "Importer"], ["Wir sind ein Importeur von Honig.", "Importer"], ["Doğrudan ithal ediyoruz ve dağıtıyoruz.", "Importer"],
    ["We are a family-run seafood wholesaler in Hull.", "Wholesaler"], ["Wir sind Großhändler für Fisch.", "Wholesaler"], ["We distribute chilled fish nationwide.", "Distributor"],
    ["We are one of the largest producers of sea bass.", "Producer"], ["We process and pack fish in Urk.", "Processor"], ["We are a seafood trading company.", "Seafood trader"], ["We are an online retailer of honey.", "Retailer"],
  ] as const) assert.equal(type(s), want, s);
  for (const s of [
    "Fresh sea bass, 400/600 g", "Sea bass from Turkey, in stock now.", "Germany is one of the largest importers of honey.", "Our customers are mainly importers, retailers and wholesalers.",
    "We are a trusted supplier to importers and wholesalers.", "We do not import our fish.", "We are not an importer.", "Are you an importer?", "Import regulations apply to honey.", "Imported",
  ]) assert.equal(type(s), null, s);
  assert.equal(findBusinessType("Welcome.\nWe are an importer of honey.")!.quote, "We are an importer of honey.");
});

test("müşteriyi anlatan kelime firmanın rolü sayılmaz", () => {
  assert.equal(findRole("Our customers are mainly importers and wholesalers."), null);
  assert.equal(findRole("We supply to importers."), null);
  assert.equal(findRole("We are an importer of fish."), "importer");
  assert.equal(findRole("Our clients are importers. Seafood Wholesale since 1980"), "Wholesale");
});

test("canlı bulunan firmanın türü sayfadan okunur; satmak ithalatçı yapmaz, pilot kaydın türü değişmez", async () => {
  const site = (sentence: string): OpenPage => async (url) => page(`<title>Nordfisch</title><p>Wolfsbarsch frisch auf Eis aus der Türkei.</p><p>${sentence}</p>`, url);
  const found = async (sentence: string, by: Partial<Provider> = {}) => {
    const ask: Provider["ask"] = async (q) => (q.searches ? { data: { terms: ["wolfsbarsch"], companies: [{ name: "Nordfisch", country: "DE", url: "https://nordfisch.de/bass" }] }, queries: [], found: ["https://nordfisch.de/bass"] } : { data: {}, queries: [], found: [] });
    const list = await collect((emit) => research({ hs: "030284", company: "Ege", lang: "tr" }, deps({ ai: { ...claude, ask, ...by }, open: site(sentence) }), emit));
    return last(list, "buyers").buyers;
  };
  const sells = (await found("Jetzt im Shop kaufen.")).find((b) => b.name === "Nordfisch")!;
  assert.deepEqual([sells.businessType, sells.evidenceDescription, sells.researchMethod], ["Unknown", null, "live_web_research"]);
  assert.match(sells.productRelevance!.tr, /Wolfsbarsch/);
  assert.match(sells.lastVerifiedDate!, /^\d{4}-\d{2}-\d{2}$/);
  const all = await found("Wir importieren Fisch aus Griechenland."), nord = all.find((b) => b.name === "Nordfisch")!;
  assert.deepEqual([nord.businessType, nord.evidenceDescription], ["Importer", { tr: "Wir importieren Fisch aus Griechenland.", en: "Wir importieren Fisch aus Griechenland." }]);
  const pilots = all.filter((b) => b.from === "pilot");
  assert.deepEqual(pilots.filter((b) => b.businessType === "Importer").map((b) => b.name), ["Fag Trading"]);
  const { firms } = buildReport({ lang: "tr", today: new Date(), company: null, site: null, hs: "030284", product: "x", provider: "claude", picks: [], season: null, buyers: all, drafts: [] });
  const firm = (name: string) => firms.find((f) => f.name === name)!;
  assert.deepEqual([firm("Nordfisch").typeName, firm("Fag Trading").typeName, firm("Netuno USA Inc.").typeName], ["İthalatçı", "İthalatçı", "Toptancı"]);
  assert.match(firm("Nordfisch").evidence!, /"Wir importieren Fisch aus Griechenland\."/);
});

test("açılamayan veya firmanın olmayan sayfadan tür çıkarılmaz, tarih boş kalır", () => {
  const [b] = acceptFound({ companies: [{ name: "Nordfisch", country: "DE", url: "https://nordfisch.de/bass" }] }, ["https://nordfisch.de/bass"], ["DE"]);
  assert.deepEqual([b.businessType, b.productRelevance, b.evidenceDescription, b.lastVerifiedDate, b.researchMethod], ["Unknown", null, null, null, "live_web_research"]);
});
