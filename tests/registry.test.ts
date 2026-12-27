// Kaynak kimliği ve sağlayıcı yönlendirmesi: her kaynağın tek kimliği var mı, her ülke doğru sağlayıcıya gidiyor mu?
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, test } from "node:test";
import { COMTRADE, EU, MARKETS } from "../lib/countries";
import { EXPORTS_URL, SOURCE_URL, TEXT } from "../lib/i18n";
import { getMarket } from "../lib/market";
import { comparable } from "../lib/providers/comparable";
import { importProviderOf, providerOf, PROVIDERS } from "../lib/providers/registry";
import { sourceIds, SOURCES, TURKIYE } from "../lib/providers/sources";
import type { TradeQuery } from "../lib/providers/types";
import { json, jsonStat, network } from "./fixtures";

const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; });
const ask = (change: Partial<TradeQuery> = {}): TradeQuery => ({ hs6: "030284", reporters: ["DE"], partners: "all", flow: "import", freq: "A", from: "2018-01-01", to: "2025-01-01", ...change });

test("dört kaynak kimliği vardır, TÜİK bunlardan biri değildir", () => {
  assert.deepEqual(sourceIds, ["eurostat", "hmrc", "us_census", "un_comtrade"]);
  assert.doesNotMatch(JSON.stringify(SOURCES), /t[uü][iıİ]k|turkstat/i);
  for (const p of Object.values(PROVIDERS)) assert.ok(sourceIds.includes(p.source));
  for (const [key, p] of Object.entries(PROVIDERS)) assert.equal(p.key, key);
});

test("Türkiye sağlayıcısının kaynağı Eurostat'tır, kayıtlarında da öyle yazar", async () => {
  assert.deepEqual([PROVIDERS.eurostatTurkiye.source, TURKIYE.source], ["eurostat", "eurostat"]);
  network();
  const { records } = await PROVIDERS.eurostatTurkiye.fetch(ask({ reporters: ["TR"], flow: "export" }));
  assert.ok(records.length > 10);
  assert.deepEqual([...new Set(records.map((r) => `${r.source} ${r.dataset} ${r.valuation} ${r.currency}`))], ["eurostat DS-059341 FOB EUR"]);
  for (const t of [TEXT.tr, TEXT.en]) assert.match(t.monthly.source("turkiye", null, "x"), /Eurostat, DS-059341/);
});

test("kaynağı TÜİK diye yazan kod yok", () => {
  const files = (dir: string): string[] => readdirSync(new URL(`../${dir}/`, import.meta.url), { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && /tsx?$/.test(f.name)).map((f) => `${f.parentPath}/${f.name}`);
  for (const f of ["lib", "app", "components"].flatMap(files)) assert.doesNotMatch(readFileSync(f, "utf8"), /tr_tuik|"tuik"|Kaynak: TÜİK|Source: (TÜİK|TurkStat)/, f);
});

test("ekrandaki ad ve adresler kayıttan gelir, API'deki eski adlar değişmez", () => {
  assert.deepEqual(Object.keys(SOURCE_URL), ["eurostat", "hmrc", "census", "comtrade"]);
  assert.deepEqual(TEXT.tr.badgeSource, { eurostat: "Eurostat", hmrc: "HMRC", census: "US Census", comtrade: "UN Comtrade" });
  assert.deepEqual([TEXT.tr.sourceLink.eurostat, TEXT.en.sourceLink.census], ["Kaynak: Eurostat, DS-045409", "Source: US Census Bureau, International Trade API"]);
  assert.match(EXPORTS_URL, /eurostat.*ds-059341/);
});

test("her pazarın tek sağlayıcısı vardır ve o sağlayıcı ülkeyi gerçekten kapsar; kapsam dışı ülke başka kaynağa sapmaz", async () => {
  for (const c of MARKETS) {
    const id = importProviderOf(c);
    assert.equal(id, EU.includes(c) ? "eurostat" : c === "GB" ? "hmrc" : c === "US" ? "us_census" : "un_comtrade", c);
    assert.equal(PROVIDERS[id!].covers(ask({ reporters: [c] })), true, c);
  }
  assert.ok(Object.keys(COMTRADE).every((c) => !EU.includes(c)));
  for (const c of ["RU", "TR", "XX", "", "constructor"]) assert.equal(importProviderOf(c), null, c);
  const seen = network();
  await assert.rejects(getMarket("030284", "RU", "sell"));
  assert.equal(seen.length, 0);
});

test("sağlayıcı adı: yeni ve eski adlar çalışır, tanınmayan ad reddedilir", () => {
  assert.equal(providerOf("us_census"), PROVIDERS.us_census);
  assert.equal(providerOf("eurostat_comext"), PROVIDERS.eurostat);
  assert.equal(providerOf("eurostat_ds059341"), PROVIDERS.eurostatTurkiye);
  assert.equal(providerOf("uk_hmrc"), PROVIDERS.hmrc);
  for (const x of ["tr_tuik", "tuik", "toString", "", null]) assert.equal(providerOf(x), null);
});

test("ülke satırları ile kaynağın toplam satırı ayrı döner", async () => {
  network();
  const r = await PROVIDERS.eurostat.fetch(ask());
  assert.equal(r.records.some((x) => x.partner === "WORLD"), false);
  const world = r.totals!.find((x) => x.partner === "WORLD" && x.period.start === "2025-01-01")!;
  assert.deepEqual([world.value, world.partnerBasis, r.years!.at(-1)], [21279754, "unknown", 2025]);
  // Kaynağın toplamı yalnızca bütün ülkeler istendiğinde anlamlıdır, tek ortak sorulunca verilmez.
  network({ detail: () => json(jsonStat({ reporter: ["DE"], partner: ["TR"], product: ["030284"], indicators: ["VALUE_IN_EUROS", "QUANTITY_IN_100KG"], time: ["2025"] }, () => 1)) });
  assert.equal((await PROVIDERS.eurostat.fetch(ask({ partners: ["TR"] }))).totals, undefined);
});

test("Eurostat'ın iki veri seti aynı kaynaktır ama aynı temel sayılmaz", async () => {
  network();
  const eu = (await PROVIDERS.eurostat.fetch(ask())).records.find((r) => r.partner === "GR")!;
  const other = { ...eu, dataset: "DS-059341" } as const;
  assert.equal(eu.source, other.source);
  assert.deepEqual(comparable(eu, eu), { ok: true });
  assert.deepEqual(comparable(eu, other), { ok: false, reason: "tradeSystem" });
});
