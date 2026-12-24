import assert from "node:assert/strict";
import { test } from "node:test";
import { formatters, TEXT } from "../lib/i18n";
import { summaryOf } from "../lib/summary";
import type { Market, Supplier } from "../lib/types";

const s = (code: string, value: number, share: number): Supplier => ({ code, value, share, tonnes: 1, price: 1, change: null });
// Rakamlar 24.12.2026'da Eurostat'tan: Almanya, 030284, 2025
const market = (change: Partial<Market> = {}): Market => ({
  source: "eurostat", currency: "€", description: "", year: 2025, value: 21279754, change: 33.5, price: 9.7, series: [], warnings: [], updated: null, latestMonth: null, fetched: "",
  hs: "030284", country: "DE", importers: [], importersYear: 2025, missing: [], tariff: { date: "2026-01-01", name: null, text: null },
  suppliers: [s("GR", 6135776, 28.8), s("NL", 4249445, 20), s("TR", 161320, 0.758)], ...change,
});

test("özet, ekrandaki rakamları aynen söyler", () => {
  assert.deepEqual(summaryOf(market(), "tr", false), [
    "Almanya, 2025 yılında bu üründen 21,3 milyon € değerinde ithalat yaptı. Değer bir önceki yıla göre %33,5 arttı.",
    "En büyük tedarikçi ülke Yunanistan, payı %28,8.",
    "Türkiye'den doğrudan ithalat 161.320 €, payı %0,8. Türkiye tedarikçi ülkeler arasında 3. sırada.",
  ]);
  assert.deepEqual(summaryOf(market(), "en", false), [
    "Germany: imports of this product were worth €21.3 million in 2025. The value rose by 33.5% from the year before.",
    "Largest supplier country: Greece, with a share of 28.8%.",
    "Direct imports from Türkiye were worth €161,320, a share of 0.8%. Türkiye ranks no. 3 among supplier countries.",
  ]);
});

test("verisi olmayan cümle kurulmaz", () => {
  assert.deepEqual(summaryOf(market({ year: null }), "tr", false), []);
  assert.deepEqual(summaryOf(market({ value: null }), "tr", false), []);
  assert.doesNotMatch(summaryOf(market({ change: null }), "tr", false)[0], /önceki yıl/);
  const without = summaryOf(market({ suppliers: [s("GR", 6135776, 28.8)] }), "tr", false).at(-1)!;
  assert.match(without, /kayıt yok.*sıfır olduğu anlamına gelmez/);
});

test("azalış, sabit kalma ve aşırı artış doğru anlatılır", () => {
  const first = (change: number) => summaryOf(market({ change }), "tr", false)[0];
  assert.match(first(-7.1), /%7,1 azaldı/);
  assert.match(first(0.01), /neredeyse aynı/);
  assert.match(first(3199.8), /10 katını aştı/);
});

test("Türkiye birinciyse tekrar edilmez, alımda Türkiye cümlesi yoktur", () => {
  assert.equal(summaryOf(market({ suppliers: [s("TR", 37902230, 75)] }), "tr", false).length, 2);
  assert.equal(summaryOf(market(), "tr", true).length, 2);
});

test("ülkesi belirsiz ticaret en büyük ülkeden fazlaysa birinci ilan edilmez", () => {
  const lines = summaryOf(market({ warnings: [{ type: "unspecified", percent: 40 }] }), "tr", false);
  assert.ok(!lines.some((l) => l.includes("En büyük")));
  const enough = summaryOf(market({ warnings: [{ type: "unspecified", percent: 5 }] }), "tr", false);
  assert.ok(enough.some((l) => l.includes("En büyük")));
});

test("tutarlar cümlede doğru birimle yazılır", () => {
  const f = formatters("tr");
  assert.equal(f.money(1722100000, "€"), "1,72 milyar €");
  assert.equal(f.money(161320, "€"), "161.320 €");
  assert.equal(f.money(30, "€"), "30 €");
  assert.equal(formatters("en").money(50513036, "£"), "£50.5 million");
});

test("payın sınırı iki kaynak için ayrı ve iki dilde yazılır", () => {
  assert.match(TEXT.tr.shareTR, /doğrudan/);
  assert.match(TEXT.tr.shareNote.eurostat, /başka bir AB ülkesine girip/);
  assert.match(TEXT.tr.shareNote.hmrc, /sevkiyat ülkesi/);
  assert.match(TEXT.en.shareTR, /directly/);
  assert.match(TEXT.tr.notCompanies, /firma listesi değildir/);
});
