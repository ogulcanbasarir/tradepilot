// Satış modundaki "Türkiye bu ürünü hangi ülkelere satıyor?" tablosu. Rakamlar canlı cevaptan alındı, ağa çıkılmaz.
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { TEXT } from "../lib/i18n";
import { getMarket } from "../lib/market";
import type { TradeRecord } from "../lib/providers/types";
import { buildExports, getTurkiyeExports } from "../lib/turkiye";
import { json, network, reply, table, TR_EXPORTS } from "./fixtures";

const real = globalThis.fetch;
beforeEach(() => { mock.method(console, "error", () => {}); });
afterEach(() => { mock.restoreAll(); globalThis.fetch = real; });

test("tablo kaynakla aynı: toplam, sıra, FOB kilo fiyatı, pay ve değişim", async () => {
  network();
  const e = (await getMarket("030284", "DE", "sell")).exports!;
  assert.deepEqual([e.year, e.total, e.rows.length, e.provisional], [2025, 274817995, 34, false]);
  assert.deepEqual(e.rows.slice(0, 3).map((r) => r.code), ["GB", "GR", "IT"]);
  const de = e.rows.find((r) => r.code === "DE")!;
  assert.deepEqual([de.value, de.tonnes, de.price!.toFixed(2), de.share!.toFixed(3), de.change!.toFixed(1)], [73072, 9.624, "7.59", "0.027", "-30.6"]);
  assert.equal(Math.round(e.rows.reduce((sum, r) => sum + r.share!, 0)), 100);
  assert.equal(e.rows.some((r) => r.code === "IL" || r.code === "WORLD"), false); // 2025'te kaydı olmayan ülke ve toplam satırı yok
  assert.equal(e.rows.find((r) => r.code === "CO")!.change, null); // önceki yıl kaydı yok: oran uydurulmaz
});

test("FOB ihracat, CIF ithalat rakamlarına karışmaz", async () => {
  network();
  const withExports = await getMarket("030284", "DE", "sell");
  network({ exports: () => json({}, 503) });
  const without = await getMarket("030284", "DE", "sell");
  const { exports: a, missing: b, completeness: x, ...page } = withExports;
  const { exports: c, missing: d, completeness: y, ...same } = without;
  assert.deepEqual(page, same); // ithalat tarafındaki hiçbir rakam değişmez
  assert.deepEqual([x!.quantity, x!.markets, x!.exports!.status, y!.exports!.status], [y!.quantity, y!.markets, "complete", "unavailable"]);
  assert.ok(a && !c);
  assert.equal(page.value, 21279754);
  assert.deepEqual([b, d], [[], ["turkiye"]]);
});

test("kaynak cevap vermez, bozulur veya gecikirse sayfa açılır ve eksik yazılır", async () => {
  for (const exports of [() => json({}, 500), () => json({ value: {} }), () => new Response("<html>"), () => { throw new TypeError("ağ yok"); }]) {
    for (const country of ["DE", "GB"]) {
      network({ exports });
      const m = await getMarket("030284", country, "sell");
      assert.ok(m.value! > 0);
      assert.deepEqual([m.exports, m.missing], [null, ["turkiye"]]);
    }
  }
  network({ exports: () => new Promise(() => {}) });
  await assert.rejects(getTurkiyeExports("030284", 20), { kind: "source" });
});

test("kod bu veri setinde yoksa arıza denmez, kayıt yok denir", async () => {
  network({ exports: () => json({ error: [{ status: 413, label: "EXTRACTION_TOO_BIG: The requested extraction is too big" }] }, 413) });
  const m = await getMarket("030284", "DE", "sell");
  assert.deepEqual([m.exports!.year, m.exports!.rows, m.missing], [null, [], []]);
});

test("gizli veya eksik değer ve miktar null kalır, sıfır sayılmaz", () => {
  const record = (partner: string, year: number, value: number | null, netWeightKg: number | null) => ({ partner, value, netWeightKg, period: { freq: "A", start: `${year}-01-01` } }) as TradeRecord;
  const e = buildExports({ sourceUpdatedAt: null, fetchedAt: "", missing: [], records: [record("DE", 2025, 100, null), record("FR", 2025, null, 50), record("IT", 2025, 300, 60), record("FR", 2024, 10, 5)] }, new Date(2026, 11, 24));
  const row = (code: string) => { const r = e.rows.find((x) => x.code === code)!; return [r.value, r.tonnes, r.price, r.share, r.change]; };
  assert.equal(e.total, 400);
  assert.deepEqual(row("DE"), [100, null, null, 25, null]);
  assert.deepEqual(row("FR"), [null, 0.05, null, null, null]);
  assert.equal(e.rows.at(-1)!.code, "FR"); // değeri bilinmeyen en sonda
});

test("alım modunda sorgu gitmez ve çıktı değişmez", async () => {
  const seen = network();
  const m = await getMarket("030284", "DE", "buy");
  assert.equal(seen.includes("exports"), false);
  assert.equal("exports" in m, false);
});

test("tablo yazıları FOB'u, CIF'ten farkını ve doğrulanmamış ticaret sistemini iki dilde de söyler", () => {
  for (const t of [TEXT.tr, TEXT.en]) {
    assert.match(t.fobValue, /FOB/);
    assert.match(t.exportsNote, /FOB[\s\S]*CIF/);
    assert.match(t.exportsSystem, /doğrulanmadı|not been officially confirmed/);
    assert.match(t.exportsNone, /sıfır olduğu anlamına gelmez|does not mean exports were zero/);
    assert.ok(t.missing.turkiye.includes("DS-059341"));
  }
  assert.equal(table(TR_EXPORTS).size, 38 + 1);
  assert.ok(reply(table(TR_EXPORTS), ["2024", "2025"], { flow: "2" }));
});
