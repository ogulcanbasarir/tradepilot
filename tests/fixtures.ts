// Test verisi. Rakamlar ve tanımlar 24.12.2026'da gerçek kaynaklardan alındı; yalnızca testlerde kullanılır.

import { EU } from "../lib/countries";

// Eurostat, Almanya, 030284. Dizi: 2018-2025 değer (euro) ve 2025 miktar (100 kg).
const n = null;
export const DE_BASS: Record<string, [(number | null)[], number | null]> = {
  WORLD: [[20231825, 16500476, 13422324, 15687074, 16605782, 16952436, 15943663, 21279754], 21829.93],
  EXT_EU: [[n, n, n, n, n, n, 32426, 161320], 248.32],
  TR: [[7292952, 3736723, 1569446, 1456796, 555375, 276750, 32426, 161320], 248.32],
  GR: [[n, n, n, n, n, n, 3860417, 6135776], 7368.77],
  NL: [[n, n, n, n, n, n, 2491887, 4249445], 4308.96],
  IT: [[n, n, n, n, n, n, 2603878, 3062187], 3237.81],
  HR: [[n, n, n, n, n, n, 2518626, 2829680], 2753.79],
  ES: [[n, n, n, n, n, n, 2266552, 2635207], 1945.62],
  FR: [[n, n, n, n, n, n, 1076813, 1380259], 1000.04],
  SI: [[n, n, n, n, n, n, 845527, 494128], 633.48],
  LU: [[n, n, n, n, n, n, 4137, 136513], 139.53],
  DK: [[n, n, n, n, n, n, 80331, 91168], 76.56],
  AT: [[n, n, n, n, n, n, 136797, 86038], 100.37],
  BE: [[n, n, n, n, n, n, 12520, 7166], 5.44],
  RO: [[n, n, n, n, n, n, 801, 6986], 9.78],
  PT: [[n, n, n, n, n, n, 11431, 2730], 0.61],
  PL: [[n, n, n, n, n, n, n, 935], 0.53],
  EE: [[n, n, n, 1080, 58, n, n, n], n],
  LT: [[n, n, n, n, n, n, n, 30], 0.12],
  CZ: [[n, n, n, n, n, n, n, 186], 0.2],
  IE: [[n, n, n, 146, n, 128, n, n], n],
};
export const BASS = 'Fresh or chilled sea bass "Dicentrarchus spp."';

const dim = (codes: string[], label: Record<string, string> = {}) => ({ category: { index: Object.fromEntries(codes.map((c, i) => [c, i])), label } });

// Eurostat cevabının gerçek yapısı: id, size, dimension ve sıralı rakam listesi
export function jsonStat(codes: { reporter: string[]; partner: string[]; product: string[]; indicators: string[]; time: string[] }, cell: (at: Record<string, string>) => number | null, label = BASS) {
  const all: Record<string, string[]> = { freq: ["A"], reporter: codes.reporter, partner: codes.partner, product: codes.product, flow: ["1"], indicators: codes.indicators, time: codes.time };
  const id = Object.keys(all);
  const value: Record<string, number> = {};
  let position = 0;
  const walk = (i: number, at: Record<string, string>): void => {
    if (i === id.length) {
      const v = cell(at);
      if (v !== null) value[position] = v;
      position++;
      return;
    }
    for (const code of all[id[i]]) walk(i + 1, { ...at, [id[i]]: code });
  };
  walk(0, {});
  return {
    version: "2.0", class: "dataset", source: "ESTAT", updated: "2026-12-16T11:00:00+0100", value, id, size: id.map((k) => all[k].length),
    dimension: Object.fromEntries(id.map((k) => [k, dim(all[k], k === "product" ? Object.fromEntries(codes.product.map((p) => [p, label])) : {})])),
  };
}

const YEARS = ["2018", "2019", "2020", "2021", "2022", "2023", "2024", "2025", "2026"];
export const germanBass = () =>
  jsonStat({ reporter: ["DE"], partner: Object.keys(DE_BASS), product: ["030284"], indicators: ["VALUE_IN_EUROS", "QUANTITY_IN_100KG"], time: YEARS }, ({ partner, indicators, time }) => {
    const [values, quantity] = DE_BASS[partner];
    if (indicators === "VALUE_IN_EUROS") return values[YEARS.indexOf(time)] ?? null;
    return time === "2025" ? quantity : null;
  });

