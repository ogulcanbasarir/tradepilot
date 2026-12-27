// "Rusya · Ayna veri" kartı. Yalnızca sunucuda ve yalnızca kart açılınca çalışır.
// Rusya kendi ithalatını yayımlamadığı için 48 pazara girmez. Buradaki rakamlar satan ülkelerin bildirdiği ihracattır:
// Türkiye euro, diğer ülkeler dolar. İki tablo ayrı kalır; kur çevrilmez, toplam alınmaz, birlikte sıralanmaz.
import { growth, pricePerKg, tonnesOf } from "./calc";
import { buildMonthly, yearsShown } from "./monthly";
import { comtradeRussiaProvider } from "./providers/comtrade";
import { turkiyeProvider } from "./providers/eurostatTurkiye";
import type { ProviderResult, TradeRecord } from "./providers/types";
import { getTurkiyeExports } from "./turkiye";
import { SourceError, type Mirror, type MirrorPartner, type TurkiyeExports } from "./types";

// UN Comtrade'den zaten okuduğumuz ülkeler arasından seçildi. Rusya'ya satan bütün ülkeler değildir, bu ekranda yazar.
export const MIRROR_PARTNERS = ["CN", "IN", "BR", "EG", "AE", "ID", "MA", "ZA"];
const YEARS = 5;
const LONGEST_WAIT = 25_000;

export function turkiyeToRussia(e: TurkiyeExports): Mirror["turkiye"] {
  const row = e.rows.find((r) => r.code === "RU");
  return {
    status: "ok", year: e.year, provisional: e.provisional, updated: e.updated, fetched: e.fetched, completeness: e.completeness, // pay, Türkiye'nin toplamına bölündüğü için onun durumunu taşır
    value: row?.value ?? null, tonnes: row?.tonnes ?? null, price: row?.price ?? null, share: row?.share ?? null, change: row?.change ?? null, annual: row?.annual ?? null,
  };
}

export function partnersToRussia({ records, fetchedAt }: ProviderResult): Mirror["partners"] {
  const yearOf = (r: TradeRecord) => Number(r.period.start.slice(0, 4));
  const rows = MIRROR_PARTNERS.map((code): MirrorPartner => {
    const mine = records.filter((r) => r.reporter === code);
    const none = { code, value: null, tonnes: null, price: null, change: null, valuation: null };
    if (!mine.length) return { ...none, year: null, state: "noReport" };
    // Ülkenin bu üründe ihracat bildirdiği son yıl. O yıl Rusya satırı yoksa eski bir yılın rakamı yerine konmaz.
    const year = Math.max(...mine.map(yearOf)), at = (y: number) => mine.find((r) => r.partner === "RU" && yearOf(r) === y);
    const now = at(year), before = at(year - 1);
    if (!now) return { ...none, year, state: "noRow" };
    return {
      code, year, state: "reported", value: now.value, tonnes: tonnesOf(now.value!, now.netWeightKg), price: pricePerKg(now.value, now.netWeightKg),
      change: before && before.valuation === now.valuation ? growth(now.value, before.value) : null, valuation: now.valuation === "FOB" ? "FOB" : "UNKNOWN",
    };
  });
  return { status: "ok", fetched: fetchedAt, rows };
}

export async function getMirror(hs: string, today = new Date()): Promise<Mirror> {
  const last = today.getFullYear() - 1, months = yearsShown(today);
  // İlk iki sorgu sayfadaki ihracat tablosu ve aylık kartla aynıdır, saklanan cevap kullanılır.
  const [turkiye, monthly, partners] = await Promise.allSettled([
    getTurkiyeExports(hs, LONGEST_WAIT),
    turkiyeProvider.fetch({ hs6: hs, reporters: ["TR"], partners: "all", flow: "export", freq: "M", from: `${months[0]}-01-01`, to: `${months.at(-1)}-12-01` }),
    comtradeRussiaProvider.fetch({ hs6: hs, reporters: MIRROR_PARTNERS, partners: ["RU", "WORLD"], flow: "export", freq: "A", from: `${last - YEARS + 1}-01-01`, to: `${last}-01-01` }),
  ]);
  for (const x of [turkiye, monthly, partners]) if (x.status === "rejected") {
    if (!(x.reason instanceof SourceError)) throw x.reason;
    if (x.reason.kind !== "noProduct") console.error("Ayna veri hatası:", x.reason.message);
  }
  // Kod bu veri setinde yoksa kayıt yoktur; bu bir kaynak arızası değildir.
  const noRecord = monthly.status === "rejected" && (monthly.reason as SourceError).kind === "noProduct";
  const kind = partners.status === "rejected" ? (partners.reason as SourceError).kind : null;
  return {
    hs,
    turkiye: turkiye.status === "fulfilled" ? turkiyeToRussia(turkiye.value) : { status: "failed" },
    monthly: monthly.status === "fulfilled" ? buildMonthly("turkiye", monthly.value.records.filter((r) => r.partner === "RU"), monthly.value.sourceUpdatedAt, monthly.value.fetchedAt, today) : noRecord ? buildMonthly("turkiye", [], null, today.toISOString(), today) : null,
    partners: partners.status === "fulfilled" ? partnersToRussia(partners.value) : { status: kind === "noKey" || kind === "busy" ? kind : "failed" },
  };
}
