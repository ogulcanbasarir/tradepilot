"use client";
// Yıllara veya aylara göre çizgi grafik. Üstteki satırda her çizginin adı ve seçili dönemdeki değeri yazar;
// fareyle, dokunarak veya sağ/sol ok tuşlarıyla dönem değiştirilir.
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Text } from "@/lib/i18n";

export type Line = { code: string; name: string; values: (number | null)[]; style?: string };
type Props = {
  t: Text; title: string; note?: string; lines: Line[]; text: (v: number | null) => string; tick: (v: number, digits: number) => string;
  points: (string | number)[]; // yatay eksen: yıllar veya aylar
  start?: number; // açılışta seçili dönem, verilmezse sonuncusu
  rowName?: string; badge?: ReactNode; actions?: ReactNode; source?: ReactNode;
};

// Türkiye her grafikte aynı renktedir ve daha kalındır, diğerleri sırayla renk alır.
const styleOf = (lines: Line[], code: string) =>
  lines.find((l) => l.code === code)?.style ?? (code === "TR" ? "line-tr" : `line-${1 + lines.filter((l) => l.code !== "TR").findIndex((l) => l.code === code)}`);

export default function LineChart({ t, title, note, points, start, lines, text, tick, rowName, badge, actions, source }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);
  const at = Math.min(picked ?? start ?? points.length - 1, points.length - 1);

  const H = 264, left = 48, right = 14, bottom = 32, top = 14;
  const highest = Math.max(...lines.flatMap((l) => l.values.map((v) => v ?? 0)), 1e-6) * 1.05;
  const size = 10 ** Math.floor(Math.log10(highest / 4));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * size).find((k) => highest / k <= 5)!;
  const max = Math.ceil(highest / step) * step;
  const digits = Math.max(0, Math.ceil(-Math.log10(step)) + (String(step / size) === "2.5" ? 1 : 0));
  const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step);
  const x = (i: number) => left + ((width - left - right) * i) / Math.max(points.length - 1, 1);
  const y = (v: number) => top + (H - top - bottom) * (1 - v / max);

  // Verisi olmayan dönemde çizgi kesilir, arası tahminle doldurulmaz.
  const path = (values: (number | null)[]) => {
    let pen = "M";
    return values.map((v, i) => {
      if (v === null) { pen = "M"; return ""; }
      const part = `${pen}${x(i)},${y(v)}`;
      pen = "L";
      return part;
    }).join("");
  };
  // İki yanı boş olan dönem çizgi oluşturmaz, nokta olarak gösterilir.
  const alone = (values: (number | null)[], i: number) => values[i] !== null && (values[i - 1] ?? null) === null && (values[i + 1] ?? null) === null;
  const move = (clientX: number, target: Element) => {
    const inside = clientX - target.getBoundingClientRect().left - left;
    setPicked(Math.max(0, Math.min(points.length - 1, Math.round((inside / (width - left - right)) * (points.length - 1)))));
  };

  return (
    <section className="card">
      <div className="section-head"><h2>{title} {badge}</h2>{actions}</div>
      {note && <p className="muted">{note}</p>}
      <ul className="legend" aria-live="polite">
        <li className="year">{points[at]}</li>
        {lines.map((l) => <li key={l.code}><i className={styleOf(lines, l.code)} /><b>{text(l.values[at])}</b> {l.name}</li>)}
      </ul>
      <div ref={box} className="chart">
        {width > 0 && (
          <svg
            width={width} height={H} role="img" aria-label={title} tabIndex={0}
            onPointerMove={(e) => move(e.clientX, e.currentTarget)} onPointerDown={(e) => move(e.clientX, e.currentTarget)}
            onPointerLeave={(e) => e.pointerType === "mouse" && setPicked(null)}
            onKeyDown={(e) => {
              const go = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
              if (go) { e.preventDefault(); setPicked(Math.max(0, Math.min(points.length - 1, at + go))); }
            }}
          >
            {ticks.map((v) => (
              <g key={v}>
                <line x1={left} x2={width - right} y1={y(v)} y2={y(v)} className={v === 0 ? "base-line" : "grid-line"} />
                <text x={left - 12} y={y(v) + 4} textAnchor="end">{tick(v, digits)}</text>
              </g>
            ))}
            {points.map((point, i) => (width > 480 || (points.length - 1 - i) % 2 === 0) && (
              <text key={point} x={x(i)} y={H - 6} textAnchor={i === points.length - 1 ? "end" : "middle"}>{point}</text>
            ))}
            <line x1={x(at)} x2={x(at)} y1={top} y2={H - bottom} className="cross" />
            {[...lines].sort((a, b) => Number(a.code === "TR") - Number(b.code === "TR")).map((l) => (
              <g key={l.code} className={styleOf(lines, l.code)}>
                <path d={path(l.values)} />
                {l.values.map((v, i) => v !== null && (i === at || alone(l.values, i)) && <circle key={i} cx={x(i)} cy={y(v)} r={4} />)}
              </g>
            ))}
          </svg>
        )}
      </div>
      <details>
        <summary>{t.chartTable}</summary>
        <div className="scroll">
          <table>
            <thead><tr><th className="pad name">{rowName ?? t.country}</th>{points.map((v) => <th key={v} className="pad">{v}</th>)}</tr></thead>
            <tbody>{lines.map((l) => <tr key={l.code}><td className="name">{l.name}</td>{l.values.map((v, i) => <td key={i}>{text(v)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      </details>
      {source && <p className="muted source">{source}</p>}
    </section>
  );
}
