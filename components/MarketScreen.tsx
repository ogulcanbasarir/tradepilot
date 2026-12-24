"use client";
// Ana ekran. Seçimleri tutar, veriyi /api/market adresinden ister ve parçaları dizer.
import { useEffect, useState } from "react";
import { cheapestSupplier, rankOf, topSupplier } from "@/lib/calc";
import { countryName, MARKETS } from "@/lib/countries";
import { excludesFillet, formsOf, matchesOfficial } from "@/lib/hs";
import { formatters, SOURCE_URL, TEXT, type Lang } from "@/lib/i18n";
import { PRODUCTS, shortName, type Product } from "@/lib/products";
import { summaryOf } from "@/lib/summary";
import type { Market, Tariff, Warning } from "@/lib/types";
import SupplierTable from "./SupplierTable";
import Toolbar from "./Toolbar";
import TrendChart from "./TrendChart";

export type Search = { hs: string; country: string; mode: "sell" | "buy"; name?: Product };
const START: Search = { hs: "030284", country: "DE", mode: "sell" };
const same = (a: Search, b: Search) => a.hs === b.hs && a.country === b.country && a.mode === b.mode;

function clean(hs: string | null, country: string | null, mode: string | null, name?: Product): Search {
  return {
    hs: hs && /^\d{6}$/.test(hs) ? hs : START.hs,
    country: country && MARKETS.includes(country) ? country : START.country,
    mode: mode === "buy" ? "buy" : "sell",
    name: typeof name?.tr === "string" && typeof name?.en === "string" ? name : undefined,
  };
}

