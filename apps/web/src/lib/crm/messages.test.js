import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cadencePlan, cadenceTask, cadenceVars, chooseCadence, fillMessage, groupMessageTemplates, pickTemplate, smsSegments, unknownMessageVariables } from './messages.js';

const dir = new URL('../../../../../supabase/migrations/', import.meta.url);
const sql = fs.readFileSync(new URL(fs.readdirSync(dir).find((f) => f.endsWith('_crm_lot1_cadences.sql')), dir), 'utf8');
const seed = (re) => JSON.parse(sql.match(re)[1]);
const templates = seed(/jsonb_to_recordset\(\$seed\$(.*?)\$seed\$/s).map((t, i) => ({ id: `m${i}`, active: true, ...t }));
const settings = {
  syndic_threshold_ht: 3000,
  cadence_standard: seed(/set value = \$seed\$(.*?)\$seed\$::jsonb\s+where key = 'cadence_standard'/s),
  cadence_syndic: {
    steps: seed(/'steps', \$seed\$(.*?)\$seed\$/s),
    exit: { ...seed(/'exit', \$seed\$(.*?)\$seed\$/s), mode: 'before_meeting', days: 7 },
    no_meeting: seed(/'no_meeting', coalesce\(value->'no_meeting', \$seed\$(.*?)\$seed\$/s),
  },
};
const lists = [{ list: 'client_type', code: 'syndic', meta: { variant: 'syndic' } }, { list: 'client_type', code: 'particulier', meta: {} }];
const base = '2026-12-01';

test('CA-MOD-4 : 10 modèles × FR/NL/EN, variables connues, aucun prix', () => {
  assert.equal(templates.length, 30);
  const groups = groupMessageTemplates(templates);
  assert.equal(groups.length, 10);
  for (const g of groups) assert.deepEqual(Object.keys(g.langs).sort(), ['en', 'fr', 'nl'], g.code);
  for (const t of templates) {
    assert.deepEqual(unknownMessageVariables(`${t.subject || ''} ${t.body}`), [], `${t.code} ${t.language}`);
    assert.doesNotMatch(`${t.subject || ''} ${t.body}`, /€|\d+[.,]\d{2}/, `${t.code} ${t.language}`);
  }
  for (const code of ['relance_j3', 'appel_j8', 'sortie', 'syndic_dossier', 'syndic_appel', 'date_reunion']) assert.ok(pickTemplate(templates, code, 'nl'), code);
});

test('fillMessage / pickTemplate (repli FR) / cadenceVars', () => {
  assert.equal(fillMessage('Bonjour {{contact.prenom}} {{x}}', { 'contact.prenom': 'Camille' }), 'Bonjour Camille {{x}}');
  assert.equal(pickTemplate([{ code: 'a', language: 'fr', id: 1 }], 'a', 'en').id, 1);
  assert.equal(pickTemplate([{ code: 'a', language: 'fr', id: 1, active: false }], 'a', 'fr'), null);
  const v = cadenceVars({ quote: { number: 'D-2026-0001', validity_date: '2027-01-31' }, deal: { site_street: 'Rue Test', site_number: '3', site_postal_code: '5000', site_city: 'Namur', meeting_date: '2027-01-10' }, contact: { first_name: 'Jan', language: 'nl' }, owner: { full_name: 'Max Démo' } });
  assert.equal(v.adresse, 'Rue Test 3, 5000 Namur');
  assert.equal(v.date_reunion, '10/01/2027');
  assert.equal(v['owner.prenom'], 'Max');
  assert.equal(v._lang, 'nl');
});

test('SMS : segments GSM-7 et UCS-2', () => {
  assert.deepEqual(smsSegments('a'.repeat(160)), { encoding: 'GSM-7', units: 160, segments: 1 });
  assert.equal(smsSegments('a'.repeat(161)).segments, 2);
  assert.equal(smsSegments('€'.repeat(80)).units, 160);
  assert.equal(smsSegments('’'.repeat(70)).encoding, 'UCS-2');
  assert.equal(smsSegments('’'.repeat(71)).segments, 2);
});

test('CA-TAC-2 cadence Standard J+3 / J+8 / J+14, sortie à J+14', () => {
  const p = cadencePlan({ base, contact: { client_type: 'particulier' }, quote: { amount_ht: 10 }, settings, lists });
  assert.equal(p.cadence, 'standard');
  assert.deepEqual(p.steps.map((s) => s.due_date), ['2026-12-04', '2026-12-09', '2026-12-15']);
  assert.deepEqual(p.steps.map((s) => s.is_exit), [false, false, true]);
});

test('Cadence Syndic (Nova PO) : J+7, J+21, sortie J−7 avant la réunion ; étape après la sortie non créée', () => {
  const far = cadencePlan({ base, deal: { meeting_date: '2027-01-10' }, contact: { client_type: 'syndic' }, settings, lists });
  assert.equal(far.cadence, 'syndic');
  assert.deepEqual(far.steps.map((s) => [s.due_date, s.step.type, s.is_exit]), [['2026-12-08', 'email', false], ['2026-12-22', 'call', false], ['2027-01-03', 'email', true]]);
  const near = cadencePlan({ base, deal: { meeting_date: '2026-12-21' }, contact: { client_type: 'syndic' }, settings, lists });
  assert.deepEqual(near.steps.map((s) => s.due_date), ['2026-12-08', '2026-12-14']);
  const tomorrow = cadencePlan({ base, deal: { meeting_date: '2026-12-02' }, contact: { client_type: 'syndic' }, settings, lists });
  assert.deepEqual(tomorrow.steps.map((s) => [s.due_date, s.is_exit]), [['2026-12-01', true]]);
});

test('Syndic sans date de réunion : Standard + « Demander la date de réunion » ; seuil ; choix manuel', () => {
  const p = cadencePlan({ base, contact: { client_type: 'syndic' }, settings, lists });
  assert.equal(p.cadence, 'standard');
  assert.ok(p.ask);
  assert.equal(p.steps.length, 4);
  assert.deepEqual(p.steps.at(-1).step.title, 'Demander la date de réunion');
  assert.equal(chooseCadence({ contact: { client_type: 'particulier' }, quote: { amount_ht: 3000 }, settings, lists }), 'syndic');
  assert.equal(chooseCadence({ contact: { client_type: 'particulier' }, quote: { amount_ht: 2999 }, settings, lists }), 'standard');
  assert.equal(chooseCadence({ deal: { cadence: 'standard' }, contact: { client_type: 'syndic' }, settings, lists }), 'standard');
});

test('CA-TAC-11 tâche : texte figé dans la langue du contact', () => {
  const vars = cadenceVars({ quote: { number: 'D-2026-0001' }, deal: { name: 'Rue Test' }, contact: { first_name: 'Jan', language: 'nl' } });
  const task = cadenceTask(settings.cadence_syndic.steps[0], { templates, vars });
  assert.equal(task.type, 'email');
  assert.match(task.message_body, /Jan/);
  assert.doesNotMatch(task.message_body, /\{\{/);
  assert.equal(templates.find((t) => t.id === task.message_template_id).language, 'nl');
});

test('écran 13 : « Utilisé par » suit les paramètres de cadence', async () => {
  const { messageUsage } = await import('./messages.js');
  const all = { ...settings, cadence_closing: { days: 7, template: 'cloture_pas_de_reponse' } };
  assert.deepEqual(messageUsage('sortie', all), ['Standard (J+14)', 'Syndic (J−7 avant réunion)']);
  assert.deepEqual(messageUsage('date_reunion', all), ['Syndic sans date de réunion']);
  assert.deepEqual(messageUsage('cloture_pas_de_reponse', all), ['Après la sortie (J+7)']);
  assert.deepEqual(messageUsage('prolonger_relancer', all, 'alerte'), ['Alertes devis (sous-lot 1.6)']);
});
