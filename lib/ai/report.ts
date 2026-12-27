// PDF raporunun verisi. Ekranda ne varsa onu düzenler; yeni rakam veya yorum eklemez. Bilinmeyen değer "-" veya "Doğrulanmadı" kalır.
import { countryName } from "../countries";
import { CENSUS_NOTICE, formatters, TEXT, type Lang } from "../i18n";
import type { Currency } from "../types";
import type { BuyerFinding, Draft, Label, MarketPick, Season, Source } from "./events";
import type { ProviderId } from "./provider";

export type ReportInput = {
  lang: Lang; today: Date; company: string | null; site: string | null; hs: string; product: string; provider: ProviderId | null;
  picks: MarketPick[]; season: Season | null; buyers: BuyerFinding[]; drafts: Draft[];
};
export type ReportFirm = {
  name: string; country: string; label: Label; labelName: string; quote: string | null; fallback: string; source: Source;
  typeName: string | null; evidence: string | null; caution: string | null; contact: string; form: string | null; person: string;
};
export type Report = {
  file: string; date: string; company: string; site: string | null; hs: string; product: string; mode: string;
  // Her para birimi ayrı tablodur; aralarında toplam veya sıralama yoktur.
  markets: { currency: Currency; title: string; rows: { country: string; cells: string[]; source: Source }[] }[];
  season: string | null; firms: ReportFirm[]; drafts: { name: string; subject: string; body: string; by: string }[]; notes: string[];
};
const ORDER: Currency[] = ["€", "£", "$"];

export function buildReport(x: ReportInput): Report {
  const t = TEXT[x.lang], a = t.agent, r = a.report, f = formatters(x.lang);
  // UN Comtrade verisi izin olmadan yeniden dağıtılamaz. Ajan onu kullanmaz; yine de rapora girmesi burada da engellenir.
  const picks = x.picks.filter((p) => p.data !== "comtrade");
  const day = `${x.today.getFullYear()}-${String(x.today.getMonth() + 1).padStart(2, "0")}-${String(x.today.getDate()).padStart(2, "0")}`;
  return {
    file: `TradePilot-${r.file}-${x.hs}-${day}`,
    date: x.today.toLocaleDateString(x.lang === "tr" ? "tr-TR" : "en-GB", { day: "numeric", month: "long", year: "numeric" }),
    company: x.company ?? a.unverified, site: x.site, hs: x.hs, product: x.product, mode: r.mode[x.provider ?? "demo"],
    markets: ORDER.flatMap((currency) => {
      const rows = picks.filter((p) => p.currency === currency);
      return rows.length ? [{
        currency, title: r.currency[currency],
        rows: rows.map((p) => ({
          country: countryName(p.code, x.lang), source: p.source,
          cells: [String(p.year), f.money(p.value, p.currency), f.change(p.change), f.share(p.shareTR), p.rankTR === null ? "-" : String(p.rankTR), f.perKg(p.price, p.currency), f.perKg(p.priceTR, p.currency)],
        })),
      }] : [];
    }),
    season: x.season && a.season(x.season.months.map((m) => f.monthName(m, "long")).join(", "), `${x.season.years[0]}–${x.season.years.at(-1)}`),
    firms: x.buyers.map((b) => ({
      name: b.name, country: countryName(b.country, x.lang) + (b.countryKnown ? "" : ` (${a.countryGuess})`) + ` · ${b.from === "pilot" ? a.pilot(b.lastVerifiedDate ? f.date(b.lastVerifiedDate) : null) : a.live}`, label: b.label, labelName: a.label[b.label].name,
      quote: b.quote, fallback: b.opened ? a.noQuote : a.notOpened, source: b.source, typeName: b.businessType ? t.buyers.type[b.businessType] : null,
      evidence: b.evidenceDescription && b.evidenceDescription[x.lang] !== b.quote ? `${t.buyers.typeSource} ${b.from === "pilot" ? b.evidenceDescription[x.lang] : `"${b.evidenceDescription[x.lang]}"`}` : null,
      caution: b.producesInTurkiye ? a.rival : null,
      contact: [...(b.contact?.emails ?? []), ...(b.contact?.phones ?? [])].join(", ") || a.unverified, form: b.contact?.form ?? null,
      person: a.unverified, // kişi adı toplanmaz
    })),
    drafts: x.drafts.map((d) => ({ name: d.name, subject: d.subject, body: d.body, by: d.by === "template" ? a.byTemplate : a.byAi(r.mode[d.by]) })),
    notes: [...r.notes, ...(x.season ? [r.fob] : []), ...(picks.some((p) => p.data === "census") ? [CENSUS_NOTICE] : [])],
  };
}
