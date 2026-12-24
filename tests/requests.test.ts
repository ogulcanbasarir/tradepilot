// İstek yönetimi: kaynağa giden isteklerin sırası, 429 sonrası bekleme ve ziyaretçi sınırı. Ağa çıkılmaz.
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { GET as products } from "../app/api/products/route";
import { GET as market } from "../app/api/market/route";
import { createCatalog } from "../lib/catalog";
import { getJson, inTurn, PAUSE, pauseOf } from "../lib/http";
import { createLimit, visitorOf } from "../lib/rateLimit";
import { SourceError } from "../lib/types";

const realFetch = globalThis.fetch;
const START = Date.UTC(2027, 0, 1);
let now = START;
let calls: string[] = [];
let active = 0, most = 0;
let answer: (url: string) => Response = () => new Response("", { status: 500 });

const json = (value: unknown) => new Response(JSON.stringify({ value }));
const limited = () => new Response("", { status: 429 });
const names = (url: string) => {
  const digit = url.match(/startswith\(Hs6Code,'(\d)'/)?.[1];
  return digit === "0" ? [{ Hs6Code: "030284", Hs6Description: "Fresh or chilled sea bass", Hs4Description: "Fish, fresh or chilled" }] : [];
};
const healthy = (url: string) => {
  if (url.includes("/Commodity?")) return json(names(url));
  if (url.includes("LastMonth")) return json([{ LastMonth: 202610 }]);
  return json(url.includes("Hs6Code,'0'") ? [{ Commodity: { Hs6Code: "030389" } }] : []);
};
// Arkada süren istekler bitene kadar bekler.
async function settle() {
  for (let quiet = 0, seen = -1; quiet < 5; ) {
    await new Promise((done) => setTimeout(done, 5));
    quiet = active === 0 && calls.length === seen ? quiet + 1 : 0;
    seen = calls.length;
  }
}

beforeEach(() => {
  now = Math.floor(now / 1000) * 1000 + 60 * PAUSE; // önceki testin beklemesi geçmiş olsun
  calls = [];
  active = most = 0;
  mock.method(Date, "now", () => now);
  mock.method(console, "error", () => {});
  globalThis.fetch = (async (input: string) => {
    const url = decodeURIComponent(String(input));
    calls.push(url);
    most = Math.max(most, ++active);
    await new Promise((done) => setImmediate(done));
    active--;
    return answer(url);
  }) as typeof fetch;
});
afterEach(() => {
  mock.restoreAll();
  globalThis.fetch = realFetch;
});

test("ilk aramada HMRC'ye aynı anda en fazla 3 istek gider, sonraki arama hiç istek göndermez", async () => {
  answer = healthy;
  const search = createCatalog();
  assert.equal((await search("sea bass", ""))[0].hs, "030284");
  await settle();
  assert.equal(calls.length, 21);
  assert.equal(most, 3);
  assert.equal((await search("030284", ""))[0].noRecentTrade, true); // işaretler arkadan geldi
  assert.equal(calls.length, 21);
});

test("HMRC 429 dönünce yeni aramalar istek göndermez, arama Türkçe adlarla çalışır", async () => {
  answer = limited;
  const search = createCatalog();
  assert.equal((await search("levrek", "")).some((p) => p.hs === "030284"), true);
  await settle();
  const first = calls.length;
  assert.ok(first <= 3, `ilk denemede ${first} istek`);
  for (const text of ["lev", "levr", "levre", "levrek", "çipura"]) await search(text, "");
  await settle();
  assert.equal(calls.length, first);
});

test("bekleme bitince katalog kendini tamamlar", async () => {
  answer = limited;
  const search = createCatalog();
  assert.equal((await search("030284", ""))[0].noRecentTrade, undefined);
  await settle();
  answer = healthy;
  now += PAUSE + 1;
  await search("levrek", ""); // eldeki listeyle hemen cevap verir, yükleme arkada başlar
  await settle();
  assert.equal((await search("030284", ""))[0].noRecentTrade, true);
  assert.equal(calls.filter((url) => url.includes("/Commodity?")).length >= 10, true);
});

test("yalnızca ticaret işaretleri alınamazsa adlar yeniden istenmez, işaretler sonra tamamlanır", async () => {
  answer = (url) => (url.includes("/Commodity?") ? healthy(url) : new Response("", { status: 500 }));
  const search = createCatalog();
  assert.equal((await search("sea bass", ""))[0].noRecentTrade, undefined); // bilinmiyorsa işaret konmaz
  await settle();
  answer = healthy;
  calls = [];
  now += PAUSE + 1;
  await search("sea bass", "");
  await settle();
  assert.equal(calls.some((url) => url.includes("/Commodity?")), false);
  assert.equal((await search("sea bass", ""))[0].noRecentTrade, true);
});

test("HMRC 429 yalnızca HMRC'yi durdurur, saklanmış cevaplar beklemede de okunur", async () => {
  const busy = (e: unknown) => e instanceof SourceError && e.kind === "busy";
  answer = () => json([]);
  await getJson("hmrc", "https://ornek/saklanan", 3600);
  answer = limited;
  await assert.rejects(getJson("hmrc", "https://ornek/a", 3600), busy);
  answer = () => json([]);
  calls = [];
  await assert.rejects(getJson("hmrc", "https://ornek/b", 3600), busy);
  assert.equal(calls.length, 0);
  await getJson("hmrc", "https://ornek/saklanan", 3600);
  await getJson("eurostat", "https://ornek/c", 3600);
  now += PAUSE + 1;
  await getJson("hmrc", "https://ornek/b", 3600);
  assert.equal(calls.length, 3);
});

test("bekleme süresi: kaynağın istediği süre kullanılır, bir dakikadan az on dakikadan çok olmaz", () => {
  assert.equal(pauseOf(null, now), PAUSE);
  assert.equal(pauseOf("bozuk", now), PAUSE);
  assert.equal(pauseOf("5", now), PAUSE);
  assert.equal(pauseOf("120", now), 120_000);
  assert.equal(pauseOf(new Date(now + 180_000).toUTCString(), now), 180_000);
  assert.equal(pauseOf("86400", now), 600_000);
});

test("inTurn sonuçları sırayla verir", async () => {
  assert.deepEqual(await inTurn([3, 1, 2], 2, async (n) => n * 10), [30, 10, 20]);
});

test("ziyaretçi sınırı: aşan istek geri çevrilir, bir dakika sonra yeniden açılır", () => {
  const limit = createLimit(2);
  assert.deepEqual([limit("a", 0), limit("a", 1), limit("a", 30_000), limit("b", 30_000)], [null, null, 30, null]);
  assert.equal(limit("a", 60_000), null);
});

test("ziyaretçinin uydurduğu adres yerine ara sunucunun yazdığı kullanılır", () => {
  assert.equal(visitorOf(new Request("http://x", { headers: { "x-forwarded-for": "1.1.1.1, 2.2.2.2" } })), "2.2.2.2");
});

test("iki API de sınırı aşınca 429 ve bekleme süresi döner", async () => {
  answer = healthy;
  for (const [route, most, path] of [[products, 120, "/api/products?q="], [market, 60, "/api/market?hs=x"]] as const) {
    const ask = () => route(new Request(`http://x${path}`, { headers: { "x-forwarded-for": "9.9.9.9" } }));
    for (let i = 0; i < most; i++) assert.notEqual((await ask()).status, 429);
    const refused = await ask();
    assert.equal(refused.status, 429);
    assert.equal(refused.headers.get("retry-after"), "60");
    assert.deepEqual(await refused.json(), { error: "tooMany" });
  }
  await settle(); // katalog arkada yükleniyor, gerçek ağ geri gelmeden bitmeli
});
