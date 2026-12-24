// Türkiye'nin kendi verisi (Eurostat DS-059341). Rakamlar 24.12.2026'da canlı cevaptan alındı: 0303.84, dondurulmuş levrek. Ağa çıkılmaz.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { comparable } from "../lib/providers/comparable";
import { eurostatProvider } from "../lib/providers/eurostat";
import { turkiyeProvider } from "../lib/providers/eurostatTurkiye";
import type { TradeQuery, TradeRecord } from "../lib/providers/types";
import { SourceError } from "../lib/types";
import { json, network } from "./fixtures";

const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; });

// ortak ülke, 2024 euro, 2024 kg, 2025 euro, 2025 kg
const EXPORT = `WORLD 24217260 4974901 25349075 3880967|EXT_EU 20383990 4220355 20899545 3204704|INT_EU 3833270 754546 4449530 676263|AE 129899 31505 138430 25000|AT 7781 1040 - -|AZ 47866 8089 45465 7029|BE 15362 2580 - -
BG 9751 2000 10077 1800|BY 9904 2000 189442 28900|CA 635703 85966 830419 99953|CH 16191 3150 24350 4050|DE 1356943 236701 511289 84349|DO 28054 4520 105968 13987|ES 185005 37700 231272 34550|FR 245441 41747 1244153 171965
GB 3547533 660568 3477616 516243|GE 4864 950 - -|GR 35223 5900 34193 5400|HK 610 100 - -|HR 21150 4800 12602 2400|IQ 17452 2600 14977 2842|IT 454732 68743 159507 23196|JO 365772 88030 151003 25100|KW 879275 165690 1145138 167225
KZ 432215 79235 557080 85600|LB 31338 5150 17204 4180|LT 12809 2240 - -|LY 1857411 456000 - -|MD 630 100 - -|MK 11649 2200 24153 4300|MX - - 13958 2100|MY 6642 1002 - -|NL 666427 161413 1043065 156872|PL 16111 2915 32842 4960
PT 451296 117147 539982 100720|QU 3627 765 12074 3000|RO 186837 34540 421869 55471|RU 6379432 1596108 8441853 1387635|SE 11485 2080 - -|SG 31853 4500 9593 1201|SI 156917 33000 208679 34580|SS 1028 60 - -|SY 689 200 - -
TH 135993 39000 108076 24000|TM 14378 3000 - -|UA 64226 11230 17175 2490|US 5634216 948977 5437829 777509|UZ 36244 8000 51421 8460|XS 59296 11660 86321 13900`;
const IMPORT = "WORLD 17608 3154 783 3|EXT_EU 17608 3154 783 3|CN - - 783 3|GB 17608 3154 - -|VA - - - -";
const MONTHS = "WORLD 3128503 401970 2244001 289085 2957341 381072|DE 124403 13232 117886 12749 3603 482|US 544244 68203 643102 79176 918017 114190";

const table = (text: string) => new Map(text.split(/[|\n]/).map((l) => { const [code, ...v] = l.split(" "); return [code, v.map((x) => (x === "-" ? null : Number(x)))] as const; }));

// Canlı cevabın boyut sırasıyla aynı biçimde kurar. Kaynak, boş olan son dönemleri de listede gösterir.
function reply(rows: Map<string, (number | null)[]>, times: string[], ask: { flow: string; freq?: string; product?: string }) {
  const partner = [...rows.keys()], time = [...times, ...(ask.freq === "M" ? ["2026-10"] : ["2026"])];
  const value: Record<string, number> = {};
  partner.forEach((p, i) => ["VALUE_EUR", "QUANTITY_KG"].forEach((_, k) => times.forEach((_, t) => { const v = rows.get(p)![t * 2 + k]; if (v !== null) value[(i * 2 + k) * time.length + t] = v; })));
  const dim = (codes: string[]) => ({ category: { index: Object.fromEntries(codes.map((c, i) => [c, i])), label: {} } });
  const all: Record<string, string[]> = { freq: [ask.freq ?? "A"], reporter: ["TR"], partner, product: [ask.product ?? "030384"], flow: [ask.flow], indicators: ["VALUE_EUR", "QUANTITY_KG"], time };
  return { version: "2.0", class: "dataset", updated: "2026-12-16T11:00:00+0100", value, id: Object.keys(all), size: Object.values(all).map((c) => c.length), dimension: Object.fromEntries(Object.entries(all).map(([k, c]) => [k, dim(c)])) };
}
let asked: URL[] = [];
const answer = (body: unknown, status = 200) => { asked = []; globalThis.fetch = (async (u: string) => { asked.push(new URL(u)); return json(body, status); }) as typeof fetch; };
const ask = (change: Partial<TradeQuery> = {}): TradeQuery => ({ hs6: "030384", reporters: ["TR"], partners: "all", flow: "export", freq: "A", from: "2024-01-01", to: "2025-01-01", ...change });
const of = (list: TradeRecord[], partner: string, start = "2025-01-01") => list.find((r) => r.partner === partner && r.period.start === start);
const YEARS = ["2024", "2025"];
const isFormat = (e: unknown) => e instanceof SourceError && e.kind === "format";