export default function MarketScreen() {
  const [lang, setLang] = useState<Lang>("tr");
  const [view, setView] = useState<"analysis" | "saved">("analysis");
  const [search, setSearch] = useState<Search | null>(null);
  const [saved, setSaved] = useState<Search[]>([]);
  const [market, setMarket] = useState<Market | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tariff, setTariff] = useState<Tariff | null>(null); // kaynakta veri olmasa da gelir
  const [attempt, setAttempt] = useState(0);
  const t = TEXT[lang];
  const f = formatters(lang);

  // İlk açılış: adres çubuğundaki seçimi ve bu tarayıcıdaki kayıtları oku.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    setSearch(clean(p.get("hs"), p.get("country"), p.get("mode")));
    try {
      const list = JSON.parse(localStorage.getItem("tradepilot-saved") ?? "[]");
      if (Array.isArray(list)) setSaved(list.map((s) => clean(s.hs, s.country, s.mode, s.name)));
      if (localStorage.getItem("tradepilot-lang") === "en") setLang("en");
    } catch {}
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  // Ürün veya ülke değişince veriyi yeniden iste.
  const hs = search?.hs, country = search?.country;
  useEffect(() => {
    if (!hs || !country) return;
    const stop = new AbortController();
    setMarket(null);
    setError(null);
    setTariff(null);
    fetch(`/api/market?hs=${hs}&country=${country}`, { signal: stop.signal })
      .then(async (res) => {
        const body = await res.json();
        setTariff(body.tariff ?? null);
        if (res.ok) setMarket(body);
        else setError(body.error ?? "app");
      })
      .catch(() => !stop.signal.aborted && setError("app"));
    return () => stop.abort();
  }, [hs, country, attempt]);

  const change = (next: Partial<Search>) => {
    const s: Search = { ...(search ?? START), ...next };
    if (next.hs && !next.name) s.name = undefined;
    setSearch(s);
    setView("analysis");
    // Seçim adres çubuğuna da yazılır, böylece sayfa yenilenince kaybolmaz.
    window.history.replaceState(null, "", `?hs=${s.hs}&country=${s.country}&mode=${s.mode}`);
  };

  const store = (list: Search[]) => {
    setSaved(list);
    try { localStorage.setItem("tradepilot-saved", JSON.stringify(list)); } catch {}
  };
  const chooseLang = (l: Lang) => {
    setLang(l);
    try { localStorage.setItem("tradepilot-lang", l); } catch {}
  };
  const listed = search && PRODUCTS.find((p) => p.hs === search.hs);
  // Kısa adımız kaynaktaki tanımla uyuşmuyorsa kullanılmaz, resmî tanım gösterilir.
  const mismatch = !!listed && !!market?.description && !matchesOfficial(listed.expect, market.description);
  const titleOf = (s: Search) => PRODUCTS.find((p) => p.hs === s.hs)?.[lang] ?? s.name?.[lang] ?? t.code(s.hs);

  if (!search) return null;
  // Kod elle yazıldıysa başlık, Türkçede tarife cetvelinden, İngilizcede kaynaktaki resmî tanımdan gelir.
  const official = { tr: tariff?.name || shortName(market?.description ?? ""), en: shortName(market?.description ?? "") || tariff?.name || "" };
  const title = official[lang] && (mismatch || (!listed && !search.name)) ? official[lang] : titleOf(search);
  const forms = market ? formsOf(market.description) : [];
  const isSaved = saved.some((s) => same(s, search));

  return (
    <>
      <header>
        <div className="wrap">
          <b>TradePilot</b>
          <nav>
            <button aria-pressed={view === "analysis"} onClick={() => setView("analysis")}>{t.analysis}</button>
            <button aria-pressed={view === "saved"} onClick={() => setView("saved")}>{t.savedSearches}{saved.length ? ` (${saved.length})` : ""}</button>
          </nav>
          <div className="lang">
            {(["tr", "en"] as const).map((l) => (
              <button key={l} aria-pressed={lang === l} onClick={() => chooseLang(l)}>{l.toUpperCase()}</button>
            ))}
          </div>
        </div>
      </header>

      {view === "saved" ? (
        <main className="wrap saved">
          <h2>{t.savedSearches}</h2>
          {!saved.length && <p className="muted">{t.noSaved}</p>}
          {saved.map((s) => (
            <div key={s.hs + s.country + s.mode} className="saved-row">
              <button className="link" onClick={() => change(s)}>{titleOf(s)}</button>
              <span>{s.hs}</span>
              <span>{countryName(s.country, lang)}</span>
              <span>{s.mode === "buy" ? t.buy : t.sell}</span>
              <button className="link" onClick={() => store(saved.filter((x) => !same(x, s)))}>{t.remove}</button>
            </div>
          ))}
        </main>
      ) : (
        <>
          <Toolbar
            t={t} lang={lang} search={search} title={title} saved={isSaved} onChange={change}
            onSave={() => store(isSaved ? saved.filter((s) => !same(s, search)) : [...saved, { ...search, name: search.name ?? { hs: search.hs, tr: official.tr || title, en: official.en || title } }])}
          />
          <main className="wrap">
            <div className="title">
              <h1>{title}</h1>
              <p className="muted">HS {search.hs.slice(0, 4)}.{search.hs.slice(4)} · {t.importsOf(countryName(search.country, lang))}</p>
              {tariff?.text && lang === "tr" && <p className="muted">{t.tariffText(tariff.date)} {tariff.text}</p>}
              {tariff && !tariff.text && <p>{t.notInTariff(tariff.date)}</p>}
              {tariff?.text && lang === "en" && <p className="muted">{t.inTariff(tariff.date)}</p>}
              {market?.description && <p className="muted">{t.official} {market.description}</p>}
              {forms.length > 0 && <p className="muted">{t.forms} {forms.map((x) => t.form[x]).join(", ")}. {excludesFillet(search.hs) && t.noFillet}</p>}
              {market && mismatch && <p className="muted">{t.nameMismatch}</p>}
              <p className="muted">{t.classification}</p>
            </div>
            {error ? (
              <div className="message" role="alert">
                <p>{t.errors[error] ?? t.errors.app}</p>
                <button className="btn" onClick={() => setAttempt(attempt + 1)}>{t.retry}</button>
              </div>
            ) : !market ? (
              <p className="message" role="status">{t.loading}</p>
            ) : (
              <Results market={market} lang={lang} buy={search.mode === "buy"} onCountry={(c) => change({ country: c })} />
            )}
          </main>
          {market && (
            <footer className="wrap muted">
              <p>{t.source(market.source, market.latestMonth ? f.month(market.latestMonth) : market.updated && f.date(market.updated), f.date(market.fetched), market.year)}</p>
              <p>{t.method[market.source]}</p>
            </footer>
          )}
        </>
      )}
    </>
  );
}

