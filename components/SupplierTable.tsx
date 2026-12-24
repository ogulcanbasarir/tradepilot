"use client";
// Tedarikçi ülkeler tablosu. Sütun başlığına tıklayınca sıralanır.
import { useState } from "react";
import { countryName } from "@/lib/countries";
import type { Market, Supplier } from "@/lib/types";
import { formatters, type Lang, type Text } from "@/lib/i18n";

type Key = keyof Supplier;
const FIRST = 12; // ilk açılışta görünen satır sayısı

export default function SupplierTable({ t, lang, market, year }: { t: Text; lang: Lang; market: Market; year: number }) {
  const [sort, setSort] = useState<{ key: Key; dir: 1 | -1 }>({ key: "value", dir: -1 });
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<"" | "ok" | "fail">("");
  const f = formatters(lang);

  const columns: [Key, string][] = [
    ["code", t.country], ["value", t.value(market.currency)], ["tonnes", t.tonnes], ["price", `${market.currency}/kg`], ["share", t.share],
    ["change", `${(year - 1) % 100}-${year % 100}`],
  ];
  const cells = (s: Supplier) => [
    countryName(s.code, lang), f.million(s.value), s.tonnes === null ? "-" : f.num(s.tonnes, s.tonnes < 1 ? 3 : 0),
    f.price(s.price), f.share(s.share), f.change(s.change),
  ];

  const sorted = [...market.suppliers].sort((a, b) => {
    if (sort.key === "code") return countryName(a.code, lang).localeCompare(countryName(b.code, lang), lang) * sort.dir;
    const [x, y] = [a[sort.key] as number | null, b[sort.key] as number | null];
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1; // boş olanlar hep sonda
    return (x - y) * sort.dir;
  });
  // Kısa listede Türkiye dışarıda kalırsa en alta eklenir.
  const short = sorted.slice(0, FIRST);
  const turkiye = sorted.find((s) => s.code === "TR");
  if (turkiye && !short.includes(turkiye)) short.push(turkiye);
  const rows = open ? sorted : short;

  const copy = async () => {
    const lines = [columns.map((c) => c[1]), ...sorted.map(cells)].map((r) => r.join("\t"));
    try {
      await navigator.clipboard.writeText([...lines, t.source(market.source, market.latestMonth ? f.month(market.latestMonth) : market.updated && f.date(market.updated), f.date(market.fetched), year)].join("\n"));
      setCopied("ok");
    } catch {
      setCopied("fail");
    }
    setTimeout(() => setCopied(""), 1600);
  };

  return (
    <section>
      <div className="section-head">
        <h2>{t.suppliers(year)}</h2>
        <button onClick={copy}>{copied === "ok" ? t.copied : copied === "fail" ? t.copyFailed : t.copy}</button>
      </div>
      <p className="muted">{t.notCompanies} {t.partner[market.source]}</p>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {columns.map(([key, name]) => {
                const active = sort.key === key;
                return (
                  <th key={key} className={key === "code" ? "name" : ""} aria-sort={active ? (sort.dir < 0 ? "descending" : "ascending") : undefined}>
                    <button onClick={() => setSort({ key, dir: active ? (sort.dir === 1 ? -1 : 1) : key === "code" ? 1 : -1 })}>
                      {name}{active ? (sort.dir < 0 ? " ↓" : " ↑") : ""}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.code} className={s.code === "TR" ? "turkiye" : ""}>
                {cells(s).map((c, i) => (
                  <td key={i} className={i === 0 ? "name" : i === 5 && (s.change ?? 0) < 0 ? "down" : ""}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted note">{t.dash}</p>
      {sorted.length > short.length && (
        <button className="link" onClick={() => setOpen(!open)}>{open ? t.showLess : t.showAll(sorted.length)}</button>
      )}
    </section>
  );
}
