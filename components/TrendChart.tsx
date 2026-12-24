"use client";
// Yıllara göre ithalat çizgisi: toplam ve Türkiye'den gelen.
import { useEffect, useRef, useState } from "react";
import type { Market } from "@/lib/types";
import type { Text } from "@/lib/i18n";

type Props = { t: Text; series: Market["series"]; label: string; num: (v: number, d?: number) => string };

export default function TrendChart({ t, series, label, num }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  const H = 240, left = 52, right = 92, bottom = 26, top = 10;
  const highest = Math.max(...series.map((s) => (s.total ?? 0) / 1e6), 1e-6) * 1.05;
  const size = 10 ** Math.floor(Math.log10(highest / 4));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * size).find((k) => highest / k <= 5)!;
  const max = Math.ceil(highest / step) * step;
  const digits = Math.max(0, Math.ceil(-Math.log10(step)) + (String(step / size) === "2.5" ? 1 : 0));

  const x = (i: number) => left + ((width - left - right) * i) / Math.max(series.length - 1, 1);
  const y = (v: number) => top + (H - top - bottom) * (1 - v / max);

  // Verisi olmayan yılda çizgi kesilir, arası tahminle doldurulmaz.
  const path = (key: "total" | "fromTR") => {
    let pen = "M";
    return series.map((s, i) => {
      const v = s[key];
      if (v === null) { pen = "M"; return ""; }
      const part = `${pen}${x(i)},${y(v / 1e6)}`;
      pen = "L";
      return part;
    }).join("");
  };
  const last = series[series.length - 1];
  const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step);

  // İki yazı üst üste binmesin diye aralarında en az 16 piksel bırakılır.
  const totalY = y((last.total ?? 0) / 1e6);
  const trY = last.fromTR === null ? 0 : Math.max(y(last.fromTR / 1e6), totalY + 16);

  return (
    <div ref={box} className="chart">
      {width > 0 && (
        <svg width={width} height={H} role="img" aria-label={label}>
          {ticks.map((v) => (
            <g key={v}>
              <line x1={left} x2={width - right} y1={y(v)} y2={y(v)} className="grid-line" />
              <text x={left - 8} y={y(v) + 4} textAnchor="end">{num(v, digits)}</text>
            </g>
          ))}
          {series.map((s, i) =>
            width > 480 || (series.length - 1 - i) % 2 === 0 ? (
              <text key={s.year} x={x(i)} y={H - 6} textAnchor="middle">{s.year}</text>
            ) : null,
          )}
          <path d={path("total")} className="line total" />
          <path d={path("fromTR")} className="line tr" />
          {last.total !== null && <text x={width - right + 8} y={totalY + 4} className="total">{t.total}</text>}
          {last.fromTR !== null && <text x={width - right + 8} y={trY + 4} className="tr">{t.fromTR}</text>}
        </svg>
      )}
    </div>
  );
}
