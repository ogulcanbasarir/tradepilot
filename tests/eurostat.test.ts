import assert from "node:assert/strict";
import { test } from "node:test";
import { EU } from "../lib/countries";
import { buildDetail, buildImporters, parseJsonStat, read } from "../lib/eurostat";
import { SourceError } from "../lib/types";
import { BASS, DE_BASS, germanBass, jsonStat } from "./fixtures";

const TODAY = new Date(2026, 11, 24);
const asked = { reporter: ["DE"], product: ["030284"], flow: ["1"], indicators: ["VALUE_IN_EUROS", "QUANTITY_IN_100KG"] };
const isFormat = (e: unknown) => e instanceof SourceError && e.kind === "format";
const detail = () => buildDetail(parseJsonStat(germanBass(), asked), "030284", "2026-12-24T16:15:53.000Z", TODAY);

test("Almanya taze levrek: değer, değişim, fiyat ve pay kaynakla aynı", () => {
  const d = detail();
  assert.equal(d.year, 2025);
  assert.equal(d.value, 21279754);
  assert.equal(d.change!.toFixed(2), "33.47");
  assert.equal(d.price!.toFixed(4), "9.7480");
  const tr = d.suppliers.find((s) => s.code === "TR")!;
  assert.equal(tr.value, 161320);
  assert.equal(tr.tonnes, 24.832);
  assert.equal(tr.share!.toFixed(2), "0.76");
  assert.equal(d.description, BASS);
  assert.deepEqual(d.warnings, []);
});

test("tedarikçi satırlarının toplamı kaynağın toplamına eşit", () => {
  assert.equal(detail().suppliers.reduce((sum, s) => sum + s.value, 0), 21279754);
});

test("toplam satırları ülke gibi listelenmez, kaydı olmayan ülke sıfır olarak eklenmez", () => {
  const codes = detail().suppliers.map((s) => s.code);
  assert.ok(!codes.includes("WORLD") && !codes.includes("EXT_EU"));
  assert.ok(!codes.includes("IE"));
});

test("gerçek sıfır ile eksik kayıt ayrılır", () => {
  const body = jsonStat({ reporter: ["DE"], partner: ["WORLD", "TR", "FR"], product: ["030284"], indicators: asked.indicators, time: ["2025"] },
    ({ partner, indicators }) => (partner === "FR" ? null : indicators === "VALUE_IN_EUROS" ? (partner === "TR" ? 0 : 10) : 1));
  const d = buildDetail(parseJsonStat(body, asked), "030284", "", TODAY);
  assert.deepEqual(d.suppliers.map((s) => [s.code, s.value]), [["TR", 0]]);
});

test("istenmeyen ürün gelirse sonuç gösterilmez", () => {
  assert.throws(() => parseJsonStat(germanBass(), { ...asked, product: ["123456"] }), isFormat);
  const many = jsonStat({ reporter: ["DE"], partner: ["WORLD"], product: ["010121", "030284"], indicators: asked.indicators, time: ["2025"] }, () => 1);
  assert.throws(() => parseJsonStat(many, asked), isFormat);
});

test("başka ülke veya gösterge gelirse sonuç gösterilmez", () => {
  assert.throws(() => parseJsonStat(germanBass(), { ...asked, reporter: ["FR"] }), isFormat);
  assert.throws(() => parseJsonStat(germanBass(), { ...asked, indicators: ["VALUE_IN_EUROS"] }), isFormat);
});

test("bozuk cevaplar yakalanır", () => {
  const broken = [null, "metin", [], {}, { ...germanBass(), value: null }, { ...germanBass(), size: [1, 1] }, { ...germanBass(), dimension: {} }, { ...germanBass(), size: germanBass().size.map((s) => s + 1) }];
  for (const body of broken) assert.throws(() => parseJsonStat(body, asked), isFormat);
  const text = germanBass() as { value: Record<string, unknown> };
  for (const k of Object.keys(text.value)) text.value[k] = "21 milyon";
  assert.throws(() => buildDetail(parseJsonStat(text, asked), "030284", "", TODAY), isFormat);
});

test("seçilmemiş boyutta rastgele kayıt okunmaz", () => {
  assert.throws(() => read(parseJsonStat(germanBass(), asked), { partner: "TR", time: "2025" }), isFormat);
});

test("kaydı olmayan ürün hata değil, boş sonuç verir", () => {
  const empty = jsonStat({ reporter: ["DE"], partner: Object.keys(DE_BASS), product: ["030284"], indicators: asked.indicators, time: ["2025"] }, () => null);
  const d = buildDetail(parseJsonStat(empty, asked), "030284", "", TODAY);
  assert.equal(d.year, null);
  assert.equal(d.value, null);
});

test("ülke listesi: yılı eksik ülke sıfır sayılmaz, ayrıca bildirilir", () => {
  const body = jsonStat({ reporter: [...EU, "EU27_2020"], partner: ["WORLD"], product: ["030284"], indicators: ["VALUE_IN_EUROS"], time: ["2024", "2025"] },
    ({ reporter, time }) => (reporter === "MT" && time === "2025" ? null : reporter === "IT" ? 200 : 100));
  const r = buildImporters(parseJsonStat(body, { product: ["030284"], partner: ["WORLD"], indicators: ["VALUE_IN_EUROS"] }), "030284");
  assert.equal(r.year, 2025);
  assert.equal(r.importers.length, 26);
  assert.equal(r.importers[0].code, "IT");
  assert.deepEqual(r.withoutData, ["MT"]);
});
