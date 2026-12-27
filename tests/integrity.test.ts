// Veri bütünlüğü: eksik gözlem sıfır sayılmaz, eksik toplam tam gibi gösterilmez. Buradaki rakamlar kuralı sınayan örneklerdir. Ağa çıkılmaz.
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { GET as marketApi } from "../app/api/market/route";
import { seasonOf } from "../lib/ai/agent";
import { completenessOf } from "../lib/completeness";
import { buildDetail as yearlyDetail } from "../lib/detail";
import { buildDetail, buildMarkets, buildSources, parseJsonStat } from "../lib/eurostat";
import { buildUkDetail, type Row } from "../lib/hmrc";
import { TEXT } from "../lib/i18n";
import { getMarket } from "../lib/market";
import { turkiyeToRussia } from "../lib/mirror";
import { buildMonthly } from "../lib/monthly";
import type { TradeRecord } from "../lib/providers/types";
import { buildExports } from "../lib/turkiye";
import { json, jsonStat, network } from "./fixtures";

const real = globalThis.fetch;
beforeEach(() => { mock.method(console, "error", () => {}); });
afterEach(() => { mock.restoreAll(); globalThis.fetch = real; });
const TODAY = new Date(2026, 11, 27), PAIR = ["VALUE_IN_EUROS", "QUANTITY_IN_100KG"], euro = (i: string) => i === PAIR[0];
const record = (partner: string, start: string, value: number | null, netWeightKg: number | null) =>
  ({ partner, value, netWeightKg, quantity: null, period: { freq: "A", start }, valuation: "FOB", flowDetail: "total" }) as TradeRecord;

const sources = (intra: (year: string) => number | null, partners: Record<string, number> = { TR: 50 }) => {
  const at: Record<string, number> = { EXT_EU27_2020: 100, ...partners };
  const body = jsonStat({ reporter: ["EU27_2020"], partner: ["INT_EU27_2020", ...Object.keys(at)], product: ["030284"], indicators: PAIR, time: ["2024", "2025"] },
    ({ partner, indicators, time }) => { const v = partner === "INT_EU27_2020" ? intra(time) : at[partner]; return v === null ? null : euro(indicators) ? v : v / 500; });
  return buildSources(parseJsonStat(body, { product: ["030284"], reporter: ["EU27_2020"], indicators: PAIR }), "030284", TODAY);
};
test("alım: AB toplamının bir bölümü bildirilmemişse pay hesaplanmaz ve toplam eksik işaretlenir", () => {
  const gone = sources((y) => (y === "2025" ? null : 900));
  assert.deepEqual([gone.total, gone.incomplete, gone.rows[0].share, gone.price], [100, ["INT_EU27_2020"], null, null]); // eskiden Türkiye'nin payı %5 yerine %50 çıkıyordu
  assert.deepEqual(sources(() => null, { TR: 50, ES: 70 }).incomplete, ["INT_EU27_2020"]); // AB içinden satır var ama bölümün toplamı yok
  const whole = sources(() => 900);
  assert.deepEqual([whole.total, whole.incomplete, whole.rows[0].share], [1000, undefined, 5]);
  assert.equal(sources(() => 0).rows[0].share, 50); // gerçek sıfır eksik sayılmaz
  assert.equal(sources(() => null).incomplete, undefined); // bu ürün AB içinde hiç alınmamış
});

test("bitmemiş yıl tam yıl gibi gösterilmez", () => {
  const cell = ({ time, indicators }: Record<string, string>) => (time === "2026" ? 10 : time === "2025" ? 100 : 80) / (euro(indicators) ? 1 : 100);
  const de = jsonStat({ reporter: ["DE"], partner: ["WORLD", "TR"], product: ["030284"], indicators: PAIR, time: ["2024", "2025", "2026"] }, cell);
  const d = buildDetail(parseJsonStat(de, { product: ["030284"], reporter: ["DE"], indicators: PAIR }), "030284", "", TODAY);
  assert.deepEqual([d.year, d.value, d.change, d.series.map((s) => s.year)], [2025, 100, 25, [2024, 2025]]);
  const eu = jsonStat({ reporter: ["DE", "IT"], partner: ["WORLD", "TR"], product: ["030284"], indicators: PAIR, time: ["2024", "2025", "2026"] }, cell);
  assert.equal(buildMarkets(parseJsonStat(eu, { product: ["030284"], partner: ["WORLD", "TR"], indicators: PAIR }), "030284", TODAY).year, 2025);
});

test("ortalama fiyat: miktarı bilinmeyen satırın değeri de hesaba girmez, toplam miktar eksik işaretlenir", () => {
  const row = (country: string, value: number, kg: number | null): Row => ({ year: 2025, country, suppressed: false, value, kg, description: "" });
  const uk = (kg: number | null) => buildUkDetail({ rows: [row("TR", 1000, 100), row("ES", 9, kg)], from: 2025, latestMonth: 202610, fetched: "" });
  assert.deepEqual([uk(null).price, uk(null).value, uk(null).series[0].tonnesPartial], [10, 1009, true]); // eskiden 10,09: değer var, kilo yok
  assert.deepEqual([uk(1).price!.toFixed(2), uk(1).series[0].tonnesPartial], ["9.99", undefined]);
  const other = yearlyDetail([record("TR", "2025-01-01", 1000, 100), record("ES", "2025-01-01", 9, null)], (r) => r?.netWeightKg ?? null, { source: "comtrade", currency: "$", fetched: "" }).detail;
  assert.deepEqual([other.price, other.value, other.series[0].tonnesPartial], [10, 1009, true]);
});