test("Türkiye ihracatı: FOB, varış ülkesi, net kg; toplam satırları karışmaz", async () => {
  answer(reply(table(EXPORT), YEARS, { flow: "2" }));
  const { records, missing, sourceUpdatedAt } = await turkiyeProvider.fetch(ask());
  assert.deepEqual([missing, sourceUpdatedAt], [[], "2026-12-16T11:00:00+0100"]);
  const last = records.filter((r) => r.period.start === "2025-01-01");
  assert.equal(last.reduce((sum, r) => sum + r.value!, 0), 25349075);
  assert.equal(last.reduce((sum, r) => sum + r.netWeightKg!, 0), 3880967);
  assert.equal(records.some((r) => r.partner.length !== 2), false);
  const us = of(records, "US")!;
  assert.deepEqual([us.value, us.netWeightKg, us.valuation, us.partnerBasis, us.flow, us.currency, us.tradeSystem], [5437829, 777509, "FOB", "destination", "export", "EUR", "unknown"]);
  assert.deepEqual(us.product, { system: "HS", version: 2022, code: "030384", hs6: "030384" });
  assert.equal(of(records, "QU")!.partnerBasis, "unknown"); // ülkesi belirtilmeyen
  assert.equal(of(records, "LY"), undefined); // 2025'te kayıt yok: sıfır yazılmaz
  assert.equal(of(records, "LY", "2024-01-01")!.value, 1857411);
});

test("Türkiye ithalatı: CIF ve menşe ülkesi", async () => {
  answer(reply(table(IMPORT), YEARS, { flow: "1" }));
  const { records } = await turkiyeProvider.fetch(ask({ flow: "import" }));
  assert.equal(asked[0].searchParams.get("flow"), "1");
  assert.deepEqual(records.map((r) => [r.partner, r.period.start, r.value, r.netWeightKg, r.valuation, r.partnerBasis, r.tradeSystem]), [
    ["CN", "2025-01-01", 783, 3, "CIF", "origin", "unknown"], ["GB", "2024-01-01", 17608, 3154, "CIF", "origin", "unknown"],
  ]);
});

test("Türkiye aylık veri: yayımlanmamış ay için kayıt üretilmez", async () => {
  answer(reply(table(MONTHS), ["2026-07", "2026-08", "2026-09"], { flow: "2", freq: "M" }));
  const { records } = await turkiyeProvider.fetch(ask({ freq: "M", partners: ["WORLD", "DE", "US"], from: "2026-07-01", to: "2026-12-01" }));
  assert.equal(records.length, 9);
  assert.deepEqual([of(records, "US", "2026-09-01")!.value, of(records, "WORLD", "2026-09-01")!.netWeightKg, of(records, "WORLD", "2026-10-01")], [918017, 381072, undefined]);
  assert.equal(records.every((r) => r.period.freq === "M" && r.status === "provisional"), true);
});

test("Türkiye: eksik miktar null kalır, toplamı tutmayan veya başka sorguya ait cevap reddedilir", async () => {
  const noKg = table(IMPORT);
  for (const code of noKg.keys()) noKg.get(code)![1] = null;
  answer(reply(noKg, YEARS, { flow: "1" }));
  const gb = of((await turkiyeProvider.fetch(ask({ flow: "import" }))).records, "GB", "2024-01-01")!;
  assert.deepEqual([gb.value, gb.netWeightKg, gb.missingReason], [17608, null, "not_available"]);

  const lost = table(EXPORT);
  lost.delete("US");
  answer(reply(lost, YEARS, { flow: "2" }));
  await assert.rejects(turkiyeProvider.fetch(ask()), isFormat);
  answer(reply(table(EXPORT), YEARS, { flow: "1" })); // ihracat istendi, ithalat geldi
  await assert.rejects(turkiyeProvider.fetch(ask()), isFormat);
  answer(reply(table(EXPORT), YEARS, { flow: "2", product: "030284" }));
  await assert.rejects(turkiyeProvider.fetch(ask()), isFormat);
  answer({ error: [{ status: 413, label: "EXTRACTION_TOO_BIG: The requested extraction is too big" }] }, 413);
  await assert.rejects(turkiyeProvider.fetch(ask()), { kind: "noProduct" }); // bilinmeyen kodda canlı cevap budur
});

test("Türkiye kapsamı: iki akış, yıllık ve aylık; başka ülke ve geniş aralık ağa çıkmadan reddedilir", async () => {
  answer({});
  for (const change of [{}, { flow: "import" }, { freq: "M", from: "2024-01-01", to: "2026-12-01" }] as Partial<TradeQuery>[]) assert.equal(turkiyeProvider.covers(ask(change)), true, JSON.stringify(change));
  for (const change of [{ reporters: ["CH"] }, { reporters: [] }, { partners: [] }, { hs6: "0303" }, { from: "2016-01-01" }, { from: "2024-06-01" }, { freq: "M", from: "2023-01-01", to: "2026-01-01" }] as Partial<TradeQuery>[]) {
    assert.equal(turkiyeProvider.covers(ask(change)), false, JSON.stringify(change));
    await assert.rejects(turkiyeProvider.fetch(ask(change)));
  }
  assert.equal(asked.length, 0);
});

test("Türkiye'nin FOB ihracatı, Almanya'nın CIF ithalatıyla sessizce karşılaştırılmaz", async () => {
  answer(reply(table(EXPORT), YEARS, { flow: "2" }));
  const sold = of((await turkiyeProvider.fetch(ask())).records, "DE")!;
  network();
  const bought = (await eurostatProvider.fetch(ask({ hs6: "030284", reporters: ["DE"], flow: "import" }))).records.find((r) => r.partner === "TR")!;
  assert.deepEqual(comparable(sold, bought), { ok: false, reason: "valuation" });
});
