// Türkiye'nin kendi bildirdiği ihracat ve ithalat: Eurostat DS-059341, HS6 ve ortak ülke, yıllık ve aylık.
// Yöntem: Eurostat, ext_go_detail_esms_tr. İhracat FOB, ithalat CIF, euro; yıllık veri izleyen yılın eylülünden sonra kesinleşir.
// TÜİK metaverisi: ülke ithalatta menşe, ihracatta bilinen son varış ülkesidir; ağırlık nettir.
// Ticaret sistemi (genel/özel) hiçbir belgede yazmıyor, bu yüzden "unknown" kalır.
import { isCountry, isProvisional } from "../calc";
import { parseJsonStat, read } from "../jsonStat";
import { checkHs } from "../hs";
import { getJson } from "../http";
import { SourceError } from "../types";
import { assertCovers, hsEdition } from "./common";
import { TURKIYE } from "./sources";
import type { TradeProvider, TradeRecord } from "./types";

const API = "https://ec.europa.eu/eurostat/api/comext/dissemination/statistics/1.0/data/DS-059341";
const ONE_DAY = 60 * 60 * 24;
const VALUE = "VALUE_EUR";
const KG = "QUANTITY_KG";
const FLOW = { import: "1", export: "2" };
const FIRST_YEAR = 2017;
const MOST_MONTHS = 36;

export const turkiyeProvider: TradeProvider = {
  key: "eurostatTurkiye", source: TURKIYE.source, // veriyi Eurostat yayımlar, kaynak TÜİK diye yazılmaz
  // Veri setinde başka ülkeler de var, ama değerleme ve ülke kuralları yalnızca Türkiye için doğrulandı.
  covers(q) {
    const start = q.freq === "A" ? /^\d{4}-01-01$/ : /^\d{4}-(0[1-9]|1[0-2])-01$/;
    if (!start.test(q.from) || !start.test(q.to) || q.from > q.to || Number(q.from.slice(0, 4)) < FIRST_YEAR) return false;
    const months = (Number(q.to.slice(0, 4)) - Number(q.from.slice(0, 4))) * 12 + Number(q.to.slice(5, 7)) - Number(q.from.slice(5, 7)) + 1;
    return (q.freq === "A" || months <= MOST_MONTHS) && checkHs(q.hs6) === "ok" && q.reporters.length > 0 && q.reporters.every((r) => r === "TR") && q.partners.length > 0;
  },
  async fetch(q) {
    assertCovers(turkiyeProvider, q);
    const yearly = q.freq === "A";
    const [from, to] = yearly ? [q.from.slice(0, 4), q.to.slice(0, 4)] : [q.from.slice(0, 7), q.to.slice(0, 7)];
    const flow = FLOW[q.flow];
    const partners = q.partners === "all" ? null : q.partners;
    const url = `${API}?${new URLSearchParams([
      ["format", "JSON"], ["lang", "EN"], ["freq", q.freq], ["reporter", "TR"], ["product", q.hs6], ["flow", flow],
      ...(partners ?? []).map((p) => ["partner", p]), ["indicators", VALUE], ["indicators", KG], ["sinceTimePeriod", from],
    ])}`;
    const { body, fetched } = await getJson("eurostat", url, ONE_DAY);
    const data = parseJsonStat(body, {
      freq: [q.freq], reporter: ["TR"], product: [q.hs6], flow: [flow], indicators: [VALUE, KG], ...(partners ? { partner: partners } : {}),
    }, yearly ? /^\d{4}$/ : /^\d{4}-(0[1-9]|1[0-2])$/);

    const today = new Date();
    // Bitmemiş yılın toplamı eksik olabilir, yıllık kayıt sayılmaz.
    const times = Object.keys(data.dimension.time.index).filter((t) => t >= from && t <= to && (!yearly || Number(t) < today.getFullYear())).sort();
    // İki harfli olmayanlar WORLD ve EXT_EU gibi toplamlardır. Q ile başlayanlar ülkesi belirtilmeyen ticarettir ve toplama girer.
    const codes = partners ?? Object.keys(data.dimension.partner.index).filter((code) => code.length === 2);
    const at = (partner: string, time: string, indicators: string) => read(data, { partner, time, indicators });

    if (!partners) for (const time of times) for (const indicator of [VALUE, KG]) {
      const world = at("WORLD", time, indicator);
      const sum = codes.reduce((total, c) => total + (at(c, time, indicator) ?? 0), 0);
      // Her satır tam sayıya yuvarlandığı için en çok satır sayısı kadar fark olabilir.
      if (Math.abs((world ?? 0) - sum) > codes.length) throw new SourceError("format", "eurostat", `${time} ülke satırları toplamı tutmuyor`);
    }

    const records = codes.flatMap((partner) => times.flatMap((time): TradeRecord[] => {
      const value = at(partner, time, VALUE), netWeightKg = at(partner, time, KG);
      if (value === null && netWeightKg === null) return []; // kayıt yok, sıfır da yazılmaz
      const year = Number(time.slice(0, 4));
      return [{
        source: TURKIYE.source, dataset: TURKIYE.dataset, reporter: "TR", partner,
        partnerBasis: partner !== "WORLD" && !isCountry(partner) ? "unknown" : q.flow === "import" ? "origin" : "destination",
        product: { system: "HS", version: hsEdition(year), code: q.hs6, hs6: q.hs6 },
        flow: q.flow, flowDetail: "total", tradeSystem: "unknown",
        period: { freq: q.freq, start: yearly ? `${time}-01-01` : `${time}-01` },
        valuation: q.flow === "import" ? "CIF" : "FOB", currency: "EUR", value, netWeightKg, grossWeightKg: null, quantity: null,
        missingReason: value === null || netWeightKg === null ? "not_available" : null, status: isProvisional(year, today) ? "provisional" : "final",
      }];
    }));
    return { records, sourceUpdatedAt: data.updated, fetchedAt: fetched, missing: records.length ? [] : ["TR"] };
  },
};