const MONTHS = (gap: number | null) => Array.from({ length: 12 }, (_, i) => [2024, 2025].flatMap((y) => { const start = `${y}-${String(i + 1).padStart(2, "0")}-01`; return [record("DE", start, i < 3 ? 900 : 100, 10), record("FR", start, y === 2025 && i === 0 ? gap : 5, 10)]; })).flat();
test("aylık: bir ülkenin değeri yoksa o ayın toplamı kısmi işaretlenir, mevsim hesabına girmez", () => {
  const gap = buildMonthly("turkiye", MONTHS(null), null, "", TODAY), full = buildMonthly("turkiye", MONTHS(0), null, "", TODAY);
  assert.deepEqual([gap.years[1].values[0], gap.years[1].prices[0], gap.years[1].incomplete], [900, null, [1]]);
  assert.deepEqual([gap.completeness!.status, gap.completeness!.codes], ["partial", ["2025-01"]]);
  assert.deepEqual([full.years[1].values[0], full.years[1].incomplete, full.completeness!.status], [900, undefined, "complete"]); // gerçek sıfır tamdır
  assert.deepEqual([seasonOf(full)?.years, seasonOf(gap)], [[2024, 2025], null]);
  assert.equal(buildMonthly("turkiye", [], null, "", TODAY).completeness!.status, "unavailable");
});

test("Türkiye ihracatı: değeri bilinmeyen ülke varsa toplam kısmidir ve Rusya ekranına da taşınır", () => {
  const build = (v: number | null) => buildExports({ records: [record("RU", "2025-01-01", 100, 10), record("FR", "2025-01-01", v, 50)], sourceUpdatedAt: null, fetchedAt: "", missing: [] }, TODAY);
  assert.deepEqual([build(null).total, build(null).completeness], [100, { status: "partial", reason: "partnerValueMissing", codes: ["FR"] }]);
  assert.deepEqual([build(0).total, build(0).rows.find((r) => r.code === "FR")!.value, build(0).completeness!.status], [100, 0, "complete"]);
  const mirror = turkiyeToRussia(build(null));
  assert.equal(mirror.status === "ok" && mirror.completeness?.status, "partial");
  assert.equal(buildExports({ records: [], sourceUpdatedAt: null, fetchedAt: "", missing: ["TR"] }, TODAY).completeness!.status, "unavailable");
});

test("API: bütünlük durumu ek alandır; kaynak yoksa unavailable, eksik yoksa complete", async () => {
  const body = async (mode: string) => (await marketApi(new Request(`http://x/api/market?hs=030284&country=DE&mode=${mode}`))).json();
  network();
  const sell = await body("sell");
  assert.deepEqual(Object.fromEntries(Object.entries(sell.completeness).map(([k, v]) => [k, (v as { status: string }).status])), { quantity: "complete", markets: "complete", exports: "complete" });
  network({ markets: () => json({}, 503), exports: () => json({}, 503) });
  const failed = await body("sell");
  assert.deepEqual([failed.completeness.markets, failed.completeness.exports], [{ status: "unavailable", reason: "sourceFailed" }, { status: "unavailable", reason: "sourceFailed" }]);
  network();
  assert.equal((await body("buy")).completeness.sources.status, "complete");
});

test("bütünlük: listede olmayan AB ülkesi kısmi, miktarı hiç bilinmeyen ülke unavailable", async () => {
  network();
  const m = await getMarket("030284", "DE", "sell");
  const late = completenessOf({ ...m, markets: { ...m.markets!, withoutData: ["MT"] } });
  assert.deepEqual(late.markets, { status: "partial", reason: "reportersMissing", codes: ["MT"] });
  assert.deepEqual(completenessOf({ ...m, suppliers: m.suppliers.map((s) => ({ ...s, tonnes: null })), price: null }).quantity, { status: "unavailable", reason: "quantityMissing" });
  assert.deepEqual(completenessOf({ ...m, year: null, value: null, suppliers: [] }).quantity, { status: "unavailable", reason: "noRecord" });
});

test("para birimi, değerleme ve dönem karışmaz", async () => {
  network();
  const m = await getMarket("030284", "DE", "sell");
  assert.ok(m.markets!.rows.every((r) => (r.currency === "€") === (r.share !== null))); // sterlin satırına AB payı verilmez
  assert.equal(m.markets!.total, m.markets!.rows.filter((r) => r.currency === "€").reduce((sum, r) => sum + r.value, 0));
  const mixed = [record("DE", "2025-01-01", 100, 10), { ...record("DE", "2025-02-01", 70, 10), flowDetail: "general_imports", valuation: "CUSTOMS" } as TradeRecord];
  assert.equal(buildMonthly("census", mixed, null, "", TODAY).latest, null); // CIF olmayan ölçü CIF grafiğine girmez
});

test("eksik toplam uyarıları iki dilde de yazar", () => {
  for (const t of [TEXT.tr, TEXT.en]) for (const s of [t.totalPartial, t.exportsPartial("X"), t.monthly.partialValue]) assert.ok(s.length > 20);
});
