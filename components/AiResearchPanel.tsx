"use client";
// Araştırma ajanının ekranı: solda altı adım ve durum satırları, sağda bulgular. Olaylar /api/ai/research adresinden canlı gelir.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { countryName } from "@/lib/countries";
import { STEPS, type NowCode, readSse, type AgentEvent, type BuyerFinding, type DemoReason, type Draft, type HsOption, type LogCode, type MarketPick, type Profile, type Season, type Source, type Step } from "@/lib/ai/events";
import { CENSUS_NOTICE, formatters, TEXT, type Lang } from "@/lib/i18n";
import type { Product } from "@/lib/products";
import { PROVIDER_NAME, type ProviderId } from "@/lib/ai/provider";
import { mailtoOf } from "@/lib/ai/mail";
import { buildReport, type Report } from "@/lib/ai/report";
import ResearchReport from "./ResearchReport";
import SourceBadge from "./SourceBadge";

export type Job = { id: number; url: string; text: string };
type Status = "wait" | "active" | "done" | "empty";
type Log = { step: Step; code: LogCode; name?: string; n?: number };
type State = {
  phase: "idle" | "reading" | "confirm" | "running" | "done";
  mode: "ai" | "demo" | null; reason: DemoReason | null; status: number | null; provider: ProviderId | null; search: ProviderId | null;
  now: { step: Step; code: NowCode; name: string; country?: string } | null;
  steps: Record<Step, Status>; logs: Log[];
  profile: Profile | null; options: HsOption[]; needText: string | null;
  hs: string | null; picks: MarketPick[] | null; season: Season | null; buyers: BuyerFinding[] | null; drafts: Draft[];
  error: string | null;
};
const WAITING = Object.fromEntries(STEPS.map((s) => [s, "wait"])) as Record<Step, Status>;
const EMPTY: State = { phase: "idle", mode: null, reason: null, status: null, provider: null, search: null, now: null, steps: WAITING, logs: [], profile: null, options: [], needText: null, hs: null, picks: null, season: null, buyers: null, drafts: [], error: null };

function apply(s: State, e: AgentEvent): State {
  switch (e.type) {
    case "mode": return e.mode === "ai" ? { ...s, mode: "ai", provider: e.provider, search: e.search ?? null, reason: null, status: null } : { ...s, mode: "demo", provider: null, search: null, reason: e.reason, status: e.status ?? null };
    case "step": return { ...s, steps: { ...s.steps, [e.step]: e.status } };
    case "now": return { ...s, now: e };
    case "log": return { ...s, logs: [...s.logs, e] };
    case "profile": return { ...s, profile: e.profile };
    case "hs": return { ...s, options: e.options };
    case "needText": return { ...s, needText: e.reason };
    case "markets": return { ...s, picks: e.picks, season: e.season };
    case "buyers": return { ...s, buyers: e.buyers };
    case "drafts": return { ...s, drafts: e.drafts };
    case "error": return { ...s, error: e.code };
    case "end": return { ...s, now: null, phase: s.phase === "reading" ? "confirm" : "done" };
  }
}

type Props = { lang: Lang; job: Job | null; onBusy: (busy: boolean) => void; onOpen: (hs: string, country: string, name?: Product) => void };

