// Aylık kart. Rakamlar 25.12.2026'da canlı cevaplardan alındı: 0303.84, dondurulmuş levrek. Ağa çıkılmaz.
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { GET } from "../app/api/monthly/route";
import { TEXT } from "../lib/i18n";
import { getMarket } from "../lib/market";
import { buildMonthly, getMonthly, yearsShown } from "../lib/monthly";
import type { TradeRecord } from "../lib/providers/types";
import { json, network, reply, table } from "./fixtures";

const real = globalThis.fetch, oldKey = process.env.CENSUS_API_KEY;
const TODAY = new Date(2026, 11, 25);
beforeEach(() => { process.env.CENSUS_API_KEY = "test-anahtari"; mock.method(console, "error", () => {}); });
afterEach(() => { mock.restoreAll(); globalThis.fetch = real; if (oldKey === undefined) delete process.env.CENSUS_API_KEY; else process.env.CENSUS_API_KEY = oldKey; });

// Türkiye'nin ihracatı: ülke, sonra 2026 temmuz, ağustos ve eylül için euro ve kg
const TR = `WORLD 3128503 401970 2244001 289085 2957341 381072|AE - - - - 172159 24000|BY - - 10712 1570 40886 6000|CA 102692 10300 - - 71490 7185|CH - - - - 6718 900|DE 124403 13232 117886 12749 3603 482|DO 39744 4540 - - - -|FR 30068 3500 3885 500 - -
GB 775356 85690 293531 27088 437456 44114|HK - - - - 97 16|IQ 9971 1270 9122 1120 3603 520|IT 33383 4405 44867 5947 11271 1820|JO 26544 4000 - - - -|KW 194351 23750 229372 28250 255939 30750|KZ - - 27135 4000 21780 3000|LY 317890 46000 - - - -
MD - - - - 824 100|NL 143626 22260 21559 3200 4245 630|PL 9265 1200 - - - -|PT 26212 4320 34552 6000 - -|QU 15593 3760 10395 2400 6868 1600|RO 19244 2240 94928 12880 70299 8600|RU 575921 81600 524431 76205 591611 85165
SG 10978 1200 - - - -|SI - - 56168 8000 - -|TH 124449 20000 122356 20000 340475 52000|TJ 4569 500 - - - -|US 544244 68203 643102 79176 918017 114190`;
const trReply = (rows = table(TR), times = ["2026-07", "2026-08", "2026-09"]) => json(reply(rows, times, { flow: "2", freq: "M" }));

// ABD ithalatı: ay, ülke, GEN_VAL, GEN_CIF, CON_VAL, CON_CIF, GEN_QY1, CON_QY1
const US = `2026-09 2010 3000 3033 3000 3033 3000 3000|2026-09 4210 163799 171981 18664 25057 11225 2020|2026-09 4890 1283659 1324527 1283659 1324527 122126 122126|2026-09 5700 44048 49300 44048 49300 10051 10051
2026-10 4210 149691 155456 6503 9154 11152 960|2026-10 4890 402264 414839 402264 414839 46961 46961|2026-10 5700 246481 258164 62341 71524 43683 22309|2026-10 5830 27727 28939 27727 28939 4660 4660`.split(/[|\n]/).map((l) => l.split(" "));
const usReply = (url: string, unit = (_country: string): string => "KG") => {
  const year = new URL(url).searchParams.get("time")!.match(/\d{4}/)![0];
  const mine = US.filter(([time]) => time.startsWith(year));
  if (!mine.length) return new Response(null, { status: 204 });
  const totals = [...new Set(mine.map(([time]) => time))].map((time) => [time, "-", ...[2, 3, 4, 5, 6, 7].map((k) => String(mine.filter((r) => r[0] === time).reduce((sum, r) => sum + Number(r[k]), 0)))]);
  return json([
    ["CTY_CODE", "UNIT_QY1", "GEN_VAL_MO", "GEN_CIF_MO", "CON_VAL_MO", "CON_CIF_MO", "GEN_QY1_MO", "GEN_QY1_MO_FLAG", "CON_QY1_MO", "CON_QY1_MO_FLAG", "SUMMARY_LVL", "COMM_LVL", "I_COMMODITY", "time"],
    ...[...mine, ...totals].map(([time, c, gv, gc, cv, cc, gq, cq]) => [c, unit(c), gv, gc, cv, cc, gq, "-", cq, "-", "DET", "HS10", "0303840000", time]),
  ]);
};
let asked: string[] = [];
const net = (answer: (url: string) => Response) => { asked = []; globalThis.fetch = (async (u: string) => { asked.push(String(u)); return answer(String(u)); }) as typeof fetch; };

test("Türkiye: aylık FOB değer ve kilo fiyatı kaynakla aynı, tek sorgu gider", async () => {
  net(() => trReply());
  const m = await getMonthly("030384", "turkiye", TODAY);
  assert.equal(asked.length, 1);
  assert.deepEqual([m.currency, m.valuation, m.latest, m.partial], ["€", "FOB", { year: 2026, month: 9 }, true]);
  assert.deepEqual(m.years.map((y) => [y.year, y.provisional]), [[2026, true]]);
  assert.deepEqual(m.years[0].values.slice(6), [3128503, 2244001, 2957341, null, null, null]);
  assert.deepEqual(m.years[0].prices.slice(6, 9).map((p) => p!.toFixed(2)), ["7.78", "7.76", "7.76"]);
});

