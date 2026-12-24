import assert from "node:assert/strict";
import { test } from "node:test";
import { EU } from "../lib/countries";
import { buildDetail, buildMarkets, buildSources, parseJsonStat, read } from "../lib/eurostat";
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

test("yıllık diziler: tedarikçi değerleri seri ile aynı yıllarda, miktarı bilinmeyen yılda fiyat yok", () => {
  const d = detail();
  assert.deepEqual(d.series.map((s) => s.year), [2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025]);
  const tr = d.suppliers.find((s) => s.code === "TR")!;
  assert.deepEqual(tr.values, DE_BASS.TR[0]);
  assert.equal(d.series.at(-1)!.price!.toFixed(4), "9.7480");
  assert.equal(d.series[0].price, null);
  assert.equal(d.series[0].tonnes, null);
});

const pair = ["VALUE_IN_EUROS", "QUANTITY_IN_100KG"];
test("satış: pazarlar, Türkiye'nin oradaki payı ve yılı eksik ülke", () => {
  const body = jsonStat({ reporter: [...EU, "EU", "EU27_2020"], partner: ["WORLD", "TR"], product: ["030284"], indicators: pair, time: ["2021", "2022", "2023", "2024", "2025"] },
    ({ reporter, partner, indicators, time }) => {
      if (reporter === "MT" && time === "2025") return null;
      if (partner === "TR") return reporter !== "IT" ? null : indicators === "VALUE_IN_EUROS" ? 50 : 0.1;
      return indicators === "VALUE_IN_EUROS" ? (reporter === "IT" ? 200 : 100) : 1;
    });
  const r = buildMarkets(parseJsonStat(body, { product: ["030284"], partner: ["WORLD", "TR"], indicators: pair }), "030284");
  assert.equal(r.year, 2025);
  assert.equal(r.rows.length, 26); // toplam satırları (EU, EU27_2020) pazar sayılmaz
  assert.equal(r.total, 2700);
  assert.deepEqual([r.rows[0].code, r.rows[0].shareTR, r.rows[0].priceTR, r.rows[0].annual], ["IT", 25, 5, 0]);
  assert.equal(r.rows[1].shareTR, null); // kayıt yok, sıfır değil
  assert.deepEqual(r.withoutData, ["MT"]);
});

test("alım: AB'ye satan ülkeler, payda AB içi ve dışının toplamı", () => {
  const values: Record<string, number> = { INT_EU27_2020: 600, EXT_EU27_2020: 400, ES: 600, TR: 300, QV: 100 };
  const body = jsonStat({ reporter: ["EU27_2020"], partner: [...Object.keys(values), "WORLD", "EXT_EU"], product: ["030284"], indicators: pair, time: ["2024", "2025", "2026"] },
    ({ partner, indicators, time }) => (time === "2026" ? 1 : values[partner] === undefined ? null : indicators === "VALUE_IN_EUROS" ? values[partner] : values[partner] / 500));
  const r = buildSources(parseJsonStat(body, { product: ["030284"], reporter: ["EU27_2020"], indicators: pair }), "030284", TODAY);
  assert.equal(r.year, 2025); // bitmemiş yıl kullanılmaz
  assert.equal(r.total, 1000);
  assert.deepEqual(r.rows.map((x) => [x.code, x.share, x.price]), [["ES", 60, 5], ["TR", 30, 5]]);
  assert.equal(r.price, 5);
});

test("alım: bir bölümün miktarı bilinmiyorsa AB ortalama fiyatı verilmez, eksik miktar sıfır sayılmaz", () => {
  const build = (missing: "kg" | "all") => {
    const values: Record<string, number> = { INT_EU27_2020: 600, EXT_EU27_2020: 400, ...(missing === "kg" ? { ES: 600 } : {}), TR: 400 };
    const body = jsonStat({ reporter: ["EU27_2020"], partner: ["INT_EU27_2020", "EXT_EU27_2020", "ES", "TR"], product: ["030284"], indicators: pair, time: ["2024", "2025"] },
      ({ partner, indicators }) => {
        if (partner === "INT_EU27_2020" && (missing === "all" || indicators !== "VALUE_IN_EUROS")) return null;
        return values[partner] === undefined ? null : indicators === "VALUE_IN_EUROS" ? values[partner] : values[partner] / 500;
      });
    return buildSources(parseJsonStat(body, { product: ["030284"], reporter: ["EU27_2020"], indicators: pair }), "030284", TODAY);
  };
  assert.equal(build("kg").total, 1000);
  assert.equal(build("kg").price, null); // eskiden 12,5 çıkıyordu; ülke satırlarına göre doğrusu 5
  assert.deepEqual(build("kg").rows.map((r) => r.price), [5, 5]);
  assert.equal(build("all").price, 5); // AB içi alım hiç yoksa kalan bölümün fiyatı doğrudur
});
