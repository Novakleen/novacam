// Dev-only fixture for /dev/crm-parametres: values are parsed from the migration seed,
// so the preview never carries its own copy of the commercial parameters.
// eslint-disable-next-line import/no-unresolved -- Vite ?raw suffix (dev-only fixture)
import migrationSql from '../../../../../supabase/migrations/20261128140000_crm_lot1_foundation.sql?raw';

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
  deals: [
    { id: 'd1', name: 'Résidence Démo – Av. Exemple 5 – 420 m²', contact_id: 'c2', company_id: 'e1', owner_id: 'p1', stage: 'decision', amount_ht: 3800, created_at: daysAgo(12) },
    { id: 'd2', name: 'Résidence Fictive – Rue Test 8 – 300 m²', contact_id: 'c2', company_id: 'e1', owner_id: 'p1', stage: 'planifie', amount_ht: 2700, created_at: daysAgo(30) },
    { id: 'd3', name: 'Immeuble Modèle – Rue Test 10', contact_id: 'c3', company_id: 'e1', owner_id: 'p1', stage: 'perdu', loss_reason: 'prix', amount_ht: 4100, created_at: daysAgo(50) },
    { id: 'd4', name: 'Rue de l’Exemple 12 – 180 m² – Toiture', contact_id: 'c1', owner_id: 'p1', stage: 'devis_envoye', amount_ht: 2200, created_at: daysAgo(5) },
  ],
  quotes: [
    { id: 'q1', number: 'D-2026-0007', title: 'Toiture 180 m²', deal_id: 'd4', contact_id: 'c1', status: 'envoye', amount_ht: 2200, sent_at: daysAgo(3) },
    { id: 'q2', number: 'D-2026-0004', title: 'Façade Résidence Démo', deal_id: 'd1', contact_id: 'c2', company_id: 'e1', status: 'envoye', amount_ht: 3800, sent_at: daysAgo(9) },
  ],
  tasks: [
    { id: 't1', title: 'Relance J+3 — e-mail', due_date: dayIso(0), contact_id: 'c1', deal_id: 'd4', owner_id: 'p1', status: 'todo' },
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
