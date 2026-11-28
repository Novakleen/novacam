import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allowsReopenDate, columnSummary, crmErrorMessage, isDormant, isOutOfZone, lossPatch, lossStats, matchDeal,
  moveIntent, needsExitWarning, reopenPatch, validateLoss,
} from './pipeline.js';
import { dealEditPatch, validateDealEdit } from './deals.js';

const family = (s) => ({ signe: 'won', planifie: 'won', realise: 'won', facture: 'won', perdu: 'lost', parque: 'parked' }[s] || 'open');
const now = new Date('2026-11-28T12:00:00Z');
const reasons = {
  autre: { code: 'autre', label: 'Autre', meta: { class: 'KEEP', requires: 'comment' } },
  concurrent: { code: 'concurrent', label: 'Concurrent', meta: { class: 'HOLD', requires: 'competitor' } },
  timing: { code: 'timing', label: 'Timing', meta: { class: 'HOLD', requires: 'reopen_date' } },
  hors_zone: { code: 'hors_zone', label: 'Hors zone', meta: { class: 'DQ', no_reopen: true } },
  pas_de_reponse: { code: 'pas_de_reponse', label: 'Pas de réponse', meta: { class: 'KEEP', warn_exit_message: true } },
};

test('CA-REC-2: deal filters (owner, stage, family, period, amount, no active owner, dormant)', () => {
  const ctx = { family, activeOwnerIds: ['u1'], dormantDays: 14, now };
  const d = { owner_id: 'u1', stage: 'devis_envoye', prestation_type: 'toiture', source: 'direct', segment: 'particulier',
    amount_ht: 1500, created_at: '2026-11-01T10:00:00Z', last_real_contact_at: '2026-11-05T10:00:00Z', name: 'Rue Test 1' };
  assert.ok(matchDeal(d, {}, ctx));
  assert.ok(matchDeal(d, { family: 'open', owner_id: 'u1', stage: 'devis_envoye', segment: 'particulier' }, ctx));
  assert.ok(!matchDeal(d, { family: 'won' }, ctx));
  assert.ok(matchDeal(d, { period: '30' }, ctx));
  assert.ok(!matchDeal({ ...d, created_at: '2025-01-01T00:00:00Z' }, { period: 'year' }, ctx));
  assert.ok(matchDeal(d, { amount_min: '1000', amount_max: '2000' }, ctx));
  assert.ok(!matchDeal(d, { amount_min: '1600' }, ctx));
  assert.ok(!matchDeal(d, { no_active_owner: true }, ctx));
  assert.ok(matchDeal({ ...d, owner_id: 'gone' }, { no_active_owner: true }, ctx));
  assert.ok(matchDeal(d, { dormant: true }, ctx), 'last real contact 23 days ago');
  assert.ok(!matchDeal({ ...d, last_real_contact_at: '2026-11-20T10:00:00Z' }, { dormant: true }, ctx));
  assert.ok(matchDeal(d, { q: 'rue test' }, ctx));
});

test('CA-TAC-9: dormancy counts real contact only and open deals only', () => {
  assert.ok(isDormant({ created_at: '2026-11-01T00:00:00Z' }, 'open', 14, now));
  assert.ok(!isDormant({ created_at: '2026-11-01T00:00:00Z' }, 'won', 14, now));
});

test('CA-TRA-3: column count and HTVA total', () => {
  assert.deepEqual(columnSummary([{ amount_ht: '1000.5' }, { amount_ht: null }, { amount_ht: 500 }]), { count: 3, total: 1500.5 });
});

test('CA-TRA-4/5/6: drop intents', () => {
  assert.equal(moveIntent('nouveau', 'devis_envoye'), 'direct');
  assert.equal(moveIntent('devis_envoye', 'signe'), 'accept');
  assert.equal(moveIntent('decision', 'perdu'), 'lost');
  assert.equal(moveIntent('nouveau', 'parque'), 'park');
  assert.equal(moveIntent('signe', 'planifie'), 'plan');
  assert.equal(moveIntent('perdu', 'decision'), 'reopen');
  assert.equal(moveIntent('signe', 'signe'), 'none');
});

