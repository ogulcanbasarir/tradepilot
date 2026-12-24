// US Census: gerçek cevap örnekleriyle (24.12.2026'da alındı, 0303.84 dondurulmuş levrek). Ağa çıkılmaz, gerçek anahtar kullanılmaz.
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { GET } from "../app/api/providers/route";
import { censusProvider } from "../lib/providers/census";
import { comparable } from "../lib/providers/comparable";
import type { TradeQuery, TradeRecord } from "../lib/providers/types";
import { SourceError } from "../lib/types";
import { json } from "./fixtures";

const real = globalThis.fetch, oldKey = process.env.CENSUS_API_KEY;
let asked: URL[] = [];
const reply = (make: (url: URL) => Response) => { asked = []; globalThis.fetch = (async (u: string) => { asked.push(new URL(u)); return make(new URL(u)); }) as typeof fetch; };
beforeEach(() => { process.env.CENSUS_API_KEY = "test-anahtari"; });
afterEach(() => { globalThis.fetch = real; if (oldKey === undefined) delete process.env.CENSUS_API_KEY; else process.env.CENSUS_API_KEY = oldKey; });

// Yıllık ithalat, 2025: ülke, GEN_VAL, GEN_CIF, CON_VAL, CON_CIF, GEN_QY1, CON_QY1
const YEAR = `5460 4895 4896 4895 4896 863 863|5520 4045 4202 4045 4202 742 742|5700 911569 1021104 470650 572669 177257 101650|5800 3534 3741 3534 3741 442 442
5830 576668 599205 576668 599205 119543 119543|3370 331412 340212 331412 340212 96904 96904|4210 806271 810570 0 0 105332 0|4700 63450 63578 0 0 12847 0
4710 19750 20850 19750 20850 2645 2645|4840 282169 360891 282169 360891 24352 24352|4890 5617874 5822078 4738772 4933474 720490 620842
- 8686460 9116372 6496718 6905185 1282360 988926|1220 10722 10938 10722 10938 1769 1769|2010 54101 54107 54101 54107 19174 19174`.split(/[|\n]/).map((l) => l.split(" "));
const annual = (change: (row: string[]) => string[] | null = (r) => r) => [
  ["CTY_CODE", "UNIT_QY1", "GEN_VAL_YR", "GEN_CIF_YR", "CON_VAL_YR", "CON_CIF_YR", "GEN_QY1_YR", "GEN_QY1_YR_FLAG", "CON_QY1_YR", "CON_QY1_YR_FLAG", "SUMMARY_LVL", "COMM_LVL", "I_COMMODITY", "time"],
  ...YEAR.map(([c, gv, gc, cv, cc, gq, cq]) => change([c, "KG", gv, gc, cv, cc, gq, "-", cq, "-", "DET", "HS10", "0303840000", "2025-12"])).filter((r) => r !== null),
];
// Aylık ihracat, Haziran 2025: ülke, DF, değer, kg (değeri sıfır olan satırlar çıkarıldı)
const EXPORTS = "- - 269138 5422|1220 - 38673 1224|2010 - 136678 2142|2774 - 3457 75|2779 - 90330 1981|- 1 98242 2189|1220 1 4455 133|2774 1 3457 75|2779 1 90330 1981|- 2 170896 3233|1220 2 34218 1091|2010 2 136678 2142".split("|").map((l) => l.split(" "));
const monthlyExports = [["CTY_CODE", "DF", "UNIT_QY1", "ALL_VAL_MO", "QTY_1_MO", "QTY_1_MO_FLAG", "SUMMARY_LVL", "COMM_LVL", "E_COMMODITY", "time"],
  ...EXPORTS.map(([c, df, v, q]) => [c, df, "KG", v, q, "-", "DET", "HS10", "0303840000", "2025-06"])];

