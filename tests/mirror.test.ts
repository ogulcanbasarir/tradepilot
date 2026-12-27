// "Rusya · Ayna veri" kartı. Türkiye rakamları canlı cevaptandır; Comtrade satırları yalnızca kuralları sınayan örneklerdir. Ağa çıkılmaz.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, mock, test } from "node:test";
import { GET } from "../app/api/mirror/route";
import { COMTRADE, MARKETS, MIRROR_MARKET, settleMirror } from "../lib/countries";
import { TEXT } from "../lib/i18n";
import { getMarket } from "../lib/market";
import { getMirror, MIRROR_PARTNERS } from "../lib/mirror";
import { comtradeProvider, comtradeRussiaProvider, parseExportsToRussia } from "../lib/providers/comtrade";
import { SourceError, type Mirror, type MirrorPartner } from "../lib/types";
import { json, network, reply, table, TR_EXPORTS } from "./fixtures";

const real = globalThis.fetch, oldKey = process.env.COMTRADE_API_KEY;
const shared = globalThis as typeof globalThis & { tradepilotHttp?: { comtradeSlot?: number; answered: Map<string, number> } };
const TODAY = new Date(2026, 11, 27);
beforeEach(() => {
  process.env.COMTRADE_API_KEY = "test-anahtari";
  shared.tradepilotHttp!.comtradeSlot = 0;
  shared.tradepilotHttp!.answered.clear();
  mock.method(console, "error", () => {});
});
afterEach(() => { mock.restoreAll(); globalThis.fetch = real; if (oldKey === undefined) delete process.env.COMTRADE_API_KEY; else process.env.COMTRADE_API_KEY = oldKey; });

const row = (country: string, year: number, partnerCode: 0 | 643, value: number, kg: number | null, change: Record<string, unknown> = {}) => ({
  freqCode: "A", period: String(year), reporterCode: COMTRADE[country], flowCode: "X", partnerCode, partner2Code: 0, classificationCode: "H6", cmdCode: "030284", customsCode: "C00", mosCode: "0", motCode: 0,
  netWgt: kg, isNetWgtEstimated: kg === null, cifvalue: null, fobvalue: value, primaryValue: value, ...change,
});
const ROWS = [
  row("CN", 2024, 0, 900, 100), row("CN", 2024, 643, 400_000, 50_000), row("CN", 2025, 0, 950, 100), row("CN", 2025, 643, 500_000, 50_000),
  row("EG", 2025, 0, 800, 100), row("EG", 2025, 643, 90_000, null), // ağırlığı BM tahmini
  row("BR", 2024, 643, 70_000, 9_000), row("BR", 2024, 0, 700, 100), row("BR", 2025, 0, 700, 100), // 2025'te Rusya satırı yok
  row("MA", 2024, 0, 100, 10), row("MA", 2024, 643, 60_000, 6_000), // son bildirimi 2024
];
const un = (data: unknown[] = ROWS) => json({ count: data.length, data, error: "" });
const RU_MONTHS = "WORLD 700324 94832 595214 85647|RU 575921 81600 591611 85165|DE 124403 13232 3603 482";
let asked: URL[] = [];
const net = (comtrade: () => Response = un, turkiye?: () => Response) => {
  network();
  const others = globalThis.fetch;
  asked = [];
  globalThis.fetch = (async (u: string) => {
    const url = new URL(String(u));
    asked.push(url);
    if (url.host === "comtradeapi.un.org") return comtrade();
    if (url.href.includes("DS-059341") && turkiye) return turkiye();
    if (url.searchParams.get("freq") === "M") return json(reply(table(RU_MONTHS), ["2026-07", "2026-09"], { flow: "2", freq: "M", product: "030284" }));
    return others(u);
  }) as typeof fetch;
};
const ok = <T extends { status: string }>(x: T) => { assert.equal(x.status, "ok"); return x as Extract<T, { status: "ok" }>; };
const partner = (m: Mirror, code: string): MirrorPartner => ok(m.partners).rows.find((r) => r.code === code)!;

test("Türkiye → Rusya: kaynağın FOB euro rakamı aynen gelir, aylık seri yalnızca Rusya'dır", async () => {
  net();
  const m = await getMirror("030284", TODAY), t = ok(m.turkiye);
  assert.match(TR_EXPORTS, /RU 12601711 2157394 12589620 1733556/);
  assert.deepEqual([t.year, t.value, t.tonnes, t.price!.toFixed(2), t.change!.toFixed(1), t.share!.toFixed(1)], [2025, 12589620, 1733.556, "7.26", "-0.1", "4.6"]);
  assert.deepEqual([m.monthly!.currency, m.monthly!.valuation, m.monthly!.years[0].values.slice(6)], ["€", "FOB", [575921, null, 591611, null, null, null]]); // eksik ay sıfır değildir
});

