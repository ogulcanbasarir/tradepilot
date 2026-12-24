import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluate, isRegular, RULES, type Finding } from "../lib/analysis";
import { TEXT, type Lang } from "../lib/i18n";
import { findingText } from "../lib/summary";
import type { Market, Supplier } from "../lib/types";

const YEARS = [2020, 2021, 2022, 2023, 2024, 2025];
// Kuralları sınamak için kurulmuş örnek rakamlar, gerçek ticaret verisi değildir.
const supplier = (code: string, values: (number | null)[], price: number, total = 1000): Supplier => ({
  code, value: values.at(-1)!, tonnes: 1, price, share: (values.at(-1)! / total) * 100, change: null, values, prices: values.map((v) => v && price),
});
function market(change: Partial<Market> = {}, totals = [1000, 1000, 1000, 1000, 1000, 1000]): Market {
  return {
    mode: "sell", source: "eurostat", currency: "€", description: "", year: 2025, value: totals.at(-1)!, change: 0, price: 5, warnings: [], updated: null, latestMonth: null, fetched: "",
    hs: "030284", country: "DE", missing: [], tariff: { date: "2026-01-01", name: null, text: null }, markets: null, sources: null,
    series: YEARS.map((year, i) => ({ year, total: totals[i], tonnes: 1, price: 5, fromTR: 100 })),
    suppliers: [supplier("NL", [400, 400, 400, 400, 400, 400], 6), supplier("TR", [100, 100, 100, 100, 100, 150], 4), supplier("FR", [null, 90, 90, 90, 90, 90], 3)],
    ...change,
  };
}
const pick = <T extends Finding["type"]>(m: Market, type: T) => evaluate(m).find((x) => x.type === type) as Extract<Finding, { type: T }> | undefined;

test("eğilim: uzun dönem ile son yıl ters yöndeyse hüküm verilmez", () => {
  const up = [100, 110, 121, 133, 146, 161];
  assert.equal(pick(market({ change: 10 }, up), "trend")!.verdict, "good");
  assert.equal(pick(market({ change: -5 }, up), "trend")!.verdict, "neutral");
  assert.equal(pick(market({ change: -10 }, [...up].reverse()), "trend")!.verdict, "watch");
  assert.equal(pick(market({ change: 1 }, [100, 100, 100, 100, 100, 101]), "trend")!.verdict, "neutral");
});

test("Türkiye'nin konumu pay puanıyla değerlendirilir, kayıt yoksa sıfır denmez", () => {
  const p = pick(market(), "position")!;
  assert.deepEqual([p.share, p.before, p.rank, p.verdict], [15, 10, 2, "good"]);
  const none = market({ suppliers: [supplier("NL", [1, 1, 1, 1, 1, 400], 6)] });
  assert.equal(pick(none, "position"), undefined);
  assert.match(findingText(pick(none, "noPosition")!, none, "tr").text, /sıfır olduğu anlamına gelmez/);
});

test("rekabet ve yoğunluk: %50 sınırı, satışta Türkiye'nin liderliği uyarı değildir", () => {
  const lead = (code: string) => market({ suppliers: [supplier(code, [1, 1, 1, 1, 1, 600], 6)] });
  assert.equal(pick(lead("NL"), "leader")!.verdict, "watch");
  assert.equal(pick(lead("TR"), "leader")!.verdict, "neutral");
  assert.equal(pick({ ...lead("TR"), mode: "buy" }, "leader")!.verdict, "watch");
  assert.equal(pick(market({ warnings: [{ type: "unspecified", percent: 45 }] }), "leader"), undefined);
});

test("alım: en düşük fiyat, düzenli tedarikçi ve alternatif kaynak", () => {
  const m = market({
    mode: "buy",
    sources: { year: 2025, total: 100, price: 5, rows: [
      { code: "NL", value: 50, share: 50, change: null, price: 6, shareHere: 40 },
      { code: "MA", value: 30, share: 30, change: null, price: 4, shareHere: null },
    ] },
  });
  assert.equal(pick(m, "cheapest")!.code, "FR");
  assert.equal(pick(m, "cheapest")!.diff.toFixed(0), "-40");
  assert.deepEqual(pick(m, "regular")!.codes, ["NL", "TR", "FR"]);
  assert.equal(pick(m, "alternative")!.code, "MA");
  assert.match(findingText(pick(m, "alternative")!, m, "tr").text, /Almanya ithalatında ise kaydı yok/);
  assert.equal(pick({ ...m, year: 2024 }, "alternative"), undefined); // farklı yıllar karşılaştırılmaz
  assert.equal(isRegular({ ...m.suppliers[0], values: [1, 1, 1] }), null); // 5 yıllık kayıt yoksa bilinemez
});

test("veri yoksa değerlendirme yapılmaz", () => {
  assert.deepEqual(evaluate(market({ year: null })), []);
  assert.deepEqual(evaluate(market({ value: null })), []);
});

test("ekranda yazan kurallar koddaki sınırlarla aynı ve tahmin olmadığı belirtilir", () => {
  for (const lang of ["tr", "en"] as Lang[]) {
    const sell = TEXT[lang].rulesSell.join(" "), buy = TEXT[lang].rulesBuy.join(" ");
    const pct = (n: number) => (lang === "tr" ? `%${n}` : `${n}%`);
    for (const s of [pct(RULES.trend), pct(RULES.leader), `${RULES.topMarkets}`, `${RULES.sharePoints}`]) assert.ok(sell.includes(s), s);
    for (const s of [pct(RULES.trend), pct(RULES.leader), pct(RULES.minShare), `${RULES.regularYears}`, `${RULES.regularMin}`]) assert.ok(buy.includes(s), s);
    assert.match(sell + buy, lang === "tr" ? /tahmini değildir/ : /not a forecast/);
  }
});

test("bütün değerlendirme satırları iki dilde de yazılabilir", () => {
  for (const mode of ["sell", "buy"] as const) for (const lang of ["tr", "en"] as Lang[]) {
    const m = market({ mode, markets: { year: 2025, total: 1, withoutData: [], rows: [{ code: "DE", currency: "€", value: 1, change: 1, annual: 1, share: 9, shareTR: 1, priceTR: 1 }] } });
    const lines = evaluate(m).map((x) => findingText(x, m, lang));
    assert.ok(lines.length >= 5);
    for (const l of lines) assert.doesNotMatch(l.title + l.text, /undefined|NaN|null/);
  }
});
