import assert from "node:assert/strict";
import { test } from "node:test";
import { BUYERS, buyersFor, CHECKED } from "../lib/buyers";
import { MARKETS } from "../lib/countries";
import { checkHs } from "../lib/hs";
import { TEXT } from "../lib/i18n";

const names = (hs: string, country: string) => { const { here, others } = buyersFor(hs, country); return [here.map((b) => b.name), others.length]; };

test("önce seçili ülkenin firmaları gelir, aynı ürünün diğerleri ayrı döner", () => {
  assert.deepEqual(names("030384", "US"), [["Netuno USA Inc."], 7]);
  assert.deepEqual(names("030284", "AE"), [["The Deep Seafood Company", "Fag Trading"], 6]);
  assert.deepEqual(names("040900", "DE"), [["Walter Lang GmbH", "Breitsamer + Ulrich GmbH & Co.", "Sonnentracht GmbH"], 2]);
  assert.deepEqual(names("040900", "US"), [["GloryBee", "Dutch Gold Honey, Inc."], 3]);
});

test("seçili ülkede kayıt yoksa yalnızca diğerleri, listede olmayan üründe hiçbiri gelmez", () => {
  assert.deepEqual(names("030284", "FR"), [[], 8]);
  assert.deepEqual(names("040900", "AE"), [[], 5]);
  for (const hs of ["030285", "610910", "", "0302"]) assert.deepEqual(buyersFor(hs, "DE"), { here: [], others: [] });
});

test("kayıtlar tam: 13 firma, iki dil, https kaynak; kişisel iletişim bilgisi yok", () => {
  assert.equal(BUYERS.length, 13);
  assert.equal(new Set(BUYERS.map((b) => b.name)).size, 13);
  assert.match(CHECKED, /^\d{4}-\d{2}-\d{2}$/);
  for (const b of BUYERS) {
    assert.ok(MARKETS.includes(b.country) && b.hs.every((h) => checkHs(h) === "ok"), b.name);
    assert.ok(TEXT.tr.buyers.region[b.region] && TEXT.en.buyers.region[b.region], b.name);
    assert.equal(new URL(b.source).protocol, "https:");
    for (const text of [b.role.tr, b.role.en, b.note.tr, b.note.en]) assert.ok(text.length > 3, b.name);
    assert.doesNotMatch(JSON.stringify({ ...b, source: "", hs: [] }), /@|\+?\d[\d\s()-]{7,}/, b.name);
  }
});

test("kart, listenin eksik ve garantisiz olduğunu iki dilde de söyler", () => {
  assert.match(TEXT.tr.buyers.note, /tüm pazarı kapsamaz.*garantisi değildir/);
  assert.match(TEXT.en.buyers.note, /does not cover the whole market.*not a guarantee/);
});
