"use client";
// Seçilen ürün ve ülkenin sonuçları. Satış ve alım modları farklı tablo, grafik ve değerlendirme gösterir.
import { buyersFor, type Buyer } from "@/lib/buyers";
import { hostOf, linkKind, type SourceKind } from "@/lib/badges";
import { evaluate, isRegular, percentDiff, RULES, shareBefore } from "@/lib/analysis";
import { cheapestSupplier, isCountry, rankOf, shareOf, topSupplier } from "@/lib/calc";
import { COMTRADE, countryName } from "@/lib/countries";
import { CENSUS_NOTICE, comtradeUrl, EXPORTS_URL, formatters, SOURCE_URL, TEXT, type Lang } from "@/lib/i18n";
import { findingText, summaryOf } from "@/lib/summary";
import type { ExportRow, Market, MarketRow, ScreenSource, SourceRow, Supplier, Warning } from "@/lib/types";
import DataTable, { type Column } from "./DataTable";
import LineChart, { type Line } from "./LineChart";
import MonthlyCard from "./MonthlyCard";
import SourceBadge from "./SourceBadge";

export default function Results({ market, lang, onCountry }: { market: Market; lang: Lang; onCountry: (c: string) => void }) {
  const t = TEXT[lang];
  const f = formatters(lang);
  const { year, suppliers, currency, series, markets, sources, exports } = market;
  const buy = market.mode === "buy";
  const us = market.source === "census";
  const un = market.source === "comtrade";
  const name = (code: string) => countryName(code, lang);
  const here = name(market.country);
  const sourceLine = t.source(market.source, market.latestMonth ? f.month(market.latestMonth) : market.updated && f.date(market.updated), f.date(market.fetched), year);
  const eurostatLine = t.source("eurostat", market.source === "eurostat" && market.updated ? f.date(market.updated) : null, f.date(market.fetched), markets?.year ?? sources?.year ?? null);

  // Kaynaktan olduğu gibi gelen rakam "veri sağlayıcı", bizim hesapladığımız pay, değişim ve fiyat "çıkarım" rozeti alır.
  const badge = (kind: SourceKind, id: ScreenSource = market.source) => <SourceBadge t={t} kind={kind} label={t.badgeSource[id]} />;

  const country = <R extends { code: string }>(): Column<R> => ({ name: t.country, sort: (r) => name(r.code), text: (r) => name(r.code) });

  const marketTable = markets && markets.year !== null && markets.rows.length > 0 && (
    <>
      <DataTable<MarketRow>
        t={t} lang={lang} title={t.markets(markets.year)} rows={markets.rows} selected={market.country} onPick={onCountry} footer={eurostatLine}
        badge={<>{badge("provider", "eurostat")}{markets.rows.some((r) => r.currency === "£") && <> {badge("provider", "hmrc")}</>}</>}
        notes={[t.marketsNote, ...(markets.rows.some((r) => r.currency === "£") ? [t.ukNote] : []), ...(us ? [t.usNote] : un ? [t.unNote(here)] : [])]}
        columns={[
          country(),
          // Sterlin satırı euro sıralamasına girmez, sona kalır.
          { name: t.value("€"), sort: (r) => (r.currency === "€" ? r.value : null), text: (r) => `${f.million(r.value)}${r.currency === "£" ? " £" : ""}` },
          { name: t.yearChange(markets.year), sort: (r) => r.change, text: (r) => f.change(r.change), red: (r) => (r.change ?? 0) < 0 },
          { name: t.annual, sort: (r) => r.annual, text: (r) => f.change(r.annual), red: (r) => (r.annual ?? 0) < 0 },
          { name: t.shareEU, sort: (r) => r.share, text: (r) => f.share(r.share) },
          { name: t.shareTRshort, sort: (r) => r.shareTR, text: (r) => f.share(r.shareTR) },
          { name: t.priceTRshort, sort: (r) => (r.currency === "€" ? r.priceTR : null), text: (r) => (r.priceTR === null ? "-" : `${f.price(r.priceTR)} ${r.currency}`) },
        ]}
      />
    </>
  );
  const sourceTable = sources && sources.year !== null && sources.rows.length > 0 && (
    <DataTable<SourceRow>
      t={t} lang={lang} title={t.sources(sources.year)} rows={sources.rows} footer={eurostatLine} badge={badge("provider", "eurostat")} notes={[t.sourcesNote(here), ...(us ? [t.usSourcesNote] : un ? [t.unSourcesNote(here)] : [])]}
      columns={[
        country(),
        { name: t.value("€"), sort: (r) => r.value, text: (r) => f.million(r.value) },
        { name: t.priceEU, sort: (r) => r.price, text: (r) => f.price(r.price) },
        { name: t.shareEUsupply, sort: (r) => r.share, text: (r) => f.share(r.share) },
        { name: t.yearChange(sources.year), sort: (r) => r.change, text: (r) => f.change(r.change), red: (r) => (r.change ?? 0) < 0 },
        { name: t.shareHere(here), sort: (r) => r.shareHere, text: (r) => f.share(r.shareHere) },
      ]}
    />
  );
  // Türkiye'nin FOB ihracatı kendi tablosunda durur; ithalat (CIF) sütunlarına ve toplamlarına karışmaz.
  const exportsLine = exports && t.exportsSource(exports.updated && f.date(exports.updated), f.date(exports.fetched));
  const exportTable = exports && (exports.year !== null && exports.rows.length > 0 ? (
    <DataTable<ExportRow>
        t={t} lang={lang} title={t.exports(exports.year)} rows={exports.rows} selected={market.country} footer={exportsLine!} badge={badge("provider", "eurostat")}
        notes={[un ? t.unExportsNote(here) : t.exportsNote, t.exportsSystem, `${t.exportsShareNote} ${t.dash}`, ...(exports.provisional ? [t.provisional(exports.year)] : []), ...(exports.completeness?.status === "partial" ? [t.exportsPartial((exports.completeness.codes ?? []).map(name).join(", "))] : [])]}
        columns={[
          country(),
          { name: t.fobValue, sort: (r) => r.value, text: (r) => (r.value === null ? "-" : f.million(r.value)) },
          { name: t.tonnes, sort: (r) => r.tonnes, text: (r) => (r.tonnes === null ? "-" : f.num(r.tonnes, r.tonnes < 1 ? 3 : 0)) },
          { name: "FOB €/kg", sort: (r) => r.price, text: (r) => f.price(r.price) },
          { name: t.exportShare, sort: (r) => r.share, text: (r) => f.share(r.share) },
          { name: t.yearChange(exports.year), sort: (r) => r.change, text: (r) => f.change(r.change), red: (r) => (r.change ?? 0) < 0 },
          { name: t.annual, sort: (r) => r.annual, text: (r) => f.change(r.annual), red: (r) => (r.annual ?? 0) < 0 },
        ]}
        source={<a href={EXPORTS_URL} target="_blank" rel="noopener noreferrer">{exportsLine}</a>}
      />
  ) : (
    <section className="card">
      <div className="section-head"><h2>{t.exportsTitle}</h2></div>
      <p className="muted">{t.exportsNone}</p>
    </section>
  ));
  // Elle hazırlanmış örnek firma listesi. Listede olmayan üründe kart hiç çıkmaz.
  const buyers = buyersFor(market.hs, market.country);
  const buyerList = (list: Buyer[]) => (
    <ul className="buyers">
      {list.map((b) => (
        <li key={b.name}>
          <div><b>{b.name}</b><small>{[b.city, name(b.country), t.buyers.region[b.region]].filter(Boolean).join(", ")}</small></div>
          <span className="badge neutral" title={t.buyers.typeNote}>{t.buyers.type[b.businessType]}</span>
          <div>
            <p>{b.productRelevance?.[lang]} {b.evidenceDescription?.[lang]}</p>
            <p className="from"><SourceBadge t={t} kind={linkKind(b.source)} /> <a href={b.source} target="_blank" rel="noopener noreferrer">{hostOf(b.source)}<span className="sr-only"> ({t.buyers.source}, {b.name})</span></a> <small>{t.buyers.checked(b.lastVerifiedDate && f.date(b.lastVerifiedDate))}</small></p>
          </div>
        </li>
      ))}
    </ul>
  );
  const buyersCard = !buy && buyers.here.length + buyers.others.length > 0 && (
    <section className="card">
      <div className="section-head"><h2>{t.buyers.title}</h2></div>
      <p className="muted">{t.buyers.note}</p>
      <h3>{here}</h3>
      {buyers.here.length ? buyerList(buyers.here) : <p>{t.buyers.none}</p>}
      {buyers.others.length > 0 && <><h3>{t.buyers.others}</h3>{buyerList(buyers.others)}</>}
      <p className="muted source">{t.buyers.typeNote}</p>
    </section>
  );
  const side = (
    <>
      {buyersCard}
      {!buy && exports?.year !== null && <MonthlyCard hs={market.hs} source="turkiye" lang={lang} />}
      {exportTable}
      {buy ? sourceTable : marketTable}
      {market.missing.map((id) => <p key={id} className="card muted">{t.missing[id]}</p>)}
    </>
  );

  if (year === null || market.value === null) {
    return (
      <>
        <p className="card message">{markets?.rows.length || sources?.rows.length || exports?.rows.length || market.missing.length ? t.noData : t.noDataAnywhere}</p>
        <div className="stack">{side}</div>
      </>
    );
  }

  const turkiye = suppliers.find((s) => s.code === "TR");
  const rank = rankOf(suppliers, "TR");
  const top = topSupplier(suppliers);
  const cheapest = cheapestSupplier(suppliers);
  const years = series.map((s) => s.year);
  const findings = evaluate(market);

  const say = (w: Warning): string => {
    switch (w.type) {
      case "staleYear": return t.staleYear(w.year, w.latest);
      case "provisional": return t.provisional(w.year);
      case "seriesStart": return t.seriesStart(w.year);
      case "sumMismatch": return t.sumMismatch(f.pct(w.percent));
      case "hiddenQuantity": return t.hiddenQuantity;
      case "priceCoverage": return t.priceCoverage(f.pct(w.percent));
      case "otherUnit": return t.otherUnit(t.unit[w.unit] ?? w.unit);
      case "redactedQuantity": return t.redactedQuantity;
      case "noQuantity": return t.noQuantity;
      case "oldRecord": return t.oldRecord(w.year);
      case "unspecified": return t.unspecified(f.pct(w.percent));
      case "importersIncomplete": return t.importersIncomplete(w.codes.map(name).join(", "), markets?.year ?? year);
      case "totalPartial": return t.totalPartial;
      case "descriptionMismatch": return t.descriptionMismatch;
    }
  };

  // ad, değer, rozet, kısa not, açıklama
  type Fact = [string, string, SourceKind, string?, string?];
  const facts: Fact[] = [
    [t.imports(year), lang === "tr" ? `${f.million(market.value)} mn ${currency}` : `${currency}${f.million(market.value)}M`, "provider", undefined, us ? t.basis : un ? t.unBasis[market.valuation ?? "UNKNOWN"] : undefined],
    [t.against(year - 1), f.change(market.change), "inference"],
    ...(buy
      ? ([
          [t.topSupplier, top ? name(top.code) : "-", "inference", top ? f.share(top.share) : undefined],
          [t.lowPrice, f.perKg(cheapest?.price ?? null, currency), "inference", cheapest ? `${name(cheapest.code)}, ${t.lowPriceNote}` : undefined],
        ] as Fact[])
      : ([
          [us || un ? t.shareTRorigin : t.shareTR, turkiye ? f.share(turkiye.share) : t.none, "inference", rank ? t.rank(rank) : t.noneNote],
          ...(turkiye ? [[t.priceTR, f.perKg(turkiye.price, currency), "inference"]] : []),
        ] as Fact[])),
    [t.avgPrice, f.perKg(market.price, currency), "inference"],
  ];

  // Satışta rakiplerin payı, alımda tedarikçilerin fiyatı çizilir. Türkiye ilk sıralarda değilse de satışta eklenir.
  const leaders = suppliers.filter((s) => isCountry(s.code)).slice(0, 5);
  const shown = buy || !turkiye || leaders.includes(turkiye) ? leaders : [...leaders.slice(0, 4), turkiye];
  const detailLines: Line[] = shown.map((s) => ({
    code: s.code, name: name(s.code),
    values: s.values.map((v, i) => {
      const part = shareOf(v, series[i].total);
      // Çok küçük sevkiyatın kilo fiyatı yanıltır, payı %1'in altındaki yıllar çizilmez.
      return !buy ? part : part !== null && part >= RULES.minShare ? s.prices[i] : null;
    }),
  }));
  const noPrices = (us || un) && buy && detailLines.every((l) => l.values.every((v) => v === null)); // miktarı kg olmayan veya BM tahmini olan ürün
  const million = (v: number | null) => (v === null ? null : v / 1e6);
  const totalLines: Line[] = [
    { code: "total", name: t.total, values: series.map((s) => million(s.total)) },
    ...(!buy && series.some((s) => s.fromTR !== null) ? [{ code: "TR", name: t.fromTR, values: series.map((s) => million(s.fromTR)) }] : []),
  ];

  const base: Column<Supplier>[] = [
    country(),
    { name: t.value(currency), sort: (s) => s.value, text: (s) => f.million(s.value) },
    { name: t.tonnes, sort: (s) => s.tonnes, text: (s) => (s.tonnes === null ? "-" : f.num(s.tonnes, s.tonnes < 1 ? 3 : 0)) },
    { name: `${currency}/kg`, sort: (s) => s.price, text: (s) => f.price(s.price) },
  ];
  const share: Column<Supplier> = { name: t.share, sort: (s) => s.share, text: (s) => f.share(s.share) };
  const change: Column<Supplier> = { name: t.yearChange(year), sort: (s) => s.change, text: (s) => f.change(s.change), red: (s) => (s.change ?? 0) < 0 };
  const points = (s: Supplier) => {
    const before = shareBefore(market, s.code);
    return s.share === null || before === null ? null : s.share - before;
  };
  const versus = (s: Supplier, price: number | null | undefined) => (s.price === null || !price || !isCountry(s.code) ? null : percentDiff(s.price, price));
  const count = (s: Supplier) => s.values.slice(-RULES.regularYears).filter((v) => v !== null && v > 0).length;
  const length = Math.min(RULES.regularYears, years.length);

  return (
    <>
      <section className="card summary">
        <h2>{buy ? t.buyTitle(here) : t.sellTitle(here)}</h2>
        {summaryOf(market, lang).map((line) => <p key={line}>{line}</p>)}
        <p className="meta">
          <span>{t.period(year)}</span>
          <a href={un ? comtradeUrl(COMTRADE[market.country], market.hs, year) : SOURCE_URL[market.source]} target="_blank" rel="noopener noreferrer">{t.sourceLink[market.source]}</a>
        </p>
        {us && <p className="muted notice">{CENSUS_NOTICE}</p>}
      </section>
      <dl className="kpis">
        {facts.map(([label, value, kind, note, explain]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
            {note && <dd className="kpi-note">{note}</dd>}
            {explain && <dd className="explain">{explain}</dd>}
            <dd className="from">{badge(kind)}</dd>
          </div>
        ))}
      </dl>
      {/* Payın ne ölçtüğü kaynaktan kaynağa değişir, rakamların hemen altında yazar. */}
      {!buy && <p className="muted kpi-about"><b>{us || un ? t.shareTRorigin : t.shareTR}:</b> {t.shareNote[market.source]}</p>}
      {market.warnings.length > 0 && (
        <ul className="warnings">
          {market.warnings.map((w) => <li key={w.type}>{say(w)}</li>)}
        </ul>
      )}
      <div className="stack">
        {market.measures && (
          <section className="card">
            <div className="section-head"><h2>{t.measures(year)} {badge("provider")}</h2></div>
            <p className="muted">{t.measuresNote}</p>
            <div className="scroll">
              <table className="measures">
                <thead><tr><th className="pad name">{t.measureName}</th><th className="pad">{t.value(currency)}</th><th className="pad">{t.fromTR}</th></tr></thead>
                <tbody>
                  {market.measures.map((m, i) => (
                    <tr key={m.flowDetail + m.valuation} className={i ? "" : "selected"}>
                      <td className="name">{t.measure[m.flowDetail]}, {t.valuation[m.valuation]}</td>
                      <td>{f.million(m.value)}</td>
                      <td>{m.fromTR === null ? "-" : f.million(m.fromTR)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
        {findings.length > 0 && (
          <section className="card">
            <div className="section-head"><h2>{buy ? t.evaluationBuy : t.evaluationSell(here)} {badge("inference")}</h2></div>
            <ul className="findings">
              {findings.map((x) => {
                const { title, text } = findingText(x, market, lang);
                return <li key={x.type}><span className={`badge ${x.verdict}`}>{t.verdict[x.verdict]}</span><b>{title}</b><p>{text}</p></li>;
              })}
            </ul>
            <details>
              <summary>{t.rulesTitle}</summary>
              <ul className="rules">{(buy ? [...t.rulesBuy, ...(us ? [t.usAlternativeRule] : un ? [t.unAlternativeRule] : [])] : t.rulesSell).map((r) => <li key={r}>{r}</li>)}</ul>
            </details>
          </section>
        )}
        <div className="charts">
          <LineChart t={t} title={t.trend(here, currency)} badge={badge("provider")} points={years} lines={totalLines} text={(v) => (v === null ? "-" : f.million(v * 1e6))} tick={f.num} />
          {detailLines.length > 0 && !noPrices && (buy
            ? <LineChart t={t} title={t.priceChart(currency)} badge={badge("inference")} note={us ? t.priceChartNoteCensus : t.priceChartNote} points={years} lines={detailLines} text={f.price} tick={f.num} />
            : <LineChart t={t} title={t.shareChart} badge={badge("inference")} note={t.shareChartNote(here)} points={years} lines={detailLines} text={f.share} tick={(v, d) => f.num(v, d)} />)}
        </div>
        {us && <MonthlyCard hs={market.hs} source="census" lang={lang} />}
        {suppliers.length ? (
          <DataTable<Supplier>
            key={market.mode}
            t={t} lang={lang} title={buy ? t.options(year) : t.rivals(year)} rows={suppliers} footer={sourceLine} badge={badge("provider")}
            notes={[t.shareBase(here), `${t.notCompanies} ${t.partner[market.source]}`, t.dash]}
            columns={buy
              ? [...base, { name: t.versusAverage, sort: (s) => versus(s, market.price), text: (s) => f.change(versus(s, market.price)) }, share, change,
                 { name: t.regularColumn, sort: count, text: (s) => (isRegular(s) === null && length < RULES.regularYears ? `${count(s)}/${length}` : `${count(s)}/${RULES.regularYears}`) }]
              : [...base, { name: t.versusTR, sort: (s) => (s.code === "TR" ? null : versus(s, turkiye?.price)), text: (s) => (s.code === "TR" ? "-" : f.change(versus(s, turkiye?.price))) }, share,
                 { name: t.pointsColumn, sort: points, text: (s) => { const p = points(s); return p === null ? "-" : Math.abs(p) < 0.05 ? f.num(0, 1) : `${p > 0 ? "+" : ""}${f.num(p, 1)}`; }, red: (s) => (points(s) ?? 0) < -0.05 }, change]}
          />
        ) : <p className="card message">{t.noData}</p>}
        {side}
      </div>
    </>
  );
}
