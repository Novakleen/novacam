/**
 * Tableau de bord hebdomadaire (F11, CA-TDB-1..8).
 * Cohorte = semaine (lundi, heure de Bruxelles) du premier envoi d'un devis non brouillon de la transaction.
 * Exclus du numérateur et du dénominateur : transactions de test et motif de perte marqué exclude_kpi
 * (« Doublon / test / clone »). Le montant d'une transaction n'inclut jamais Toit Tranquille (CA-TRA-8).
 */
import { addDays, todayIso } from './tasks.js';

const DAY = 86400000;
export const INCOMPLETE_DAYS = 30;
export const TREND_WEEKS = 8;
export const BREAKDOWNS = [
  { key: 'owner_id', label: 'Owner' },
  { key: 'prestation_type', label: 'Type' },
  { key: 'source', label: 'Source' },
  { key: 'segment', label: 'Segment' },
];

export const DEFINITIONS = [
  'Devis créé : transaction comptée une fois, dans la semaine du premier envoi d’un devis non brouillon (ni la semaine de création, ni celle d’un brouillon ; une nouvelle version ne recompte pas).',
  'Exclus du numérateur et du dénominateur : tests, doublons et clones (motif « Doublon / test / clone »).',
  '€ signés d’une cohorte : somme HTVA des transactions de cette cohorte aujourd’hui gagnées (à partir de « Signé – à planifier »), quelle que soit la date de signature. Toit Tranquille n’y entre jamais.',
  '€ signés par devis créé = € signés de la cohorte ÷ devis créés de la cohorte.',
  'Une cohorte de moins de 30 jours est « incomplète ».',
];

export const BASELINE_NOTE = 'L’écart avec l’ancienne définition vient surtout des brouillons et clones exclus, pas d’une amélioration.';

