// Bütün akış: sahte ağ cevaplarıyla (gerçek rakamlar) hata ve birleştirme davranışı
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { GET } from "../app/api/market/route";
import { EU } from "../lib/countries";
import { getMarket } from "../lib/market";
import { SourceError } from "../lib/types";
import { DE_BASS, germanBass, jsonStat, ukCountries, ukMonths } from "./fixtures";

const real = globalThis.fetch;
const log = console.error;
beforeEach(() => { console.error = () => {}; });
afterEach(() => { globalThis.fetch = real; console.error = log; });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", date: "Thu, 24 Dec 2026 16:00:00 GMT" } });
const importers = () => jsonStat({ reporter: EU, partner: ["WORLD"], product: ["030284"], indicators: ["VALUE_IN_EUROS"], time: ["2024", "2025"] },
  ({ reporter, time }) => (reporter === "DE" ? DE_BASS.WORLD[0][time === "2025" ? 7 : 6] : reporter === "IT" ? (time === "2025" ? 237658694 : 198644412) : null));

type Kind = "detail" | "importers" | "month" | "uk";
function network(answer: Partial<Record<Kind, () => Response | Promise<Response>>> = {}) {
  const seen: Kind[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = decodeURIComponent(String(input));
    const kind: Kind = url.includes("eurostat") ? (url.includes("reporter=") ? "detail" : "importers") : url.includes("LastMonth") ? "month" : "uk";
    seen.push(kind);
    if (answer[kind]) return answer[kind]!();
    if (kind === "detail") return json(germanBass());
    if (kind === "importers") return json(importers());
    if (kind === "month") return json({ value: [{ LastMonth: 202610 }] });
    if (url.includes("eq 'TR'")) return json({ value: [] });
    if (url.includes("SuppressionIndex")) return json(url.includes("ge 202501") ? ukCountries() : { value: [] });
    return json(ukMonths([2024, 2025]));
  }) as typeof fetch;
  return seen;
}
const kindOf = async (work: Promise<unknown>) => work.then(() => "sonuç", (e) => (e instanceof SourceError ? e.kind : "beklenmeyen"));
const TOO_BIG = { error: [{ status: 413, label: "EXTRACTION_TOO_BIG: The requested extraction is too big" }] };

test("Almanya sayfası: iki kaynak birleşir, para birimleri karışmaz", async () => {
  network();
  const m = await getMarket("030284", "DE");
  assert.equal(m.value, 21279754);
  assert.deepEqual(m.importers.map((i) => [i.code, i.currency]), [["IT", "€"], ["DE", "€"], ["GB", "£"]]);
  assert.equal(m.importers[2].value, 50513036);
  assert.deepEqual(m.missing, []);
});

test("Birleşik Krallık sayfası", async () => {
  network();
  const m = await getMarket("030284", "GB");
  assert.equal(m.source, "hmrc");
  assert.equal(m.value, 50513036);
  assert.equal(m.importers.at(-1)!.value, 50513036);
  assert.ok(!m.warnings.some((w) => w.type === "descriptionMismatch"));
});

test("yan kaynak çökerse ana veri yine gösterilir ve eksik bildirilir", async () => {
  network({ importers: () => json({}, 503) });
  const a = await getMarket("030284", "DE");
  assert.equal(a.value, 21279754);
  assert.deepEqual(a.missing, ["eurostat"]);
  network({ uk: () => json({}, 500) });
  const b = await getMarket("030284", "DE");
  assert.deepEqual(b.missing, ["hmrc"]);
  assert.ok(!b.importers.some((i) => i.code === "GB"));
});

test("hatalar türüne göre ayrılır, hiçbirinde rakam üretilmez", async () => {
  network({ detail: () => json(TOO_BIG, 413), importers: () => json(TOO_BIG, 413) });
  assert.equal(await kindOf(getMarket("030284", "DE")), "noProduct");
  network({ detail: () => json({}, 429) });
  assert.equal(await kindOf(getMarket("030284", "DE")), "busy");
  network({ detail: () => json({}, 500) });
  assert.equal(await kindOf(getMarket("030284", "DE")), "source");
  network({ detail: () => { throw new TypeError("ağ yok"); } });
  assert.equal(await kindOf(getMarket("030284", "DE")), "source");
  network({ detail: () => new Response("<html>bakım</html>") });
  assert.equal(await kindOf(getMarket("030284", "DE")), "format");
});

test("kaynak başka ürünün verisini dönerse reddedilir", async () => {
  network();
  assert.equal(await kindOf(getMarket("123456", "DE")), "format");
});

test("Birleşik Krallık'ta tanınmayan kod: ürün yok denir", async () => {
  network({ importers: () => json(TOO_BIG, 413), uk: () => json({ value: [] }) });
  assert.equal(await kindOf(getMarket("123456", "GB")), "noProduct");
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
