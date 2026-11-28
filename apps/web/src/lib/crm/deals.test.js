import test from 'node:test';
import assert from 'node:assert/strict';
import { dealPayload, signedTotal, suggestDealName, validateDealCreate } from './deals.js';

test('CA-ENT-5 / CA-TRA-1: deal creation requires contact, owner, type, source and an address or town', () => {
  const errors = validateDealCreate(dealPayload({}));
  for (const key of ['contact_id', 'owner_id', 'prestation_type', 'source', 'segment', 'site', 'name']) assert.ok(errors[key], key);
  const ok = dealPayload({
    name: 'Rue Test 1 – 120 m² – Toiture', contact_id: 'c', company_id: 'co', owner_id: 'u',
    prestation_type: 'toiture', source: 'direct', segment: 'particulier', site_city: 'Wavre', surface_m2: '120',
  });
  assert.deepEqual(validateDealCreate(ok), {});
  assert.equal(ok.stage, 'nouveau');
  assert.equal(ok.surface_m2, 120);
  assert.ok(validateDealCreate({ ...ok, surface_m2: -3 }).surface_m2);
});

test('deal name is generated as « adresse – surface m² – type »', () => {
  assert.equal(
    suggestDealName({ site_street: 'Rue Test', site_number: '3', site_city: 'Wavre', surface_m2: '420', prestationLabel: 'Toiture' }),
    'Rue Test 3, Wavre – 420 m² – Toiture',
  );
  assert.equal(suggestDealName({ site_city: 'Namur' }), 'Namur');
});

test('CA-ENT-3: signed total counts won deals only, tests excluded', () => {
  const family = (s) => ({ signe: 'won', facture: 'won', perdu: 'lost' }[s] || 'open');
  const deals = [
    { stage: 'signe', amount_ht: '1000' },
    { stage: 'facture', amount_ht: 500.5 },
    { stage: 'perdu', amount_ht: 900 },
    { stage: 'signe', amount_ht: 100, is_test: true },
    { stage: 'nouveau', amount_ht: 50 },
  ];
  assert.equal(signedTotal(deals, family), 1500.5);
});