// HMRC, 030284: ülke [kg, sterlin]. Aylık toplamlar, yıllık sorgunun aynı sonucu verdiğini sınamak içindir.
export const UK: Record<number, [string, number, number][]> = {
  2024: [["BE", 410, 2098], ["ES", 277021, 2765115], ["FR", 144914, 1274883], ["GR", 693302, 4285143], ["HU", 5050, 27750], ["IE", 213813, 1479252], ["NL", 79941, 397445], ["TR", 6437452, 30783660]],
  2025: [["ES", 300969, 3269259], ["FR", 130514, 1251745], ["GR", 821760, 5208153], ["IE", 246128, 1846451], ["NL", 158043, 1035198], ["TR", 5942078, 37902230]],
};
export const UK_MONTHS: Record<number, number[]> = {
  2024: [2944795, 3761566, 3524576, 3259974, 3434318, 3483239, 3339533, 3022994, 3093072, 3958180, 3355599, 3837500],
  2025: [3167373, 3505187, 4093509, 4357901, 4080167, 4407691, 4743528, 4198585, 4520584, 4300624, 4169949, 4967938],
};
const Commodity = { Hs6Code: "030284", Hs6Description: BASS };
export const ukRows = (years: number[], change: Record<string, unknown> = {}) => ({
  value: years.flatMap((Year) => UK[Year].map(([code, NetMass, Value]) => ({ SuppressionIndex: 0, NetMass, Value, Commodity, Date: { Year }, Country: { CountryCodeAlpha: code, CountryName: code }, ...change }))),
});

// Türkiye'nin 0302.84 ihracatı (Eurostat DS-059341): ülke, 2024 euro, 2024 kg, 2025 euro, 2025 kg
export const TR_EXPORTS = `WORLD 274344445 53881576 274817995 40524441|AE 17358557 3354254 21190069 2922816|AZ 470939 96972 498063 81837|BG 680632 146504 786339 120870|BH 394953 68030 414149 58480|BY 3569 490 - -|CA 89357 12496 310713 39576|CO - - 5509 1000
DE 105357 17354 73072 9624|DO 29956 4210 88922 13300|ES 17413340 3928921 3600581 619556|FR 2483504 503817 2395679 357636|GB 32175258 6580248 41242714 6096558|GE 1033633 205520 1195616 170580|GR 39685596 8837968 40647485 6916061|IE 20629 3852 46089 7882
IL 3628142 566545 - -|IQ 149990 26520 689467 101530|IT 36370221 7676429 35000721 5482019|JO 612647 102550 717862 95080|KW 13985239 2250820 16173487 1960050|KZ 540731 82400 604988 85230|LB 2658169 699778 3333326 600290|LT 544953 95805 375702 58531
NG 8078 1000 4054 600|NL 28667711 5354911 32214204 4550689|PL 324 66 - -|PT 10053927 1895622 6230501 803504|QA 9818318 1849580 9886477 1429780|QU 1518350 349230 1944407 351139|RO 2292849 419484 1864550 262127|RU 12601711 2157394 12589620 1733556
SG 82729 10245 79440 8454|SI 1465047 293826 1492064 226061|SY 115871 27195 856220 155620|TH 5187 250 - -|UA 3487105 728789 3493769 559339|US 33640678 5508251 34550560 4614906|UZ 151188 24250 221576 30160`;

export const table = (text: string) => new Map(text.split(/[|\n]/).map((l) => { const [code, ...v] = l.split(" "); return [code, v.map((x) => (x === "-" ? null : Number(x)))] as const; }));

// Canlı cevabın boyut sırasıyla aynı biçimde kurar. Kaynak, boş olan son dönemleri de listede gösterir.
export function reply(rows: Map<string, (number | null)[]>, times: string[], ask: { flow: string; freq?: string; product?: string }) {
  const partner = [...rows.keys()], time = [...times, ...(ask.freq === "M" ? ["2026-10"] : ["2026"])];
  const value: Record<string, number> = {};
  partner.forEach((p, i) => ["VALUE_EUR", "QUANTITY_KG"].forEach((_, k) => times.forEach((_, t) => { const v = rows.get(p)![t * 2 + k]; if (v !== null) value[(i * 2 + k) * time.length + t] = v; })));
  const dim = (codes: string[]) => ({ category: { index: Object.fromEntries(codes.map((c, i) => [c, i])), label: {} } });
  const all: Record<string, string[]> = { freq: [ask.freq ?? "A"], reporter: ["TR"], partner, product: [ask.product ?? "030384"], flow: [ask.flow], indicators: ["VALUE_EUR", "QUANTITY_KG"], time };
  return { version: "2.0", class: "dataset", updated: "2026-12-16T11:00:00+0100", value, id: Object.keys(all), size: Object.values(all).map((c) => c.length), dimension: Object.fromEntries(Object.entries(all).map(([k, c]) => [k, dim(c)])) };
}