test('CA-PER-1/3 + KOOK: reason required, Autre and Concurrent need a comment, Timing a reopen date', () => {
  assert.ok(validateLoss({}, null).loss_reason);
  assert.ok(validateLoss({}, reasons.autre).loss_comment);
  assert.deepEqual(validateLoss({ loss_comment: 'client parti' }, reasons.autre), {});
  assert.ok(validateLoss({}, reasons.concurrent).loss_comment);
  assert.ok(validateLoss({}, reasons.timing).reopen_date);
  assert.deepEqual(validateLoss({}, reasons.hors_zone), {});
});

test('CA-PER-2/3: class follows reason, DQ drops reopen date', () => {
  const p = lossPatch({ reopen_date: '2027-11-01', loss_unconfirmed: true }, reasons.hors_zone);
  assert.equal(p.loss_class, 'DQ');
  assert.equal(p.reopen_date, null);
  assert.equal(p.loss_unconfirmed, true);
  assert.ok(!allowsReopenDate(reasons.hors_zone));
  assert.equal(lossPatch({ reopen_date: '2027-11-01' }, reasons.timing).reopen_date, '2027-11-01');
});

test('KOOK: out of zone = outside Belgium by default', () => {
  assert.ok(!isOutOfZone({ site_country: 'BE' }, null));
  assert.ok(!isOutOfZone({}, { countries: ['BE'] }));
  assert.ok(isOutOfZone({ site_country: 'nl' }, { countries: ['BE'] }));
});

test('CA-PER-10: warning when the exit message is not done', () => {
  assert.ok(needsExitWarning(reasons.pas_de_reponse, []));
  assert.ok(!needsExitWarning(reasons.pas_de_reponse, [{ is_exit: true, status: 'done' }]));
  assert.ok(!needsExitWarning(reasons.autre, []));
});

test('CA-PER-8: reopen clears loss fields (old reason kept in history by the server)', () => {
  assert.deepEqual(reopenPatch('decision'), { stage: 'decision', loss_reason: null, loss_class: null, loss_comment: null, reopen_date: null, loss_unconfirmed: false, closed_at: null });
});

test('CA-PER-7: loss breakdown by reason and class, unconfirmed share', () => {
  const s = lossStats([
    { stage: 'perdu', loss_reason: 'prix', loss_class: 'KEEP' },
    { stage: 'perdu', loss_reason: 'prix', loss_class: 'KEEP', loss_unconfirmed: true },
    { stage: 'perdu', loss_reason: 'hors_zone', loss_class: 'DQ' },
    { stage: 'perdu', loss_reason: 'prix', is_test: true },
    { stage: 'signe' },
  ]);
  assert.equal(s.total, 3);
  assert.equal(s.noReason, 0);
  assert.equal(s.byClass.DQ, 1);
  assert.deepEqual(s.byReason[0], { code: 'prix', label: 'prix', n: 2 });
  assert.equal(Math.round(s.unconfirmedShare * 100), 33);
});

test('server rule errors are translated', () => {
  assert.match(crmErrorMessage({ message: 'crm_stage_requires_sent_quote' }), /aucun devis envoyé/);
  assert.match(crmErrorMessage({ message: 'new row violates check constraint "crm_deals_parked_wake"' }), /réveil/);
  assert.equal(crmErrorMessage({ message: 'boom' }), 'boom');
});

test('CA-TRA-2/8: edit keeps owner required; manual amount only when editable', () => {
  const base = { name: 'n', contact_id: 'c', owner_id: 'u', prestation_type: 'toiture', source: 'direct', segment: 'particulier', site_city: 'Wavre', services: ['SC', 'SPRE'] };
  assert.ok(validateDealEdit(dealEditPatch({ ...base, owner_id: '' })).owner_id);
  const locked = dealEditPatch({ ...base, amount_ht: '999' });
  assert.equal(locked.amount_ht, undefined);
  assert.deepEqual(locked.services, ['SC', 'SPRE']);
  const manual = dealEditPatch({ ...base, amount_ht: '1250,5', amount_editable: true });
  assert.equal(manual.amount_ht, 1250.5);
  assert.equal(manual.amount_origin, 'manual');
  assert.equal(manual.stage, undefined);
});