test("kaydı olmayan ay sıfır değil null olur, ortadaki boşluk da doldurulmaz", async () => {
  const gap = table(TR);
  for (const v of gap.values()) v[2] = v[3] = null; // ağustos kaynakta yokmuş gibi
  net(() => trReply(gap));
  const [y] = (await getMonthly("030384", "turkiye", TODAY)).years;
  assert.deepEqual(y.values, [null, null, null, null, null, null, 3128503, null, 2957341, null, null, null]);
  assert.equal(y.prices[7], null);
  assert.equal([...y.values, ...y.prices].includes(0), false);
});

test("bir ülkenin miktarı eksikse o ayın fiyatı verilmez, değeri kalır", async () => {
  const hidden = table(TR);
  hidden.get("HK")![5] = null;
  hidden.get("WORLD")![5]! -= 16;
  net(() => trReply(hidden));
  const [y] = (await getMonthly("030384", "turkiye", TODAY)).years;
  assert.deepEqual([y.values[8], y.prices[8], y.prices[7]!.toFixed(2)], [2957341, null, "7.76"]);
});

test("ABD: genel ithalatın CIF değeri, dolar; diğer üç ölçü toplama girmez", async () => {
  net((url) => usReply(url));
  const m = await getMonthly("030384", "census", TODAY);
  assert.equal(asked.length, 3); // her yıl bir sorgu
  assert.deepEqual([m.currency, m.valuation, m.latest, m.partial], ["$", "CIF", { year: 2026, month: 10 }, true]);
  assert.deepEqual(m.years.map((y) => y.year), [2026]); // kaydı olmayan yıl için boş çizgi üretilmez
  assert.deepEqual(m.years[0].values.slice(7), [null, 1548841, 857398, null, null]);
  assert.deepEqual(m.years[0].prices.slice(8, 10).map((p) => p!.toFixed(2)), ["10.58", "8.05"]);
});

test("ABD: birim kilogram değilse veya karışıksa kilo fiyatı yoktur", async () => {
  net((url) => usReply(url, () => "DOZ"));
  const dozen = (await getMonthly("030384", "census", TODAY)).years[0];
  assert.deepEqual([dozen.values[8], dozen.prices.every((p) => p === null)], [1548841, true]);
  net((url) => usReply(url, (c) => (c === "5700" ? "NO" : "KG")));
  assert.equal((await getMonthly("030384", "census", TODAY)).years[0].prices.every((p) => p === null), true);
});

test("kısmi ve geçici yıl doğru işaretlenir, son iki tam yıl ekranda kalır", () => {
  const record = (start: string) => ({ partner: "DE", value: 10, netWeightKg: 2, period: { freq: "M", start } }) as TradeRecord;
  const year = (y: number, months: number) => Array.from({ length: months }, (_, i) => record(`${y}-${String(i + 1).padStart(2, "0")}-01`));
  const build = (records: TradeRecord[], today: Date) => buildMonthly("turkiye", records, null, "", today);
  const now = build([...year(2024, 12), ...year(2025, 12), ...year(2026, 9)], TODAY);
  assert.deepEqual([now.partial, now.years.map((y) => y.provisional)], [true, [false, false, true]]);
  const full = build([...year(2025, 12), ...year(2026, 12)], new Date(2027, 3, 20));
  assert.deepEqual([full.partial, full.years.map((y) => y.provisional)], [false, [false, true]]); // tam ama henüz kesinleşmemiş
  assert.equal(build(year(2025, 11), TODAY).partial, false); // yıl çoktan yayımlandı, aralıkta kayıt yok
  assert.deepEqual([yearsShown(TODAY), yearsShown(new Date(2027, 1, 1)), yearsShown(new Date(2027, 4, 1))], [[2024, 2025, 2026], [2024, 2025, 2026], [2025, 2026, 2027]]);
  assert.deepEqual([build([], TODAY).latest, build([], TODAY).years], [null, []]);
});

test("kaynak çökerse aylık adres hata verir, ana sayfa hiç etkilenmez ve aylık sorgu göndermez", async () => {
  const page = (query: string) => GET(new Request(`http://x/api/monthly?${query}`));
  for (const answer of [() => json({}, 500), () => new Response("<html>"), () => { throw new TypeError("ağ yok"); }]) {
    net(answer);
    for (const source of ["turkiye", "census"]) {
      const res = await page(`hs=030384&source=${source}`);
      assert.equal(res.status, 502);
      assert.doesNotMatch(await res.text(), /test-anahtari/);
    }
  }
  net((url) => (url.includes("time=from+2025") ? json({}, 500) : usReply(url)));
  assert.equal((await page("hs=030384&source=census")).status, 502); // bir yıl eksikse yarım grafik verilmez
  net(() => json({}));
  for (const q of ["hs=0303&source=turkiye", "hs=030384&source=hmrc", "hs=030384"]) assert.equal((await page(q)).status, 400);
  assert.equal(asked.length, 0);

  network();
  const others = globalThis.fetch;
  let monthly = 0;
  globalThis.fetch = (async (u: string) => { if (String(u).includes("freq=M")) monthly++; return others(u); }) as typeof fetch;
  assert.equal((await getMarket("030284", "DE", "sell")).value, 21279754);
  assert.equal(monthly, 0);
});

test("kart yazıları değerleme türünü, kısmi yılı ve boş ayı iki dilde de söyler", () => {
  for (const t of [TEXT.tr.monthly, TEXT.en.monthly]) {
    for (const s of [t.value.turkiye, t.price.turkiye]) assert.match(s, /^(?!.*CIF).*FOB.*€/);
    for (const s of [t.value.census, t.price.census]) assert.match(s, /^(?!.*FOB).*CIF.*\$/);
    assert.match(t.partial(2026, "Eylül", true), /kısmi yıl.*geçici|partial year.*provisional/);
    assert.match(t.gap, /sıfır demek değildir|does not mean zero/);
  }
});
