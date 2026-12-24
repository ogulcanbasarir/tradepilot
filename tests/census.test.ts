// US Census: gerçek cevap örnekleriyle (24.12.2026'da alındı, 0303.84 dondurulmuş levrek). Ağa çıkılmaz, gerçek anahtar kullanılmaz.
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { GET as marketApi } from "../app/api/market/route";
import { GET } from "../app/api/providers/route";
import { evaluate } from "../lib/analysis";
import { buildUsDetail } from "../lib/census";
import { CENSUS_NOTICE, TEXT } from "../lib/i18n";
import { getMarket } from "../lib/market";
import { summaryOf } from "../lib/summary";
import { censusProvider } from "../lib/providers/census";
import { comparable } from "../lib/providers/comparable";
import type { TradeQuery, TradeRecord } from "../lib/providers/types";
import { SourceError } from "../lib/types";
import { json, network } from "./fixtures";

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
  reply(() => json(annual()));
  const { records } = await censusProvider.fetch(ask({ from: "2024-01-01", to: "2026-01-01" }));
  assert.equal(asked.length, 1);
  assert.deepEqual([asked[0].searchParams.get("time"), asked[0].searchParams.get("MONTH")], ["from 2024-12 to 2026-12", "12"]);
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
  await assert.rejects(censusProvider.fetch(ask()), { kind: "noKey" });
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

// Bir satırı iki on haneli koda böler: ilk kod toplamdan kalanı, ikinci kod verilen parçayı taşır.
const cut = (country: string, part: number[], unit: string) => annual().flatMap((r) => (r[0] !== country ? [r] : [
  r.map((v, i) => { const at = [2, 3, 4, 5, 6, 8].indexOf(i); return at < 0 ? v : String(Number(v) - part[at]); }),
  r.map((v, i) => { const at = [2, 3, 4, 5, 6, 8].indexOf(i); return i === 1 ? unit : i === 12 ? "0303840090" : at < 0 ? v : String(part[at]); }),
]));

test("Census: birimi aynı alt kodlar toplanır, birimi farklı olanlar hiç toplanmaz", async () => {
  const part = [100000, 110000, 100000, 110000, 5000, 5000];
  reply(() => json(cut("4890", part, "KG")));
  assert.deepEqual(pick((await censusProvider.fetch(ask())).records, "TR", "general_imports", "CIF").quantity, { amount: 720490, unit: "KG" });
  reply(() => json(cut("4890", part, "NO")));
  const mixed = (await censusProvider.fetch(ask())).records;
  assert.equal(pick(mixed, "TR", "general_imports", "CIF").quantity, null);
  assert.deepEqual(pick(mixed, "CN", "general_imports", "CIF").quantity, { amount: 177257, unit: "KG" }); // diğer ülkeler etkilenmez
  // Değeri sıfır ama miktarı olan farklı birimli satır da toplama karışamaz.
  reply(() => json(cut("4890", [0, 0, 0, 0, 5000, 5000], "NO")));
  assert.equal(pick((await censusProvider.fetch(ask())).records, "TR", "general_imports", "CIF").quantity, null);
});

const detail = async (body: unknown = annual()) => { reply(() => json(body)); const r = await censusProvider.fetch(ask()); return buildUsDetail(r.records, r.fetchedAt); };

test("ABD ekranı: ana rakam genel ithalatın CIF değeri, ölçüler ayrı", async () => {
  const d = await detail();
  assert.deepEqual([d.source, d.currency, d.year, d.value], ["census", "$", 2025, 9116372]);
  const tr = d.suppliers[0];
  assert.deepEqual([tr.code, tr.value, tr.tonnes, tr.share!.toFixed(1), tr.price!.toFixed(2)], ["TR", 5822078, 720.49, "63.9", "8.08"]);
  assert.equal(d.suppliers.reduce((sum, s) => sum + s.value, 0), 9116372);
  assert.deepEqual(d.measures!.map((m) => [m.flowDetail, m.valuation, m.value, m.fromTR]), [
    ["general_imports", "CIF", 9116372, 5822078], ["general_imports", "CUSTOMS", 8686460, 5617874],
    ["imports_for_consumption", "CIF", 6905185, 4933474], ["imports_for_consumption", "CUSTOMS", 6496718, 4738772],
  ]);
  assert.deepEqual(d.warnings, [{ type: "redactedQuantity" }]);
});

test("ABD ekranı: kilogram dışındaki birim kiloya çevrilmez", async () => {
  const d = await detail(annual((r) => r.map((v) => (v === "KG" ? "DOZ" : v))));
  assert.equal(d.price, null);
  assert.equal(d.suppliers.every((s) => s.tonnes === null && s.price === null), true);
  assert.deepEqual(d.warnings, [{ type: "otherUnit", unit: "DOZ" }]);
});

test("ABD ekranı: karışık birimli büyük tedarikçi varsa ortalama fiyat verilmez", async () => {
  const d = await detail(cut("4890", [100000, 110000, 100000, 110000, 5000, 5000], "NO"));
  assert.equal(d.price, null);
  assert.equal(d.suppliers.find((s) => s.code === "TR")!.tonnes, null);
  assert.equal(d.suppliers.find((s) => s.code === "CN")!.tonnes, 177.257);
  assert.equal(d.warnings.some((w) => w.type === "priceCoverage"), true);
});

