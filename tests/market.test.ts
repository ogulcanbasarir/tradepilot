// Bütün akış: sahte ağ cevaplarıyla (gerçek rakamlar) hata ve birleştirme davranışı
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { GET } from "../app/api/market/route";
import { evaluate } from "../lib/analysis";
import { EU } from "../lib/countries";
import { getMarket } from "../lib/market";
import { SourceError } from "../lib/types";
import { DE_BASS, germanBass, jsonStat, ukRows } from "./fixtures";

const real = globalThis.fetch;
const log = console.error;
beforeEach(() => { console.error = () => {}; });
afterEach(() => { globalThis.fetch = real; console.error = log; });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", date: "Thu, 24 Dec 2026 16:00:00 GMT" } });
const PAIR = ["VALUE_IN_EUROS", "QUANTITY_IN_100KG"];
const markets = () => jsonStat({ reporter: EU, partner: ["WORLD", "TR"], product: ["030284"], indicators: PAIR, time: ["2024", "2025"] },
  ({ reporter, partner, indicators, time }) => {
    if (indicators !== "VALUE_IN_EUROS") return null;
    if (partner === "TR") return reporter === "DE" ? DE_BASS.TR[0][time === "2025" ? 7 : 6] : null;
    return reporter === "DE" ? DE_BASS.WORLD[0][time === "2025" ? 7 : 6] : reporter === "IT" ? (time === "2025" ? 237658694 : 198644412) : null;
  });
// AB geneli satırları örnek rakamdır, yalnızca akışı sınar.
const sources = () => jsonStat({ reporter: ["EU27_2020"], partner: ["INT_EU27_2020", "EXT_EU27_2020", "GR", "TR", "MA"], product: ["030284"], indicators: PAIR, time: ["2024", "2025"] },
  ({ partner, indicators }) => ({ INT_EU27_2020: 500, EXT_EU27_2020: 500, GR: 500, TR: 400, MA: 100 })[partner]! / (indicators === "VALUE_IN_EUROS" ? 1 : 1000));

type Kind = "detail" | "markets" | "sources" | "month" | "uk";
function network(answer: Partial<Record<Kind, () => Response | Promise<Response>>> = {}) {
  const seen: Kind[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = decodeURIComponent(String(input));
    const kind: Kind = url.includes("eurostat") ? (url.includes("reporter=EU27_2020") ? "sources" : url.includes("reporter=") ? "detail" : "markets") : url.includes("LastMonth") ? "month" : "uk";
    seen.push(kind);
    if (answer[kind]) return answer[kind]!();
    if (kind === "detail") return json(germanBass());
    if (kind === "markets") return json(markets());
    if (kind === "sources") return json(sources());
    if (kind === "month") return json({ value: [{ LastMonth: 202610 }] });
    return json(ukRows([2024, 2025]));
  }) as typeof fetch;
  return seen;
}
const kindOf = async (work: Promise<unknown>) => work.then(() => "sonuç", (e) => (e instanceof SourceError ? e.kind : "beklenmeyen"));
const TOO_BIG = { error: [{ status: 413, label: "EXTRACTION_TOO_BIG: The requested extraction is too big" }] };

test("Almanya sayfası: iki kaynak birleşir, para birimleri karışmaz", async () => {
  network();
  const m = await getMarket("030284", "DE", "sell");
  assert.equal(m.value, 21279754);
  assert.deepEqual(m.markets!.rows.map((i) => [i.code, i.currency]), [["IT", "€"], ["DE", "€"], ["GB", "£"]]);
  assert.equal(m.markets!.rows[2].value, 50513036);
  assert.deepEqual(m.missing, []);
});

test("Birleşik Krallık sayfası", async () => {
  network();
  const m = await getMarket("030284", "GB", "sell");
  assert.equal(m.source, "hmrc");
  assert.equal(m.value, 50513036);
  assert.equal(m.markets!.rows.at(-1)!.value, 50513036);
  assert.ok(!m.warnings.some((w) => w.type === "descriptionMismatch"));
});

test("yan kaynak çökerse ana veri yine gösterilir ve eksik bildirilir", async () => {
  network({ markets: () => json({}, 503) });
  const a = await getMarket("030284", "DE", "sell");
  assert.equal(a.value, 21279754);
  assert.deepEqual(a.missing, ["eurostat"]);
  network({ uk: () => json({}, 500) });
  const b = await getMarket("030284", "DE", "sell");
  assert.deepEqual(b.missing, ["hmrc"]);
  assert.ok(!b.markets!.rows.some((i) => i.code === "GB"));
});

