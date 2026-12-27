"use client";
// "Rusya · Ayna veri" kartı. Kullanıcı açmadan hiçbir sorgu gönderilmez, UN Comtrade'in günlük istek hakkı korunur.
import { useEffect, useState } from "react";
import { countryName } from "@/lib/countries";
import { EXPORTS_URL, formatters, SOURCE_URL, TEXT, type Lang } from "@/lib/i18n";
import type { Mirror, MirrorPartner } from "@/lib/types";
import DataTable from "./DataTable";
import LineChart from "./LineChart";
import SourceBadge from "./SourceBadge";

const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

export default function RussiaCard({ hs, lang }: { hs: string; lang: Lang }) {
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<Mirror | null | "failed">(null);
  // Sayfanın üstündeki "Rusya · Ayna veri" bağlantısı kartı açar.
  useEffect(() => {
    const look = () => { if (window.location.hash === "#rusya") setOpen(true); };
    look();
    window.addEventListener("hashchange", look);
    return () => window.removeEventListener("hashchange", look);
  }, []);
  useEffect(() => {
    if (!open) return;
    const stop = new AbortController();
    setData(null);
    fetch(`/api/mirror?hs=${hs}`, { signal: stop.signal })
      .then(async (res) => setData(res.ok ? await res.json() : "failed"))
      .catch(() => !stop.signal.aborted && setData("failed"));
    return () => stop.abort();
  }, [hs, open, attempt]);

  const t = TEXT[lang], m = t.mirror, f = formatters(lang);
  const again = <button className="btn" onClick={() => setAttempt(attempt + 1)}>{t.retry}</button>;

  const turkiye = (d: Mirror) => {
    const x = d.turkiye;
    if (x.status === "failed") return <><h3>{m.turkiyeTitle}</h3><p>{m.turkiyeFailed}</p>{again}</>;
    const source = <a href={EXPORTS_URL} target="_blank" rel="noopener noreferrer">{t.exportsSource(x.updated && f.date(x.updated), f.date(x.fetched))}</a>;
    const facts: [string, string, "provider" | "inference"][] = x.value === null ? [] : [
      [m.value, f.money(x.value, "€"), "provider"], [m.quantity, x.tonnes === null ? "-" : `${f.num(x.tonnes, x.tonnes < 1 ? 3 : 0)} ${m.ton}`, "provider"],
      [m.price, f.perKg(x.price, "€"), "inference"], [m.change(x.year!), f.change(x.change), "inference"], [m.share, f.share(x.share), "inference"],
    ];
    return (
      <>
        <h3>{m.turkiyeTitle}{x.year !== null && `, ${x.year}`}</h3>
        <p className="muted">{m.turkiyeNote}</p>
        {facts.length ? <dl className="kpis">{facts.map(([name, value, kind]) => <div key={name}><dt>{name}</dt><dd>{value}</dd><dd className="from"><SourceBadge t={t} kind={kind} label={t.badgeSource.eurostat} /></dd></div>)}</dl> : <p>{m.turkiyeNone(x.year)}</p>}
        <p className="muted source">{x.provisional && `${t.provisional(x.year!)} `}{t.dash} {source}</p>
      </>
    );
  };

  const monthly = (d: Mirror) => {
    if (!d.monthly) return <p className="muted">{t.monthly.failed}</p>;
    const { years, latest, partial } = d.monthly, last = years.at(-1);
    if (!latest || !last) return null;
    // Aylık değerler çok küçükse milyon yerine tam euro yazılır, yoksa hepsi "<0,001" görünür.
    const small = Math.max(...years.flatMap((y) => y.values.map((v) => v ?? 0))) < 100_000, unit = small ? 1 : 1e6;
    const gap = years.some((y) => y.values.some((v, i) => v === null && (y.year < latest.year || i < latest.month)));
    return (
      <LineChart
        t={t} title={m.monthlyTitle} rowName={t.monthly.year} points={MONTHS.map((i) => f.monthName(i, "short"))} start={latest.month - 1}
        note={[small ? m.monthlyNoteSmall : m.monthlyNote, partial ? t.monthly.partial(last.year, f.monthName(latest.month, "long"), last.provisional) : "", gap ? t.monthly.gap : ""].filter(Boolean).join(" ")}
        lines={years.map((y, i) => ({ code: String(y.year), name: y === last && partial ? t.monthly.partialName(y.year) : String(y.year), style: `year-${i + 3 - years.length}`, values: y.values.map((v) => (v === null ? null : v / unit)) }))}
        text={(v) => (v === null ? "-" : small ? f.num(v) : f.million(v * 1e6))} tick={f.num} badge={<SourceBadge t={t} kind="provider" label={t.badgeSource.eurostat} />}
      />
    );
  };

  const partners = (d: Mirror) => {
    const x = d.partners;
    if (x.status !== "ok") return <><h3>{m.partnersTitle}</h3><p>{m.partnersFailed[x.status]}</p>{again}</>;
    const line = `${m.partnersSource} ${f.date(x.fetched)}.`;
    return (
      <DataTable<MirrorPartner>
        t={t} lang={lang} title={m.partnersTitle} rows={x.rows} footer={`${line} ${m.label} ${m.missing} ${m.unsd}`} badge={<SourceBadge t={t} kind="provider" label={t.badgeSource.comtrade} />}
        notes={[...(x.rows.some((r) => r.state === "reported") ? [] : [m.partnersNone]), m.partnersNote, `${m.missing} ${t.dash}`]}
        columns={[
          { name: t.country, sort: (r) => countryName(r.code, lang), text: (r) => countryName(r.code, lang) },
          { name: m.usd, sort: (r) => r.value, text: (r) => (r.value === null ? "-" : f.num(r.value)) },
          { name: m.year, sort: (r) => r.year, text: (r) => (r.year === null ? "-" : String(r.year)) },
          { name: t.tonnes, sort: (r) => r.tonnes, text: (r) => (r.tonnes === null ? "-" : f.num(r.tonnes, r.tonnes < 1 ? 3 : 0)) },
          { name: "$/kg", sort: (r) => r.price, text: (r) => f.price(r.price) },
          { name: m.yearly, sort: (r) => r.change, text: (r) => f.change(r.change), red: (r) => (r.change ?? 0) < 0 },
          { name: m.record, sort: (r) => m.state[r.state], text: (r) => (r.state === "reported" ? (r.valuation === "FOB" ? "FOB" : m.unknownBasis) : m.state[r.state]) },
        ]}
        source={<><a href={SOURCE_URL.comtrade} target="_blank" rel="noopener noreferrer">{line}</a> {m.unsd}</>}
      />
    );
  };

  return (
    <section className="card mirror" id="rusya">
      <div className="section-head"><h2>{m.title}</h2>{open && <button onClick={() => { setOpen(false); if (window.location.hash === "#rusya") window.history.replaceState(null, "", window.location.pathname + window.location.search); }}>{m.close}</button>}</div>
      <p className="mirror-label" role="note">{m.label}</p>
      <p className="muted">{m.why}</p>
      {!open ? <button className="btn" onClick={() => setOpen(true)}>{m.open}</button>
        : data === null ? <p className="muted" role="status">{t.loading}</p>
        : data === "failed" ? <div role="alert"><p>{m.failed}</p>{again}</div>
        : <>{turkiye(data)}{monthly(data)}{partners(data)}</>}
      <h3>{m.riskTitle}</h3>
      <ul className="rules">{m.risks.map((r) => <li key={r}>{r}</li>)}</ul>
    </section>
  );
}
