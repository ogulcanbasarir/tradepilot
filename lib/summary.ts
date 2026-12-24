// Sayfanın başındaki kısa özet. Yorum veya tahmin içermez: her cümle yalnızca ekrandaki rakamlardan kurulur.
// Verisi olmayan cümle yazılmaz.
import { rankOf, topSupplier } from "./calc";
import { countryName } from "./countries";
import { formatters, TEXT, type Lang } from "./i18n";
import type { Market } from "./types";

export function summaryOf(market: Market, lang: Lang, buy: boolean): string[] {
  const { year, value, change, currency, suppliers } = market;
  if (year === null || value === null) return [];
  const t = TEXT[lang].summary;
  const f = formatters(lang);
  const lines = [`${t.imports(countryName(market.country, lang), year, f.money(value, currency))}${change === null ? "" : ` ${t.change(change, f.pct(Math.abs(change)))}`}`];

  const top = topSupplier(suppliers);
  const turkiye = suppliers.find((s) => s.code === "TR");
  // Ülkesi belirtilmeyen ticaret en büyük ülkeden fazlaysa birincinin kim olduğu bilinemez.
  const hidden = market.warnings.find((w) => w.type === "unspecified");
  const known = top && top.share !== null && !(hidden && hidden.percent >= top.share);
  if (known) lines.push(t.top(countryName(top.code, lang), f.share(top.share)));
  // Satışta kullanıcı Türkiye'nin yerini arar. Türkiye zaten birinciyse aynı bilgi tekrarlanmaz.
  if (!buy && !(known && top.code === "TR")) {
    const rank = rankOf(suppliers, "TR");
    lines.push(turkiye && rank ? t.turkiye(f.money(turkiye.value, currency), f.share(turkiye.share), rank) : t.noTurkiye);
  }
  return lines;
}
