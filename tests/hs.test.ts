import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCatalog, searchItems } from "../lib/catalog";
import { checkHs, descriptionsAgree, excludesFillet, formsOf, matchesOfficial } from "../lib/hs";
import { PRODUCTS, sectorOf } from "../lib/products";
import { BASS, OFFICIAL } from "./fixtures";

test("HS kodu kontrolü", () => {
  for (const hs of ["030284", "970600"]) assert.equal(checkHs(hs), "ok", hs);
  for (const hs of ["", "3028", "03028a", "0302840", " 30284", "030284\n"]) assert.equal(checkHs(hs), "format", hs);
  for (const hs of ["000000", "770000", "980100", "999999"]) assert.equal(checkHs(hs), "unsupported", hs);
});

test("öne çıkan her ürünün adı resmî tanımıyla uyuşuyor", () => {
  assert.equal(PRODUCTS.length, Object.keys(OFFICIAL).length);
  for (const p of PRODUCTS) assert.ok(matchesOfficial(p.expect, OFFICIAL[p.hs]), `${p.hs} ${p.en}`);
});

test("taze ve dondurulmuş levrek birbirinin yerine geçemez", () => {
  const fresh = PRODUCTS.find((p) => p.hs === "030284")!;
  const frozen = PRODUCTS.find((p) => p.hs === "030384")!;
  assert.equal(matchesOfficial(fresh.expect, OFFICIAL["030384"]), false);
  assert.equal(matchesOfficial(frozen.expect, OFFICIAL["030284"]), false);
});

test("ürün formu yalnızca resmî tanımdan okunur", () => {
  assert.deepEqual(formsOf(BASS), ["fresh", "chilled"]);
  assert.deepEqual(formsOf(OFFICIAL["030384"]), ["frozen"]);
  assert.deepEqual(formsOf("Frozen fillets of trout"), ["frozen", "fillet"]);
  assert.deepEqual(formsOf("Fresh or chilled fish (excl. fillets and frozen fish)"), ["fresh", "chilled"]);
  assert.deepEqual(formsOf("Fish, dried, not smoked"), ["dried"]);
  assert.deepEqual(formsOf("Polypropylene, in primary forms"), []);
  assert.equal(excludesFillet("030284"), true);
  assert.equal(excludesFillet("030489"), false);
});

test("iki kaynağın tanımları karşılaştırılır", () => {
  assert.equal(descriptionsAgree(BASS, "Fresh or chilled sea bass “Dicentrarchus spp.”"), true);
  assert.equal(descriptionsAgree(BASS, "Wooden furniture for bedrooms"), false);
  assert.equal(descriptionsAgree(BASS, ""), true);
});

const list = [
  { hs: "030284", description: BASS, heading: "Fish, fresh or chilled (excl. fish fillets)" },
  { hs: "030384", description: OFFICIAL["030384"], heading: "Frozen fish (excl. fish fillets)" },
  { hs: "030350", description: 'Frozen herrings "Clupea harengus, Clupea pallasii"', heading: "Frozen fish" },
  { hs: "030351", description: 'Frozen herrings "Clupea harengus, Clupea pallasii"', heading: "Frozen fish" },
  { hs: "080921", description: "Fresh cherries (excl. sour cherries)", heading: "Apricots, cherries, peaches" },
  { hs: "080929", description: "Fresh cherries (excl. sour cherries, organic)", heading: "Apricots, cherries, peaches" },
  { hs: "03----", description: "Fish", heading: "" },
  { hs: "990500", description: "Commodities not specified", heading: "" },
];
const items = buildCatalog(list, new Set(["030284", "030384", "030351", "080929"]));
const find = (q: string) => searchItems(items, q, "").map((p) => p.hs);

test("arama ürün formlarını karıştırmaz", () => {
  assert.equal(find("levrek dondurulmuş")[0], "030384");
  assert.equal(find("levrek taze")[0], "030284");
  assert.equal(find("frozen sea bass")[0], "030384");
  // Levrek kodları bütün balık içindir; fileto aramasında çıkmamalı
  for (const hs of ["030284", "030384"]) assert.ok(!find("levrek fileto").includes(hs), hs);
});

test("ticaret kaydı görülmeyen kod silinmez, işaretlenir ve eş uygunluktakilerin ardına gelir", () => {
  const two = buildCatalog([
    { hs: "080910", description: "Fresh plumcots", heading: "Fruit" },
    { hs: "080940", description: "Fresh plumcots", heading: "Fruit" },
  ], new Set(["080940"]));
  const [first, second] = searchItems(two, "plumcots", "");
  assert.deepEqual([first.hs, first.noRecentTrade], ["080940", undefined]);
  assert.deepEqual([second.hs, second.noRecentTrade], ["080910", true]);
});

test("güncel kod listesi alınamazsa hiçbir kod işaretlenmez", () => {
  assert.ok(buildCatalog(list, null).every((p) => !p.noRecentTrade));
});

test("ticaret kaydı olmayan ama aramaya daha uygun kod, zayıf eşleşmenin önünde kalır", () => {
  const two = buildCatalog([
    { hs: "080921", description: 'Fresh sour cherries "Prunus cerasus"', heading: "Apricots, cherries, peaches" },
    { hs: "080910", description: "Fresh apricots", heading: "Apricots, cherries, peaches" },
  ], new Set(["080910"]));
  assert.deepEqual(searchItems(two, "cherries", "").map((p) => p.hs), ["080921", "080910"]);
});

test("ürün olmayan kodlar listeye girmez, aynı ada düşen kodlar ayırt edilir", () => {
  assert.ok(!items.some((p) => p.hs === "03----" || p.hs === "990500"));
  const names = items.filter((p) => ["080921", "080929"].includes(p.hs)).map((p) => p.en);
  assert.equal(new Set(names).size, 2);
});

test("sektör eşlemesi", () => {
  assert.equal(sectorOf("030284"), "sea");
  assert.equal(sectorOf("150920"), "food");
  assert.equal(sectorOf("870830"), "mach");
});
