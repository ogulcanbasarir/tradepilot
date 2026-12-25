// Ekrandaki cümleler: kısa özet ve pazar değerlendirmesi. Yorum veya tahmin eklenmez,
// her cümle yalnızca ekrandaki rakamlardan kurulur. Verisi olmayan cümle yazılmaz.
import { evaluate, type Finding } from "./analysis";
import { cheapestSupplier, rankOf } from "./calc";
import { countryName } from "./countries";
import { formatters, TEXT, type Lang } from "./i18n";
import { byOrigin, type Market } from "./types";

export function summaryOf(market: Market, lang: Lang): string[] {
  const { year, value, change, price, currency, suppliers } = market;
  if (year === null || value === null) return [];
  const t = TEXT[lang].summary;
  const f = formatters(lang);
  const lines = [`${t.imports(countryName(market.country, lang), year, f.money(value, currency))}${change === null ? "" : ` ${t.change(change, f.pct(Math.abs(change)))}`}`];

  const top = evaluate(market).find((x) => x.type === "leader");
  if (top) lines.push(t.top(countryName(top.code, lang), f.share(top.share)));
  if (market.mode === "buy") {
    // Alıcı fiyata bakar.
    const low = cheapestSupplier(suppliers);
    if (low?.price && price) lines.push(t.cheapest(countryName(low.code, lang), f.perKg(low.price, currency), f.perKg(price, currency)));
  } else if (top?.code !== "TR") {
    // Satışta kullanıcı Türkiye'nin yerini arar. Türkiye zaten birinciyse aynı bilgi tekrarlanmaz.
    const turkiye = suppliers.find((s) => s.code === "TR");
    const rank = rankOf(suppliers, "TR");
    const origin = byOrigin(market.source); // Census ve Comtrade menşei, diğer ekranlar doğrudan gelişi ölçer
    lines.push(turkiye && rank ? (origin ? t.turkiyeOrigin : t.turkiye)(f.money(turkiye.value, currency), f.share(turkiye.share), rank) : origin ? t.noTurkiyeOrigin : t.noTurkiye);
  }
  return lines;
}

// Değerlendirmenin bir satırı: başlık ve açıklama.
export function findingText(x: Finding, market: Market, lang: Lang): { title: string; text: string } {
  const t = TEXT[lang].finding;
  const f = formatters(lang);
  const name = (code: string) => countryName(code, lang);
  const c = market.currency;
  const signed = (v: number) => t.signed(v, f.pct(Math.abs(v)));
  switch (x.type) {
    case "trend": return {
      title: t.trend,
      text: [
        t.trendText(x.value.from, x.value.to, signed(x.value.annual), x.value.ups, x.value.steps),
        x.quantity && t.quantityText(signed(x.quantity.annual)),
        x.change !== null && t.lastYear(signed(x.change)),
      ].filter(Boolean).join(" "),
    };
    case "size": return { title: t.size, text: t.sizeText(x.rank, x.of, f.share(x.share)) };
    case "position": return { title: t.position, text: t.positionText(f.share(x.share), x.rank, x.before === null ? null : f.share(x.before), x.before === null ? 0 : x.share - x.before, f.points(x.before === null ? 0 : x.share - x.before)) };
    case "noPosition": return { title: t.position, text: TEXT[lang].summary[byOrigin(market.source) ? "noTurkiyeOrigin" : "noTurkiye"] };
    case "priceTR": return { title: t.priceTR, text: t.priceText(f.perKg(x.price, c), x.diff, f.pct(Math.abs(x.diff))) };
    case "leader": return { title: market.mode === "buy" ? t.dependence : t.competition, text: t.leaderText(name(x.code), f.share(x.share), f.share(x.top3)) };
    case "cheapest": return { title: t.cheapest, text: `${name(x.code)}: ${t.priceText(f.perKg(x.price, c), x.diff, f.pct(Math.abs(x.diff)))}${x.regular ? ` ${t.regularOne}` : ""}` };
    case "priceTrend": return { title: t.priceTrend, text: t.priceTrendText(x.value.from, x.value.to, signed(x.value.annual)) };
    case "regular": return { title: t.regular, text: x.codes.length ? t.regularText(x.codes.length, x.codes.slice(0, 6).map(name).join(", "), x.codes.length > 6) : t.regularNone };
    case "alternative": return {
      title: t.alternative,
      text: t.alternativeText(name(x.code), f.share(x.share), x.price === null ? null : f.perKg(x.price, "€"), x.shareHere === null ? null : f.share(x.shareHere), name(market.country)),
    };
  }
}
