import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  PENDING, SETTING_KEYS, crmRoleFor, isPending, missingSettingKeys, parseOptionalNumber,
  settingsFromRows, validateCadenceSteps, normalizeSettingsDraft, changedSettings, validateDiscountTiers, validateLossReason,
  validateSyndicExit,
} from './settings.js';

const migration = fs.readFileSync(
  new URL('../../../../../supabase/migrations/20261128140000_crm_lot1_foundation.sql', import.meta.url),
  'utf8',
);

test('CA-PAR-1: every § 11.1 parameter is seeded by the migration', () => {
  for (const key of SETTING_KEYS) assert.match(migration, new RegExp(`\\('${key}',`), key);
});

test('CA-PAR-2: v2.2 initial values, only tolerance and gutter prices empty', () => {
  const seeded = {};
  for (const [, key, value] of migration.slice(migration.indexOf('insert into public.crm_settings')).matchAll(/\('([a-z_]+)', '([^']*)'\)/g)) seeded[key] = JSON.parse(value);
  // v2.2 : seuls la tolérance % et les deux prix gouttières restent vides.
  for (const key of ['measure_tolerance_pct', 'gutter_price_high', 'gutter_price_accessible']) {
    assert.equal(seeded[key], null, key);
  }
  assert.equal(seeded.default_validity_days, 90);
  assert.equal(seeded.pricing_mode, 'ferme');
  assert.equal(seeded.payment_delay_days, 7);
  assert.deepEqual(seeded.deposit, { allowed: 'no', pct: null });
  assert.equal(seeded.third_formula.enabled, false);
  assert.equal(Object.keys(seeded).length, SETTING_KEYS.length);
  // Déjà tranchés, préremplis et éditables.
  assert.deepEqual(seeded.cadence_standard.map((s) => s.day), [3, 8, 14]);
  assert.equal(seeded.dormant_days, 14);
  assert.equal(seeded.validity_alert_days, 7);
  assert.equal(seeded.ready_unsent_hours, 48);
  assert.deepEqual(seeded.discount_tiers, [{ tier: 0, label: 'Bonus sans baisse de prix', max_pct: 0 }]);
  // Valeurs initiales décidées par Chief KOOK (28/11).
  assert.deepEqual(seeded.cadence_syndic.exit, { mode: 'before_meeting', days: 7 });
  assert.equal(seeded.tt_proposal.moment, 'after_site_check');
  assert.deepEqual(seeded.out_of_zone.countries, ['BE']);
});

test('loss reasons: « Autre » active with required comment, DQ classes, import-only reason hidden', () => {
  assert.match(migration, /'loss_reason', 'autre', 'Autre', 110, true, '\{"class":"KEEP","requires":"comment"\}'/);
  assert.match(migration, /'loss_reason', 'hors_zone', 'Hors zone', 90, true, '\{"class":"DQ"/);
  assert.match(migration, /'loss_reason', 'doublon', [^)]*"class":"DQ","exclude_kpi":true/);
  assert.match(migration, /'loss_reason', 'timing', [^)]*"requires":"reopen_date"/);
  assert.match(migration, /'loss_reason', 'concurrent', [^)]*"requires":"competitor"/);
  assert.ok(migration.includes("'import_non_renseigne', 'Non renseigné (import)', 900, false"));
});

test('settingsFromRows / missingSettingKeys', () => {
  const settings = settingsFromRows([{ key: 'dormant_days', value: 14 }]);
  assert.equal(settings.dormant_days, 14);
  assert.equal(missingSettingKeys(settings).length, SETTING_KEYS.length - 1);
});

test('parseOptionalNumber: empty means null, comma decimals, rejects junk', () => {
  assert.deepEqual(parseOptionalNumber(''), { value: null });
  assert.deepEqual(parseOptionalNumber('7,5'), { value: 7.5 });
  assert.ok(parseOptionalNumber('abc').error);
  assert.ok(parseOptionalNumber('2.5', { integer: true }).error);
  assert.ok(parseOptionalNumber('-1').error);
});

test('isPending', () => {
  assert.ok(isPending(null));
  assert.ok(isPending(PENDING));
  assert.ok(isPending({ mode: 'before_meeting', days: null }));
  assert.ok(!isPending({ mode: 'before_meeting', days: 7 }));
  assert.ok(!isPending(30));
});