const ask = (change: Partial<TradeQuery> = {}): TradeQuery => ({ hs6: "030384", reporters: ["US"], partners: "all", flow: "import", freq: "A", from: "2025-01-01", to: "2025-01-01", ...change });
const pick = (list: TradeRecord[], partner: string, detail: string, valuation: string) => list.find((r) => r.partner === partner && r.flowDetail === detail && r.valuation === valuation)!;
const isFormat = (e: unknown) => e instanceof SourceError && e.kind === "format";

test("Census ithalat: dört ölçü ayrı kayıt olur, değerler kaynakla aynı", async () => {
  reply(() => json(annual()));
  const { records, missing } = await censusProvider.fetch(ask());
  assert.equal(records.length, 13 * 4);
  assert.deepEqual(missing, []);
  assert.equal(pick(records, "TR", "general_imports", "CUSTOMS").value, 5617874);
  assert.equal(pick(records, "TR", "general_imports", "CIF").value, 5822078);
  assert.equal(pick(records, "TR", "imports_for_consumption", "CUSTOMS").value, 4738772);
  assert.equal(pick(records, "TR", "imports_for_consumption", "CIF").value, 4933474);
  const tr = pick(records, "TR", "general_imports", "CUSTOMS");
  assert.deepEqual(tr.quantity, { amount: 720490, unit: "KG" });
  assert.deepEqual([tr.currency, tr.partnerBasis, tr.period.start, tr.netWeightKg, tr.grossWeightKg], ["USD", "origin", "2025-01-01", null, null]);
  assert.equal(pick(records, "NL", "imports_for_consumption", "CUSTOMS").value, 0); // kaynağın kendi sıfırı
  assert.equal(records.some((r) => r.partner === "WORLD"), false);
});

test("Census ihracat: toplam, yerli ve yeniden ihracat ayrı, değerleme FAS", async () => {
  reply(() => json(monthlyExports));
  const { records } = await censusProvider.fetch(ask({ flow: "export", freq: "M", from: "2025-06-01", to: "2025-06-01", partners: ["CA", "WORLD"] }));
  assert.deepEqual(records.map((r) => [r.partner, r.flowDetail, r.valuation, r.value, r.quantity?.amount, r.partnerBasis]).sort(), [
    ["CA", "domestic_exports", "FAS", 4455, 133, "destination"], ["CA", "re_exports", "FAS", 34218, 1091, "destination"], ["CA", "total", "FAS", 38673, 1224, "destination"],
    ["WORLD", "domestic_exports", "FAS", 98242, 2189, "destination"], ["WORLD", "re_exports", "FAS", 170896, 3233, "destination"], ["WORLD", "total", "FAS", 269138, 5422, "destination"],
  ]);
});

test("Census sorgusu: her yıl için aralık ayı, 10 haneli kodlar, yalnızca ülke satırları", async () => {
  reply((u) => (u.searchParams.get("time") === "2025-12" ? json(annual()) : new Response(null, { status: 204 })));
  const { records } = await censusProvider.fetch(ask({ from: "2024-01-01", to: "2026-01-01" }));
  assert.deepEqual(asked.map((u) => u.searchParams.get("time")).sort(), ["2024-12", "2025-12", "2026-12"]);
  assert.deepEqual([asked[0].searchParams.get("I_COMMODITY"), asked[0].searchParams.get("COMM_LVL"), asked[0].searchParams.get("SUMMARY_LVL")], ["030384*", "HS10", "DET"]);
  assert.deepEqual([...new Set(records.map((r) => r.period.start))], ["2025-01-01"]); // yayımlanmayan yıl için kayıt üretilmez
  reply(() => new Response(null, { status: 204 }));
  assert.deepEqual((await censusProvider.fetch(ask())).missing, ["US"]);
});

