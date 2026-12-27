// UN Comtrade. Satırlar 25.12.2026'da canlı cevaptan alındı: 0302.84, taze levrek. Ağa çıkılmaz, gerçek anahtar kullanılmaz.
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { GET as marketApi } from "../app/api/market/route";
import { evaluate } from "../lib/analysis";
import { isCountry } from "../lib/calc";
import { buildComtradeDetail } from "../lib/comtrade";
import { COMTRADE, countryName, MARKETS } from "../lib/countries";
import { TEXT } from "../lib/i18n";
import { getMarket } from "../lib/market";
import { comtradeProvider } from "../lib/providers/comtrade";
import type { TradeQuery } from "../lib/providers/types";
import { SourceError } from "../lib/types";
import { json, network } from "./fixtures";

const real = globalThis.fetch, oldKey = process.env.COMTRADE_API_KEY;
const shared = globalThis as typeof globalThis & { tradepilotHttp?: { comtradeSlot?: number; answered: Map<string, number> } };
const TODAY = new Date(2026, 11, 25);
beforeEach(() => {
  process.env.COMTRADE_API_KEY = "test-anahtari";
  shared.tradepilotHttp!.comtradeSlot = 0; // testler birbirinin sırasını beklemesin
  shared.tradepilotHttp!.answered.clear();
  mock.method(console, "error", () => {});
});
afterEach(() => { mock.restoreAll(); globalThis.fetch = real; if (oldKey === undefined) delete process.env.COMTRADE_API_KEY; else process.env.COMTRADE_API_KEY = oldKey; });

// ülke, değer, net kg, net kg BM tahmini mi, miktar, miktar tahmini mi
type Line = [number, number, number, boolean, number, boolean];
const KW24: Line[] = [[0, 29192681, 3737243.329, true, 3737243.329, true], [251, 15955, 2042.557, true, 2042.557, true], [300, 34941, 4473.142, true, 4473.142, true], [724, 419500, 53704.337, true, 53704.337, true],
  [784, 169374, 21683.238, true, 21683.238, true], [792, 28551136, 3655112.82, true, 3655112.82, true], [818, 1775, 227.235, true, 227.235, true]];
const KW25: Line[] = [[0, 28309898.772, 1937102.88, false, 3158211.147, true], [300, 32810.566, 1335.96, false, 3660.299, true], [579, 27354.104, 2104.92, false, 3051.584, true],
  [724, 195926.79, 11200, false, 21857.308, true], [792, 28050488.399, 1915942, false, 3129271.703, true], [818, 3318.912, 6520, false, 370.253, true]];
const CA25: Line[] = ([[0, 13745214.541, 1106306], [28, 90629.574, 2997], [32, 52636.572, 1998], [144, 36520.416, 3189], [152, 9916.326, 600], [196, 23525.328, 1917], [300, 8977110.9, 706987], [392, 1250.238, 60], [490, 21076.374, 767],
  [504, 2860.195, 112], [528, 1819.623, 85], [620, 18797.329, 805], [724, 2179796.154, 182645], [788, 1298765.426, 135864], [792, 978809.199, 65187], [804, 7078.68, 269], [842, 44622.208, 2824]] as const).map(([p, v, kg]) => [p, v, kg, false, kg, false]);

const rows = (reporterCode: number, year: number, lines: Line[], type: "cif" | "fob" = "cif") => lines.map(([partnerCode, value, netWgt, est, qty, qtyEst]) => ({
  typeCode: "C", freqCode: "A", period: String(year), reporterCode, flowCode: "M", partnerCode, partner2Code: 0, classificationCode: "H6", cmdCode: "030284", customsCode: "C00", mosCode: "0", motCode: 0,
  qtyUnitCode: 8, qty, isQtyEstimated: qtyEst, netWgt, isNetWgtEstimated: est, cifvalue: type === "cif" ? value : null, fobvalue: type === "fob" ? value : null, primaryValue: value, isAggregate: partnerCode === 0,
}));
type Row = ReturnType<typeof rows>[number];
const reply = (data: Row[]) => json({ elapsedTime: "0.05 secs", count: data.length, data, error: "" });
let asked: { url: URL; headers: Record<string, string> }[] = [];
const net = (make: () => Response) => { asked = []; globalThis.fetch = (async (u: string, init?: RequestInit) => { asked.push({ url: new URL(u), headers: (init?.headers ?? {}) as Record<string, string> }); return make(); }) as typeof fetch; };
const ask = (change: Partial<TradeQuery> = {}): TradeQuery => ({ hs6: "030284", reporters: ["KW"], partners: "all", flow: "import", freq: "A", from: "2024-01-01", to: "2025-01-01", ...change });
const isFormat = (e: unknown) => e instanceof SourceError && e.kind === "format";
const kuwait = () => [...rows(414, 2024, KW24), ...rows(414, 2025, KW25)];

