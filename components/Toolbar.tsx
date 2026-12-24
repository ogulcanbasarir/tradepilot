"use client";
// Üstteki arama çubuğu: işlem, sektör, ürün, ülke.
import { useEffect, useRef, useState } from "react";
import { countryName, MARKETS } from "@/lib/countries";
import { formsOf } from "@/lib/hs";
import type { Lang, Text } from "@/lib/i18n";
import { PRODUCTS, SECTORS, sectorOf, type Product, type Sector } from "@/lib/products";
import type { Search } from "./MarketScreen";

type Props = {
  t: Text;
  lang: Lang;
  search: Search;
  title: string;
  saved: boolean;
  onChange: (next: Partial<Search>) => void;
  onSave: () => void;
};

// Ürünün formu (taze, dondurulmuş, fileto...) yalnızca tanımdaki kelimelerden okunur; tanım söylemiyorsa etiket çıkmaz.
function Forms({ t, product }: { t: Text; product: Product }) {
  const forms = formsOf(product.en);
  return forms.length > 0 && <span className="tags">{forms.map((x) => <span key={x} className={`tag ${x}`}>{t.form[x]}</span>)}</span>;
}

export default function Toolbar({ t, lang, search, title, saved, onChange, onSave }: Props) {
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

  return (
    <div className="bar">
      <div className="wrap">
        <div>
          <span className="label" id="mode-label">{t.direction}</span>
          <div className="segmented" role="group" aria-labelledby="mode-label">
            {(["sell", "buy"] as const).map((m) => (
              <button key={m} aria-pressed={search.mode === m} onClick={() => search.mode !== m && onChange({ mode: m })}>{t[m]}</button>
            ))}
          </div>
        </div>
        <div>
          <label htmlFor="sector">{t.sector}</label>
          <select
            id="sector"
            value={sector}
            onChange={(e) => setSector(e.target.value as Sector | "")} // yalnızca arama listesini süzer, açık ürünü değiştirmez
          >
            <option value="">{t.all}</option>
            {Object.entries(SECTORS).map(([key, s]) => (
              <option key={key} value={key}>{s[lang]}</option>
            ))}
          </select>
        </div>
        <div className="pick" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setTyped(null)}>
          <label htmlFor="product">{t.product}</label>
          <input
            id="product"
            ref={input}
            autoComplete="off"
            value={typed ?? title}
            placeholder={title}
            onFocus={() => setTyped("")}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") input.current?.blur();
              if (e.key === "Enter") {
                if (code) pick(code, list.find((p) => p.hs === code));
                else if (list[0]) pick(list[0].hs, list[0]);
              }
            }}
          />
          {typed !== null && (
            <div className="options">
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
            {countries.map((c) => (
              <option key={c} value={c}>{countryName(c, lang)}</option>
            ))}
          </select>
        </div>
        <button className="btn" onClick={onSave}>{saved ? t.unsave : t.save}</button>
      </div>
    </div>
  );
}
