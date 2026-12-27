import assert from "node:assert/strict";
import { test } from "node:test";
import { BUSINESS_TYPES, BUYERS, buyersFor, problemsOfBuyer, type Buyer } from "../lib/buyers";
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
  for (const b of BUYERS) {
    assert.ok(MARKETS.includes(b.country) && b.hs.every((h) => checkHs(h) === "ok"), b.name);
    assert.ok(TEXT.tr.buyers.region[b.region] && TEXT.en.buyers.region[b.region], b.name);
    assert.equal(new URL(b.source).protocol, "https:");
    assert.deepEqual(problemsOfBuyer(b), [], b.name); // iki dilde ürün ve kanıt metni, gerçek tarih, geçerli tür
    assert.doesNotMatch(JSON.stringify({ ...b, source: "", hs: [], lastVerifiedDate: null }), /@|\+?\d[\d\s()-]{7,}/, b.name);
  }
});

test("kart, listenin eksik ve garantisiz olduğunu iki dilde de söyler", () => {
  assert.match(TEXT.tr.buyers.note, /tüm pazarı kapsamaz.*garantisi değildir/);
  assert.match(TEXT.en.buyers.note, /does not cover the whole market.*not a guarantee/);
});

test("yalnızca Fag Trading ithalatçı yazılır; rapor ve dizinden gelenler doğrulanmamış kalır", () => {
  const of = (type: string) => BUYERS.filter((b) => b.businessType === type).map((b) => b.name);
  assert.deepEqual(of("Importer"), ["Fag Trading"]);
  assert.deepEqual(of("Unknown"), ["Walter Lang GmbH", "Breitsamer + Ulrich GmbH & Co.", "Sonnentracht GmbH"]);
  assert.deepEqual(of("Producer"), ["AnT Seafood B.V."]);
  assert.ok(BUYERS.every((b) => b.researchMethod === "pilot"));
  assert.deepEqual([...new Set(BUYERS.map((b) => b.lastVerifiedDate))].sort(), ["2026-12-25", "2026-12-27"]);
});

test("alıcı şeması bozuk kaydı yakalar, bilinmeyen tarih null olabilir", () => {
  const good = BUYERS.find((b) => b.name === "Netuno USA Inc.")!, fag = BUYERS.find((b) => b.name === "Fag Trading")!;
  const problems = (change: Record<string, unknown>, from: Buyer = good) => problemsOfBuyer({ ...from, ...change } as Buyer);
  assert.deepEqual(problems({ lastVerifiedDate: null }), []);
  for (const d of ["2026-02-30", "27.12.2026", "", undefined]) assert.deepEqual(problems({ lastVerifiedDate: d }), ["lastVerifiedDate"], String(d));
  assert.deepEqual(problems({ businessType: "Buyer" }), ["businessType"]);
  assert.deepEqual(problems({ evidenceDescription: null, productRelevance: { tr: "Levrek", en: "" } }), ["productRelevance", "evidenceDescription"]);
  assert.deepEqual(problems({ researchMethod: "live_web_research" }), ["researchMethod"]);
  assert.deepEqual(problems({ source: "http://ornek.com" }), ["source"]);
  // Türkiye menşeli ürün satmak ithalatçı yapmaz; dizin veya rapor da ithalatın kanıtı sayılmaz.
  assert.deepEqual(problems({ businessType: "Importer" }), ["importerWithoutEvidence"]);
  assert.deepEqual(problems({ source: "https://www.cbi.eu/x" }, fag), ["importerWithoutEvidence"]);
});

test("her tür iki dilde yazılır ve not iki ayrımı da söyler", () => {
  for (const t of [TEXT.tr.buyers, TEXT.en.buyers]) assert.deepEqual(Object.keys(t.type), [...BUSINESS_TYPES]);
  assert.match(TEXT.tr.buyers.typeNote, /ithalatçı olduğunu.*Türkiye'den aldığını göstermez/);
  assert.match(TEXT.en.buyers.typeNote, /does not make a company an importer.*does not mean it buys from Türkiye/);
});
