import test from 'node:test';
import assert from 'node:assert/strict';
import { companyPayload, findCompanyDuplicates, formatVat, matchCompany, normalizeVat, validateCompany } from './companies.js';

test('CA-ENT-1: Belgian VAT numbers are validated (mod 97) and normalized', () => {
  assert.deepEqual(normalizeVat('BE 0123.456.749'), { value: 'BE0123456749' });
  assert.deepEqual(normalizeVat('0123456749'), { value: 'BE0123456749' });
  assert.deepEqual(normalizeVat('123456749'), { value: 'BE0123456749' });
  assert.deepEqual(normalizeVat(''), { value: null });
  assert.ok(normalizeVat('BE0123456789').error, 'bad check digits');
  assert.ok(normalizeVat('BE2123456749').error, 'must start with 0 or 1');
  assert.ok(normalizeVat('FR123').error);
  assert.equal(formatVat('BE0123456749'), 'BE 0123.456.749');
});

test('CA-ENT-1: a company needs a name', () => {
  const { payload, vatError } = companyPayload({ name: '  ', vat_number: 'x' });
  const errors = validateCompany(payload, vatError);
  assert.ok(errors.name);
  assert.ok(errors.vat_number);
  const ok = companyPayload({ name: 'Syndic Démo', domain: 'https://www.Demo.be/contact' });
  assert.deepEqual(validateCompany(ok.payload, ok.vatError), {});
  assert.equal(ok.payload.domain, 'www.demo.be');
});

test('CA-ENT-2: same VAT is blocking, same name + postal code warns', () => {
  const existing = [{ id: '1', name: 'Syndic Démo', vat_number: 'BE0123456749', postal_code: '1000' }];
  const vat = findCompanyDuplicates(companyPayload({ name: 'Autre', vat_number: '0123.456.749' }).payload, existing);
  assert.equal(vat.blocking, true);
  const name = findCompanyDuplicates(companyPayload({ name: 'syndic démo ', postal_code: '1000' }).payload, existing);
  assert.equal(name.blocking, false);
  assert.deepEqual(name.matches[0].reasons, ['name_postal']);
  assert.equal(findCompanyDuplicates(companyPayload({ name: 'Syndic Démo', postal_code: '1000' }).payload, existing, '1').matches.length, 0);
});

test('matchCompany searches name, city and VAT with or without dots', () => {
  const c = { name: 'Syndic Démo', city: 'Namur', vat_number: 'BE0123456749' };
  assert.ok(matchCompany(c, { q: 'démo' }));
  assert.ok(matchCompany(c, { q: '0123.456' }));
  assert.ok(!matchCompany(c, { q: 'liège' }));
  assert.ok(!matchCompany({ ...c, archived_at: 'x' }, {}));
});

test('companies list: contact count, deal count, signed € (company or linked contact, no double count)', async () => {
  const { companyAggregates } = await import('./companies.js');
  const family = (s) => (s === 'signe' ? 'won' : 'open');
  const agg = companyAggregates(
    [{ contact_id: 'c1', company_id: 'e1' }, { contact_id: 'c2', company_id: 'e1' }],
    [
      { contact_id: 'c1', company_id: 'e1', stage: 'signe', amount_ht: 1000 },
      { contact_id: 'c2', company_id: null, stage: 'nouveau', amount_ht: 500 },
      { contact_id: 'c9', company_id: 'e2', stage: 'signe', amount_ht: 300, is_test: true },
    ],
    family,
  );
  assert.deepEqual(agg.e1, { contacts: 2, deals: 2, signed: 1000 });
  assert.deepEqual(agg.e2, { contacts: 0, deals: 1, signed: 0 });
});
