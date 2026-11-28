import test from 'node:test';
import assert from 'node:assert/strict';
import { activityPayload, canDeleteActivity, canEditActivity, filterTimeline, systemEventText } from './activities.js';

test('CA-ACT-1: note, call, e-mail, SMS and WhatsApp are logged with their links', () => {
  const links = { contact_id: 'c1', company_id: null };
  for (const kind of ['note_contact', 'note_internal', 'email', 'sms', 'whatsapp']) {
    const { errors, payload } = activityPayload({ kind, body: 'texte' }, links);
    assert.deepEqual(errors, {}, kind);
    assert.equal(payload.contact_id, 'c1');
  }
  const call = activityPayload({ kind: 'call', direction: 'in', duration_min: '4,5', result: 'answered' }, links);
  assert.deepEqual(call.errors, {});
  assert.deepEqual(call.payload.meta, { direction: 'in', result: 'answered', duration_min: 4.5 });
  assert.ok(activityPayload({ kind: 'note_contact', body: ' ' }, links).errors.body);
  assert.ok(activityPayload({ kind: 'system', body: 'x' }, links).errors.kind, 'system events are not manual');
  assert.ok(activityPayload({ kind: 'sms', body: 'x' }, {}).errors.links);
});

test('CA-ACT-3: system events cannot be edited or deleted; notes by author or admin', () => {
  const sys = { kind: 'system', author_id: 'u1' };
  assert.equal(canDeleteActivity(sys, { userId: 'u1', isAdmin: true }), false);
  assert.equal(canEditActivity(sys), false);
  const note = { kind: 'note_internal', author_id: 'u1' };
  assert.equal(canDeleteActivity(note, { userId: 'u1', isAdmin: false }), true);
  assert.equal(canDeleteActivity(note, { userId: 'u2', isAdmin: false }), false);
  assert.equal(canDeleteActivity(note, { userId: 'u2', isAdmin: true }), true);
});

test('CA-ACT-4/5: timeline filters by type and period, pinned first then newest', () => {
  const now = new Date('2026-11-28T12:00:00Z');
  const items = [
    { id: 'old', kind: 'call', occurred_at: '2026-09-01T10:00:00Z' },
    { id: 'new', kind: 'note_contact', occurred_at: '2026-11-27T10:00:00Z' },
    { id: 'pin', kind: 'note_internal', occurred_at: '2026-10-01T10:00:00Z', pinned: true },
  ];
  assert.deepEqual(filterTimeline(items, {}, now).map((a) => a.id), ['pin', 'new', 'old']);
  assert.deepEqual(filterTimeline(items, { kind: 'call' }, now).map((a) => a.id), ['old']);
  assert.deepEqual(filterTimeline(items, { period: '30' }, now).map((a) => a.id), ['new']);
});

test('system event texts', () => {
  assert.equal(systemEventText({ meta: { event: 'stage_change', from: 'nouveau', to: 'perdu' } }), 'Étape : nouveau → perdu');
  assert.match(systemEventText({ meta: { event: 'contact_merged', absorbed_name: 'Lou T' } }), /Lou T/);
});

test('1.5 : événements de cadence', async () => {
  const { systemEventText: text } = await import('./activities.js');
  assert.equal(text({ meta: { event: 'cadence_started', cadence: 'syndic', tasks: 3, number: 'D-2026-0001', exit_date: '2027-01-03' } }), 'Cadence Syndic démarrée (devis D-2026-0001) : 3 tâches · sortie le 03/01/2027');
  assert.match(text({ meta: { event: 'cadence_started', cadence: 'standard', tasks: 4, ask_meeting: true } }), /date de réunion à demander/);
  assert.equal(text({ meta: { event: 'cadence_stopped', channel: 'call', cancelled: 2 } }), 'Cadence arrêtée : réponse reçue (Appel) · 2 tâches annulées');
});
