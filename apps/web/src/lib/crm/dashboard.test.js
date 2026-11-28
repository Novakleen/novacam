import test from 'node:test';
import assert from 'node:assert/strict';
import {
  baselineValue, breakdown, cohortRows, dashboardCsvRows, firstSentByDeal, isIncomplete, lastWeek, metrics, qualityCounts, targetValue, trendWeeks, weekStart,
} from './dashboard.js';

const FAMILY = { nouveau: 'open', devis_envoye: 'open', decision: 'open', signe: 'won', planifie: 'won', realise: 'won', facture: 'won', perdu: 'lost', parque: 'parked' };
const REASONS = { doublon: { meta: { class: 'DQ', exclude_kpi: true } }, prix: { meta: { class: 'KEEP' } } };
const ctx = { family: (s) => FAMILY[s] || 'open', lossReason: (c) => REASONS[c] || null };

// Jeu de test CA-TDB-3 (données fictives du cahier des charges) : 10 devis créés, 3 signés pour 4 500 € HTVA.
function knownSet() {
  const deals = [];
  const quotes = [];
  for (let i = 0; i < 10; i += 1) {
    const signed = i < 3;
    deals.push({ id: `d${i}`, stage: signed ? 'signe' : i < 6 ? 'perdu' : 'devis_envoye', loss_reason: !signed && i < 6 ? 'prix' : null,
      amount_ht: signed ? 1500 : 999, owner_id: i % 2 ? 'u1' : 'u2', prestation_type: i < 5 ? 'toiture' : 'facade', source: i < 7 ? 'direct' : null, segment: 'particulier' });
    quotes.push({ deal_id: `d${i}`, status: signed ? 'accepte' : 'envoye', sent_at: '2026-11-17T09:00:00Z', accepted_at: signed ? `2026-11-${20 + i}` : null });
  }
  return { deals, quotes };
}

test('weeks: Monday in Brussels, default = last week, trend = chosen week + 8 previous', () => {
  assert.equal(weekStart('2026-11-28'), '2026-11-23');
  assert.equal(weekStart('2026-11-23'), '2026-11-23');
  assert.equal(lastWeek(new Date('2026-11-28T10:00:00Z')), '2026-11-16');
  const w = trendWeeks('2026-11-16');
  assert.equal(w.length, 9);
  assert.equal(w[0], '2026-09-21');
  assert.equal(w[8], '2026-11-16');
});

test('CA-TDB-3: 10 quotes created, 3 signed for 4 500 € → exactly 450 € per quote', () => {
  const { deals, quotes } = knownSet();
  const m = metrics(cohortRows(deals, quotes, ctx));
  assert.equal(m.created, 10);
  assert.equal(m.signed, 3);
  assert.equal(m.lost, 3);
  assert.equal(m.open, 4);
  assert.equal(m.signedEur, 4500);
  assert.equal(m.perQuote, 450);
  assert.equal(m.avgBasket, 1500);
  assert.equal(m.signRate, 0.3);
  assert.equal(m.medianDelay, 4); // 17/11 → 20, 21, 22/11
});

test('cohort = week of the FIRST non-draft send; new versions and drafts do not recount', () => {
  const quotes = [
    { deal_id: 'a', status: 'remplace', sent_at: '2026-11-03T08:00:00Z' },
    { deal_id: 'a', status: 'envoye', sent_at: '2026-11-18T08:00:00Z' },
    { deal_id: 'a', status: 'brouillon', sent_at: null },
    { deal_id: 'b', status: 'brouillon', sent_at: null },
  ];
  assert.deepEqual(firstSentByDeal(quotes), { a: '2026-11-03T08:00:00Z' });
  const rows = cohortRows([{ id: 'a', stage: 'devis_envoye', created_at: '2026-10-01' }, { id: 'b', stage: 'nouveau' }], quotes, ctx);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].week, '2026-11-02');
  // Dimanche 23:30 à Bruxelles = encore la semaine précédente.
  assert.equal(cohortRows([{ id: 'c', stage: 'nouveau' }], [{ deal_id: 'c', sent_at: '2026-11-22T22:30:00Z' }], ctx)[0].week, '2026-11-16');
});

test('CA-TDB-8: test deals, test quotes and doublon/clone are out of numerator and denominator', () => {
  const { deals, quotes } = knownSet();
  deals.push({ id: 't1', stage: 'signe', amount_ht: 7, is_test: true });
  deals.push({ id: 't2', stage: 'perdu', loss_reason: 'doublon' });
  deals.push({ id: 't3', stage: 'signe', amount_ht: 7 });
  quotes.push({ deal_id: 't1', status: 'accepte', sent_at: '2026-11-17T09:00:00Z' }, { deal_id: 't2', status: 'envoye', sent_at: '2026-11-17T09:00:00Z' },
    { deal_id: 't3', status: 'accepte', sent_at: '2026-11-17T09:00:00Z', is_test: true });
  const m = metrics(cohortRows(deals, quotes, ctx));
  assert.equal(m.created, 10);
  assert.equal(m.perQuote, 450);
});

test('CA-TDB-2: every breakdown sums to the global total', () => {
  const { deals, quotes } = knownSet();
  const rows = cohortRows(deals, quotes, ctx);
  const total = metrics(rows);
  for (const key of ['owner_id', 'prestation_type', 'source', 'segment']) {
    const b = breakdown(rows, key);
    assert.equal(b.reduce((s, r) => s + r.created, 0), total.created, key);
    assert.equal(b.reduce((s, r) => s + r.signedEur, 0), total.signedEur, key);
  }
  assert.ok(breakdown(rows, 'source').some((r) => r.label === '(vide)'));
});

test('CA-TDB-5: cohorts younger than 30 days are incomplete', () => {
  assert.equal(isIncomplete('2026-11-16', '2026-11-28'), true);
  assert.equal(isIncomplete('2026-10-26', '2026-11-28'), true);
  assert.equal(isIncomplete('2026-10-19', '2026-11-28'), false);
});

test('baseline and target: empty parameter → null (no default amount)', () => {
  assert.equal(baselineValue(null), null);
  assert.equal(baselineValue({ value: null }), null);
  assert.equal(baselineValue({ value: '12.5' }), 12.5);
  assert.equal(targetValue(null), null);
  assert.equal(targetValue(''), null);
  assert.equal(targetValue(8), 8);
});

test('CA-TDB-6: quality counters', () => {
  const deals = [
    { stage: 'nouveau', owner_id: null }, { stage: 'perdu', loss_reason: null, loss_unconfirmed: true }, { stage: 'perdu', loss_reason: 'prix' },
    { stage: 'nouveau', owner_id: null, is_test: true },
  ];
  assert.deepEqual(qualityCounts({ deals, readyUnsentCount: 2, stageAlertCount: 1, family: ctx.family }),
    { noOwner: 1, lossNoReason: 1, unconfirmed: 1, readyUnsent: 2, stageAlerts: 1 });
});

test('CA-TDB-7: CSV rows for the trend and the breakdowns', () => {
  const { deals, quotes } = knownSet();
  const rows = cohortRows(deals, quotes, ctx);
  const csv = dashboardCsvRows({ trend: [{ week: '2026-11-16', metrics: metrics(rows) }], breakdowns: [{ label: 'Owner', rows: breakdown(rows, 'owner_id') }], today: '2026-11-28' });
  assert.equal(csv[0].eur_par_devis, '450,00');
  assert.equal(csv[0].incomplete, 'oui');
  assert.equal(csv.length, 3);
});