test("Comtrade: değer kaynakla aynı, dolar ve CIF; tek sorgu gider, anahtar adreste değil başlıkta", async () => {
  net(() => reply(kuwait()));
  const { records, missing } = await comtradeProvider.fetch(ask());
  assert.equal(asked.length, 1);
  const p = asked[0].url.searchParams;
  assert.deepEqual([p.get("reporterCode"), p.get("period"), p.get("partner2Code"), p.get("customsCode"), p.get("motCode"), p.get("flowCode")], ["414", "2024,2025", "0", "C00", "0", "M"]);
  assert.doesNotMatch(asked[0].url.href, /test-anahtari/);
  assert.equal(asked[0].headers["Ocp-Apim-Subscription-Key"], "test-anahtari");
  assert.deepEqual([missing, records.length, records.some((r) => r.partner === "WORLD")], [[], 11, false]);
  const tr = records.find((r) => r.partner === "TR" && r.period.start === "2025-01-01")!;
  assert.deepEqual([tr.value, tr.netWeightKg, tr.valuation, tr.currency, tr.partnerBasis, tr.tradeSystem], [28050488.399, 1915942, "CIF", "USD", "unknown", "unknown"]);
});

test("BM'nin tahmin ettiği ağırlık kullanılmaz: null kalır, kilo fiyatı çıkmaz", async () => {
  net(() => reply(kuwait()));
  const { records } = await comtradeProvider.fetch(ask());
  const old = records.filter((r) => r.period.start === "2024-01-01");
  assert.equal(old.every((r) => r.netWeightKg === null && r.missingReason === "not_available" && r.value! > 0), true);
  const d = buildComtradeDetail(records, "", TODAY);
  assert.deepEqual([d.year, d.price!.toFixed(2), d.series[0].price, d.series[0].tonnes], [2025, "14.61", null, null]);
  assert.deepEqual(d.suppliers[0].prices.map((v) => v && v.toFixed(2)), [null, "14.64"]);
  assert.deepEqual(d.warnings, [{ type: "noQuantity" }]);
});

test("çift sayım: ikinci ortak, rejim veya taşıma kırılımı ve tekrar eden satır reddedilir", async () => {
  const [world, first] = rows(414, 2025, KW25);
  const extra: Partial<Row>[] = [{ partner2Code: 528 }, { customsCode: "C01" }, { motCode: 2100 }, { mosCode: "1" }, {}];
  for (const change of extra) {
    net(() => reply([...kuwait(), { ...first, ...change }]));
    await assert.rejects(comtradeProvider.fetch(ask()), isFormat, JSON.stringify(change));
  }
  net(() => reply(rows(414, 2025, KW25).filter((r) => r.partnerCode !== 724))); // bir ülke eksik
  await assert.rejects(comtradeProvider.fetch(ask()), isFormat);
  net(() => reply(rows(414, 2025, KW25).filter((r) => r !== world && r.partnerCode !== 0))); // dünya toplamı yok
  await assert.rejects(comtradeProvider.fetch(ask()), isFormat);
});

test("eski yıllarda toplam kodu sonunda boşlukla gelir, satır yine toplamdır", async () => {
  const lines: Line[] = ([[0, 1211846, 95994], [251, 11829, 748], [300, 100145, 5456], [724, 59720, 3808], [792, 1038697, 85194], [818, 1455, 788]] as const).map(([p, v, kg]) => [p, v, kg, false, kg, false]);
  net(() => reply([...rows(414, 2018, lines).map((r) => ({ ...r, mosCode: "0 ", classificationCode: "H5" })), ...rows(414, 2025, KW25)])); // Kuveyt 2018, canlı cevap
  const { records } = await comtradeProvider.fetch(ask({ from: "2018-01-01" }));
  const old = records.filter((r) => r.period.start === "2018-01-01");
  assert.deepEqual([old.reduce((sum, r) => sum + r.value!, 0), old[0].product.version], [1211846, 2017]);
});

