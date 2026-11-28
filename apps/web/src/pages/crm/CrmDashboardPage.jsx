import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download } from 'lucide-react';
import CrmShell from '@/components/crm/CrmShell';
import { useCrm } from '@/components/crm/CrmContext';
import { ListSelect } from '@/components/crm/FormBits';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { dormantDeals, readyUnsent, stageAlerts } from '@/lib/crm/alerts';
import { downloadCsv } from '@/lib/crm/csv';
import {
  BASELINE_NOTE, BREAKDOWNS, DEFINITIONS, baselineValue, breakdown, cohortRows, dashboardCsvRows, isIncomplete, lastWeek, metrics, qualityCounts, signatureFlow,
  targetValue, trendWeeks,
} from '@/lib/crm/dashboard';
import { euro } from '@/lib/crm/format';
import { lossStats } from '@/lib/crm/pipeline';
import { addDays, todayIso } from '@/lib/crm/tasks';

const eur1 = (n) => (n === null || n === undefined ? '—' : new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR', minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n));
const pct = (n) => (n === null || n === undefined ? '—' : `${Math.round(n * 100)} %`);
const dmy = (iso) => new Intl.DateTimeFormat('fr-BE', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));
const dm = (iso) => dmy(iso).slice(0, 5);
const weekLabel = (w) => `Semaine du ${dm(w)} au ${dmy(addDays(w, 6))}`;
const PERIODS = [{ value: 'week', label: 'Ventilations : semaine choisie' }, { value: 'trend', label: 'Ventilations : 9 semaines' }];

const Kpi = ({ value, label, children, accent = false, testId }) => (
  <Card className={accent ? 'border-2 border-primary' : ''} data-testid={testId}>
    <CardContent className="p-4">
      <p className="text-2xl font-semibold">{value}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
      {children}
    </CardContent>
  </Card>
);

/** Tendance sur la semaine choisie + 8 précédentes, avec objectif et baseline (si saisis). */
const TrendChart = ({ trend, target, baseline, today }) => {
  const W = 520;
  const H = 170;
  const pad = 28;
  const values = trend.map((t) => t.metrics.perQuote).filter((v) => v !== null);
  const max = Math.max(1, ...values, target || 0, baseline || 0) * 1.15;
  const x = (i) => pad + (i * (W - 2 * pad)) / Math.max(1, trend.length - 1);
  const y = (v) => H - pad - (v / max) * (H - 2 * pad);
  const pts = trend.map((t, i) => (t.metrics.perQuote === null ? null : [x(i), y(t.metrics.perQuote), t]));
  const path = pts.filter(Boolean).map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  const line = (v, color, label) => (v === null ? null : (
    <g>
      <line x1={pad} x2={W - pad} y1={y(v)} y2={y(v)} stroke={color} strokeDasharray="5 4" />
      <text x={pad + 2} y={y(v) - 4} fontSize="10" fill={color}>{label} {eur1(v)}</text>
    </g>
  ));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Tendance des € signés par devis créé">
      {line(baseline, '#dc2626', 'baseline')}
      {line(target, '#059669', 'objectif')}
      {path && <path d={path} fill="none" stroke="#2563eb" strokeWidth="2" />}
      {pts.map((p) => p && (
        <circle key={p[2].week} cx={p[0]} cy={p[1]} r="3.5" fill={isIncomplete(p[2].week, today) ? 'white' : '#2563eb'} stroke="#2563eb" strokeWidth="1.5">
          <title>{`${weekLabel(p[2].week)} : ${eur1(p[2].metrics.perQuote)}${isIncomplete(p[2].week, today) ? ' (incomplète)' : ''}`}</title>
        </circle>
      ))}
      {trend.map((t, i) => <text key={t.week} x={x(i)} y={H - 8} fontSize="9" textAnchor="middle" fill="#64748b">{dm(t.week)}</text>)}
    </svg>
  );
};