test("diğer ülkeler: tek istek, dolar, eksik bildirim sıfır yazılmaz ve nedeni ayrılır", async () => {
  net();
  const m = await getMirror("030284", TODAY);
  const sent = asked.filter((u) => u.host === "comtradeapi.un.org");
  assert.equal(sent.length, 1);
  const p = sent[0].searchParams;
  assert.deepEqual([p.get("flowCode"), p.get("partnerCode"), p.get("reporterCode")], ["X", "0,643", MIRROR_PARTNERS.map((c) => COMTRADE[c]).join(",")]);
  assert.doesNotMatch(sent[0].href, /test-anahtari/);
  const cn = partner(m, "CN");
  assert.deepEqual([cn.state, cn.year, cn.value, cn.tonnes, cn.price, cn.change, cn.valuation], ["reported", 2025, 500_000, 50, 10, 25, "FOB"]);
  assert.deepEqual([partner(m, "EG").value, partner(m, "EG").tonnes, partner(m, "EG").price], [90_000, null, null]); // BM tahmini ağırlıktan fiyat çıkmaz
  assert.deepEqual([partner(m, "BR").state, partner(m, "BR").year, partner(m, "BR").value], ["noRow", 2025, null]); // eski yılın rakamı yerine konmaz
  assert.deepEqual([partner(m, "IN").state, partner(m, "IN").year, partner(m, "IN").value], ["noReport", null, null]);
  assert.deepEqual([partner(m, "MA").year, partner(m, "MA").change], [2024, null]);
  assert.deepEqual(ok(m.partners).rows.map((r) => r.code), MIRROR_PARTNERS);
});

test("euro ve dolar birleşmez: Türkiye dolar listesinde yoktur, hiçbir ortak toplam verilmez", async () => {
  net();
  const m = await getMirror("030284", TODAY);
  assert.equal(ok(m.partners).rows.some((r) => r.code === "TR"), false);
  assert.deepEqual(Object.keys(m).sort(), ["hs", "monthly", "partners", "turkiye"]);
  assert.deepEqual(Object.keys(m.partners).sort(), ["fetched", "rows", "status"]);
  for (const lang of ["tr", "en"] as const) {
    const x = TEXT[lang].mirror;
    assert.match(x.turkiyeTitle, /FOB, euro/);
    assert.match(x.partnersTitle, /dolar|dollars/);
    assert.match(x.partnersNote, /toplanmaz ve sıralanmaz|not added to or ranked/);
    assert.match(x.turkiyeNote, /CIF/);
  }
});