// Sahte ağ: hangi sorguların gittiğini de kaydeder. Test bitince gerçek fetch geri konmalıdır.
export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", date: "Thu, 24 Dec 2026 16:00:00 GMT" } });
const PAIR = ["VALUE_IN_EUROS", "QUANTITY_IN_100KG"];
const markets = () => jsonStat({ reporter: EU, partner: ["WORLD", "TR"], product: ["030284"], indicators: PAIR, time: ["2024", "2025"] },
  ({ reporter, partner, indicators, time }) => {
    if (indicators !== "VALUE_IN_EUROS") return null;
    if (partner === "TR") return reporter === "DE" ? DE_BASS.TR[0][time === "2025" ? 7 : 6] : null;
    return reporter === "DE" ? DE_BASS.WORLD[0][time === "2025" ? 7 : 6] : reporter === "IT" ? (time === "2025" ? 237658694 : 198644412) : null;
  });
// AB geneli satırları örnek rakamdır, yalnızca akışı sınar.
const sources = () => jsonStat({ reporter: ["EU27_2020"], partner: ["INT_EU27_2020", "EXT_EU27_2020", "GR", "TR", "MA"], product: ["030284"], indicators: PAIR, time: ["2024", "2025"] },
  ({ partner, indicators }) => ({ INT_EU27_2020: 500, EXT_EU27_2020: 500, GR: 500, TR: 400, MA: 100 })[partner]! / (indicators === "VALUE_IN_EUROS" ? 1 : 1000));

type Kind = "detail" | "markets" | "sources" | "exports" | "month" | "uk";
export function network(answer: Partial<Record<Kind, () => Response | Promise<Response>>> = {}) {
  const seen: Kind[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = decodeURIComponent(String(input));
    const kind: Kind = url.includes("DS-059341") ? "exports" : url.includes("eurostat") ? (url.includes("reporter=EU27_2020") ? "sources" : url.includes("reporter=") ? "detail" : "markets") : url.includes("LastMonth") ? "month" : "uk";
    seen.push(kind);
    if (answer[kind]) return answer[kind]!();
    if (kind === "detail") return json(germanBass());
    if (kind === "markets") return json(markets());
    if (kind === "sources") return json(sources());
    if (kind === "exports") return json(reply(table(TR_EXPORTS), ["2024", "2025"], { flow: "2", product: "030284" }));
    if (kind === "month") return json({ value: [{ LastMonth: 202610 }] });
    return json(ukRows([2024, 2025]));
  }) as typeof fetch;
  return seen;
}

// Öne çıkan 20 kodun Eurostat'taki resmî tanımları
export const OFFICIAL: Record<string, string> = {
  "030211": 'Fresh or chilled trout "Salmo trutta, Oncorhynchus mykiss, Oncorhynchus clarki, Oncorhynchus aguabonita, Oncorhynchus gilae, Oncorhynchus apache and Oncorhynchus chrysogaster"',
  "030284": BASS,
  "030285": 'Fresh or chilled sea bream "Sparidae"',
  "030384": 'Frozen sea bass "Dicentrarchus spp."',
  "030617": "Frozen shrimps and prawns, even smoked, whether in shell or not, incl. shrimps and prawns in shell, cooked by steaming or by boiling in water (excl. cold-water shrimps and prawns)",
  "080222": 'Fresh or dried hazelnuts or filberts "Corylus spp.", shelled',
  "080420": "Fresh or dried figs",
  "150920": 'Extra virgin olive oil "EU cat. 1" obtained from the fruit of the olive tree solely by mechanical or other physical means under conditions that do not lead to deterioration of the oil, untreated',
  "190219": "Uncooked pasta, not stuffed or otherwise prepared, not containing eggs",
  "340250": "Surface-active preparations, washing preparations, auxiliary washing preparations and cleaning preparations put up for retail sale (excl. organic surface-active agents, soap)",
  "390210": "Polypropylene, in primary forms",
  "420221": "Handbags, whether or not with shoulder straps, incl. those without handles, with outer surface of leather, composition leather or patent leather",
  "570242": "Carpets and other floor coverings, of man-made textile materials, woven, not tufted or flocked, of pile construction, made up (excl. Kelem, Schumacks, Karamanie and similar hand-woven rugs)",
  "610910": "T-shirts, singlets and other vests of cotton, knitted or crocheted",
  "680291": "Marble, travertine and alabaster, in any form (excl. tiles, cubes and similar articles of subheading 6802.10)",
  "690721": "Ceramic flags and paving, hearth or wall tiles, of a water absorption coefficient by weight <= 0,5 % (excl. refractory, mosaic cubes and finishing ceramics)",
  "760421": "Hollow profiles of aluminium alloys, n.e.s.",
  "841810": "Combined refrigerator-freezers, with separate external doors",
  "870830": "Brakes and servo-brakes and their parts, for tractors, motor vehicles for the transport of ten or more persons",
  "940350": "Wooden furniture for bedrooms (excl. seats)",
};
