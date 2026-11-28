import test from 'node:test';
import assert from 'node:assert/strict';
import { daysWithoutContact, dormantDeals, dueTasks, expiringQuotes, hasNextAction, postponeDate, readyUnsent, stageAlerts } from './alerts.js';

const FAMILY = { nouveau: 'open', devis_envoye: 'open', signe: 'won', perdu: 'lost' };
const family = (s) => FAMILY[s] || 'open';
const now = new Date('2026-11-28T10:00:00Z');

test('CA-TAC-8: due or overdue todo tasks of the owner, sorted by due date then amount', () => {
  const tasks = [
    { id: 1, status: 'todo', due_date: '2026-11-28', owner_id: 'u', deal_id: 'small' },
    { id: 2, status: 'todo', due_date: '2026-11-28', owner_id: 'u', deal_id: 'big' },
    { id: 3, status: 'todo', due_date: '2026-11-20', owner_id: 'u' },
    { id: 4, status: 'todo', due_date: '2026-11-29', owner_id: 'u' },
    { id: 5, status: 'done', due_date: '2026-11-20', owner_id: 'u' },
    { id: 6, status: 'todo', due_date: '2026-11-20', owner_id: 'v' },
  ];
  const dealsById = { small: { amount_ht: 1 }, big: { amount_ht: 2 } };
  assert.deepEqual(dueTasks(tasks, { ownerId: 'u', today: '2026-11-28', dealsById }).map((t) => t.id), [3, 2, 1]);
  assert.equal(dueTasks(tasks, { today: '2026-11-28', dealsById }).length, 4);
});

test('CA-TAC-9 / CA-ACT-6: dormant = open, no real contact for more than N days', () => {
  const deals = [
    { id: 'a', stage: 'nouveau', last_real_contact_at: '2026-11-01T00:00:00Z' },
    { id: 'b', stage: 'nouveau', last_real_contact_at: '2026-11-27T00:00:00Z' },
    { id: 'c', stage: 'signe', last_real_contact_at: '2026-10-01T00:00:00Z' },
    { id: 'd', stage: 'nouveau', created_at: '2026-10-01T00:00:00Z' },
  ];
  assert.deepEqual(dormantDeals(deals, family, 14, now).map((d) => d.id), ['d', 'a']);
  assert.equal(daysWithoutContact(deals[0], now), 27);
  assert.equal(daysWithoutContact({ created_at: '2026-11-27T10:00:00Z' }, now), 1);
});

test('CA-TAC-10: next action = a todo task due today or later', () => {
  const tasks = [{ deal_id: 'a', status: 'todo', due_date: '2026-11-27' }, { deal_id: 'b', status: 'todo', due_date: '2026-11-28' }, { deal_id: 'c', status: 'done', due_date: '2026-12-01' }];
  assert.equal(hasNextAction('a', tasks, '2026-11-28'), false);
  assert.equal(hasNextAction('b', tasks, '2026-11-28'), true);
  assert.equal(hasNextAction('c', tasks, '2026-11-28'), false);
});

test('CA-TRA-12 / CA-TRA-13: probably won, stage to update', () => {
  const deals = [
    { id: 1, stage: 'devis_envoye', intervention_date: '2026-12-10', stage_changed_at: '2026-11-10T00:00:00Z' },
    { id: 2, stage: 'decision', intervention_date: '2026-12-10', stage_changed_at: '2026-11-25T00:00:00Z' },
    { id: 3, stage: 'decision', intervention_date: null, stage_changed_at: '2026-10-01T00:00:00Z' },
    { id: 4, stage: 'planifie', intervention_date: '2026-11-27' },
    { id: 5, stage: 'planifie', intervention_date: '2026-11-28' },
    { id: 6, stage: 'planifie', intervention_date: '2026-11-01', is_test: true },
  ];
  const out = stageAlerts(deals, { delayDays: 7, today: '2026-11-28', now });
  assert.deepEqual(out.map((a) => [a.deal.id, a.rule]), [[1, 'TRA-12'], [4, 'TRA-13']]);
  assert.equal(stageAlerts(deals, { delayDays: 2, today: '2026-11-28', now }).length, 3);
});

test('CA-TDB-6: ready quote not sent for more than 48 h', () => {
  const quotes = [
    { status: 'pret', ready_at: '2026-11-25T09:00:00Z', updated_at: '2026-11-28T09:00:00Z' },
    { status: 'pret', ready_at: '2026-11-27T09:00:00Z' },
    { status: 'pret', updated_at: '2026-11-20T09:00:00Z' },
    { status: 'envoye', ready_at: null, updated_at: '2026-11-01T00:00:00Z' },
  ];
  assert.equal(readyUnsent(quotes, 48, now).length, 2);
});

test('expiring quotes and postpone', () => {
  const quotes = [{ status: 'envoye', validity_date: '2026-12-03' }, { status: 'envoye', validity_date: '2026-12-10' }, { status: 'accepte', validity_date: '2026-12-01' }];
  assert.equal(expiringQuotes(quotes, 7, '2026-11-28').length, 1);
  assert.equal(postponeDate({ due_date: '2026-11-20' }, '2026-11-28'), '2026-11-29');
  assert.equal(postponeDate({ due_date: '2026-12-05' }, '2026-11-28', 2), '2026-12-07');
});