test("ABD ekranı: Sırbistan diğer kaynaklarla aynı kodla gelir", async () => {
  const d = await detail(annual((r) => (r[0] === "5520" ? ["4801", ...r.slice(1)] : r)));
  assert.equal(d.suppliers.some((s) => s.code === "XS") && !d.suppliers.some((s) => s.code === "RS"), true);
});

// Eurostat ve HMRC sahte ağdan, Census gerçek örnekten gelir.
const withUs = (us: () => Response = () => json(annual())) => {
  const seen = network(), others = globalThis.fetch;
  let census = 0;
  globalThis.fetch = (async (u: string) => (String(u).includes("api.census.gov") ? (census++, us()) : others(u))) as typeof fetch;
  return { seen, census: () => census };
};

test("ABD ile AB/Birleşik Krallık rakamları aynı tabloya, toplama veya sıralamaya girmez", async () => {
  withUs();
  for (const country of ["DE", "GB"]) for (const mode of ["sell", "buy"] as const) {
    const net = withUs();
    const m = await getMarket("030284", country, mode);
    assert.equal(net.census(), 0); // diğer ekranlar ABD'yi beklemez
    assert.equal(m.measures, undefined);
    assert.equal(JSON.stringify(m.markets ?? {}).includes("$"), false);
    assert.equal(m.markets?.rows.some((r) => r.code === "US") ?? false, false);
  }
});

const usRows = () => annual((r) => r.map((v) => (v === "0303840000" ? "0302840000" : v))); // yalnızca akışı sınamak için kod değiştirildi

test("ABD sayfası: satış ve alım ayrı, karşılaştırma tablosunda dolar satırı yok", async () => {
  withUs(() => json(usRows()));
  const sell = await getMarket("030284", "US", "sell"), buy = await getMarket("030284", "US", "buy");
  assert.deepEqual([sell.source, sell.currency, sell.value, buy.value], ["census", "$", 9116372, 9116372]);
  assert.ok(sell.markets && !sell.sources && buy.sources && !buy.markets);
  assert.deepEqual([...new Set(sell.markets.rows.map((r) => r.currency))], ["€", "£"]);
  assert.equal(sell.markets.total, 258938448); // AB toplamı değişmedi
  assert.equal(sell.markets.rows.filter((r) => r.share !== null).every((r) => r.currency === "€"), true);
  const types = [evaluate(sell).map((x) => x.type), evaluate(buy).map((x) => x.type)];
  assert.ok(types[0].includes("position") && !types[0].includes("size")); // "AB'nin en büyük 5 ithalatçısı" kuralı ABD'ye uygulanmaz
  assert.ok(types[1].includes("cheapest") && !types[1].includes("position"));
  assert.match(summaryOf(sell, "tr").join(" "), /9,1 milyon \$/);
  assert.doesNotMatch(JSON.stringify([summaryOf(sell, "tr"), summaryOf(buy, "tr")]), /€|£|doğrudan/);
});

test("ABD sayfası: anahtar yoksa nedeni söylenir, yan kaynak çökerse sayfa açılır", async () => {
  withUs(() => json(usRows()));
  const page = () => marketApi(new Request("http://x/api/market?hs=030284&country=US&mode=sell"));
  assert.equal((await page()).status, 200);
  withUs(); // sahte Eurostat ve HMRC 030384'ü bilmez, yalnızca Census cevap verir
  const log = console.error;
  console.error = () => {};
  const alone = await getMarket("030384", "US", "sell").finally(() => { console.error = log; });
  assert.deepEqual([alone.value, alone.markets, alone.missing], [9116372, null, ["eurostat", "hmrc", "turkiye"]]);
  delete process.env.CENSUS_API_KEY;
  const res = await page();
  assert.deepEqual([res.status, (await res.json()).error], [503, "noKey"]);
});

test("Census'un zorunlu metni ve değerleme bilgisi iki dilde de var", () => {
  assert.equal(CENSUS_NOTICE, "This product uses the Census Bureau Data API but is not endorsed or certified by the Census Bureau.");
  for (const t of [TEXT.tr, TEXT.en]) {
    assert.ok(t.source("census", null, "", 2025).includes(CENSUS_NOTICE));
    assert.match(t.basis + t.partner.census, /CIF/);
    assert.match(t.method.census, /FAS/);
  }
});

test("ABD sayfası: AB üyesi alternatif kaynak olarak önerilmez, AB dışındaki ülke önerilir", async () => {
  withUs(() => json(usRows()));
  const m = await getMarket("030284", "US", "buy");
  const row = { value: 1, change: null, price: 5, shareHere: null };
  m.sources = { year: 2025, total: 100, price: 5, rows: [{ ...row, code: "HR", share: 60 }, { ...row, code: "MA", share: 30 }] };
  const other = (x: typeof m) => evaluate(x).find((f) => f.type === "alternative");
  assert.equal((other(m) as { code: string }).code, "MA");
  assert.equal((other({ ...m, source: "eurostat", country: "DE" }) as { code: string }).code, "HR"); // diğer ekranların kuralı değişmedi
});
