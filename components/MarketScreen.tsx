"use client";
// Ana ekran. Seçimleri tutar, veriyi /api/market adresinden ister ve parçaları dizer.
import { useEffect, useState } from "react";
import { countryName, MARKETS } from "@/lib/countries";
import { excludesFillet, formsOf, matchesOfficial } from "@/lib/hs";
import { formatters, TEXT, type Lang } from "@/lib/i18n";
import { PRODUCTS, shortName, type Product } from "@/lib/products";
import type { Market, Mode, Tariff } from "@/lib/types";
import Results from "./Results";
import Toolbar from "./Toolbar";

export type Search = { hs: string; country: string; mode: Mode; name?: Product };
const START: Search = { hs: "030284", country: "DE", mode: "sell" };

// Veri gelene kadar sayfanın düzenini gösteren boş kalıp. Ekran okuyucu yalnızca yükleniyor yazısını okur.
function Skeleton({ text }: { text: string }) {
  return (
    <div className="skeleton">
      <p className="muted" role="status">{text}</p>
      <div aria-hidden="true">
        <div className="card"><i className="w40" /><i className="w80" /><i className="w60" /></div>
        <div className="kpis">{[0, 1, 2, 3].map((i) => <div key={i}><i className="w60" /><i className="w40 big" /></div>)}</div>
        <div className="stack">
          <div className="charts"><div className="card"><i className="w40" /><i className="block" /></div><div className="card"><i className="w40" /><i className="block" /></div></div>
          <div className="card"><i className="w40" />{[0, 1, 2, 3, 4].map((i) => <i key={i} />)}</div>
        </div>
      </div>
    </div>
  );
}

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

  // Ürün, ülke veya işlem değişince veriyi yeniden iste. Satış ve alım farklı sorgular kullanır.
  const hs = search?.hs, country = search?.country, mode = search?.mode;
  useEffect(() => {
    if (!hs || !country || !mode) return;
    const stop = new AbortController();
    setMarket(null);
    setError(null);
    setTariff(null);
    fetch(`/api/market?hs=${hs}&country=${country}&mode=${mode}`, { signal: stop.signal })
      .then(async (res) => {
        const body = await res.json();
        setTariff(body.tariff ?? null);
        if (res.ok) setMarket(body);
        else setError(body.error ?? "app");
      })
      .catch(() => !stop.signal.aborted && setError("app"));
    return () => stop.abort();
  }, [hs, country, mode, attempt]);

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
          <b>Trade<span>Pilot</span></b>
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
          {!saved.length && <p className="card message">{t.noSaved}</p>}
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
              {tariff && !tariff.text && <p>{t.notInTariff(tariff.date)}</p>}
              {forms.length > 0 && excludesFillet(search.hs) && <p className="muted">{t.noFillet}</p>}
              {market && mismatch && <p className="muted">{t.nameMismatch}</p>}
              <details>
                <summary>{t.aboutCode}</summary>
                {tariff?.text && <p className="muted">{lang === "tr" ? `${t.tariffText(tariff.date)} ${tariff.text}` : t.inTariff(tariff.date)}</p>}
                {market?.description && <p className="muted">{t.official} {market.description}</p>}
                {forms.length > 0 && <p className="muted">{t.forms} {forms.map((x) => t.form[x]).join(", ")}.</p>}
                <p className="muted">{t.classification}</p>
              </details>
            </div>
            {error ? (
              <div className="card message" role="alert">
                <p>{t.errors[error] ?? t.errors.app}</p>
                <button className="btn" onClick={() => setAttempt(attempt + 1)}>{t.retry}</button>
              </div>
            ) : !market ? (
              <Skeleton text={t.loading} />
            ) : (
              <Results key={market.hs + market.country + market.mode} market={market} lang={lang} onCountry={(c) => change({ country: c })} />
            )}
          </main>
          {market && (
            <footer className="wrap muted">
              <p>{t.source(market.source, market.latestMonth ? f.month(market.latestMonth) : market.updated && f.date(market.updated), f.date(market.fetched), market.year)}</p>
              <p>{t.modeMethod[market.mode]}</p>
              <p>{t.method[market.source]}</p>
            </footer>
          )}
        </>
      )}
    </>
  );
}
