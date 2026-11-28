// Dev-only fixture for /dev/crm-parametres: values are parsed from the migration seed,
// so the preview never carries its own copy of the commercial parameters.
import { quoteSnapshot, renderQuote, storedQuoteAmount } from './quotes.js';

// Fichiers trouvés par motif : le préfixe de version peut changer à l'application en prod.
const MIGRATIONS = import.meta.glob('../../../../../supabase/migrations/*_crm_lot1_{foundation,quotes,cadences,dashboard}.sql', { query: '?raw', import: 'default', eager: true });
const migration = (suffix) => Object.entries(MIGRATIONS).find(([path]) => path.endsWith(suffix))?.[1] || '';
const migrationSql = migration('_crm_lot1_foundation.sql');
const quotesSql = migration('_crm_lot1_quotes.sql');
const cadencesSql = migration('_crm_lot1_cadences.sql');
const dashboardSql = migration('_crm_lot1_dashboard.sql');

const settingsSql = migrationSql.slice(migrationSql.indexOf('insert into public.crm_settings'));
const listsSql = migrationSql.slice(
  migrationSql.indexOf('insert into public.crm_list_values'),
  migrationSql.indexOf('insert into public.crm_settings'),
);

const settings = {};
for (const [, key, value] of settingsSql.matchAll(/\('([a-z_]+)', '([^']*)'\)/g)) settings[key] = JSON.parse(value);
// Sous-lot 1.5 : cadences préremplies, nouveaux paramètres, modèles de messages.
const seed15 = (re) => {
  const m = cadencesSql.match(re);
  return m ? JSON.parse(m[1]) : undefined;
};
settings.cadence_standard = seed15(/set value = \$seed\$(.*?)\$seed\$::jsonb\s+where key = 'cadence_standard'/s) || settings.cadence_standard;
settings.cadence_syndic = {
  ...settings.cadence_syndic,
  steps: seed15(/'steps', \$seed\$(.*?)\$seed\$/s) || [],
  exit: { ...seed15(/'exit', \$seed\$(.*?)\$seed\$/s), ...settings.cadence_syndic?.exit },
  no_meeting: seed15(/'no_meeting', coalesce\(value->'no_meeting', \$seed\$(.*?)\$seed\$/s),
};
settings.cadence_closing = seed15(/'cadence_closing', \$seed\$(.*?)\$seed\$/s);
for (const [, key, value] of cadencesSql.matchAll(/\('(insurance_policy)', '([^']*)'\)/g)) settings[key] = JSON.parse(value);
// 1.6 : baseline et objectif du tableau de bord (vides par défaut).
for (const [, key, value] of dashboardSql.matchAll(/\('(dashboard_[a-z_]+)', '([^']*)'\)/g)) settings[key] = JSON.parse(value);
const messageTemplates = (seed15(/jsonb_to_recordset\(\$seed\$(.*?)\$seed\$/s) || []).map((m) => ({ id: `msg-${m.code}-${m.language}`, active: true, ...m }));

const lists = [];
const listPattern = /\('([a-z_]+)', '([A-Za-z0-9_]+)', '([^']*)', (\d+), (true|false), '([^']*)'\)/g;
for (const [, list, code, label, sort, active, meta] of listsSql.matchAll(listPattern)) {
  lists.push({ id: `${list}-${code}`, list, code, label, sort: Number(sort), active: active === 'true', meta: JSON.parse(meta) });
}

// Catalogue (sans prix) et modèles de devis : lus dans la migration du sous-lot 1.4.
const products = [];
const productPattern = /\('([A-Z0-9_]+)', '([a-z0-9_]+)', (null|[\d.]+), \$seed\$(.*?)\$seed\$::jsonb, \$seed\$(.*?)\$seed\$::jsonb\)/g;
for (const [, code, unit, tranche, names, descriptions] of quotesSql.matchAll(productPattern)) {
  products.push({ id: `prod-${code}`, code, unit, tranche_m2: tranche === 'null' ? null : Number(tranche), price_ht: null, names: JSON.parse(names), descriptions: JSON.parse(descriptions), active: true });
}
const templates = [];
for (const [, name, variant, blocks] of quotesSql.matchAll(/select '([^']+)', '(standard|syndic)', \$seed\$(.*?)\$seed\$::jsonb/gs)) {
  templates.push({ id: `tpl-${variant}`, name, variant, blocks: JSON.parse(blocks), version: 1, active: true });
}
// 1.5 : nouvelle version des modèles (textes validés, bloc 14 selon le mode de prix).
for (const [, blocks, variant] of cadencesSql.matchAll(/set blocks = \$seed\$(.*?)\$seed\$::jsonb\s+where variant = '(standard|syndic)'/gs)) {
  const tpl = templates.find((x) => x.variant === variant);
  if (tpl) Object.assign(tpl, { blocks: JSON.parse(blocks), version: 2 });
}

export const PREVIEW_CRM_SETTINGS = {
  settings,
  lists,
  messageTemplates,
  profiles: [
    { id: 'p1', full_name: 'Admin Démo', email: 'admin@example.test', role: 'Admin' },
    { id: 'p2', full_name: 'Commercial Démo', email: 'commercial@example.test', role: 'Manager' },
    { id: 'p3', full_name: 'Terrain Démo', email: 'terrain@example.test', role: 'Member' },
  ],
};

const daysAgo = (n, hour = 10) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};
const dayIso = (n) => daysAgo(-n).slice(0, 10);
const contact = (id, first, last, extra) => ({
  id, first_name: first, last_name: last, country: 'BE', language: 'fr', status: 'prospect', owner_id: 'p1', do_not_contact: false,
  archived_at: null, merged_into: null, hubspot_id: null, created_at: daysAgo(40), ...extra,
});

const deal = (id, name, contactId, stage, extra = {}) => {
  const { created = 10, contact: lastContact, ...rest } = extra;
  return {
    id, name, contact_id: contactId, company_id: null, owner_id: 'p1', stage, pipeline: 'prospects', prestation_type: 'toiture', source: 'paid_social',
    segment: 'particulier', services: [], site_country: 'BE', site_city: 'Bruxelles', amount_ht: null, amount_origin: null, is_test: false,
    loss_reason: null, loss_class: null, loss_comment: null, loss_unconfirmed: false, reopen_date: null, wake_date: null, intervention_date: null,
    created_at: daysAgo(created), last_real_contact_at: lastContact === undefined ? null : daysAgo(lastContact), ...rest,
  };
};

// Lignes de devis fictives : PU factice de 1 € partout (dépôt public, aucun prix plausible).
const FAKE_PU = 1;
const pline = (code, qty, extra = {}) => {
  const p = products.find((x) => x.code === code) || { names: { fr: code, nl: code, en: code }, descriptions: {}, unit: 'piece' };
  return { id: `l-${code}-${qty}`, product_id: p.id || null, code, labels: p.names, descriptions: p.descriptions, unit: p.unit, tranche_m2: p.tranche_m2 ?? null, qty, unit_price: FAKE_PU, discount: null, ...extra };
};
const roof = [pline('SC', 9), pline('SPRE', 9)];
const quote = (id, number, dealRow, contactRow, extra) => {
  const tpl = templates.find((x) => x.variant === (extra.variant || 'standard')) || templates[0];
  const q = {
    id, number, deal_id: dealRow.id, contact_id: contactRow.id, company_id: dealRow.company_id || null, owner_id: 'p1', title: dealRow.name, language: contactRow.language,
    template_id: tpl?.id ?? null, template_version: tpl?.version ?? 1, variant: 'standard', vat_rate: 6, vat6_attestation: true, validity_reason: '', clean_roof_guarantee: true, version: 1,
    previous_quote_id: null, internal_note: null, created_at: daysAgo(6), ...extra,
  };
  q.amount_ht = storedQuoteAmount(q);
  if (q.status === 'envoye') q.snapshot = quoteSnapshot(renderQuote({ quote: q, template: tpl, settings, deal: dealRow, contact: contactRow, keepValidity: true }), { template: tpl });
  return q;
};
const D4 = { id: 'd4', name: 'Rue de l’Exemple 12 – 180 m² – Toiture', surface_m2: 180, roof_support: 'Tuiles', site_street: 'Rue de l’Exemple', site_number: '12', site_postal_code: '1000', site_city: 'Bruxelles' };
const C1 = { id: 'c1', first_name: 'Camille', last_name: 'Exemple', language: 'fr' };
const COHORT_CONTACT = { d1: 'c2', d2: 'c2', d3: 'c3', d7: 'c3', d8: 'c4', d9: 'c1', d10: 'c4', d11: 'c5' };
const PREVIEW_QUOTES = [
  quote('q1', 'D-2026-0007', D4, C1, {
    status: 'envoye', sent_at: daysAgo(3), validity_date: dayIso(87),
    formulas: [{ name: 'Toit seul', recommended: false, lines: roof, discount: null }, { name: 'Toit + gouttières', recommended: true, lines: [...roof, pline('GUT', 40)], discount: null }],
  }),
  quote('q4', 'D-2026-0006', D4, C1, { status: 'remplace', sent_at: null, validity_date: dayIso(80), formulas: [{ name: 'Toit seul', recommended: true, lines: [pline('SC', 9)], discount: null }] }),
  quote('q2', 'D-2026-0004', { id: 'd1', name: 'Résidence Démo – Av. Exemple 5 – 420 m²', company_id: 'e1', surface_m2: 420 }, { id: 'c2', first_name: 'Jan', last_name: 'Voorbeeld', language: 'nl' }, {
    status: 'brouillon', variant: 'syndic', vat_rate: 21, validity_date: dayIso(60), validity_reason: 'réunion du conseil', clean_roof_guarantee: false,
    formulas: [{ name: 'Formule 1', recommended: true, lines: [pline('SC', 21), pline('SPRE', 21)], discount: null }],
  }),
  // 1.6 : premiers envois répartis sur les dernières semaines (cohortes du tableau de bord), sans prix plausible.
  ...[['d1', 'D-2026-0011', 9, 'envoye'], ['d2', 'D-2026-0012', 16, 'accepte'], ['d3', 'D-2026-0013', 23, 'refuse'], ['d7', 'D-2026-0014', 9, 'envoye'],
    ['d8', 'D-2026-0015', 44, 'accepte'], ['d9', 'D-2026-0016', 58, 'accepte'], ['d10', 'D-2026-0017', 37, 'accepte'], ['d11', 'D-2026-0018', 16, 'envoye']]
    .map(([dealId, number, sent, status], i) => quote(`qc${i}`, number, { id: dealId, name: number }, { id: COHORT_CONTACT[dealId], language: COHORT_CONTACT[dealId] === 'c2' ? 'nl' : COHORT_CONTACT[dealId] === 'c5' ? 'en' : 'fr' }, {
      status, sent_at: daysAgo(sent), validity_date: dealId === 'd7' ? dayIso(5) : dayIso(60 - sent), accepted_at: status === 'accepte' ? dayIso(-sent + 6) : null,
      formulas: [{ name: 'Formule 1', recommended: true, lines: [pline('SC', 1)], discount: null }],
    })),
  quote('q5', 'D-2026-0019', { id: 'd5', name: 'Rue Test 3 – Toiture' }, { id: 'c4', language: 'fr' }, {
    status: 'pret', ready_at: daysAgo(3), validity_date: dayIso(30), formulas: [{ name: 'Formule 1', recommended: true, lines: [pline('SC', 1)], discount: null }],
  }),
  quote('q3', 'D-2026-0002', { id: 'd6', name: 'Av. du Test 4', surface_m2: 100 }, { id: 'c5', first_name: 'Lou', last_name: 'Testeur', language: 'en' }, {
    status: 'envoye', sent_at: daysAgo(20), validity_date: dayIso(70), formulas: [{ name: 'Formule 1', recommended: true, lines: [pline('SC', 5)], discount: null }],
  }),
];

/** Données fictives des aperçus /dev/crm/* (écrans 01 à 12). */
export const PREVIEW_CRM_RECORDS = {
  userId: 'p1',
  lists,
  profiles: PREVIEW_CRM_SETTINGS.profiles,
  contacts: [
    contact('c1', 'Camille', 'Exemple', { last_real_contact_at: daysAgo(3), email: 'camille@exemple.test', phone: '+32470000001', client_type: 'particulier', source: 'paid_social',
      street: 'Rue de l’Exemple', street_number: '12', postal_code: '1000', city: 'Bruxelles' }),
    contact('c2', 'Jan', 'Voorbeeld', { last_real_contact_at: daysAgo(2), email: 'jan@voorbeeld.test', phone: '+32470000002', client_type: 'syndic', status: 'client', language: 'nl', source: 'recommandation',
      postal_code: '1050', city: 'Ixelles' }),
    contact('c3', 'Alex', 'Démo', { email: 'alex@demo.test', phone: '+32470000003', client_type: 'gestionnaire_bien', source: 'offline', postal_code: '1050', city: 'Ixelles' }),
    contact('c4', 'Sam', 'Fictif', { email: 'sam@fictif.test', phone: '+32470000004', client_type: 'particulier', status: 'plus_tard', source: 'direct', city: 'Namur', postal_code: '5000' }),
    contact('c5', 'Lou', 'Testeur', { last_real_contact_at: daysAgo(15), email: null, phone: '+32470000005', client_type: 'agence_immobiliere', language: 'en', source: 'appel_entrant', city: 'Liège', postal_code: '4000' }),
    contact('c6', 'Ancien', 'Archivé', { email: 'ancien@exemple.test', archived_at: daysAgo(10), city: 'Wavre', postal_code: '1300' }),
  ],
  companies: [
    { id: 'e1', name: 'Syndic Démo SA', vat_number: 'BE0123456749', type: 'syndic', status: 'client', domain: 'syndic-demo.test', street: 'Av. de la Démo', street_number: '1',
      postal_code: '1050', city: 'Ixelles', country: 'BE', phone: '+3220000000', owner_id: 'p1', archived_at: null, created_at: daysAgo(60) },
    { id: 'e2', name: 'Agence Fictive SRL', vat_number: null, type: 'agence_immobiliere', domain: 'agence-fictive.test', postal_code: '4000', city: 'Liège', country: 'BE',
      owner_id: 'p2', archived_at: null, created_at: daysAgo(20) },
  ],
  links: [
    { contact_id: 'c2', company_id: 'e1', role: 'gestionnaire' },
    { contact_id: 'c3', company_id: 'e1', role: 'président du conseil' },
    { contact_id: 'c5', company_id: 'e2', role: 'gérant' },
  ],
  settings: PREVIEW_CRM_SETTINGS.settings,
  templates,
  messageTemplates,
  products,
  deals: [
    deal('d1', 'Résidence Démo – Av. Exemple 5 – 420 m²', 'c2', 'decision', { company_id: 'e1', amount_ht: 3800, amount_origin: 'manual', segment: 'b2b', meeting_date: dayIso(60), surface_m2: 420, created: 12, contact: 3,
      intervention_date: dayIso(20), stage_changed_at: daysAgo(9) }),
    deal('d2', 'Résidence Fictive – Rue Test 8 – 300 m²', 'c2', 'planifie', { company_id: 'e1', amount_ht: 2700, amount_origin: 'accepted', segment: 'b2b', intervention_date: dayIso(-3), created: 30, contact: 2 }),
    deal('d3', 'Immeuble Modèle – Rue Test 10', 'c3', 'perdu', { company_id: 'e1', loss_reason: 'prix', loss_class: 'KEEP', amount_ht: 4100, amount_origin: 'recommended', segment: 'b2b', created: 50, closed_at: daysAgo(20) }),
    deal('d4', 'Rue de l’Exemple 12 – 180 m² – Toiture', 'c1', 'devis_envoye', { amount_ht: PREVIEW_QUOTES[0].amount_ht, amount_origin: 'recommended', services: ['SC', 'SPRE'], surface_m2: 180, roof_support: 'Tuiles',
      site_street: 'Rue de l’Exemple', site_number: '12', site_postal_code: '1000', site_city: 'Bruxelles', created: 5, contact: 3 }),
    deal('d5', 'Rue Test 3 – Toiture', 'c4', 'nouveau', { created: 2, contact: 1 }),
    deal('d6', 'Av. du Test 4', 'c5', 'devis_envoye', { amount_ht: PREVIEW_QUOTES.find((q) => q.id === 'q3').amount_ht, amount_origin: 'recommended', created: 25, contact: 18 }),
    deal('d7', 'Rue Démo 7 – Façade', 'c3', 'devis_envoye', { prestation_type: 'facade', amount_ht: 980, amount_origin: 'recommended', created: 9, contact: 4, owner_id: 'p2' }),
    deal('d8', 'Av. Modèle 6 – PV', 'c4', 'realise', { prestation_type: 'panneaux_solaires', amount_ht: 1500, amount_origin: 'accepted', created: 60 }),
    deal('d9', 'Rue Fictive 1', 'c1', 'facture', { amount_ht: 1900, amount_origin: 'accepted', created: 90 }),
    deal('d10', 'Chemin Exemple 2', 'c4', 'signe', { amount_ht: 3330, amount_origin: 'accepted', created: 40 }),
    deal('d11', 'Amsterdam – Teststraat 9', 'c5', 'decision', { site_country: 'NL', site_city: 'Amsterdam', amount_ht: 5100, amount_origin: 'manual', created: 20, contact: 15, owner_id: 'p3' }),
    deal('d12', 'Rue Plus Tard 3', 'c1', 'parque', { wake_date: dayIso(60), created: 70 }),
  ],
  quotes: PREVIEW_QUOTES,
  tasks: [
    { id: 't1', title: 'Relance J+3', type: 'email', due_date: dayIso(0), contact_id: 'c1', deal_id: 'd4', owner_id: 'p1', status: 'todo', origin: 'cadence', is_exit: false },
    { id: 't2', title: 'Relance J+8', type: 'call', due_date: dayIso(5), contact_id: 'c1', deal_id: 'd4', owner_id: 'p1', status: 'todo', origin: 'cadence', is_exit: false },
    { id: 't3', title: 'Message de sortie J+14', type: 'email', due_date: dayIso(11), contact_id: 'c1', deal_id: 'd4', owner_id: 'p1', status: 'todo', origin: 'cadence', is_exit: true },
    { id: 't4', title: 'Envoyer les photos avant/après', type: 'email', due_date: dayIso(-2), contact_id: 'c2', deal_id: 'd2', owner_id: 'p1', status: 'todo', origin: 'manual', is_exit: false },
  ],
  activities: [
    { id: 'a1', kind: 'note_contact', body: 'Toit en tuiles, citerne d’eau de pluie à débrancher.', contact_id: 'c1', author_id: 'p1', occurred_at: daysAgo(4, 14), pinned: true, meta: {} },
    { id: 'a2', kind: 'system', origin: 'system', contact_id: 'c1', deal_id: 'd4', author_id: null, occurred_at: daysAgo(3, 9), pinned: false,
      meta: { event: 'stage_change', from: 'nouveau', to: 'devis_envoye' } },
    { id: 'a3', kind: 'call', body: 'À rappeler jeudi.', contact_id: 'c1', author_id: 'p1', occurred_at: daysAgo(4, 13), pinned: false,
      meta: { direction: 'out', result: 'answered', duration_min: 6 } },
    { id: 'a4', kind: 'email', body: 'Envoi des photos du chantier.', contact_id: 'c2', company_id: 'e1', author_id: 'p2', occurred_at: daysAgo(3, 11), pinned: false,
      meta: { subject: 'Photos' } },
  ],
  views: [
    { id: 'v1', object: 'contacts', name: 'Mes contacts', owner_id: 'p1', shared: false, config: { filters: { owner_id: 'p1' }, columns: [], sort: null } },
    { id: 'v2', object: 'contacts', name: 'Syndics (équipe)', owner_id: 'p1', shared: true, config: { filters: { client_type: 'syndic' }, columns: [], sort: null } },
  ],
};
