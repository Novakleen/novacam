import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  PENDING, SETTING_KEYS, crmRoleFor, isPending, missingSettingKeys, parseOptionalNumber,
  settingsFromRows, validateCadenceSteps, normalizeSettingsDraft, changedSettings, validateDiscountTiers, validateLossReason,
  validateSyndicExit,
} from './settings.js';

// Fichiers trouvés par suffixe : le préfixe de version change à l'application en prod.
const dir = new URL('../../../../../supabase/migrations/', import.meta.url);
const read = (suffix) => fs.readFileSync(new URL(fs.readdirSync(dir).find((f) => f.endsWith(suffix)), dir), 'utf8');
const migration = read('_crm_lot1_foundation.sql');
const cadences = read('_crm_lot1_cadences.sql');
const dashboard = read('_crm_lot1_dashboard.sql');
const KEYS_15 = ['cadence_closing', 'insurance_policy']; // ajoutés par 1.5
const KEYS_16 = ['dashboard_baseline', 'dashboard_target_per_quote']; // ajoutés par 1.6
const LATER_KEYS = [...KEYS_15, ...KEYS_16];

test('CA-PAR-1: every § 11.1 parameter is seeded by the migrations', () => {
  for (const key of SETTING_KEYS) assert.match(KEYS_15.includes(key) ? cadences : KEYS_16.includes(key) ? dashboard : migration, new RegExp(`\\('${key}',`), key);
});

test('1.6: dashboard baseline and target seeded EMPTY (no amount in the repo)', () => {
  const seeded = {};
  for (const [, key, value] of dashboard.matchAll(/\('(dashboard_[a-z_]+)', '([^']*)'\)/g)) seeded[key] = JSON.parse(value);
  assert.equal(seeded.dashboard_target_per_quote, null);
  assert.deepEqual(Object.values(seeded.dashboard_baseline), [null, null, null, null, null]);
  assert.doesNotMatch(dashboard, /\d\s?€|310|293|119[ .]?098/);
});

test('1.6: baseline entered by the admin is normalized; invalid numbers rejected', () => {
  const ok = normalizeSettingsDraft({ dashboard_baseline: { value: '12,5', quotes: '10', amount_ht: '', period: ' P ', old_value: null } });
  assert.deepEqual(ok.values.dashboard_baseline, { period: 'P', value: 12.5, quotes: 10, amount_ht: null, old_value: null });
  assert.ok(normalizeSettingsDraft({ dashboard_baseline: { quotes: '1.5' } }).errors.dashboard_baseline);
  assert.equal(normalizeSettingsDraft({ dashboard_target_per_quote: '' }).values.dashboard_target_per_quote, null);
});

test('1.5: syndic cadence prefilled, insurance policy seeded', () => {
  assert.match(cadences, /"day": 7, "type": "email", "title": "Dossier bien reçu \? Questions avant la réunion"/);
  assert.match(cadences, /"day": 21, "type": "call"/);
  assert.match(cadences, /\('insurance_policy', '"011\.901\.262\.092"'\)/);
  assert.doesNotMatch(cadences, /\d\s?€/);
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
  assert.equal(Object.keys(seeded).length, SETTING_KEYS.length - LATER_KEYS.length);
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
  assert.deepEqual(validateSyndicExit({ mode: PENDING, days: 7 }).exit, { mode: PENDING, days: null, type: 'email', title: '' });
  assert.deepEqual(validateSyndicExit({ mode: 'after_send', days: 30, title: 'Sortie', template: 'sortie' }).exit, { mode: 'after_send', days: 30, type: 'email', title: 'Sortie', template: 'sortie' });
  assert.ok(validateSyndicExit({ mode: 'before_meeting', days: null }).errors.length);
  assert.equal(validateSyndicExit({ mode: 'before_meeting', days: 7, title: ' ' }).exit.title, 'Message de sortie');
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
  // État après 1.5 : cadences préremplies, nouveaux paramètres.
  const seed = (re) => JSON.parse(cadences.match(re)[1]);
  seeded.cadence_standard = seed(/set value = \$seed\$(.*?)\$seed\$::jsonb\s+where key = 'cadence_standard'/s);
  seeded.cadence_syndic = {
    steps: seed(/'steps', \$seed\$(.*?)\$seed\$/s),
    exit: { ...seed(/'exit', \$seed\$(.*?)\$seed\$/s), ...seeded.cadence_syndic.exit },
    no_meeting: seed(/'no_meeting', coalesce\(value->'no_meeting', \$seed\$(.*?)\$seed\$/s),
  };
  seeded.cadence_closing = seed(/'cadence_closing', \$seed\$(.*?)\$seed\$/s);
  Object.assign(seeded, { insurance_policy: '011.901.262.092' });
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
  assert.deepEqual(values.cadence_syndic.exit, { mode: 'after_send', days: 30, type: 'email', title: 'Message de sortie' });
  assert.deepEqual(values.out_of_zone.countries, ['BE', 'NL']);
  assert.deepEqual(values.discount_tiers.map((t) => t.max_pct), [0, 5]);
});

test('1.5: cadence settings keep templates, no-meeting task and closing; insurance trimmed', () => {
  const draft = {
    pricing_mode: 'ferme', deposit: { allowed: 'no' }, discount_tiers: [{ label: 'Bonus', max_pct: 0 }],
    cadence_standard: [{ day: 3, type: 'email', title: 'R1', template: 'relance_j3' }],
    cadence_syndic: { steps: [{ day: 7, type: 'email', title: 'S1', template: 'syndic_dossier' }], exit: { mode: 'before_meeting', days: 7, type: 'email', title: 'Sortie', template: 'sortie' }, no_meeting: { day: 0, type: 'email', title: 'Date ?', template: 'date_reunion' } },
    cadence_closing: { days: 7, type: 'call', title: 'Clôture ?' },
    insurance_policy: '  ',
  };
  const { values, errors } = normalizeSettingsDraft(draft);
  assert.deepEqual(errors, {});
  assert.equal(values.cadence_standard[0].template, 'relance_j3');
  assert.equal(values.cadence_syndic.steps[0].template, 'syndic_dossier');
  assert.equal(values.cadence_syndic.exit.template, 'sortie');
  assert.deepEqual(values.cadence_syndic.no_meeting, { day: 0, type: 'email', title: 'Date ?', template: 'date_reunion' });
  assert.deepEqual(values.cadence_closing, { days: 7, type: 'call', title: 'Clôture ?' });
  assert.equal(values.insurance_policy, null);
  assert.ok(normalizeSettingsDraft({ ...draft, cadence_closing: { days: -1, title: 'x' } }).errors.cadence_closing);
});
