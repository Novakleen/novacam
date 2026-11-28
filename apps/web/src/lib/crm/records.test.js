import test from 'node:test';
import assert from 'node:assert/strict';
import { dealsTouchedByRealContact } from './alerts.js';

const family = (s) => ({ nouveau: 'open', devis_envoye: 'open', signe: 'won', perdu: 'lost', parque: 'parked' }[s] || 'open');
const deals = [
  { id: 'open1', contact_id: 'c1', stage: 'devis_envoye' },
  { id: 'open2', contact_id: 'c1', stage: 'nouveau' },
  { id: 'lost', contact_id: 'c1', stage: 'perdu' },
  { id: 'won', contact_id: 'c1', stage: 'signe' },
  { id: 'other', contact_id: 'c2', stage: 'nouveau' },
];
const ids = (activity) => dealsTouchedByRealContact(deals, activity, family).map((d) => d.id);

test('CA-TAC-9 / CA-ACT-6: a real contact on the contact sheet (no deal_id) targets all OPEN deals of that contact', () => {
  assert.deepEqual(ids({ kind: 'whatsapp', contact_id: 'c1' }), ['open1', 'open2']);
});

test('an internal note does not target any deal', () => {
  assert.deepEqual(ids({ kind: 'note_internal', contact_id: 'c1' }), []);
});

test('a real contact logged on one deal does not target the contact’s other open deals', () => {
  assert.deepEqual(ids({ kind: 'call', contact_id: 'c1', deal_id: 'open1' }), ['open1']);
});
