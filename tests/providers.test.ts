// Ortak kaynak yapısı: kayıtlar ekrandaki rakamlarla aynı mı, bilinmeyen bilgi uyduruluyor mu, karşılaştırma kuralı doğru mu?
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { comparable } from "../lib/providers/comparable";
import { hsEdition } from "../lib/providers/common";
import { getMarket } from "../lib/market";
import { eurostatProvider } from "../lib/providers/eurostat";
import { hmrcProvider } from "../lib/providers/hmrc";
import type { TradeQuery, TradeRecord } from "../lib/providers/types";
import { json, jsonStat, network, ukRows } from "./fixtures";

const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; });

const ask = (change: Partial<TradeQuery> = {}): TradeQuery => ({ hs6: "030284", reporters: ["DE"], partners: "all", flow: "import", freq: "A", from: "2018-01-01", to: "2025-01-01", ...change });
const inYear = (records: TradeRecord[], year: number) => records.filter((r) => r.period.start === `${year}-01-01`);

for (const [name, provider, country, currency] of [["Eurostat", eurostatProvider, "DE", "EUR"], ["HMRC", hmrcProvider, "GB", "GBP"]] as const) {
  test(`${name}: kayıtlar ekrandaki tedarikçi satırlarıyla aynı değeri ve miktarı taşır`, async () => {
    network();
    const screen = await getMarket("030284", country, "sell");
    const { records, missing } = await provider.fetch(ask({ reporters: [country] }));
    const now = inYear(records, screen.year!);
    assert.deepEqual(missing, []);
    assert.equal(now.length, screen.suppliers.length);
    assert.equal(now.reduce((sum, r) => sum + r.value!, 0), screen.value);
    for (const s of screen.suppliers) {
      const r = now.find((x) => x.partner === s.code)!;
      assert.equal(r.value, s.value);
      assert.equal(r.netWeightKg! / 1000, s.tonnes);
      assert.deepEqual([r.reporter, r.currency, r.valuation, r.flow, r.flowDetail], [country, currency, "CIF", "import", "total"]);
      assert.deepEqual(r.product, { system: "HS", version: 2022, code: "030284", hs6: "030284" });
    }
  });
}

test("Eurostat: ülke tanımı ve ticaret sistemi ortağa göre yazılır, toplam satırı yalnızca istenirse gelir", async () => {
  network();
  const { records } = await eurostatProvider.fetch(ask());
  const of = (code: string) => { const r = inYear(records, 2025).find((x) => x.partner === code)!; return [r.partnerBasis, r.tradeSystem]; };
  assert.deepEqual(of("TR"), ["origin", "special"]);
  assert.deepEqual(of("GR"), ["consignment", "unknown"]);
  assert.equal(records.some((r) => r.partner.length !== 2), false);
});

test("Eurostat: eksik miktar null kalır, kaydı olmayan ülke ve yıl için satır üretilmez", async () => {
  const data = jsonStat({ reporter: ["DE", "FR"], partner: ["WORLD", "TR"], product: ["030284"], indicators: ["VALUE_IN_EUROS", "QUANTITY_IN_100KG"], time: ["2024", "2025"] },
    ({ reporter, partner, indicators, time }) => (reporter === "DE" && time === "2025" && indicators === "VALUE_IN_EUROS" ? (partner === "TR" ? 40 : 100) : null));
  globalThis.fetch = (async () => json(data)) as typeof fetch;
  const { records, missing } = await eurostatProvider.fetch(ask({ reporters: ["DE", "FR"], partners: ["WORLD", "TR"] }));
  assert.deepEqual(records.map((r) => [r.partner, r.value, r.netWeightKg, r.missingReason, r.partnerBasis]), [["WORLD", 100, null, "not_available", "unknown"], ["TR", 40, null, "not_available", "origin"]]);
  assert.deepEqual(missing, ["FR"]);
});

test("HMRC: gizlenmiş miktar null ve nedeni yazılı, bitmemiş yıl istenmez", async () => {
  network({ uk: () => json(ukRows([2025], { SuppressionIndex: 1 })) });
  const { records } = await hmrcProvider.fetch(ask({ reporters: ["GB"], partners: ["TR"], from: "2025-01-01", to: "2026-01-01" }));
  assert.deepEqual(records.map((r) => [r.partner, r.value, r.netWeightKg, r.missingReason]), [["TR", 37902230, null, "suppressed"]]);
  const seen = network();
  const none = await hmrcProvider.fetch(ask({ reporters: ["GB"], from: "2026-01-01", to: "2026-01-01" }));
  assert.deepEqual([none.records, none.missing, seen], [[], ["GB"], ["month"]]);
});