/** Lundi (AAAA-MM-JJ) de la semaine d'une date AAAA-MM-JJ. */
export function weekStart(isoDate) {
  const d = new Date(`${isoDate}T12:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  return addDays(isoDate, -dow);
}

/** Lundi de la semaine passée (semaine par défaut, CA-TDB-1). */
export const lastWeek = (now = new Date()) => addDays(weekStart(todayIso(now)), -7);

/** Semaine choisie et les 8 précédentes, de la plus ancienne à la plus récente. */
export const trendWeeks = (week, n = TREND_WEEKS) => Array.from({ length: n + 1 }, (_, i) => addDays(week, (i - n) * 7));

export const isExcluded = (deal, lossReason) => !!deal.is_test || !!lossReason(deal.loss_reason)?.meta?.exclude_kpi;

/** Premier envoi (non brouillon) par transaction, devis de test ignorés. */
export function firstSentByDeal(quotes) {
  const out = {};
  for (const q of quotes) {
    if (!q.sent_at || q.is_test) continue;
    if (!out[q.deal_id] || q.sent_at < out[q.deal_id]) out[q.deal_id] = q.sent_at;
  }
  return out;
}

const acceptedByDeal = (quotes) => {
  const out = {};
  for (const q of quotes) if (q.status === 'accepte' && q.accepted_at && (!out[q.deal_id] || q.accepted_at < out[q.deal_id])) out[q.deal_id] = q.accepted_at;
  return out;
};

const median = (values) => {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Lignes de cohorte : une par transaction comptée.
 * ctx = { family(stage), lossReason(code) }
 */
export function cohortRows(deals, quotes, ctx) {
  const first = firstSentByDeal(quotes);
  const accepted = acceptedByDeal(quotes);
  const rows = [];
  for (const d of deals) {
    const sentAt = first[d.id];
    if (!sentAt || isExcluded(d, ctx.lossReason)) continue;
    const family = ctx.family(d.stage);
    const sentDate = todayIso(new Date(sentAt));
    const acc = accepted[d.id];
    rows.push({
      deal: d,
      week: weekStart(sentDate),
      family,
      signed: family === 'won',
      amount: family === 'won' ? Number(d.amount_ht || 0) : 0,
      delay: family === 'won' && acc ? Math.max(0, Math.round((new Date(`${acc}T12:00:00Z`) - new Date(`${sentDate}T12:00:00Z`)) / DAY)) : null,
    });
  }
  return rows;
}

/** Indicateurs d'un ensemble de lignes de cohorte. */
export function metrics(rows) {
  const created = rows.length;
  const signed = rows.filter((r) => r.signed).length;
  const lost = rows.filter((r) => r.family === 'lost').length;
  const signedEur = Math.round(rows.reduce((s, r) => s + r.amount, 0) * 100) / 100;
  return {
    created,
    signed,
    lost,
    open: created - signed - lost,
    signRate: created ? signed / created : null,
    avgBasket: signed ? signedEur / signed : null,
    medianDelay: median(rows.map((r) => r.delay).filter((v) => v !== null)),
    signedEur,
    perQuote: created ? signedEur / created : null,
  };
}

/** Cohorte de moins de 30 jours (fin de semaine comprise) : « incomplète ». */
export function isIncomplete(week, today) {
  return addDays(week, 6) > addDays(today, -INCOMPLETE_DAYS);
}

/** CA-TDB-2 : ventilation ; la somme des lignes = total (une valeur vide forme sa propre ligne). */
export function breakdown(rows, key, label = (v) => v) {
  const groups = new Map();
  for (const r of rows) {
    const v = r.deal[key] || '';
    if (!groups.has(v)) groups.set(v, []);
    groups.get(v).push(r);
  }
  return [...groups.entries()]
    .map(([value, list]) => ({ value, label: value ? label(value) : '(vide)', ...metrics(list) }))
    .sort((a, b) => b.signedEur - a.signedEur || b.created - a.created);
}

/** Flux des signatures de la semaine (date d'acceptation), étiqueté à part. */
export function signatureFlow(quotes, week) {
  const end = addDays(week, 6);
  return quotes.filter((q) => q.status === 'accepte' && !q.is_test && q.accepted_at >= week && q.accepted_at <= end).length;
}

/** Baseline (paramètre admin) : null tant qu'aucune valeur n'est saisie. */
export function baselineValue(setting) {
  const v = setting?.value;
  return v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v);
}

export const targetValue = (setting) => (setting === null || setting === undefined || setting === '' || Number.isNaN(Number(setting)) ? null : Number(setting));

/** CA-TDB-6 : compteurs de qualité. */
export function qualityCounts({ deals, readyUnsentCount, stageAlertCount, family }) {
  const live = deals.filter((d) => !d.is_test);
  const lost = live.filter((d) => d.stage === 'perdu');
  return {
    noOwner: live.filter((d) => !d.owner_id && family(d.stage) === 'open').length,
    lossNoReason: lost.filter((d) => !d.loss_reason).length,
    unconfirmed: lost.filter((d) => d.loss_unconfirmed).length,
    readyUnsent: readyUnsentCount,
    stageAlerts: stageAlertCount,
  };
}

/** CA-TDB-7 : lignes CSV (tendance puis ventilations de la semaine choisie). */
export function dashboardCsvRows({ trend, breakdowns, today }) {
  const fmt = (v, digits = 2) => (v === null || v === undefined ? '' : Number(v).toFixed(digits).replace('.', ','));
  const line = (section, key, m, week = '') => ({
    section, semaine: week, valeur: key,
    devis_crees: m.created, signes: m.signed, perdus: m.lost, ouverts: m.open,
    taux_signature: fmt(m.signRate === null ? null : m.signRate * 100, 1), panier_moyen: fmt(m.avgBasket),
    delai_median_j: m.medianDelay ?? '', eur_signes: fmt(m.signedEur), eur_par_devis: fmt(m.perQuote),
    incomplete: week && isIncomplete(week, today) ? 'oui' : '',
  });
  return [
    ...trend.map((t) => line('tendance', '', t.metrics, t.week)),
    ...breakdowns.flatMap((b) => b.rows.map((r) => line(b.label, r.label, r))),
  ];
}