const BreakdownCard = ({ title, rows }) => {
  const max = Math.max(1, ...rows.map((r) => r.perQuote || 0));
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm">{title}</CardTitle></CardHeader>
      <CardContent className="space-y-1.5 text-sm">
        {rows.length === 0 ? <p className="text-muted-foreground">Aucun devis créé.</p> : rows.map((r) => (
          <div key={r.value || 'vide'} className="grid grid-cols-[minmax(0,7rem),1fr,auto] items-center gap-2" title={`${r.created} devis · ${r.signed} signés · ${euro(r.signedEur)}`}>
            <span className="truncate">{r.label}</span>
            <span className="h-2.5 rounded bg-blue-400" style={{ width: `${Math.max(2, ((r.perQuote || 0) / max) * 100)}%` }} />
            <span className="whitespace-nowrap text-right tabular-nums">{eur1(r.perQuote)} <span className="text-xs text-muted-foreground">({r.created})</span></span>
          </div>
        ))}
      </CardContent>
    </Card>
  );
};

/** Écran 15 : tableau de bord hebdomadaire (F11, CA-TDB-1..8). Lecture seule ; l'objectif se règle dans Paramètres. */
const CrmDashboardPage = () => {
  const crm = useCrm();
  const settings = crm.settings || {};
  const today = todayIso();
  const [data, setData] = useState(null);
  const [week, setWeek] = useState(lastWeek());
  const [segment, setSegment] = useState('');
  const [period, setPeriod] = useState('week');

  const load = useCallback(async () => {
    try {
      const [deals, quotes] = await Promise.all([crm.records.listDeals(), crm.records.listQuotes()]);
      setData({ deals, quotes });
    } catch (error) {
      console.error(error);
      setData({ deals: [], quotes: [] });
    }
  }, [crm.records]);
  useEffect(() => {
    load();
  }, [load]);

  const weekOptions = useMemo(() => {
    const previous = lastWeek();
    const current = addDays(previous, 7);
    return [{ value: current, label: `${weekLabel(current)} (en cours)` }, ...trendWeeks(previous, 25).reverse().map((w) => ({ value: w, label: weekLabel(w) }))];
  }, []);

  const view = useMemo(() => {
    if (!data) return null;
    const ctx = { family: crm.stageFamily, lossReason: (code) => (code ? crm.row('loss_reason', code) : null) };
    const deals = data.deals.filter((d) => !segment || d.segment === segment);
    const rows = cohortRows(deals, data.quotes, ctx);
    const weeks = trendWeeks(week);
    const trend = weeks.map((w) => ({ week: w, metrics: metrics(rows.filter((r) => r.week === w)) }));
    const scope = period === 'week' ? rows.filter((r) => r.week === week) : rows.filter((r) => r.week >= weeks[0] && r.week <= week);
    const label = { owner_id: (v) => crm.profileName(v) || v, prestation_type: (v) => crm.label('prestation', v), source: (v) => crm.label('source', v), segment: (v) => crm.label('segment', v) };
    const breakdowns = BREAKDOWNS.map((b) => ({ ...b, rows: breakdown(scope, b.key, label[b.key]) }));
    const kpiLive = deals.filter((d) => !ctx.lossReason(d.loss_reason)?.meta?.exclude_kpi);
    const losses = lossStats(kpiLive, (c) => crm.label('loss_reason', c));
    const dormant = dormantDeals(deals, crm.stageFamily, settings.dormant_days);
    const stale = stageAlerts(deals, { delayDays: settings.won_stale_days, today });
    const ready = readyUnsent(data.quotes, settings.ready_unsent_hours);
    const quality = qualityCounts({ deals, readyUnsentCount: ready.length, stageAlertCount: stale.length, family: crm.stageFamily });
    return {
      current: metrics(rows.filter((r) => r.week === week)), scopeMetrics: metrics(scope), trend, breakdowns, losses, dormant, quality,
      flow: signatureFlow(data.quotes, week),
    };
  }, [data, week, segment, period, crm, settings.dormant_days, settings.won_stale_days, settings.ready_unsent_hours, today]);

  const target = targetValue(settings.dashboard_target_per_quote);
  const base = settings.dashboard_baseline || {};
  const baseline = baselineValue(base);
  const incomplete = isIncomplete(week, today);
  const exportCsv = () => downloadCsv(`tableau-de-bord-${week}.csv`, dashboardCsvRows({ trend: view.trend, breakdowns: view.breakdowns, today }), 'plain');

  return (
    <CrmShell title="Tableau de bord hebdomadaire" breadcrumb="CRM › Tableau de bord"
      actions={<Button variant="outline" disabled={!view} onClick={exportCsv}><Download className="mr-1 h-4 w-4" />Exporter CSV</Button>}>
      <div className="flex flex-wrap items-center gap-2">
        <ListSelect ariaLabel="Semaine" className="h-9 w-72" value={week} options={weekOptions} onChange={(v) => setWeek(v || lastWeek())} />
        <ListSelect ariaLabel="Segment" className="h-9 w-44" value={segment} options={crm.options('segment')} allLabel="Segment : tous" onChange={setSegment} />
        <ListSelect ariaLabel="Période des ventilations" className="h-9 w-60" value={period} options={PERIODS} onChange={(v) => setPeriod(v || 'week')} />
        {incomplete && <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-900">cohorte incomplète (moins de 30 jours)</Badge>}
        {!crm.isAdmin && <Badge variant="secondary">Lecture seule</Badge>}
      </div>
      {!view ? <p className="text-sm text-muted-foreground">Chargement…</p> : (
        <>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
            <Kpi value={view.current.created} label="Devis créés (1er envoi non brouillon)" testId="kpi-created" />
            <Kpi value={view.current.signed} label={`Signés de la cohorte · ${pct(view.current.signRate)}`} />
            <Kpi value={euro(view.current.signedEur)} label="€ signés HTVA de la cohorte" />
            <Kpi value={eur1(view.current.perQuote)} label="€ signés par devis créé" accent testId="kpi-per-quote">
              <p className="mt-1 text-xs">
                {target === null
                  ? <span className="text-muted-foreground">Objectif non fixé{crm.isAdmin ? <> · <Link className="underline" to={crm.path('/parametres')}>le fixer</Link></> : ''}</span>
                  : <span className={view.current.perQuote !== null && view.current.perQuote >= target ? 'text-emerald-700' : 'text-destructive'}>Objectif {eur1(target)}{view.current.perQuote !== null ? ` · écart ${eur1(view.current.perQuote - target)}` : ''}</span>}
              </p>
              {incomplete && <p className="text-xs text-amber-700">incomplète</p>}
            </Kpi>
            <Kpi value={baseline === null ? 'Baseline à saisir' : eur1(baseline)} label={baseline === null ? 'Paramètre admin vide (Paramètres › Validité et alertes)' : `Baseline · ${base.quotes ?? '—'} devis · ${base.amount_ht !== null && base.amount_ht !== undefined ? euro(base.amount_ht) : '—'} HTVA${base.period ? ` · ${base.period}` : ''}`} testId="kpi-baseline" />
          </div>
          <div className="grid gap-3 text-sm md:grid-cols-5">
            <p className="rounded-md border p-2">Perdus : <b>{view.current.lost}</b></p>
            <p className="rounded-md border p-2">Ouverts : <b>{view.current.open}</b></p>
            <p className="rounded-md border p-2">Panier moyen : <b>{view.current.avgBasket === null ? '—' : euro(view.current.avgBasket)}</b></p>
            <p className="rounded-md border p-2">Délai médian envoi → signature : <b>{view.current.medianDelay === null ? '—' : `${view.current.medianDelay} j`}</b></p>
            <p className="rounded-md border p-2" title="Devis acceptés pendant la semaine, toutes cohortes confondues">Flux : <b>{view.flow}</b> signature{view.flow > 1 ? 's' : ''} datée{view.flow > 1 ? 's' : ''} de la semaine</p>
          </div>
          <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-4">
            {view.breakdowns.map((b) => <BreakdownCard key={b.key} title={`€ signés par devis créé — par ${b.label.toLowerCase()}`} rows={b.rows} />)}
          </div>
          <p className="text-xs text-muted-foreground">
            Ventilations sur {period === 'week' ? 'la semaine choisie' : 'les 9 semaines'} : {view.scopeMetrics.created} devis créés · {euro(view.scopeMetrics.signedEur)} signés · {eur1(view.scopeMetrics.perQuote)} par devis ; chaque ventilation somme à ce total.
          </p>
          <div className="grid gap-3 lg:grid-cols-2">
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">Tendance sur 8 semaines (+ semaine choisie)</CardTitle></CardHeader>
              <CardContent>
                <TrendChart trend={view.trend} target={target} baseline={baseline} today={today} />
                <p className="text-xs text-muted-foreground">Point creux = cohorte incomplète (moins de 30 jours).</p>
              </CardContent>
            </Card>
            <Card data-testid="quality">
              <CardHeader className="pb-2"><CardTitle className="text-sm">Alertes et qualité</CardTitle></CardHeader>
              <CardContent className="space-y-2 text-sm">
                <p>
                  Pertes : {view.losses.byReason.length ? view.losses.byReason.map((r) => `${r.label} ${r.n}`).join(' · ') : 'aucune'}
                  {' '}· classes KEEP {view.losses.byClass.KEEP} / HOLD {view.losses.byClass.HOLD} / DQ {view.losses.byClass.DQ}
                  {' '}· non confirmés : {pct(view.losses.unconfirmedShare)}
                </p>
                <p>Dormantes (sans contact réel &gt; {settings.dormant_days ?? '—'} j) : <b>{view.dormant.length}</b> · {euro(view.dormant.reduce((s, d) => s + Number(d.amount_ht || 0), 0))} HTVA</p>
                <ul className="grid gap-1 sm:grid-cols-2">
                  <li>Sans owner : <b>{view.quality.noOwner}</b></li>
                  <li>Pertes sans motif : <b>{view.quality.lossNoReason}</b></li>
                  <li>Motifs non confirmés : <b>{view.quality.unconfirmed}</b></li>
                  <li>Devis prêts non envoyés &gt; {settings.ready_unsent_hours ?? 48} h : <Badge variant={view.quality.readyUnsent ? 'destructive' : 'secondary'}>{view.quality.readyUnsent}</Badge></li>
                  <li>Étape à mettre à jour : <Badge variant={view.quality.stageAlerts ? 'destructive' : 'secondary'}>{view.quality.stageAlerts}</Badge></li>
                </ul>
                <p className="text-xs text-muted-foreground">Tests, doublons et clones exclus des totaux. <Link className="underline" to={crm.path('/relances?onglet=alertes')}>Voir les alertes</Link></p>
              </CardContent>
            </Card>
          </div>
          <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950" data-testid="definitions">
            <p className="mb-1 font-semibold">Définitions</p>
            <ul className="list-disc space-y-0.5 pl-4">{DEFINITIONS.map((d) => <li key={d}>{d}</li>)}</ul>
            <p className="mt-2">
              {baseline === null
                ? 'Baseline de transition : non saisie (paramètre admin).'
                : `Baseline de transition : ${eur1(baseline)} par devis créé${base.quotes ? ` (${base.quotes} devis non brouillon` : ''}${base.amount_ht !== null && base.amount_ht !== undefined ? `, ${euro(base.amount_ht)} HTVA` : ''}${base.quotes ? ')' : ''}${base.period ? `, cohorte ${base.period}` : ''}, hors tests et clones.`}
              {base.old_value !== null && base.old_value !== undefined && baseline !== null ? ` L’ancienne définition (clones inclus) donnait ${eur1(base.old_value)}.` : ''}
              {' '}{BASELINE_NOTE}
            </p>
          </div>
        </>
      )}
    </CrmShell>
  );
};

export default CrmDashboardPage;