test("Census: miktarı bilinmeyen veya birimi karışan üründe miktar null", async () => {
  reply(() => json(annual((r) => [r[0], "-", ...r.slice(2, 7), "M", r[8], "M", ...r.slice(10)])));
  assert.equal((await censusProvider.fetch(ask())).records.every((r) => r.quantity === null && r.value !== null), true);
  const split = annual(), at = split.findIndex((r) => r[0] === "4890"), whole = split[at];
  // Türkiye satırı iki on haneli koda bölünür; toplam aynı kalır, birimler farklıdır.
  split.splice(at, 1, [...whole], whole.map((v, i) => (i === 1 ? "NO" : i === 12 ? "0303840010" : i >= 2 && i <= 6 || i === 8 ? "0" : v)));
  split[at + 1][2] = "1"; split[at][2] = "5617873";
  reply(() => json(split));
  const tr = pick((await censusProvider.fetch(ask())).records, "TR", "general_imports", "CUSTOMS");
  assert.deepEqual([tr.value, tr.quantity], [5617874, null]);
});

test("Census: bozuk, eksik veya başka ürüne ait cevap reddedilir", async () => {
  const wrong: unknown[] = [
    { error: "x" }, annual((r) => (r[0] === "4890" ? null : r)), annual((r) => (r[0] === "-" ? null : r)),
    annual((r) => r.map((v) => (v === "0303840000" ? "0302840000" : v))), annual((r) => r.map((v) => (v === "2025-12" ? "2024-12" : v))),
    annual((r) => (r[0] === "4890" ? ["9999", ...r.slice(1)] : r)), annual((r) => (r[0] === "4890" ? [r[0], r[1], "yok", ...r.slice(3)] : r)),
  ];
  for (const body of wrong) { reply(() => json(body)); await assert.rejects(censusProvider.fetch(ask()), isFormat); }
  reply(() => new Response("<html>Invalid Key</html>"));
  await assert.rejects(censusProvider.fetch(ask()), isFormat);
});

test("Census: anahtar yoksa istek gitmez, hata yazısında anahtar görünmez", async () => {
  reply(() => new Response("", { status: 500 }));
  await assert.rejects(censusProvider.fetch(ask()), (e: Error) => !e.message.includes("test-anahtari"));
  delete process.env.CENSUS_API_KEY;
  reply(() => json(annual()));
  await assert.rejects(censusProvider.fetch(ask()), { kind: "source" });
  assert.equal(asked.length, 0);
});

test("Census kapsamı", () => {
  for (const change of [{}, { freq: "M", from: "2025-01-01", to: "2026-12-01" }, { flow: "export" }, { from: "2017-01-01" }] as Partial<TradeQuery>[]) assert.equal(censusProvider.covers(ask(change)), true, JSON.stringify(change));
  for (const change of [{ reporters: ["DE"] }, { hs6: "0303" }, { from: "2016-01-01" }, { from: "2025-06-01", to: "2025-06-01" }, { freq: "M", from: "2023-01-01", to: "2025-01-01" }, { partners: [] }] as Partial<TradeQuery>[]) assert.equal(censusProvider.covers(ask(change)), false, JSON.stringify(change));
});

test("Census gümrük değeri, CIF ile karşılaştırılmaz; genel ithalat ile tüketim için ithalat da", async () => {
  reply(() => json(annual()));
  const { records } = await censusProvider.fetch(ask());
  const customs = pick(records, "TR", "general_imports", "CUSTOMS");
  assert.deepEqual(comparable(customs, pick(records, "TR", "general_imports", "CIF")), { ok: false, reason: "valuation" });
  assert.deepEqual(comparable(customs, pick(records, "TR", "imports_for_consumption", "CUSTOMS")), { ok: false, reason: "flowDetail" });
  assert.deepEqual(comparable(customs, pick(records, "CN", "general_imports", "CUSTOMS")), { ok: true });
});

test("deneme adresi yayında kapalı", async () => {
  const env = process.env as Record<string, string | undefined>, before = env.NODE_ENV;
  env.NODE_ENV = "production";
  try {
    reply(() => json(annual()));
    assert.equal((await GET(new Request("http://x/api/providers?source=us_census&hs=030384&reporter=US&from=2025-01-01&to=2025-01-01"))).status, 404);
    assert.equal(asked.length, 0);
  } finally { if (before === undefined) delete env.NODE_ENV; else env.NODE_ENV = before; }
});