test("ayna etiketi, eksik ülke notu, UNSD uyarısı ve uyum notu iki dilde de yerinde", () => {
  const { tr, en } = TEXT;
  assert.equal(tr.mirror.label, "Ayna veri: Rusya'nın kendi ithalat beyanı değil, partner ülkelerin Rusya'ya ihracatından türetilmiştir. Kapsam eksiktir.");
  assert.match(en.mirror.label, /not Russia's own import declaration.*incomplete/);
  assert.match(tr.mirror.missing, /Dahil edilmeyen veya bildirimi eksik ülkeler olabilir/);
  assert.match(en.mirror.missing, /left out or have incomplete reports/);
  for (const t of [tr, en]) {
    assert.match(t.mirror.unsd, /UNSD/);
    assert.ok(t.agent.report.notes.some((n) => /UNSD/.test(n))); // rapordaki uyarı da duruyor
    assert.equal(t.mirror.risks.length, 3);
    assert.match(t.mirror.risks.join(" "), /EAEU.*Rosaccreditation.*(tavsiyesi değildir|not legal or investment advice)/);
    assert.match(t.mirror.turkiyeNone(2025), /sıfır olduğu anlamına gelmez|does not mean exports were zero/);
  }
  // Uyarılar kartta gerçekten kullanılıyor.
  const card = readFileSync(new URL("../components/RussiaCard.tsx", import.meta.url), "utf8");
  for (const use of ["{m.label}", "${m.missing}", "{m.unsd}", "m.risks.map", "SourceBadge"]) assert.ok(card.includes(use), use);
});

test("Rusya 48 pazara girmez, ana sayfa ayna sorgusu göndermez, eski Comtrade kuralı değişmez", async () => {
  assert.deepEqual([MARKETS.length, MARKETS.includes("RU"), MIRROR_PARTNERS.every((c) => Object.hasOwn(COMTRADE, c))], [48, false, true]);
  net();
  await getMarket("030284", "DE", "sell");
  assert.equal(asked.some((u) => u.host === "comtradeapi.un.org"), false);
  const q = { hs6: "030284", reporters: ["CN"], partners: ["RU"], flow: "export", freq: "A", from: "2024-01-01", to: "2025-01-01" } as const;
  assert.equal(comtradeProvider.covers({ ...q, partners: [...q.partners], reporters: [...q.reporters] }), false);
  assert.equal(comtradeRussiaProvider.covers({ ...q, partners: [...q.partners], reporters: [...q.reporters] }), true);
  for (const change of [{ flow: "import" }, { partners: ["DE"] }, { partners: "all" }, { reporters: ["RU"] }, { freq: "M" }]) assert.equal(comtradeRussiaProvider.covers({ ...q, reporters: [...q.reporters], partners: [...q.partners], ...change } as never), false);
});

const source = (file: string) => readFileSync(new URL(`../components/${file}`, import.meta.url), "utf8");
test("ülke listesi iki gruptur: 48 doğrudan pazar ve ayrı duran Rusya", () => {
  assert.deepEqual([MIRROR_MARKET, MARKETS.includes(MIRROR_MARKET)], ["RU", false]);
  assert.equal(TEXT.tr.mirror.directGroup(MARKETS.length), "Doğrudan bildirilen pazarlar (48)");
  assert.deepEqual([TEXT.tr.mirror.mirrorGroup, TEXT.tr.mirror.option], ["Ayna veri (kapsam eksik)", "Rusya (Ayna veri)"]);
  assert.equal(source("Toolbar.tsx").match(/<optgroup/g)?.length, 2);
});

test("Rusya kartı yalnızca Rusya seçilince açılır, başka ülkenin sayfasında izi yoktur", () => {
  assert.doesNotMatch(source("Results.tsx"), /RussiaCard|mirror/i);
  const screen = source("MarketScreen.tsx");
  assert.match(screen, /const mirror = search\.country === MIRROR_MARKET;/);
  assert.equal(screen.match(/<RussiaCard/g)?.length, 1);
  assert.match(screen, /\{mirror \? \(\s*<div className="stack"><RussiaCard/);
  assert.doesNotMatch(screen, /#rusya/);
});

test("ayna veri yalnızca satış içindir: seçim çelişirse doğru ekrana geçilir", () => {
  const go = (now: { country: string; mode: "sell" | "buy" }, next: Partial<typeof now>) => { const s = settleMirror({ ...now, ...next }, next, "DE"); return [s.country, s.mode]; };
  assert.deepEqual(go({ country: "RO", mode: "sell" }, { country: "RU" }), ["RU", "sell"]);
  assert.deepEqual(go({ country: "RO", mode: "buy" }, { country: "RU" }), ["RU", "sell"]);
  assert.deepEqual(go({ country: "RU", mode: "sell" }, { mode: "buy" }), ["DE", "buy"]);
  assert.deepEqual(go({ country: "RU", mode: "sell" }, { country: "RO" }), ["RO", "sell"]);
  assert.deepEqual(go({ country: "RO", mode: "sell" }, { mode: "buy" }), ["RO", "buy"]);
});

test("başka sorgunun, kırılımın veya tekrarın satırı reddedilir", () => {
  const read = (data: unknown[]) => parseExportsToRussia({ count: data.length, data, error: "" }, MIRROR_PARTNERS, "030284", 2021, 2025);
  assert.equal(read(ROWS).length, ROWS.length);
  for (const change of [{ flowCode: "M" }, { partnerCode: 276 }, { reporterCode: 643 }, { partner2Code: 528 }, { motCode: 2100 }, { period: "2019" }, { cmdCode: "030384" }, { classificationCode: "S4" }, { primaryValue: null }, {}])
    assert.throws(() => read([...ROWS, { ...ROWS[0], ...change }]), (e: unknown) => e instanceof SourceError && e.kind === "format", JSON.stringify(change));
  assert.equal(read([row("CN", 2025, 643, 10, 1, { fobvalue: null })])[0].valuation, "UNKNOWN"); // FOB olduğu yazmıyorsa varsayılmaz
});

test("bir kaynak cevap vermezse diğeri görünür, nedeni yazılır ve anahtar sızmaz", async () => {
  const page = async () => { shared.tradepilotHttp!.comtradeSlot = 0; const r = await GET(new Request("http://x/api/mirror?hs=030284")); return { status: r.status, text: await r.text() }; };
  for (const [answer, status] of [[() => json({}, 401), "noKey"], [() => json({}, 429), "busy"], [() => json({}, 500), "failed"], [() => json({ data: 1 }), "failed"]] as const) {
    net(answer);
    const r = await page(), m = JSON.parse(r.text) as Mirror;
    assert.deepEqual([r.status, m.turkiye.status, m.partners.status], [200, "ok", status]);
    assert.doesNotMatch(r.text, /test-anahtari/);
  }
  net(un, () => json({}, 503));
  const m = JSON.parse((await page()).text) as Mirror;
  assert.deepEqual([m.turkiye.status, m.monthly, m.partners.status], ["failed", null, "ok"]);
  assert.equal((await GET(new Request("http://x/api/mirror?hs=0302"))).status, 400);
});

test("Türkiye'nin Rusya kaydı yoksa sıfır değil boş gelir", async () => {
  net(un, () => json(reply(table("WORLD 100 10 200 20|DE 100 10 200 20"), ["2024", "2025"], { flow: "2", product: "030284" })));
  const t = ok((await getMirror("030284", TODAY)).turkiye);
  assert.deepEqual([t.year, t.value, t.tonnes, t.price, t.change], [2025, null, null, null, null]);
});
