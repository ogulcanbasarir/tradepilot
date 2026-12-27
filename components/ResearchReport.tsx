"use client";
// Yalnızca baskıda görünen A4 rapor. Ekrandaki sayfadan ayrı durur; "PDF Rapor İndir" düğmesi tarayıcının yazdırma penceresini açar.
import { useEffect } from "react";
import { createPortal } from "react-dom";
import type { Source } from "@/lib/ai/events";
import type { Report } from "@/lib/ai/report";
import { TEXT, type Lang } from "@/lib/i18n";
import SourceBadge from "./SourceBadge";

export default function ResearchReport({ report, lang, onClose }: { report: Report; lang: Lang; onClose: () => void }) {
  const t = TEXT[lang], a = t.agent, r = a.report;

  useEffect(() => {
    // Sayfa adı, tarayıcının önerdiği PDF dosya adı olur.
    const title = document.title;
    let open = true;
    document.title = report.file;
    window.addEventListener("afterprint", onClose);
    void document.fonts.ready.then(() => open && window.print());
    return () => { open = false; document.title = title; window.removeEventListener("afterprint", onClose); };
  }, [report]); // eslint-disable-line react-hooks/exhaustive-deps

  const link = (s: Source) => <><SourceBadge t={t} kind={s.kind} /> {s.url ? <a href={s.url}>{s.label}</a> : s.label}</>;
  return createPortal(
    <article className="report" lang={lang}>
      <header>
        <p className="report-logo">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="square" aria-hidden="true"><path d="M3 20.5h18M5 14.5 17.5 4M9.5 3.5H18V12" /></svg>
          TradePilot
        </p>
        <h1>{r.title}</h1>
        <p className="report-product">{report.product} <span>HS {report.hs}</span></p>
      </header>
      <dl className="report-facts">
        <div><dt>{r.date}</dt><dd>{report.date}</dd></div>
        <div><dt>{a.company}</dt><dd>{report.company}</dd></div>
        <div><dt>{r.site}</dt><dd>{report.site ? <a href={report.site}>{report.site.replace(/^https?:\/\/(www\.)?|\/$/g, "")}</a> : r.noSite}</dd></div>
        <div><dt>{r.modeName}</dt><dd>{report.mode}</dd></div>
      </dl>

      <section>
        <h2>{a.marketsTitle}</h2>
        <p className="report-note">{r.marketsNote}</p>
        {report.markets.map((m) => (
          <table key={m.currency}>
            <caption>{m.title}</caption>
            <thead><tr><th>{r.country}</th>{r.columns.map((c) => <th key={c}>{c}</th>)}<th>{t.buyers.source}</th></tr></thead>
            <tbody>{m.rows.map((row) => <tr key={row.country}><th scope="row">{row.country}</th>{row.cells.map((c, i) => <td key={i}>{c}</td>)}<td>{link(row.source)}</td></tr>)}</tbody>
          </table>
        ))}
        {!report.markets.length && <p>{r.none}</p>}
        {report.season && <p className="report-season">{report.season}</p>}
      </section>

      <section>
        <h2>{a.buyersTitle}</h2>
        <p className="report-note">{a.buyersNote}</p>
        {report.firms.map((b) => (
          <div key={b.name} className="report-firm">
            <h3>{b.name} <span className={`badge ${b.label === "verified" ? "good" : b.label === "likely" ? "watch" : "neutral"}`}>{b.labelName}</span> {b.typeName && <span className="badge neutral">{b.typeName}</span>} <small>{b.country}</small></h3>
            {b.quote ? <blockquote lang="">“{b.quote}”</blockquote> : <p>{b.fallback}</p>}
            {b.evidence && <p>{b.evidence}</p>}
            {b.caution && <p>{b.caution}</p>}
            <dl>
              <div><dt>{t.buyers.source}</dt><dd>{link(b.source)}</dd></div>
              <div><dt>{r.contact}</dt><dd>{b.contact}{b.form && <> · <a href={b.form}>{a.form}</a></>}</dd></div>
              <div><dt>{r.person}</dt><dd>{b.person}</dd></div>
            </dl>
          </div>
        ))}
        {!report.firms.length && <p>{a.noPilot}</p>}
      </section>

      {report.drafts.length > 0 && (
        <section>
          <h2>{a.draftsTitle}</h2>
          <p className="report-note">{a.notSent} {a.draftRules}</p>
          {report.drafts.map((d) => (
            <div key={d.name} className="report-mail">
              <h3>{d.name} <small>{d.by}</small></h3>
              <p><b>{a.subject}:</b> {d.subject}</p>
              <p className="report-body">{d.body}</p>
            </div>
          ))}
        </section>
      )}

      <footer>
        <h2>{r.notesTitle}</h2>
        <ul>{report.notes.map((n) => <li key={n}>{n}</li>)}</ul>
      </footer>
    </article>,
    document.body,
  );
}