test("hatalar türüne göre ayrılır, hiçbirinde rakam üretilmez", async () => {
  network({ detail: () => json(TOO_BIG, 413), markets: () => json(TOO_BIG, 413) });
  assert.equal(await kindOf(getMarket("030284", "DE", "sell")), "noProduct");
  network({ detail: () => json({}, 429) });
  assert.equal(await kindOf(getMarket("030284", "DE", "sell")), "busy");
  network({ detail: () => json({}, 500) });
  assert.equal(await kindOf(getMarket("030284", "DE", "sell")), "source");
  network({ detail: () => { throw new TypeError("ağ yok"); } });
  assert.equal(await kindOf(getMarket("030284", "DE", "sell")), "source");
  network({ detail: () => new Response("<html>bakım</html>") });
  assert.equal(await kindOf(getMarket("030284", "DE", "sell")), "format");
});

test("kaynak başka ürünün verisini dönerse reddedilir", async () => {
  network();
  assert.equal(await kindOf(getMarket("123456", "DE", "sell")), "format");
});

test("Birleşik Krallık'ta tanınmayan kod: ürün yok denir", async () => {
  network({ markets: () => json(TOO_BIG, 413), uk: () => json({ value: [] }) });
  assert.equal(await kindOf(getMarket("123456", "GB", "sell")), "noProduct");
});

test("API: geçersiz istek kaynağa hiç gitmez", async () => {
  const seen = network();
  const ask = async (q: string) => { const r = await GET(new Request(`http://localhost/api/market?${q}`)); return [r.status, (await r.json()).error]; };
  assert.deepEqual(await ask("hs=1&country=DE"), [400, "badRequest"]);
  assert.deepEqual(await ask("hs=030284&country=XX"), [400, "badRequest"]);
  assert.deepEqual(await ask("hs=999999&country=DE"), [400, "unsupported"]);
  assert.equal(seen.length, 0);
  network({ detail: () => json({}, 429) });
  assert.deepEqual(await ask("hs=030284&country=DE"), [503, "busy"]);
});

test("satış ve alım farklı sorgular gönderir ve farklı sonuç verir", async () => {
  const sellSeen = network();
  const sell = await getMarket("030284", "DE", "sell");
  assert.deepEqual([...new Set(sellSeen)].sort(), ["detail", "markets", "month", "uk"]);
  const buySeen = network();
  const buy = await getMarket("030284", "DE", "buy");
  assert.deepEqual([...new Set(buySeen)].sort(), ["detail", "sources"]);

  assert.ok(sell.markets && !sell.sources);
  assert.ok(buy.sources && !buy.markets);
  assert.deepEqual(buy.sources.rows.map((r) => r.code), ["GR", "TR", "MA"]);
  assert.equal(buy.sources.rows[1].shareHere!.toFixed(2), "0.76"); // Almanya'daki pay, Almanya'nın kendi toplamıyla
  assert.equal(buy.sources.rows[2].shareHere, null); // Almanya'da kaydı yok

  const [a, b] = [evaluate(sell).map((x) => x.type), evaluate(buy).map((x) => x.type)];
  assert.ok(a.includes("position") && a.includes("size") && !a.includes("cheapest"));
  assert.ok(b.includes("cheapest") && b.includes("alternative") && !b.includes("position"));
  // Ortak olan tek şey seçilen ülkenin kendi ithalatıdır, o iki modda da aynıdır.
  assert.equal(sell.value, buy.value);
});

test("alım: Eurostat'ın AB geneli gelmezse ana analiz yine çalışır", async () => {
  network({ sources: () => json({}, 503) });
  const m = await getMarket("030284", "DE", "buy");
  assert.equal(m.value, 21279754);
  assert.equal(m.sources, null);
  assert.deepEqual(m.missing, ["eurostat"]);
});

test("API: işlem türü denetlenir, verilmezse satış sayılır", async () => {
  network();
  const ask = async (q: string) => { const r = await GET(new Request(`http://localhost/api/market?hs=030284&country=DE${q}`)); return [r.status, (await r.json()).mode]; };
  assert.deepEqual(await ask("&mode=buy"), [200, "buy"]);
  assert.deepEqual(await ask(""), [200, "sell"]);
  assert.deepEqual(await ask("&mode=rent"), [400, undefined]);
});
