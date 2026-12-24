import assert from "node:assert/strict";
import { test } from "node:test";
import { formatters, TEXT } from "../lib/i18n";

test("Türkçe ve İngilizce metinlerin anahtarları aynı", () => {
  const keys = (o: object, prefix = ""): string[] => Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" ? keys(v, `${prefix}${k}.`) : [prefix + k])).sort();
  assert.deepEqual(keys(TEXT.tr), keys(TEXT.en));
});

test("veri yok işareti sıfırdan farklıdır", () => {
  const f = formatters("tr");
  assert.equal(f.share(null), "-");
  assert.equal(f.share(0), "%0,0");
  assert.equal(f.price(null), "-");
  assert.equal(f.change(null), "-");
});

test("çok küçük ve çok büyük değerler yanıltmaz", () => {
  const f = formatters("tr");
  assert.equal(f.million(30), "<0,001");
  assert.equal(f.million(0), "0,0");
  assert.equal(f.million(21279754), "21,3");
  assert.equal(f.share(0.01), "<%0,1");
  assert.equal(f.change(3199.8), ">+%999");
  assert.equal(f.change(-7.1), "-%7,1");
  assert.equal(formatters("en").change(3199.8), ">+999%");
  assert.equal(f.month(202610), "10.2026");
});

test("kayıt yokluğu, kodun geçersizliği olarak anlatılmaz", () => {
  for (const s of [TEXT.tr.noRecentTradeNote, TEXT.tr.noDataAnywhere]) assert.match(s, /geçersiz olduğunu göstermez/);
  for (const s of [TEXT.en.noRecentTradeNote, TEXT.en.noDataAnywhere]) assert.match(s, /does not mean the code is invalid/);
});

test("iki kaynağın ülke tanımı ayrı yazılır", () => {
  assert.match(TEXT.tr.partner.eurostat, /menşe ülkesi, AB içi alımda sevk ülkesi/);
  assert.match(TEXT.tr.partner.hmrc, /sevkiyat ülkesi .* menşe ülkesi değil/);
});