test('validateCadenceSteps sorts steps and allows one exit step', () => {
  const { errors, steps } = validateCadenceSteps([
    { day: 8, type: 'call', title: 'b' },
    { day: 3, type: 'email', title: 'a' },
  ]);
  assert.deepEqual(errors, []);
  assert.deepEqual(steps.map((s) => s.day), [3, 8]);
  assert.ok(validateCadenceSteps([{ day: 1, type: 'email', title: 'x', exit: true }, { day: 2, type: 'email', title: 'y', exit: true }]).errors.length);
  assert.ok(validateCadenceSteps([{ day: 1.5, type: 'fax', title: '' }]).errors.length >= 3);
});

test('CA-PAR-5: syndic exit « à confirmer » keeps no hidden value', () => {
  assert.deepEqual(validateSyndicExit({ mode: PENDING, days: 7 }).exit, { mode: PENDING, days: null });
  assert.deepEqual(validateSyndicExit({ mode: 'after_send', days: 30 }).exit, { mode: 'after_send', days: 30 });
  assert.ok(validateSyndicExit({ mode: 'before_meeting', days: null }).errors.length);
});

test('discount tiers keep tier 0 and increasing caps', () => {
  assert.deepEqual(validateDiscountTiers([{ tier: 0, max_pct: 0 }, { tier: 1, max_pct: 5 }]).errors, []);
  assert.ok(validateDiscountTiers([{ tier: 1, max_pct: 5 }]).errors.length);
  assert.ok(validateDiscountTiers([{ tier: 0, max_pct: 0 }, { tier: 1, max_pct: 10 }, { tier: 2, max_pct: 5 }]).errors.length);
});

test('CA-PER-6: admin adds a loss reason with a class', () => {
  const ok = validateLossReason({ label: 'Budget gelé', meta: { class: 'HOLD' } }, [{ code: 'prix' }]);
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.code, 'budget_gele');
  assert.ok(validateLossReason({ label: 'Prix', meta: { class: 'HOLD' } }, [{ code: 'prix' }]).errors.length);
  assert.ok(validateLossReason({ label: 'X', meta: {} }).errors.length);
});

test('roles map onto existing profiles (no account created)', () => {
  assert.equal(crmRoleFor('Admin'), 'admin');
  assert.equal(crmRoleFor('Manager'), 'commercial');
  assert.equal(crmRoleFor('Member'), null);
  assert.equal(crmRoleFor('Viewer'), null);
});

test('normalizeSettingsDraft: seeded values round-trip without changes', () => {
  const seeded = {};
  for (const [, key, value] of migration.slice(migration.indexOf('insert into public.crm_settings')).matchAll(/\('([a-z_]+)', '([^']*)'\)/g)) seeded[key] = JSON.parse(value);
  const { values, errors } = normalizeSettingsDraft(seeded);
  assert.deepEqual(errors, {});
  assert.deepEqual(changedSettings(seeded, values), {});
});

test('normalizeSettingsDraft: parses text inputs and reports errors per key', () => {
  const { values, errors } = normalizeSettingsDraft({
    default_validity_days: '90',
    gutter_price_high: '6,60',
    dormant_days: '14.5',
    third_formula: { enabled: true, label: '' },
    cadence_standard: [{ day: 3, type: 'email', title: 'J+3' }],
    cadence_syndic: { steps: [], exit: { mode: 'after_send', days: 30 } },
    out_of_zone: { countries: 'be, nl', communes: '' },
    discount_tiers: [{ label: 'Bonus', max_pct: '0' }, { label: 'P1', max_pct: '5' }],
  });
  assert.equal(values.default_validity_days, 90);
  assert.equal(values.gutter_price_high, 6.6);
  assert.ok(errors.dormant_days);
  assert.ok(errors.third_formula);
  assert.deepEqual(values.cadence_syndic.exit, { mode: 'after_send', days: 30 });
  assert.deepEqual(values.out_of_zone.countries, ['BE', 'NL']);
  assert.deepEqual(values.discount_tiers.map((t) => t.max_pct), [0, 5]);
});
