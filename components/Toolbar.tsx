"use client";
// Giriş alanı: başlık, iki sekmeli giriş barı (web sitesi veya ürün), işlem ve ülke seçimi, hızlı örnekler.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { countryName, MARKETS, MIRROR_MARKET } from "@/lib/countries";
import { formsOf } from "@/lib/hs";
import type { Lang, Text } from "@/lib/i18n";
import { PRODUCTS, SECTORS, sectorOf, type Product, type Sector } from "@/lib/products";
import type { Search } from "./MarketScreen";

type Props = {
  t: Text;
  lang: Lang;
  search: Search;
  title: string;
  onChange: (next: Partial<Search>) => void;
  onShow: () => void; // sonuçlara kaydırır
  tab: Tab;
  onTab: (tab: Tab) => void;
  busy: boolean; // araştırma sürüyor
  onResearch: (url: string, text: string) => void;
};
const TABS = ["url", "product"] as const;
export type Tab = (typeof TABS)[number];
const EXAMPLES: { hs: string; tr: string; en: string }[] = [
  { hs: "030284", tr: "Taze levrek", en: "Fresh sea bass" },
  { hs: "030384", tr: "Dondurulmuş levrek", en: "Frozen sea bass" },
  { hs: "040900", tr: "Doğal bal", en: "Natural honey" },
];

// Ürünün formu (taze, dondurulmuş, fileto...) yalnızca tanımdaki kelimelerden okunur; tanım söylemiyorsa etiket çıkmaz.
function Forms({ t, product }: { t: Text; product: Product }) {
  const forms = formsOf(product.en);
  return forms.length > 0 && <span className="tags">{forms.map((x) => <span key={x} className={`tag ${x}`}>{t.form[x]}</span>)}</span>;
}

