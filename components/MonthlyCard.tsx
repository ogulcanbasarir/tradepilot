"use client";
// Aylık eğilim kartı. Yıllar aynı Ocak-Aralık ekseninde üst üste çizilir. Veri gelmezse yalnızca bu kart boş kalır.
import { useEffect, useState } from "react";
import { EXPORTS_URL, formatters, SOURCE_URL, TEXT, type Lang } from "@/lib/i18n";
import type { Monthly, MonthlySource } from "@/lib/types";
import LineChart from "./LineChart";
import SourceBadge from "./SourceBadge";

const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

export default function MonthlyCard({ hs, source, lang }: { hs: string; source: MonthlySource; lang: Lang }) {
  const [data, setData] = useState<Monthly | null | "failed">(null);
  const [view, setView] = useState<"value" | "price">("value");
  useEffect(() => {
    const stop = new AbortController();
    setData(null);
    fetch(`/api/monthly?hs=${hs}&source=${source}`, { signal: stop.signal })
      .then(async (res) => setData(res.ok ? await res.json() : "failed"))
      .catch(() => !stop.signal.aborted && setData("failed"));
    return () => stop.abort();
  }, [hs, source]);

  const t = TEXT[lang], m = t.monthly, f = formatters(lang);
  const title = m.title[source];
  if (data === null || data === "failed") {
    return (
      <section className="card">
        <div className="section-head"><h2>{title}</h2></div>
        <p className="muted" role="status">{data ? m.failed : t.loading}</p>
      </section>
    );
  }
  const { years, latest, partial, currency } = data;
  if (!latest) return null; // hiç kayıt yok; bunu yıllık bölüm zaten söylüyor

  const hasPrice = years.some((y) => y.prices.some((p) => p !== null));
  const price = view === "price" && hasPrice;
  const until = (year: number, month: number) => year < latest.year || month <= latest.month;
  const gap = years.some((y) => y.values.some((v, i) => v === null && until(y.year, i + 1)));
  const noKg = price && years.some((y) => y.values.some((v, i) => v !== null && y.prices[i] === null));
  const last = years.at(-1)!;
  const note = [
    (price ? m.price : m.value)[source],
    partial ? m.partial(last.year, f.monthName(latest.month, "long"), last.provisional) : last.provisional ? m.provisional(last.year) : "",
    gap ? m.gap : "", data.completeness?.status === "partial" ? m.partialValue : "", noKg ? m.noKg : "",
  ].filter(Boolean).join(" ");

  return (
    <LineChart
      t={t} title={title} note={note} points={MONTHS.map((i) => f.monthName(i, "short"))} start={latest.month - 1} rowName={m.year}
      lines={years.map((y, i) => ({
        code: String(y.year), name: y === last && partial ? m.partialName(y.year) : String(y.year), style: `year-${i + 3 - years.length}`,
        values: price ? y.prices : y.values.map((v) => (v === null ? null : v / 1e6)),
      }))}
      text={price ? f.price : (v) => (v === null ? "-" : f.million(v * 1e6))} tick={f.num}
      badge={<SourceBadge t={t} kind={price ? "inference" : "provider"} label={t.badgeSource[source === "turkiye" ? "eurostat" : "census"]} />}
      actions={hasPrice && (
        <div className="segmented small" role="group" aria-label={m.show}>
          {(["value", "price"] as const).map((v) => <button key={v} aria-pressed={view === v} onClick={() => setView(v)}>{v === "value" ? m.valueButton : m.priceButton(currency)}</button>)}
        </div>
      )}
      source={<a href={source === "turkiye" ? EXPORTS_URL : SOURCE_URL.census} target="_blank" rel="noopener noreferrer">{m.source(source, data.updated && f.date(data.updated), f.date(data.fetched))}</a>}
    />
  );
}
