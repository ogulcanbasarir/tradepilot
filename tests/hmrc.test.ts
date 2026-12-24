import assert from "node:assert/strict";
import { test } from "node:test";
import { buildUkDetail, byYear, lastFullYear, parseRows } from "../lib/hmrc";
import { SourceError } from "../lib/types";
import { UK_2025, ukCountries, ukMonths } from "./fixtures";

const isFormat = (e: unknown) => e instanceof SourceError && e.kind === "format";
const build = (countries = ukCountries()) => {
  const now = parseRows(countries, "030284", 2025, 2025);
  return buildUkDetail({ total: parseRows(ukMonths([2024, 2025]), "030284", 2018, 2025), fromTR: [], now, before: [], year: 2025, from: 2018, latestMonth: 202610, fetched: "" });
};

test("Birleşik Krallık taze levrek: aylar yıla, ülkeler toplama eşit", () => {
  const d = build();
  assert.equal(d.value, 50513036);
  assert.equal(UK_2025.reduce((sum, r) => sum + r[2], 0), 50513036);
  assert.equal(d.currency, "£");
  assert.equal(d.price!.toFixed(2), "6.65");
  const tr = d.suppliers[0];
  assert.equal(tr.code, "TR");
  assert.equal(tr.share!.toFixed(1), "75.0");
  assert.equal(tr.tonnes, 5942.078);
  assert.equal(tr.price!.toFixed(2), "6.38");
});

test("önceki yılın ülke verisi yoksa değişim boş kalır", () => {
  assert.equal(build().suppliers[0].change, null);
});

test("yalnızca 12 ayı yayımlanmış yıl tam sayılır", () => {
  assert.equal(lastFullYear(202610), 2025);
  assert.equal(lastFullYear(202612), 2026);
  assert.equal(lastFullYear(202701), 2026);
});

test("gizlenmiş miktar sıfır sayılmaz, fiyat verilmez", () => {
  const d = build(ukCountries({ SuppressionIndex: 5, NetMass: 0 }));
  assert.ok(d.suppliers.every((s) => s.tonnes === null && s.price === null));
  assert.equal(d.price, null);
  assert.ok(d.warnings.some((w) => w.type === "hiddenQuantity"));
  assert.equal(d.value, 50513036);
});

test("başka ürün, dönem dışı ay, bozuk rakam ve sayfalanmış cevap reddedilir", () => {
  assert.throws(() => parseRows(ukCountries(), "030285", 2025, 2025), isFormat);
  assert.throws(() => parseRows(ukMonths([2024]), "030284", 2025, 2025), isFormat);
  assert.throws(() => parseRows(ukCountries({ Value: "çok" }), "030284", 2025, 2025), isFormat);
  assert.throws(() => parseRows({ ...ukCountries(), "@odata.nextLink": "x" }, "030284", 2025, 2025), isFormat);
  assert.throws(() => parseRows({ value: null }, "030284", 2025, 2025), isFormat);
});

test("kayıtsız ürün boş liste verir", () => {
  assert.equal(byYear(parseRows({ value: [] }, "030284", 2018, 2025)).size, 0);
});

test("HMRC için doğrulanmamış kesinleşme tarihi iddia edilmez", () => {
  assert.ok(!build().warnings.some((w) => w.type === "provisional"));
});
