// Dev-only fixture for /dev/crm-parametres: values are parsed from the migration seed,
// so the preview never carries its own copy of the commercial parameters.
// eslint-disable-next-line import/no-unresolved -- Vite ?raw suffix (dev-only fixture)
import migrationSql from '../../../../../supabase/migrations/20261128130849_crm_lot1_foundation.sql?raw';

const settingsSql = migrationSql.slice(migrationSql.indexOf('insert into public.crm_settings'));
const listsSql = migrationSql.slice(
  migrationSql.indexOf('insert into public.crm_list_values'),
  migrationSql.indexOf('insert into public.crm_settings'),
);

const settings = {};
for (const [, key, value] of settingsSql.matchAll(/\('([a-z_]+)', '([^']*)'\)/g)) settings[key] = JSON.parse(value);

const lists = [];
const listPattern = /\('([a-z_]+)', '([A-Za-z0-9_]+)', '([^']*)', (\d+), (true|false), '([^']*)'\)/g;
for (const [, list, code, label, sort, active, meta] of listsSql.matchAll(listPattern)) {
  lists.push({ id: `${list}-${code}`, list, code, label, sort: Number(sort), active: active === 'true', meta: JSON.parse(meta) });
}

export const PREVIEW_CRM_SETTINGS = {
  settings,
  lists,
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

/** Données fictives des aperçus /dev/crm/* (écrans 01 à 04). */
export const PREVIEW_CRM_RECORDS = {
  userId: 'p1',
  lists,
  profiles: PREVIEW_CRM_SETTINGS.profiles,
  contacts: [
    contact('c1', 'Camille', 'Exemple', { email: 'camille@exemple.test', phone: '+32470000001', client_type: 'particulier', source: 'paid_social',
      street: 'Rue de l’Exemple', street_number: '12', postal_code: '1000', city: 'Bruxelles' }),
    contact('c2', 'Jan', 'Voorbeeld', { email: 'jan@voorbeeld.test', phone: '+32470000002', client_type: 'syndic', status: 'client', language: 'nl', source: 'recommandation',
      postal_code: '1050', city: 'Ixelles' }),
    contact('c3', 'Alex', 'Démo', { email: 'alex@demo.test', phone: '+32470000003', client_type: 'gestionnaire_bien', source: 'offline', postal_code: '1050', city: 'Ixelles' }),
    contact('c4', 'Sam', 'Fictif', { email: 'sam@fictif.test', phone: '+32470000004', client_type: 'particulier', status: 'plus_tard', source: 'direct', city: 'Namur', postal_code: '5000' }),
    contact('c5', 'Lou', 'Testeur', { email: null, phone: '+32470000005', client_type: 'agence_immobiliere', language: 'en', source: 'appel_entrant', city: 'Liège', postal_code: '4000' }),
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
  deals: [
    deal('d1', 'Résidence Démo – Av. Exemple 5 – 420 m²', 'c2', 'decision', { company_id: 'e1', amount_ht: 3800, amount_origin: 'recommended', segment: 'b2b', created: 12, contact: 3 }),
    deal('d2', 'Résidence Fictive – Rue Test 8 – 300 m²', 'c2', 'planifie', { company_id: 'e1', amount_ht: 2700, amount_origin: 'accepted', segment: 'b2b', intervention_date: dayIso(12), created: 30, contact: 2 }),
    deal('d3', 'Immeuble Modèle – Rue Test 10', 'c3', 'perdu', { company_id: 'e1', loss_reason: 'prix', loss_class: 'KEEP', amount_ht: 4100, amount_origin: 'recommended', segment: 'b2b', created: 50, closed_at: daysAgo(20) }),
    deal('d4', 'Rue de l’Exemple 12 – 180 m² – Toiture', 'c1', 'devis_envoye', { amount_ht: 2200, amount_origin: 'recommended', services: ['SC', 'SPRE'], surface_m2: 180, roof_support: 'Tuiles',
      site_street: 'Rue de l’Exemple', site_number: '12', site_postal_code: '1000', site_city: 'Bruxelles', created: 5, contact: 3 }),
    deal('d5', 'Rue Test 3 – Toiture', 'c4', 'nouveau', { created: 2, contact: 1 }),
    deal('d6', 'Av. du Test 4', 'c5', 'devis_envoye', { amount_ht: 2340, amount_origin: 'recommended', created: 25, contact: 18 }),
    deal('d7', 'Rue Démo 7 – Façade', 'c3', 'devis_envoye', { prestation_type: 'facade', amount_ht: 980, amount_origin: 'recommended', created: 9, contact: 4, owner_id: 'p2' }),
    deal('d8', 'Av. Modèle 6 – PV', 'c4', 'realise', { prestation_type: 'panneaux_solaires', amount_ht: 1500, amount_origin: 'accepted', created: 60 }),
    deal('d9', 'Rue Fictive 1', 'c1', 'facture', { amount_ht: 1900, amount_origin: 'accepted', created: 90 }),
    deal('d10', 'Chemin Exemple 2', 'c4', 'signe', { amount_ht: 3330, amount_origin: 'accepted', created: 40 }),
    deal('d11', 'Amsterdam – Teststraat 9', 'c5', 'decision', { site_country: 'NL', site_city: 'Amsterdam', amount_ht: 5100, amount_origin: 'manual', created: 20, contact: 15, owner_id: 'p3' }),
    deal('d12', 'Rue Plus Tard 3', 'c1', 'parque', { wake_date: dayIso(60), created: 70 }),
  ],
  quotes: [
    { id: 'q1', number: 'D-2026-0007', title: 'Toit propre – Rue de l’Exemple 12', deal_id: 'd4', contact_id: 'c1', status: 'envoye', amount_ht: 2200, sent_at: daysAgo(3), validity_date: dayIso(87), formulas: [{}, {}] },
    { id: 'q2', number: 'D-2026-0004', title: 'Façade Résidence Démo', deal_id: 'd1', contact_id: 'c2', company_id: 'e1', status: 'envoye', amount_ht: 3800, sent_at: daysAgo(9), validity_date: dayIso(60), formulas: [{}, {}] },
    { id: 'q3', number: 'D-2026-0002', title: 'Av. du Test 4', deal_id: 'd6', contact_id: 'c5', status: 'envoye', amount_ht: 2340, sent_at: daysAgo(20), validity_date: dayIso(70), formulas: [{}] },
    { id: 'q4', number: 'D-2026-0006', title: 'Toit propre – v1', deal_id: 'd4', contact_id: 'c1', status: 'remplace', amount_ht: 2400, sent_at: null, formulas: [{}, {}] },
  ],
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
