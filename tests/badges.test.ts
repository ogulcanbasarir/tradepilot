import assert from "node:assert/strict";
import { test } from "node:test";
import { hostOf, linkKind } from "../lib/badges";
import { BUYERS } from "../lib/buyers";
import { MARKETS } from "../lib/countries";
import { TEXT } from "../lib/i18n";

test("firmanın kendi sitesi olmayan kaynak 'Web sitesi' rozeti almaz", () => {
  const external = BUYERS.filter((b) => linkKind(b.source) === "external").map((b) => b.name);
  assert.deepEqual(external, ["Walter Lang GmbH", "Sonnentracht GmbH"]);
  assert.equal(linkKind("https://www.cbi.eu/x"), "external");
  assert.equal(linkKind("https://netunousa.com/x"), "website");
  assert.equal(hostOf("https://www.breitsamer.de/en/"), "breitsamer.de");
});

test("kapsam rozeti gerçek pazar sayısını yazar", () => {
  assert.equal(TEXT.tr.coverage(MARKETS.length), "48 pazar · canlı");
  assert.match(TEXT.tr.coverageAbout, /saklanır/);
});

test("web sitesi sekmesi çalışmadığını ve adresin gönderilmediğini iki dilde de söyler", () => {
  assert.match(TEXT.tr.hero.siteSoon, /henüz çalışmıyor.*hiçbir yere gönderilmedi/);
  assert.match(TEXT.en.hero.siteSoon, /does not work yet.*not sent anywhere/);
});
