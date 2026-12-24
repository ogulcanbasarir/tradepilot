import assert from "node:assert/strict";
import { test } from "node:test";
import { buildUkDetail, byYear, lastFullYear, parseRows, ukMarketRow } from "../lib/hmrc";
import { SourceError } from "../lib/types";
import { UK_MONTHS, ukRows } from "./fixtures";

const isFormat = (e: unknown) => e instanceof SourceError && e.kind === "format";
const build = (body: unknown = ukRows([2024, 2025])) => buildUkDetail({ rows: parseRows(body, "030284", 2018, 2025), from: 2018, latestMonth: 202610, fetched: "" });

test("Birleşik Krallık taze levrek: yıllık ülke satırları aylık toplamlarla aynı", () => {
  const d = build();
  assert.equal(d.value, 50513036);
  const sum = byYear(parseRows(ukRows([2024, 2025]), "030284", 2018, 2025));
  for (const y of [2024, 2025]) assert.equal(sum.get(y), UK_MONTHS[y].reduce((a, b) => a + b, 0));
  assert.equal(d.currency, "£");
  assert.equal(d.price!.toFixed(2), "6.65");
  assert.equal(d.change!.toFixed(1), "23.2");
  const tr = d.suppliers[0];
  assert.equal(tr.code, "TR");
  assert.equal(tr.share!.toFixed(1), "75.0");
  assert.equal(tr.tonnes, 5942.078);
  assert.equal(tr.price!.toFixed(2), "6.38");
  assert.deepEqual(tr.values, [null, null, null, null, null, null, 30783660, 37902230]);
});

test("önceki yılın ülke verisi yoksa değişim boş kalır", () => {
  assert.equal(build(ukRows([2025])).suppliers[0].change, null);
});

test("pazar listesindeki satır: farklı yılın verisi eklenmez, AB payı hesaplanmaz", () => {
  const row = ukMarketRow(build(), 2025)!;
  assert.equal(row.currency, "£");
  assert.equal(row.share, null);
  assert.equal(row.shareTR!.toFixed(1), "75.0");
  assert.equal(ukMarketRow(build(), 2024), null);
});

test("yalnızca 12 ayı yayımlanmış yıl tam sayılır", () => {
  assert.equal(lastFullYear(202610), 2025);
  assert.equal(lastFullYear(202612), 2026);
  assert.equal(lastFullYear(202701), 2026);
});

test("gizlenmiş miktar sıfır sayılmaz, fiyat verilmez", () => {
  const d = build(ukRows([2025], { SuppressionIndex: 5, NetMass: 0 }));
  assert.ok(d.suppliers.every((s) => s.tonnes === null && s.price === null));
  assert.equal(d.price, null);
  assert.ok(d.warnings.some((w) => w.type === "hiddenQuantity"));
  assert.equal(d.value, 50513036);
});

test("başka ürün, dönem dışı yıl, bozuk rakam ve sayfalanmış cevap reddedilir", () => {
  assert.throws(() => parseRows(ukRows([2025]), "030285", 2025, 2025), isFormat);
  assert.throws(() => parseRows(ukRows([2024]), "030284", 2025, 2025), isFormat);
  assert.throws(() => parseRows(ukRows([2025], { Value: "çok" }), "030284", 2025, 2025), isFormat);
  assert.throws(() => parseRows({ ...ukRows([2025]), "@odata.nextLink": "x" }, "030284", 2025, 2025), isFormat);
  assert.throws(() => parseRows({ value: null }, "030284", 2025, 2025), isFormat);
});

test("kayıtsız ürün boş liste verir", () => {
  assert.equal(byYear(parseRows({ value: [] }, "030284", 2018, 2025)).size, 0);
});

test("HMRC için doğrulanmamış kesinleşme tarihi iddia edilmez", () => {
  assert.ok(!build().warnings.some((w) => w.type === "provisional"));
});