test("yeni HS baskısına geç geçen ülkenin yılı kabul edilir ve baskısı yazılır, bilinmeyen baskı reddedilir", async () => {
  const lines: Line[] = ([[0, 482909.66, 60536.317], [144, 1516, 190.042], [300, 3068.8, 384.697], [528, 14786.669, 1853.619], [788, 2657.067, 333.083], [792, 460881.124, 57774.876]] as const).map(([p, v, kg]) => [p, v, kg, true, kg, true]);
  const saudi = rows(682, 2018, lines).map((r) => ({ ...r, classificationCode: "H4" })); // Suudi Arabistan 2018, canlı cevap
  net(() => reply(saudi));
  const { records } = await comtradeProvider.fetch(ask({ reporters: ["SA"], from: "2018-01-01" }));
  assert.deepEqual([...new Set(records.map((r) => r.product.version))], [2012]);
  net(() => reply(saudi.map((r) => ({ ...r, classificationCode: "S4" }))));
  await assert.rejects(comtradeProvider.fetch(ask({ reporters: ["SA"], from: "2018-01-01" })), isFormat);
});

test("başka sorguya ait veya yarım gelen cevap reddedilir", async () => {
  const wrong = [json({ count: 99, data: kuwait(), error: "" }), json({ count: 0, data: [], error: "bozuk" }), json([]), reply(rows(784, 2025, KW25)), reply(rows(414, 2023, KW25)), reply(kuwait().map((r) => ({ ...r, cmdCode: "030384" })))];
  for (const body of wrong) {
    net(() => body);
    await assert.rejects(comtradeProvider.fetch(ask()), isFormat);
  }
});

test("Kanada FOB bildirir: tür ekrana taşınır; ayrılmamış bölge ülke sayılmaz", async () => {
  net(() => reply(rows(124, 2025, CA25, "fob")));
  const { records } = await comtradeProvider.fetch(ask({ reporters: ["CA"] }));
  const d = buildComtradeDetail(records, "", TODAY);
  assert.deepEqual([d.valuation, d.currency, Math.round(d.value!), d.price!.toFixed(2), d.suppliers[0].code], ["FOB", "$", 13745215, "12.42", "GR"]);
  assert.equal(records.some((r) => r.partner === "C490"), true);
  assert.equal(isCountry("C490"), false);
  assert.match(countryName("C490", "tr"), /ayrılmamış/);
  assert.match(countryName("C899", "en"), /Not specified/);
});

test("CIF ve FOB yıllar aynı seride birleşmez, eski veri uyarısı doğru zamanda çıkar", async () => {
  net(() => reply([...rows(414, 2024, KW24, "fob"), ...rows(414, 2025, KW25)]));
  const mixed = buildComtradeDetail((await comtradeProvider.fetch(ask())).records, "", TODAY);
  assert.deepEqual([mixed.series.map((s) => s.year), mixed.change], [[2025], null]);
  net(() => reply(rows(414, 2023, KW25)));
  const { records } = await comtradeProvider.fetch(ask({ from: "2018-01-01" }));
  const old = (today: Date) => buildComtradeDetail(records, "", today).warnings.some((w) => w.type === "oldRecord");
  assert.deepEqual([old(TODAY), old(new Date(2025, 2, 1)), old(new Date(2024, 11, 1))], [true, false, false]);
  assert.deepEqual([buildComtradeDetail([], "", TODAY).year, buildComtradeDetail([], "", TODAY).value], [null, null]); // kayıt yok: sıfır değil
});

test("sonradan eklenen 10 ülke listede ve doğru BM koduyla sorulur; Güney Afrika FOB bildirir", async () => {
  const added = { CN: "156", IN: "699", BR: "76", MX: "484", AU: "36", ID: "360", ZA: "710", EG: "818", MA: "504", UA: "804" };
  for (const [country, code] of Object.entries(added)) {
    shared.tradepilotHttp!.comtradeSlot = 0;
    net(() => reply([]));
    assert.deepEqual((await comtradeProvider.fetch(ask({ reporters: [country] }))).missing, [country]); // kayıt yok: boş döner, sıfır yazılmaz
    assert.equal(asked[0].url.searchParams.get("reporterCode"), code);
    assert.ok(MARKETS.includes(country) && countryName(country, "tr") !== country, country);
  }
  net(() => reply(rows(710, 2025, [[0, 315264.758, 52950, false, 52950, false], [480, 315264.758, 52950, false, 52950, false]], "fob"))); // canlı cevap
  const d = buildComtradeDetail((await comtradeProvider.fetch(ask({ reporters: ["ZA"] }))).records, "", TODAY);
  assert.deepEqual([d.valuation, d.year, d.suppliers.map((s) => s.code), d.price!.toFixed(2)], ["FOB", 2025, ["MU"], "5.95"]);
});

