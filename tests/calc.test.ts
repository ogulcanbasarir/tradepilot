import assert from "node:assert/strict";
import { test } from "node:test";
import { averagePrice, cheapestSupplier, checkRows, checkSeries, growth, hundredKgToKg, isCountry, isProvisional, pickYear, pricePerKg, rankOf, shareOf, tonnesOf, topSupplier, trendOf } from "../lib/calc";
import type { Supplier } from "../lib/types";

const row = (code: string, value: number, more: Partial<Supplier> = {}): Supplier => ({ code, value, tonnes: 1, price: 1, share: value, change: null, values: [], prices: [], ...more });

test("yıllık değişim: önceki yıl yoksa veya sıfırsa hesaplanmaz", () => {
  assert.equal(growth(150, 100), 50);
  assert.equal(growth(0, 100), -100);
  assert.equal(growth(150, null), null);
  assert.equal(growth(null, 100), null);
  assert.equal(growth(150, 0), null);
});

test("pay: eksik parça sıfır sayılmaz, gerçek sıfır korunur", () => {
  assert.equal(shareOf(25, 200), 12.5);
  assert.equal(shareOf(0, 200), 0);
  assert.equal(shareOf(null, 200), null);
  assert.equal(shareOf(25, 0), null);
});

test("birim dönüşümü: 100 kg -> kg -> ton ve kilo fiyatı", () => {
  assert.equal(hundredKgToKg(248.32), 24832);
  assert.equal(hundredKgToKg(null), null);
  assert.equal(tonnesOf(161320, 24832), 24.832);
  assert.equal(pricePerKg(161320, 24832)!.toFixed(4), "6.4965");
});

test("miktarı bilinmeyen satırda miktar ve fiyat boş kalır", () => {
  assert.equal(tonnesOf(500, null), null);
  assert.equal(tonnesOf(500, 0), null);
  assert.equal(pricePerKg(500, 0), null);
  assert.equal(pricePerKg(500, null), null);
});

test("ülke olmayan kodlar ülke sayılmaz, Katar sayılır", () => {
  for (const code of ["TR", "QA", "XK"]) assert.equal(isCountry(code), true, code);
  for (const code of ["QV", "QW", "QU", "WORLD", "EXT_EU"]) assert.equal(isCountry(code), false, code);
});

test("sıra: belirtilmemiş ticaret sırayı kaydırmaz", () => {
  const list = [row("DE", 50), row("QV", 40), row("QW", 30), row("TR", 20), row("FR", 10)];
  assert.equal(rankOf(list, "TR"), 2);
  assert.equal(rankOf(list, "US"), null);
});

test("en büyük ve en ucuz tedarikçi gerçek bir ülkedir", () => {
  const list = [row("QV", 60, { price: 0.1 }), row("DE", 30, { price: 5 }), row("TR", 9.5, { price: 4 }), row("LT", 0.5, { price: 0.2 })];
  assert.equal(topSupplier(list)!.code, "DE");
  assert.equal(cheapestSupplier(list)!.code, "TR"); // LT'nin payı %1'in altında
  assert.equal(topSupplier([row("QV", 60)]), null);
});

test("ortalama fiyat: miktarı bilinmeyen pay %1'i aşarsa verilmez", () => {
  assert.equal(averagePrice(100, 50, [row("DE", 100)]).price, 2);
  const missing = averagePrice(100, 50, [row("DE", 90), row("FR", 10, { tonnes: null, price: null })]);
  assert.equal(missing.price, null);
  assert.deepEqual(missing.warning, { type: "priceCoverage", percent: 10 });
});

test("satır toplamı ve belirtilmemiş ülke kontrolü", () => {
  assert.deepEqual(checkRows(100, [row("DE", 60), row("TR", 40)]), []);
  assert.deepEqual(checkRows(100, [row("DE", 60), row("TR", 20)]).map((w) => w.type), ["sumMismatch"]);
  assert.deepEqual(checkRows(100, [row("DE", 60), row("QV", 40)]).map((w) => w.type), ["unspecified"]);
  assert.deepEqual(checkRows(null, []), []);
});

test("geç başlayan kod kaydı belirtilir", () => {
  assert.deepEqual(checkSeries([{ year: 2021, total: null }, { year: 2022, total: 5 }]), [{ type: "seriesStart", year: 2022 }]);
  assert.deepEqual(checkSeries([{ year: 2021, total: 0 }, { year: 2022, total: 5 }]), []);
});

test("yılın verisi izleyen ekim ayına kadar geçicidir", () => {
  assert.equal(isProvisional(2025, new Date(2026, 8, 30)), true);
  assert.equal(isProvisional(2025, new Date(2026, 11, 24)), false);
});

test("ülkelerin çoğu yayımlamadan yeni yıla geçilmez", () => {
  const count = (c: Record<number, number>) => (y: number) => c[y] ?? 0;
  assert.equal(pickYear([2024, 2025, 2026], count({ 2024: 27, 2025: 27, 2026: 3 })), 2025);
  assert.equal(pickYear([2024, 2025, 2026], count({ 2024: 27, 2025: 27, 2026: 25 })), 2026);
  assert.equal(pickYear([2024, 2025], count({})), null);
});

test("eğilim: en çok 5, en az 3 yıllık aralıkla bileşik ortalama", () => {
  const points = (...v: (number | null)[]) => v.map((value, i) => ({ year: 2018 + i, value }));
  const t = trendOf(points(1, 9, 100, 110, 121, 133.1, 146.41, 161.051))!;
  assert.deepEqual([t.from, t.to, t.ups, t.steps], [2020, 2025, 5, 5]);
  assert.equal(t.annual.toFixed(6), "10.000000");
  assert.equal(trendOf(points(100, 110, 121)), null); // yalnızca 2 yıllık aralık
  assert.equal(trendOf(points(100, 110, 121, 133, null)), null); // son yıl yok
  assert.deepEqual([trendOf(points(100, null, 90, 80))!.ups, trendOf(points(100, null, 90, 80))!.steps], [0, 1]); // boş yıl sayılmaz
});
