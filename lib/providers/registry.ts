// Bütün sağlayıcıların tek listesi ve hangi ülkenin ithalatının hangi sağlayıcıdan okunacağı. Yalnızca sunucuda çalışır.
// Kaynakların adı ve adresi lib/providers/sources.ts içindedir.
import { COMTRADE, EU } from "../countries";
import { censusProvider } from "./census";
import { comtradeProvider, comtradeRussiaProvider } from "./comtrade";
import { eurostatProvider } from "./eurostat";
import { turkiyeProvider } from "./eurostatTurkiye";
import { hmrcProvider } from "./hmrc";
import type { ProviderKey, TradeProvider } from "./types";

export const PROVIDERS = {
  eurostat: eurostatProvider,
  eurostatTurkiye: turkiyeProvider, // Türkiye'nin bildirimi; kaynağı Eurostat'tır
  hmrc: hmrcProvider,
  us_census: censusProvider,
  un_comtrade: comtradeProvider,
  un_comtrade_russia: comtradeRussiaProvider, // yalnızca Rusya ayna verisi ekranı
} as const satisfies Record<ProviderKey, TradeProvider>;

export type ImportProvider = "eurostat" | "hmrc" | "us_census" | "un_comtrade";
// Kapsam dışındaki ülke için başka bir kaynağa sapılmaz, null döner.
export function importProviderOf(country: string): ImportProvider | null {
  if (country === "GB") return "hmrc";
  if (country === "US") return "us_census";
  if (Object.hasOwn(COMTRADE, country)) return "un_comtrade";
  return EU.includes(country) ? "eurostat" : null;
}

// Yalnızca geliştirmedeki deneme adresi için: eski adlar da çalışmaya devam eder.
const OLD: Record<string, ProviderKey> = { eurostat_comext: "eurostat", eurostat_ds059341: "eurostatTurkiye", uk_hmrc: "hmrc" };
export function providerOf(name: string | null): TradeProvider | null {
  const key = name === null ? "" : Object.hasOwn(OLD, name) ? OLD[name] : name;
  return Object.hasOwn(PROVIDERS, key) ? PROVIDERS[key as ProviderKey] : null;
}