function Results({ market, lang, buy, onCountry }: { market: Market; lang: Lang; buy: boolean; onCountry: (c: string) => void }) {
  const t = TEXT[lang];
  const f = formatters(lang);
  const { year, suppliers, currency } = market;
  if (year === null || market.value === null) return <p className="message">{market.importers.length || market.missing.length ? t.noData : t.noDataAnywhere}</p>;

  const rank = rankOf(suppliers, "TR");
  const turkiye = suppliers.find((s) => s.code === "TR");
  const top = topSupplier(suppliers);
  const cheapest = cheapestSupplier(suppliers);
  const listYear = market.importersYear ?? year;
  const say = (w: Warning): string => {
    switch (w.type) {
      case "staleYear": return t.staleYear(w.year, w.latest);
      case "provisional": return t.provisional(w.year);
      case "seriesStart": return t.seriesStart(w.year);
      case "sumMismatch": return t.sumMismatch(f.pct(w.percent));
      case "hiddenQuantity": return t.hiddenQuantity;
      case "priceCoverage": return t.priceCoverage(f.pct(w.percent));
      case "unspecified": return t.unspecified(f.pct(w.percent));
      case "importersIncomplete": return t.importersIncomplete(w.codes.map((c) => countryName(c, lang)).join(", "), listYear);
      case "descriptionMismatch": return t.descriptionMismatch;
    }
  };
  const perKg = (v: number | null) => (v === null ? "-" : `${f.price(v)} ${currency}/kg`);

  // ad, değer, kısa not, açıklama
  const facts: [string, string, string?, string?][] = [
    [t.imports(year), lang === "tr" ? `${f.million(market.value)} mn ${currency}` : `${currency}${f.million(market.value)}M`],
    [t.against(year - 1), f.change(market.change)],
    ...(buy
      ? ([
          [t.topSupplier, top ? countryName(top.code, lang) : "-", top ? f.share(top.share) : undefined],
          [t.lowPrice, perKg(cheapest?.price ?? null), cheapest ? `${countryName(cheapest.code, lang)}, ${t.lowPriceNote}` : undefined],
        ] as [string, string, string?, string?][])
      : ([
          [t.shareTR, turkiye ? f.share(turkiye.share) : t.none, rank ? t.rank(rank) : t.noneNote, t.shareNote[market.source]],
          ...(turkiye ? [[t.priceTR, perKg(turkiye.price)]] : []),
        ] as [string, string, string?, string?][])),
    [t.avgPrice, perKg(market.price)],
  ];

  return (
    <>
      <section className="summary" aria-label={t.summaryTitle}>
        <h2>{t.summaryTitle}</h2>
        {summaryOf(market, lang, buy).map((line) => <p key={line}>{line}</p>)}
        <p className="muted">
          {t.period(year)} <a href={SOURCE_URL[market.source]} target="_blank" rel="noopener noreferrer">{t.sourceLink[market.source]}</a>
        </p>
      </section>
      <dl>
        {facts.map(([name, value, note, explain]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value} {note && <small>{note}</small>}</dd>
            {explain && <dd className="explain">{explain}</dd>}
          </div>
        ))}
      </dl>
      {market.warnings.length > 0 && (
        <ul className="warnings">
          {market.warnings.map((w) => <li key={w.type}>{say(w)}</li>)}
        </ul>
      )}
      <div className="columns">
        <div>
          {market.series.length > 0 && (
            <section>
              <div className="section-head"><h2>{t.trend(countryName(market.country, lang), currency)}</h2></div>
              <TrendChart t={t} series={market.series} label={t.trend(countryName(market.country, lang), currency)} num={f.num} />
            </section>
          )}
          {suppliers.length ? <SupplierTable t={t} lang={lang} market={market} year={year} /> : <p className="message">{t.noData}</p>}
        </div>
        <section>
          <div className="section-head"><h2>{t.importers(listYear)}</h2></div>
          <p className="muted">{t.notCompanies}</p>
          <table>
            <thead>
              <tr><th className="pad">{t.country}</th><th className="pad">{t.value("€")}</th><th className="pad">{(listYear - 1) % 100}-{listYear % 100}</th></tr>
            </thead>
            <tbody>
              {market.importers.map((c) => (
                <tr key={c.code} className={c.code === market.country ? "selected" : ""}>
                  <td><button className="link" onClick={() => onCountry(c.code)}>{countryName(c.code, lang)}</button></td>
                  <td>{f.million(c.value)}{c.currency === "£" ? " £" : ""}</td>
                  <td className={(c.change ?? 0) < 0 ? "down" : ""}>{f.change(c.change)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {market.importers.some((c) => c.currency === "£") && <p className="muted note">{t.ukNote}</p>}
          {market.missing.map((id) => <p key={id} className="muted note">{t.missing[id]}</p>)}
        </section>
      </div>
    </>
  );
}