test("kapsam dışı sorgu ağa çıkmadan reddedilir", async () => {
  const seen = network();
  assert.equal(eurostatProvider.covers(ask()), true);
  assert.equal(hmrcProvider.covers(ask({ reporters: ["GB"] })), true);
  const wrong: Partial<TradeQuery>[] = [{ flow: "export" }, { freq: "M" }, { hs6: "0302" }, { reporters: ["US"] }, { reporters: [] }, { partners: [] }, { from: "2016-01-01" }, { from: "2025-06-01" }, { from: "2025-01-01", to: "2024-01-01" }];
  for (const change of wrong) {
    assert.equal(eurostatProvider.covers(ask(change)), false, JSON.stringify(change));
    assert.equal(hmrcProvider.covers(ask({ reporters: ["GB"], ...change })), false, JSON.stringify(change));
    await assert.rejects(eurostatProvider.fetch(ask(change)));
  }
  assert.equal(eurostatProvider.covers(ask({ reporters: ["DE", "FR"] })), false); // çok ülke ve bütün ortaklar: Eurostat reddeder
  assert.equal(hmrcProvider.covers(ask({ reporters: ["GB"], partners: ["WORLD"] })), false);
  assert.equal(seen.length, 0);
});

test("kaynak hataları aynen iletilir", async () => {
  network({ detail: () => json({}, 500) });
  await assert.rejects(eurostatProvider.fetch(ask()), { kind: "source" });
});

test("HS baskısı yıla göre", () => {
  assert.deepEqual([2017, 2021, 2022, 2027, 2028].map(hsEdition), [2017, 2017, 2022, 2022, 2028]);
  assert.throws(() => hsEdition(2016));
});

const base = { source: "eurostat", dataset: "DS-045409", valuation: "CIF", currency: "EUR", flow: "import", flowDetail: "total", tradeSystem: "special", partnerBasis: "origin" } as const;

test("comparable: aynı temel karşılaştırılır, her fark kendi nedeniyle reddedilir", () => {
  assert.deepEqual(comparable(base, base), { ok: true });
  assert.deepEqual(comparable(base, { ...base, dataset: "DS-059341" }), { ok: true }); // temel aynıysa kaynak farkı engel değil
  const changes = [
    [{ valuation: "FOB" }, "valuation"], [{ valuation: "CUSTOMS" }, "valuation"], [{ currency: "USD" }, "currency"],
    [{ flowDetail: "general_imports" }, "flowDetail"], [{ flow: "export" }, "flowDetail"],
    [{ tradeSystem: "general" }, "tradeSystem"], [{ partnerBasis: "dispatch" }, "partnerBasis"],
  ] as const;
  for (const [change, reason] of changes) {
    assert.deepEqual(comparable(base, { ...base, ...change }), { ok: false, reason });
    assert.deepEqual(comparable({ ...base, ...change }, base), { ok: false, reason });
  }
});

test("comparable: birden çok farkta sıradaki ilk neden bildirilir", () => {
  assert.deepEqual(comparable(base, { ...base, valuation: "FOB", currency: "USD", partnerBasis: "unknown" }), { ok: false, reason: "valuation" });
  assert.deepEqual(comparable(base, { ...base, currency: "USD", partnerBasis: "unknown" }), { ok: false, reason: "currency" });
});

test("comparable: bilinmeyen temel aynı sayılmaz", () => {
  const no = { ...base, valuation: "UNKNOWN" } as const;
  assert.deepEqual(comparable(no, no), { ok: false, reason: "valuation" });
  const system = { ...base, tradeSystem: "unknown" } as const, partner = { ...base, partnerBasis: "unknown" } as const;
  assert.deepEqual(comparable(system, system), { ok: true }); // aynı kaynak, aynı kural
  assert.deepEqual(comparable(system, { ...system, dataset: "DS-059341" }), { ok: false, reason: "tradeSystem" });
  assert.deepEqual(comparable(partner, { ...partner, dataset: "DS-059341" }), { ok: false, reason: "partnerBasis" });
  assert.deepEqual(comparable(base, system), { ok: false, reason: "tradeSystem" });
});

test("comparable: gerçek kayıtlarda Almanya (euro) ile Birleşik Krallık (sterlin) karşılaştırılmaz", async () => {
  network();
  const de = inYear((await eurostatProvider.fetch(ask())).records, 2025), gb = inYear((await hmrcProvider.fetch(ask({ reporters: ["GB"] }))).records, 2025);
  const tr = (list: TradeRecord[]) => list.find((r) => r.partner === "TR")!;
  assert.deepEqual(comparable(tr(de), tr(gb)), { ok: false, reason: "currency" });
  assert.deepEqual(comparable(tr(de), de.find((r) => r.partner === "GR")!), { ok: false, reason: "tradeSystem" }); // menşe ile sevk ülkesi
});