export default function Toolbar({ t, lang, search, title, onChange, onShow, tab, onTab, busy, onResearch }: Props) {
  const h = t.hero;
  const [site, setSite] = useState("");
  const [selling, setSelling] = useState("");
  const [empty, setEmpty] = useState(false); // iki alan da boşken düğmeye basıldı
  const [sector, setSector] = useState<Sector | "">("");
  const [typed, setTyped] = useState<string | null>(null); // null: liste kapalı
  const input = useRef<HTMLInputElement>(null);

  const [found, setFound] = useState<Product[] | "searching" | "failed">([]);

  const text = (typed ?? "").trim();
  const digits = text.replace(/[.\s]/g, "");
  // 8, 10 veya 12 haneli tarife kodunun ilk 6 hanesi HS kodudur.
  const gtip = /^(\d{8}|\d{10}|\d{12})$/.test(digits);
  const code = gtip ? digits.slice(0, 6) : /^\d{6}$/.test(digits) ? digits : null;
  const featured = PRODUCTS.filter((p) => !sector || sectorOf(p.hs) === sector);
  const list = text.length < 2 ? featured : Array.isArray(found) ? found : [];
  const countries = [...MARKETS].sort((a, b) => countryName(a, lang).localeCompare(countryName(b, lang), lang));

  // Yazma bitince (0,2 sn sonra) bütün HS kodlarında ara.
  useEffect(() => {
    if (text.length < 2) return;
    const stop = new AbortController();
    setFound("searching");
    const timer = setTimeout(() => {
      fetch(`/api/products?q=${encodeURIComponent(text)}&sector=${sector}`, { signal: stop.signal })
        .then(async (res) => setFound(res.ok ? await res.json() : "failed"))
        .catch(() => !stop.signal.aborted && setFound("failed"));
    }, 200);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [text, sector]);

  const pick = (hs: string, name?: Product) => {
    onChange({ hs, name });
    setTyped(null);
    input.current?.blur();
  };
  // Yazı yoksa ekrandaki ürünün sonuçlarına gidilir. Yazı bir ürünle eşleşmiyorsa liste açık kalır ve nedeni orada yazar.
  const submit = () => {
    if (code) pick(code, list.find((p) => p.hs === code));
    else if (!text) { setTyped(null); input.current?.blur(); onShow(); }
    else if (text.length >= 2 && list[0]) pick(list[0].hs, list[0]);
    else input.current?.focus();
  };
  const choose = (next: Tab) => { onTab(next); setTyped(null); setEmpty(false); };
  const arrows = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const next = tab === "url" ? "product" : "url";
    choose(next);
    document.getElementById(`tab-${next}`)?.focus();
  };

  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="wrap">
        <h1 id="hero-title">{h.title}</h1>
        <p className="lead">{h.lead(MARKETS.length)}</p>
        <div className="panel">
          <div className="panel-top">
            <div className="tabs" role="tablist" aria-label={h.tabs}>
              {TABS.map((x) => (
                <button key={x} id={`tab-${x}`} role="tab" aria-selected={tab === x} aria-controls="entry" tabIndex={tab === x ? 0 : -1} onClick={() => choose(x)} onKeyDown={arrows}>
                  {h.tab[x]}
                </button>
              ))}
            </div>
            {/* Araştırma ihracatçı içindir, alım seçeneği yoktur. */}
            {tab === "product" && <div className="segmented" role="group" aria-label={t.direction}>
              {(["sell", "buy"] as const).map((m) => (
                <button key={m} aria-pressed={search.mode === m} onClick={() => search.mode !== m && onChange({ mode: m })}>{t[m]}</button>
              ))}
            </div>}
          </div>

          <div id="entry" role="tabpanel" aria-labelledby={`tab-${tab}`}>
            {tab === "url" ? (
              <form className="entry entry-url" noValidate onSubmit={(e) => { e.preventDefault(); if (site.trim() || selling.trim()) onResearch(site.trim(), selling.trim()); else setEmpty(true); }}>
                <div>
                  <label htmlFor="site">{h.site}</label>
                  <input id="site" type="url" inputMode="url" autoComplete="url" maxLength={500} placeholder="www.firmaadi.com" value={site} onChange={(e) => { setSite(e.target.value); setEmpty(false); }} />
                </div>
                <div>
                  <label htmlFor="selling">{h.selling}</label>
                  <input id="selling" autoComplete="off" maxLength={2000} placeholder={h.sellingHint} value={selling} onChange={(e) => { setSelling(e.target.value); setEmpty(false); }} />
                </div>
                <button className="btn primary" type="submit" disabled={busy}>{busy ? h.working : h.find}</button>
              </form>
            ) : (
              <div className="entry">
                {/* Düğmeye geçerken yazılan metin korunur, yoksa düğme neyi arayacağını bilemez. */}
                <div className="pick" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && e.relatedTarget?.id !== "show" && setTyped(null)}>
                  <label htmlFor="product">{t.product}</label>
                  <input
                    id="product"
                    ref={input}
                    autoComplete="off"
                    value={typed ?? title}
                    placeholder={title}
                    onFocus={() => setTyped((now) => now ?? "")}
                    onChange={(e) => setTyped(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") { setTyped(null); input.current?.blur(); }
                      if (e.key === "Enter") submit();
                    }}
                  />
                  {typed !== null && (
                    // Bazı tarayıcılar düğmeye basınca odağı boşa düşürür; liste, seçim işlenmeden kapanmasın.
                    <div className="options" onMouseDown={(e) => (e.target as Element).closest("button") && e.preventDefault()}>
                      <div className="filter">
                        <label htmlFor="sector">{t.sector}</label>
                        <select id="sector" value={sector} onChange={(e) => setSector(e.target.value as Sector | "")}>
                          <option value="">{t.all}</option>
                          {Object.entries(SECTORS).map(([key, s]) => (
                            <option key={key} value={key}>{s[lang]}</option>
                          ))}
                        </select>
                      </div>
                      {code && !list.some((p) => p.hs === code) && <button onClick={() => pick(code)}>{gtip ? t.searchGtip(code) : t.searchCode(code)}</button>}
                      {list.map((p) => (
                        <button key={p.hs} onClick={() => pick(p.hs, p)}>
                          <small>{p.hs}</small>
                          <span>{p[lang]}{p.notInTariff && <em> · {t.notInTariffShort}</em>}{p.noRecentTrade && <em> · {t.noRecentTrade}</em>}</span>
                          <Forms t={t} product={p} />
                        </button>
                      ))}
                      {list.some((p) => p.noRecentTrade) && <p className="muted">{t.noRecentTradeNote}</p>}
                      {text.length < 2 && <p className="muted">{t.typeMore}</p>}
                      {text.length >= 2 && found === "searching" && <p className="muted">{t.searching}</p>}
                      {text.length >= 2 && found === "failed" && <p>{t.searchFailed}</p>}
                      {text.length >= 2 && Array.isArray(found) && !found.length && !code && <p>{t.noMatch}</p>}
                    </div>
                  )}
                </div>
                <div>
                  <label htmlFor="country">{search.mode === "buy" ? t.buyer : t.target}</label>
                  <select id="country" value={search.country} onChange={(e) => onChange({ country: e.target.value })}>
                    <optgroup label={t.mirror.directGroup(MARKETS.length)}>
                      {countries.map((c) => (
                        <option key={c} value={c}>{countryName(c, lang)}</option>
                      ))}
                    </optgroup>
                    <optgroup label={t.mirror.mirrorGroup}>
                      <option value={MIRROR_MARKET}>{t.mirror.option}</option>
                    </optgroup>
                  </select>
                </div>
                <button id="show" className="btn primary" onMouseDown={(e) => e.preventDefault()} onClick={submit} onBlur={(e) => e.relatedTarget !== input.current && setTyped(null)}>{h.show}</button>
              </div>
            )}
            {tab === "url" && <div className="notice-line" role="status">{empty && <p>{h.siteEmpty}</p>}</div>}
          </div>
        </div>

        <div className="chips">
          <span>{h.examples}</span>
          {EXAMPLES.map((p) => (
            <button key={p.hs} aria-pressed={search.hs === p.hs} onClick={() => { choose("product"); onChange({ hs: p.hs, name: { ...p } }); }}>{p[lang]} <small>{p.hs}</small></button>
          ))}
        </div>
      </div>
    </section>
  );
}
