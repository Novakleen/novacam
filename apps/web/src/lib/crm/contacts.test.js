import test from 'node:test';
import assert from 'node:assert/strict';
import {
  contactDisplayName, contactPayload, findContactDuplicates, formatPhone, matchContact, normalizePhone, validateContact,
} from './contacts.js';

test('CA-CON-4: Belgian phone numbers are stored E.164 and shown readable', () => {
  assert.equal(normalizePhone('0471 23 45 67'), '+32471234567');
  assert.equal(normalizePhone('0471/23.45.67'), '+32471234567');
  assert.equal(normalizePhone('0032 2 123 45 67'), '+3221234567');
  assert.equal(normalizePhone('+31 6 12345678'), '+31612345678');
  assert.equal(normalizePhone(''), null);
  assert.equal(formatPhone('+32471234567'), '+32 471 23 45 67');
  assert.equal(formatPhone('+3221234567'), '+32 2 123 45 67');
  assert.equal(formatPhone('+3210123456'), '+32 10 12 34 56');
  assert.equal(formatPhone('+31612345678'), '+31612345678');
});

const lists = { language: ['fr', 'nl', 'en'], client_type: ['particulier', 'syndic'], contact_status: ['prospect', 'client'], source: ['direct'] };

test('CA-CON-1: a contact needs a first or last name and an e-mail or phone', () => {
  assert.deepEqual(validateContact(contactPayload({ first_name: 'Jan', email: 'JAN@Example.be ' }), lists), {});
  assert.ok(validateContact(contactPayload({ email: 'a@b.be' }), lists).name);
  assert.ok(validateContact(contactPayload({ last_name: 'Peeters' }), lists).contact);
  assert.deepEqual(validateContact(contactPayload({ last_name: 'Peeters', phone: '0471 23 45 67' }), lists), {});
  assert.ok(validateContact(contactPayload({ first_name: 'x', email: 'pas-un-mail' }), lists).email);
});

test('CA-CON-2: closed lists and normalized payload', () => {
  const p = contactPayload({ first_name: ' Jan ', email: 'JAN@EX.BE', client_type: 'robot' });
  assert.equal(p.first_name, 'Jan');
  assert.equal(p.email, 'jan@ex.be');
  assert.equal(p.status, 'prospect');
  assert.equal(p.language, 'fr');
  assert.ok(validateContact(p, lists).client_type);
});

test('CA-CON-3: duplicates by e-mail (blocking), phone and name + postal code (warnings)', () => {
  const existing = [
    { id: '1', first_name: 'Jan', last_name: 'Peeters', email: 'jan@ex.be', phone: '+32471234567', postal_code: '1000' },
    { id: '2', first_name: 'Lou', last_name: 'T', email: 'lou@ex.be', phone: null, postal_code: '1300', merged_into: '9' },
  ];
  const byEmail = findContactDuplicates(contactPayload({ first_name: 'X', email: 'JAN@ex.be' }), existing);
  assert.equal(byEmail.blocking, true);
  assert.deepEqual(byEmail.matches[0].reasons, ['email']);
  const byPhone = findContactDuplicates(contactPayload({ first_name: 'X', phone: '0471 23 45 67' }), existing);
  assert.equal(byPhone.blocking, false);
  assert.deepEqual(byPhone.matches[0].reasons, ['phone']);
  const byName = findContactDuplicates(contactPayload({ first_name: 'jan', last_name: 'PEETERS', phone: '0470000000', postal_code: '1000' }), existing);
  assert.deepEqual(byName.matches[0].reasons, ['name_postal']);
  assert.equal(findContactDuplicates(contactPayload({ first_name: 'Lou', email: 'lou@ex.be' }), existing).matches.length, 0, 'merged contacts ignored');
  assert.equal(findContactDuplicates(contactPayload({ first_name: 'Jan', email: 'jan@ex.be' }), existing, '1').matches.length, 0, 'self excluded');
});

test('CA-REC-1: search by name fragment, e-mail, phone with or without spaces, address', () => {
  const c = { first_name: 'Jan', last_name: 'Voorbeeld', email: 'jan@syndic.be', phone: '+32471234567', street: 'Rue de l\u2019Exemple', city: 'Wavre', postal_code: '1300' };
  for (const q of ['voorb', 'jan voor', 'syndic.be', '0471 23 45 67', '0471234567', '471 23', 'exemple', 'wavre', '1300']) {
    assert.ok(matchContact(c, { q }), q);
  }
  assert.ok(!matchContact(c, { q: 'peeters' }));
  assert.ok(!matchContact(c, { q: '0499' }));
});

test('CA-CON-8: archived contacts are hidden by default and found with the archived filter', () => {
  const c = { first_name: 'A', archived_at: '2026-11-28T10:00:00Z' };
  assert.ok(!matchContact(c, {}));
  assert.ok(matchContact(c, { archived: 'only' }));
  assert.ok(!matchContact({ first_name: 'B' }, { archived: 'only' }));
  assert.ok(!matchContact({ first_name: 'C', merged_into: 'x' }, { archived: 'all' }));
});

test('contactDisplayName', () => {
  assert.equal(contactDisplayName({ first_name: 'Jan', last_name: 'P' }), 'Jan P');
  assert.equal(contactDisplayName({ email: 'a@b.be' }), 'a@b.be');
});
