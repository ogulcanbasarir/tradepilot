import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCatalog, searchItems } from "../lib/catalog";
import { checkHs } from "../lib/hs";
import { plain, PRODUCTS } from "../lib/products";
import { tariffCodes, tariffName, tariffOf, tariffPath, withoutExclusions } from "../lib/tariff";

const items = buildCatalog([], null);
const find = (q: string) => searchItems(items, q, "").map((p) => p.hs);

test("cetvel eksiksiz: 97 faslın tamamı, HS 2022 kod sayısı", () => {
  const codes = tariffCodes();
  assert.equal(codes.length, 5612);
  assert.ok(codes.every((hs) => checkHs(hs) === "ok"));
  assert.equal(new Set(codes.map((hs) => hs.slice(0, 2))).size, 96); // 77. fasıl boştur
  assert.ok(codes.every((hs) => tariffPath(hs)!.every((s) => s.length > 1)));
});

test("eski yılların cetveli karışmamış", () => {
  // 2022'de kaldırılan veya bölünen kodlar yok, yerlerine gelenler var
  for (const hs of ["851712", "880310", "970110", "854140", "030240", "030350"]) assert.equal(tariffName(hs), null, hs);
  for (const hs of ["851713", "880730", "970121", "854143", "030241", "030351"]) assert.ok(tariffName(hs), hs);
});

test("her kodun adı kendine özgüdür ve yalnızca 'Diğerleri' olamaz", () => {
  const names = tariffCodes().map((hs) => tariffName(hs)!);
  assert.equal(new Set(names).size, names.length);
  assert.ok(!names.some((n) => /^diğer(leri)?$/i.test(n)));
  assert.equal(tariffName("610990"), "Tişörtler, fanilalar, atletler, kaşkorseler ve diğer iç giyim... › Dokumaya elverişli diğer maddelerden");
  assert.match(tariffName("020421")!, /taze veya soğutulmuş\) › Karkas/);
  assert.match(tariffName("020441")!, /dondurulmuş\) › Karkas/);
});

test("kısa adlarımız cetveldeki tanımla uyuşur", () => {
  const expected: Record<string, string> = {
    "030284": "levregi", "030285": "izmaritgiller", "030384": "levregi", "030211": "alabalik", "030617": "karides", "150920": "sizma",
    "080420": "incir", "080222": "findik", "190219": "makarna", "610910": "pamuktan", "570242": "sentetik", "420221": "deri",
    "940350": "yatak oda", "680291": "mermer", "690721": "0,5", "870830": "fren", "841810": "buzdolap", "390210": "polipropilen",
    "760421": "profil", "340250": "perakende",
  };
  for (const { hs } of PRODUCTS) assert.ok(plain(tariffOf(hs).text ?? "").includes(expected[hs]), `${hs}: ${tariffOf(hs).text}`);
});

test("günlük Türkçe aramalar doğru pozisyonu öne getirir", () => {
  const cases: [string, string][] = [
    ["domates", "070200"], ["DOMATES", "0702"], ["ayakkabı", "64"], ["ayakkabılar", "64"], ["buzdolabı", "8418"], ["ilaç", "3004"],
    ["mobilya", "94"], ["lastik", "4011"], ["çimento", "2523"], ["bal", "040900"], ["altın", "7108"], ["laptop", "847130"],
    ["cep telefonu", "8517"], ["kuru üzüm", "080620"], ["bulaşık makinesi", "8422"], ["bulaşık makinası", "8422"], ["bisiklet", "871200"],
    ["zeytinyağı", "1509"], ["levreği", "030284"], ["cipura", "030285"], ["peynir", "0406"], ["pamuk", "5201"],
  ];
  for (const [q, start] of cases) assert.ok(find(q)[0]?.startsWith(start), `${q}: ${find(q)[0]}`);
});

test("kod ile arama", () => {
  assert.ok(find("0302").every((hs) => hs.startsWith("0302")));
  assert.deepEqual(find("03.02"), find("0302"));
  assert.deepEqual(find("0302.84.00.00.00"), ["030284"]);
  assert.deepEqual(find("123456"), []);
});

test("kapsam dışı bırakılan ürün aramada çıkmaz", () => {
  assert.equal(withoutExclusions("Balıklar (taze) (03.04 pozisyonundaki filetolar (kıyılmış) hariç)"), "Balıklar (taze)");
  assert.ok(!find("fileto").some((hs) => hs.startsWith("0302")));
});

test("cetvelde olmayan kod adla önerilmez, kodu yazılınca işaretli gelir", () => {
  const old = buildCatalog([{ hs: "030240", description: "Fresh or chilled herrings", heading: "Fish" }], null);
  assert.ok(!searchItems(old, "herrings", "").some((p) => p.hs === "030240"));
  const [p] = searchItems(old, "030240", "");
  assert.equal(p.notInTariff, true);
  assert.equal(p.tr, "Fresh or chilled herrings");
  assert.deepEqual(tariffOf("030240"), { date: "2026-01-01", name: null, text: null });
});