export default function AiResearchPanel({ lang, job, onBusy, onOpen }: Props) {
  const t = TEXT[lang], a = t.agent, f = formatters(lang);
  const [s, setS] = useState<State>(EMPTY);
  const [chosen, setChosen] = useState("");
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Product[] | "searching" | "failed" | null>(null);
  const [edits, setEdits] = useState<Record<string, { subject: string; body: string }>>({}); // kullanıcının taslakta yaptığı değişiklikler rapora da girer
  const [report, setReport] = useState<Report | null>(null);
  const [seconds, setSeconds] = useState(0);
  const running = useRef<AbortController | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const langNow = useRef(lang);
  langNow.current = lang;

  const run = async (body: object, first: State) => {
    running.current?.abort();
    const stop = new AbortController();
    running.current = stop;
    setS(first);
    setEdits({});
    onBusy(true);
    let ended = false;
    const fail = (code: string) => setS((now) => ({ ...now, now: null, error: code, phase: now.phase === "reading" && !now.options.length ? "idle" : "done", steps: Object.fromEntries(STEPS.map((k) => [k, now.steps[k] === "active" ? "empty" : now.steps[k]])) as State["steps"] }));
    try {
      const res = await fetch("/api/ai/research", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, lang: langNow.current }), signal: stop.signal });
      if (!res.ok || !res.body) return fail(res.status === 429 ? "tooMany" : res.status === 400 ? "badRequest" : "app");
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let rest = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const read = readSse(rest + value);
        rest = read.rest;
        if (stop.signal.aborted) return;
        ended ||= read.events.some((e) => e.type === "end" || e.type === "error");
        const options = read.events.find((e) => e.type === "hs");
        if (options) setChosen(options.options[0]?.hs ?? "");
        setS((now) => read.events.reduce(apply, now));
      }
      if (!ended) fail("app");
    } catch {
      if (!stop.signal.aborted) fail("app");
    } finally {
      if (running.current === stop) onBusy(false);
    }
  };

  useEffect(() => {
    if (!job) return;
    setHits(null);
    setChosen("");
    setQuery("");
    // Telefonda adımlar giriş alanının altında kalır; araştırma başlayınca görünür yere getirilir.
    if (root.current && root.current.getBoundingClientRect().top > window.innerHeight * 0.6) root.current.scrollIntoView({ block: "start" });
    void run({ url: job.url, text: job.text }, { ...EMPTY, phase: "reading" });
  }, [job?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Yalnızca gerçek çalışma süresi sayılır; kodun onaylanması beklenirken sayaç durur.
  const working = s.phase === "reading" || s.phase === "running", firstPart = useRef(0);
  useEffect(() => {
    if (!working) return;
    const base = s.phase === "running" ? firstPart.current : 0, from = Date.now();
    const count = () => { const n = base + Math.floor((Date.now() - from) / 1000); if (s.phase === "reading") firstPart.current = n; setSeconds(n); };
    count();
    const timer = setInterval(count, 250);
    return () => { count(); clearInterval(timer); };
  }, [s.phase]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => running.current?.abort(), []);

  // Kod değiştirilip yeniden başlatılırsa ilk adımın bulguları kalır, sonrakiler sıfırlanır.
  const go = () => chosen && run({ hs: chosen, company: s.profile?.company ?? "", site: s.profile?.site ?? "", producer: !!s.profile?.producer }, { ...s, phase: "running", steps: { ...WAITING, 1: "done" }, logs: s.logs.filter((l) => l.step === 1), now: null, needText: null, error: null, hs: chosen, picks: null, season: null, buyers: null, drafts: [] });
  const look = async () => {
    const q = query.trim();
    if (q.length < 2) return;
    setHits("searching");
    try {
      const res = await fetch(`/api/products?q=${encodeURIComponent(q)}&sector=`);
      const list = res.ok ? (await res.json() as Product[]).slice(0, 6) : null;
      setHits(list ?? "failed");
      if (list?.length) setChosen(list[0].hs);
    } catch { setHits("failed"); }
  };

  const busy = working;
  const passed = STEPS.filter((k) => s.steps[k] === "done" || s.steps[k] === "empty").length, active = STEPS.find((k) => s.steps[k] === "active");
  const draftOf = (d: Draft): Draft => ({ ...d, ...edits[d.buyer] });
  const print = () => setReport(buildReport({
    lang, today: new Date(), company: s.profile?.company ?? null, site: s.profile?.site ?? null, hs: s.hs!, product: nameHere(s.hs!)?.[lang] ?? t.code(s.hs!), provider: s.provider,
    picks: s.picks ?? [], season: s.season, buyers: s.buyers ?? [], drafts: s.drafts.map(draftOf),
  }));
  const nameHere = (hs: string): Record<Lang, string> | undefined => s.options.find((o) => o.hs === hs)?.name ?? (Array.isArray(hits) ? hits.find((p) => p.hs === hs) : undefined);
  const from = (source: Source) => (
    <span className="from">
      <SourceBadge t={t} kind={source.kind} />
      {source.url && <a href={source.url} target="_blank" rel="noopener noreferrer">{source.label}<span className="sr-only"> ({a.newTab})</span></a>}
      {!source.url && source.kind === "provider" && source.label}
    </span>
  );
  const mark = (st: Status): ReactNode => st === "done" ? <svg className="tick" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path pathLength="1" d="m3 8.5 3.3 3.2L13 4.8" /></svg> : st === "empty" ? <i>–</i> : null;
  const option = (hs: string, title: string, why?: string) => (
    <label key={hs} className="choice">
      <input type="radio" name="hs" value={hs} checked={chosen === hs} disabled={busy} onChange={() => setChosen(hs)} />
      <span><b>{title}</b> <small>HS {hs.slice(0, 4)}.{hs.slice(4)}</small>{why && <q>{why}</q>}</span>
    </label>
  );
  const money = (p: MarketPick) => f.money(p.value, p.currency);
  const codes = (
    <>
      <p className="muted">{a.hsNote}</p>
      <fieldset>
        <legend className="sr-only">{a.hsTitle}</legend>
        {s.options.map((o) => option(o.hs, o.name[lang], o.why))}
        {Array.isArray(hits) && hits.filter((p) => !s.options.some((o) => o.hs === p.hs)).map((p) => option(p.hs, p[lang]))}
      </fieldset>
      <form className="other" onSubmit={(e) => { e.preventDefault(); void look(); }}>
        <div><label htmlFor="other-hs">{a.otherHs}</label><input id="other-hs" autoComplete="off" value={query} disabled={busy} onChange={(e) => setQuery(e.target.value)} /></div>
        <button className="btn" disabled={busy}>{a.search}</button>
      </form>
      {hits === "searching" && <p className="muted" role="status">{t.searching}</p>}
      {hits === "failed" && <p role="alert">{t.searchFailed}</p>}
      {Array.isArray(hits) && !hits.length && <p role="status">{t.noMatch}</p>}
      <button className="btn primary go" disabled={!chosen || busy} onClick={go}>{s.hs ? a.again : a.go}</button>
    </>
  );

  return (
    <div className="agent" ref={root}>
      {s.phase !== "idle" && (
        <div className="run">
          <div className="run-top">
            <b>{active ? a.steps[active].name : s.phase === "confirm" ? a.waitForYou : a.finished}</b>
            <span>{passed}/{STEPS.length}</span><span role="timer" aria-live="off">{a.seconds(seconds)}</span>
            {s.phase === "done" && s.picks && !s.error && <button className="btn primary" title={a.pdfAbout} onClick={print}>{a.pdf}</button>}
          </div>
          <div className="run-bar" role="progressbar" aria-label={a.progress} aria-valuemin={0} aria-valuemax={STEPS.length} aria-valuenow={passed}><i style={{ transform: `scaleX(${passed / STEPS.length})` }} /></div>
        </div>
      )}
      {report && <ResearchReport report={report} lang={lang} onClose={() => setReport(null)} />}
      <ol className="steps" aria-label={a.stepsLabel}>
        {STEPS.map((k) => (
          <li key={k} className={s.steps[k]} aria-current={s.steps[k] === "active" ? "step" : undefined}>
            <span className="mark">{mark(s.steps[k]) ?? k}</span>
            <div>
              <b>{a.steps[k].name}</b><span className="sr-only"> ({a.status[s.steps[k]]})</span>
              {s.phase === "idle" && <p>{a.steps[k].about}</p>}
              {s.logs.filter((l) => l.step === k).slice(-5).map((l, i) => <p key={i}>{a.log[l.code](l.name ?? "", l.n ?? 0)}</p>)}
              {s.steps[k] === "active" && s.now?.step === k && <p className="now">{a.now[s.now.code](s.now.name, s.now.country ? countryName(s.now.country, lang) : "")}</p>}
              {k === 1 && s.phase === "confirm" && s.options.length > 0 && <p><strong>{a.waitForYou}</strong></p>}
            </div>
          </li>
        ))}
      </ol>

      <div className="found" aria-busy={busy}>
        <p className="sr-only" role="status">{busy ? a.steps[STEPS.find((k) => s.steps[k] === "active") ?? 1].name : s.phase === "done" ? a.finished : ""}</p>
        {s.phase === "idle" && !s.error && <section className="card"><h2>{a.introTitle}</h2><p>{a.intro}</p><ul className="rules">{a.introRules.map((r) => <li key={r}>{r}</li>)}</ul></section>}
        {s.provider && <section className="card" role="note"><h2>{a.aiTitle([s.provider, ...(s.search ? [s.search] : [])].map((p) => PROVIDER_NAME[p]).join(" + "))}</h2><p>{s.search ? a.aiSearch(PROVIDER_NAME[s.provider], PROVIDER_NAME[s.search]) : a.ai[s.provider]}</p></section>}
        {s.mode === "demo" && <section className="card preview" role="note"><h2>{a.demoTitle[s.reason ?? "noKey"]}</h2><p>{s.buyers?.some((b) => b.from === "search") ? a.demoAfterSearch : a.demo}{s.status !== null && ` (HTTP ${s.status})`}</p></section>}
        {s.error && <section className="card message" role="alert"><p>{a.errors[s.error] ?? a.errors.app}</p>{s.hs && <button className="btn" onClick={go}>{t.retry}</button>}</section>}

        {s.profile && (
          <section className="card">
            <div className="section-head"><h2>{a.profileTitle}</h2></div>
            <dl className="facts">
              <dt>{a.company}</dt><dd>{s.profile.company ?? a.unverified}</dd>
              <dt>{a.does}</dt><dd>{s.profile.summary}</dd>
              {s.profile.producer && <><dt>{a.producer}</dt><dd>“{s.profile.producer}”</dd></>}
              <dt>{t.buyers.source}</dt><dd>{s.profile.source.label === "userText" ? a.yourText : from(s.profile.source)}</dd>
            </dl>
          </section>
        )}
        {s.needText && <p className="card" role="alert">{a.needText[s.needText]}</p>}
        {(s.profile || s.needText) && (s.hs ? (
          // Kod onaylanınca liste kapanır, bulgular öne çıkar. İstenirse açılıp başka kodla yeniden başlatılır.
          <details className="card code">
            <summary><b>{nameHere(s.hs)?.[lang] ?? t.code(s.hs)}</b> <small>HS {s.hs.slice(0, 4)}.{s.hs.slice(4)}</small> <span>{a.change}</span></summary>
            {codes}
          </details>
        ) : (
          <section className="card">
            <div className="section-head"><h2>{a.hsTitle} <SourceBadge t={t} kind="inference" /></h2></div>
            {codes}
          </section>
        ))}

        {s.picks && (
          <section className="card">
            <div className="section-head"><h2>{a.marketsTitle}</h2></div>
            <p className="muted">{a.marketsNote}</p>
            {!s.picks.length && <p>{t.noDataAnywhere}</p>}
            <ul className="picks">
              {s.picks.map((p) => (
                <li key={p.code}>
                  <div className="pick-head"><button className="link" onClick={() => onOpen(s.hs!, p.code, nameHere(s.hs!) && { hs: s.hs!, ...nameHere(s.hs!)! })}>{countryName(p.code, lang)}</button>{from(p.source)}</div>
                  <p>{a.imported(p.year, money(p))} {p.annual !== null ? a.perYear(f.change(p.annual)) : p.change !== null ? a.lastYear(f.change(p.change)) : a.noChange}</p>
                  <p>{p.shareTR === null ? a.noTurkiye : a.turkiye(f.share(p.shareTR), p.rankTR!)} {p.price === null ? a.noPrice : a.prices(f.perKg(p.price, p.currency), p.priceTR === null ? null : f.perKg(p.priceTR, p.currency))}</p>
                  {p.reasons.length > 0 && <p className="why">{!p.reasons.includes("ownCurrency") && <SourceBadge t={t} kind="inference" />} {p.reasons.map((r) => a.reason[r]).join(" ")}</p>}
                </li>
              ))}
            </ul>
            {s.season && <p className="season">{a.season(s.season.months.map((m) => f.monthName(m, "long")).join(", "), `${s.season.years[0]}–${s.season.years.at(-1)}`)} {from(s.season.source)}</p>}
            {s.picks.some((p) => p.data === "census") && <p className="muted source">{CENSUS_NOTICE}</p>}
          </section>
        )}

        {s.buyers && (
          <section className="card">
            <div className="section-head"><h2>{a.buyersTitle}</h2></div>
            {s.buyers.length ? <p className="muted">{a.buyersNote}</p> : <p>{s.mode === "demo" || s.logs.some((l) => l.code === "searchOff" || l.code === "searchFailed") ? a.noPilot : a.noBuyers}</p>}
            {s.buyers.length > 0 && <details><summary>{a.labelsTitle}</summary><ul className="rules">{(["verified", "likely", "candidate"] as const).map((l) => <li key={l}><b>{a.label[l].name}:</b> {a.label[l].about}</li>)}</ul></details>}
            <ul className="firms">
              {s.buyers.map((b) => (
                <li key={b.id}>
                  <div className="firm-head">
                    <h3>{b.name}</h3>
                    <span className={`badge ${b.label === "verified" ? "good" : b.label === "likely" ? "watch" : "neutral"}`} title={a.label[b.label].about}>{a.label[b.label].name}</span>
                    {b.businessType && <span className="badge neutral" title={t.buyers.typeNote}>{t.buyers.type[b.businessType]}</span>}
                    <small>{countryName(b.country, lang)}{!b.countryKnown && ` (${a.countryGuess})`}{` · ${b.from === "pilot" ? a.pilot(b.lastVerifiedDate ? f.date(b.lastVerifiedDate) : null) : a.live}`}</small>
                  </div>
                  {b.quote ? <blockquote lang="">{b.quote}</blockquote> : <p>{s.steps[4] === "wait" || (s.steps[4] === "active" && !b.opened) ? a.checking : b.opened ? a.noQuote : a.notOpened}</p>}
                  {b.note && s.steps[4] !== "wait" && <p>{a.pilotNote} {b.note[lang]}</p>}
                  {b.from === "search" && b.evidenceDescription && b.evidenceDescription[lang] !== b.quote && <p>{t.buyers.typeSource} “{b.evidenceDescription[lang]}”</p>}
                  {b.hook && b.hook.quote !== b.quote && <p>{a.hook[b.hook.kind]}: “{b.hook.quote}”</p>}
                  {b.roleWord && <p>{a.role(b.roleWord)}</p>}
                  {b.producesInTurkiye && <p className="caution">{a.rival}</p>}
                  <p>{from(b.source)}</p>
                  {(s.steps[5] === "done" || s.steps[5] === "empty") && (
                    <dl className="facts">
                      <dt>{a.email}</dt><dd>{b.contact?.emails.length ? b.contact.emails.join(", ") : a.unverified}</dd>
                      <dt>{a.phone}</dt><dd>{b.contact?.phones.length ? b.contact.phones.join(", ") : a.unverified}</dd>
                      <dt>{a.form}</dt><dd>{b.contact?.form ? <a href={b.contact.form} target="_blank" rel="noopener noreferrer">{a.openForm}</a> : a.unverified}</dd>
                      {b.contact && (b.contact.emails.length > 0 || b.contact.phones.length > 0) && <><dt>{t.buyers.source}</dt><dd>{from({ kind: "website", label: new URL(b.contact.page).hostname.replace(/^www\./, ""), url: b.contact.page })}</dd></>}
                    </dl>
                  )}
                </li>
              ))}
            </ul>
            {(s.steps[5] === "done" || s.steps[5] === "empty") && s.buyers.length > 0 && <p className="muted source">{a.decisionMaker}</p>}
          </section>
        )}

        {s.drafts.length > 0 && (
          <section className="card">
            <div className="section-head"><h2>{a.draftsTitle}</h2></div>
            <p className="not-sent">{a.notSent}</p>
            <p className="muted">{a.draftRules}</p>
            {s.drafts.map((d) => <DraftCard key={d.buyer} draft={draftOf(d)} lang={lang} from={from} onEdit={(e) => setEdits((all) => ({ ...all, [d.buyer]: e }))} />)}
          </section>
        )}
      </div>
    </div>
  );
}

type CardProps = { draft: Draft; lang: Lang; from: (s: Source) => ReactNode; onEdit: (e: { subject: string; body: string }) => void };
function DraftCard({ draft, lang, from, onEdit }: CardProps) {
  const t = TEXT[lang], a = t.agent, { subject, body } = draft;
  const [copied, setCopied] = useState<{ what: "subject" | "body"; ok: boolean } | null>(null);
  const copy = async (what: "subject" | "body") => {
    try { await navigator.clipboard.writeText(draft[what]); setCopied({ what, ok: true }); } catch { setCopied({ what, ok: false }); }
    setTimeout(() => setCopied(null), 1600);
  };
  const button = (what: "subject" | "body", name: string) => <button className="btn" onClick={() => copy(what)} aria-live="polite">{copied?.what !== what ? name : copied.ok ? t.copied : t.copyFailed}</button>;
  return (
    <article className="draft">
      <div className="section-head">
        <h3>{draft.name} <small>{new Intl.DisplayNames([lang], { type: "language" }).of(draft.lang)} · {draft.by === "template" ? a.byTemplate : a.byAi(PROVIDER_NAME[draft.by])}</small></h3>
      </div>
      <label htmlFor={`s-${draft.buyer}`}>{a.subject}</label>
      <input id={`s-${draft.buyer}`} lang={draft.lang} value={subject} onChange={(e) => onEdit({ subject: e.target.value, body })} />
      <label htmlFor={`b-${draft.buyer}`}>{a.body}</label>
      <textarea id={`b-${draft.buyer}`} lang={draft.lang} rows={15} value={body} onChange={(e) => onEdit({ subject, body: e.target.value })} />
      <p className="acts">{button("subject", a.copySubject)}{button("body", a.copyBody)}<a className="btn" href={mailtoOf(subject, body)} title={a.openMailAbout}>{a.openMail}</a></p>
      <p className="uses">{a.uses} {draft.sources.map((x, i) => <span key={i}>{from(x)}</span>)}</p>
    </article>
  );
}
