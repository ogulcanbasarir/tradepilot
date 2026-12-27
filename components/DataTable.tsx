"use client";
// Ortak tablo. Sütun başlığına tıklayınca sıralanır, istenirse kopyalanır.
import { useState, type ReactNode } from "react";
import type { Text } from "@/lib/i18n";

export type Column<R> = {
  name: string;
  sort: (row: R) => number | string | null; // boş olanlar hep sonda kalır
  text: (row: R) => string;
  red?: (row: R) => boolean;
};
type Props<R> = {
  t: Text;
  lang: string;
  title: string;
  notes: string[];
  columns: Column<R>[]; // ilk sütun ülkedir, ikinci sütuna göre sıralı açılır
  rows: R[];
  footer: string; // kopyalanan tablonun altına kaynak olarak eklenir
  badge?: ReactNode; // başlığın yanındaki kaynak rozeti
  source?: ReactNode; // tablonun altında görünen kaynak satırı
  onPick?: (code: string) => void;
  selected?: string;
};
const FIRST = 10; // ilk açılışta görünen satır sayısı

export default function DataTable<R extends { code: string }>({ t, lang, title, notes, columns, rows, footer, badge, source, onPick, selected }: Props<R>) {
  const [sort, setSort] = useState<{ at: number; dir: 1 | -1 }>({ at: 1, dir: -1 });
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<"" | "ok" | "fail">("");

  const sorted = [...rows].sort((a, b) => {
    const [x, y] = [columns[sort.at].sort(a), columns[sort.at].sort(b)];
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return (typeof x === "string" ? x.localeCompare(String(y), lang) : x - Number(y)) * sort.dir;
  });
  // Kısa listede Türkiye veya seçilen ülke dışarıda kalırsa en alta eklenir.
  const short = sorted.slice(0, FIRST);
  for (const code of ["TR", selected]) {
    const row = sorted.find((r) => r.code === code);
    if (row && !short.includes(row)) short.push(row);
  }

  const copy = async () => {
    const lines = [columns.map((c) => c.name), ...sorted.map((r) => columns.map((c) => c.text(r)))].map((r) => r.join("\t"));
    try {
      await navigator.clipboard.writeText([title, ...lines, ...notes, footer].join("\n"));
      setCopied("ok");
    } catch {
      setCopied("fail");
    }
    setTimeout(() => setCopied(""), 1600);
  };

  return (
    <section className="card">
      <div className="section-head">
        <h2>{title} {badge}</h2>
        <button onClick={copy}>{copied === "ok" ? t.copied : copied === "fail" ? t.copyFailed : t.copy}</button>
      </div>
      {notes.map((n) => <p key={n} className="muted">{n}</p>)}
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {columns.map((c, i) => (
                <th key={c.name} className={i ? "" : "name"} aria-sort={sort.at === i ? (sort.dir < 0 ? "descending" : "ascending") : undefined}>
                  <button onClick={() => setSort({ at: i, dir: sort.at === i ? (sort.dir === 1 ? -1 : 1) : i ? -1 : 1 })}>
                    {c.name}{sort.at === i ? (sort.dir < 0 ? " ↓" : " ↑") : ""}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(open ? sorted : short).map((r) => (
              <tr key={r.code} className={r.code === "TR" ? "turkiye" : r.code === selected ? "selected" : ""}>
                {columns.map((c, i) => (
                  <td key={c.name} className={i === 0 ? "name" : c.red?.(r) ? "down" : ""}>
                    {i === 0 && onPick ? <button className="link" onClick={() => onPick(r.code)}>{c.text(r)}</button> : c.text(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {sorted.length > short.length && (
        <button className="link more" onClick={() => setOpen(!open)}>{open ? t.showLess : t.showAll(sorted.length)}</button>
      )}
      {source && <p className="muted source">{source}</p>}
    </section>
  );
}