test("kapsam: tek ülke, yalnızca denenmiş ülkeler; Rusya listede yok", async () => {
  net(() => reply([]));
  assert.equal(comtradeProvider.covers(ask()), true);
  for (const change of [{ reporters: ["KW", "CA"] }, { reporters: ["RU"] }, { reporters: ["DE"] }, { flow: "export" }, { freq: "M" }, { hs6: "0302" }] as Partial<TradeQuery>[]) {
    assert.equal(comtradeProvider.covers(ask(change)), false, JSON.stringify(change));
    await assert.rejects(comtradeProvider.fetch(ask(change)));
  }
  assert.equal(asked.length, 0);
  assert.deepEqual([MARKETS.includes("RU"), Object.keys(COMTRADE).every((c) => MARKETS.includes(c)), new Set(MARKETS).size], [false, true, MARKETS.length]);
});

// Diğer kaynaklar sahte ağdan, Comtrade gerçek satırlardan gelir.
const withUn = (un: () => Response = () => reply(kuwait())) => {
  const seen = network(), others = globalThis.fetch;
  let count = 0;
  globalThis.fetch = (async (u: string) => (String(u).includes("comtradeapi.un.org") ? (count++, un()) : others(u))) as typeof fetch;
  return { seen, count: () => count };
};

test("ekran: dolar rakamı AB tablosuna girmez, Türkiye ihracatı sürer, eski ekranlar Comtrade'e gitmez", async () => {
  const n = withUn();
  const m = await getMarket("030284", "KW", "sell");
  assert.deepEqual([n.count(), m.source, m.currency, m.valuation, m.missing], [1, "comtrade", "$", "CIF", []]);
  assert.equal(m.exports!.rows.find((r) => r.code === "KW")!.value, 16173487);
  assert.ok(m.exports!.rows.some((r) => r.code === "RU"));
  assert.equal(m.markets!.rows.some((r) => r.code === "KW" || r.currency === "$"), false);
  assert.equal(m.markets!.total, 258938448);
  assert.deepEqual(evaluate(m).map((x) => x.type).includes("size"), false);
  for (const country of ["DE", "GB"]) for (const mode of ["sell", "buy"] as const) {
    const other = withUn();
    const page = await getMarket("030284", country, mode);
    assert.deepEqual([other.count(), "valuation" in page], [0, false]);
  }
});

test("ekran: anahtar yoksa veya sınır dolduysa nedeni söylenir, anahtar cevaba sızmaz", async () => {
  const page = async () => { const r = await marketApi(new Request("http://x/api/market?hs=030284&country=KW&mode=sell")); return [r.status, await r.text()] as const; };
  withUn(() => json({ message: "Access denied" }, 401));
  const refused = await page();
  assert.deepEqual([refused[0], JSON.parse(refused[1]).error], [503, "noKeyComtrade"]);
  assert.doesNotMatch(refused[1], /test-anahtari/);
  const full = withUn(() => json({}, 403));
  assert.equal(JSON.parse((await page())[1]).error, "busy");
  assert.equal(JSON.parse((await page())[1]).error, "busy");
  assert.equal(full.count(), 1); // sınır dolunca kaynağa yeniden gidilmez
  delete process.env.COMTRADE_API_KEY;
  assert.equal(JSON.parse((await page())[1]).error, "noKeyComtrade");
});

test("istekler en az bir saniye arayla gider, saklanan cevap beklemez", async () => {
  const times: number[] = [];
  globalThis.fetch = (async () => { times.push(Date.now()); return reply(kuwait()); }) as typeof fetch;
  await Promise.all([comtradeProvider.fetch(ask()), comtradeProvider.fetch(ask({ from: "2023-01-01" }))]);
  assert.ok(times[1] - times[0] >= 1000);
  const start = Date.now();
  await comtradeProvider.fetch(ask());
  assert.ok(Date.now() - start < 500);
});

test("ekran yazıları CIF, FOB ve aynayla doldurmama kuralını iki dilde de söyler", () => {
  for (const t of [TEXT.tr, TEXT.en]) {
    assert.match(t.unBasis.FOB, /FOB[\s\S]*(hariç|not included)/);
    assert.match(t.method.comtrade, /doldurulmaz|never filled in/);
    assert.doesNotMatch(t.unExportsNote("X"), /CIF/); // Kanada CIF bildirmez
    assert.match(t.oldRecord(2023), /2023/);
  }
});
