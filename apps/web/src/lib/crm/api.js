import { supabase } from '@/lib/customSupabaseClient';
import { settingsFromRows } from '@/lib/crm/settings';

function unwrap({ data, error }) {
  if (error) throw error;
  return data;
}

/** Paramètres, listes de valeurs et profils (rôles) pour l'écran 16. */
export async function loadCrmSettings() {
  const [settingsRows, listRows, profiles, messageTemplates] = await Promise.all([
    supabase.from('crm_settings').select('key, value').then(unwrap),
    supabase.from('crm_list_values').select('*').order('list').order('sort').then(unwrap),
    supabase.from('profiles').select('id, full_name, email, role').order('full_name').then(unwrap),
    supabase.from('crm_message_templates').select('code, name, language, channel, active').not('code', 'is', null).order('name').then(unwrap),
  ]);
  return { settings: settingsFromRows(settingsRows), lists: listRows || [], profiles: profiles || [], messageTemplates: messageTemplates || [] };
}

export async function saveCrmSettings(patch) {
  const { data: auth } = await supabase.auth.getUser();
  const rows = Object.entries(patch).map(([key, value]) => ({
    key,
    value,
    updated_at: new Date().toISOString(),
    updated_by: auth?.user?.id ?? null,
  }));
  if (rows.length === 0) return;
  unwrap(await supabase.from('crm_settings').upsert(rows, { onConflict: 'key' }));
}

export async function saveListValue(row) {
  const payload = {
    list: row.list,
    code: row.code,
    label: row.label.trim(),
    sort: row.sort ?? 0,
    active: row.active,
    meta: row.meta ?? {},
  };
  if (row.id) {
    return unwrap(await supabase.from('crm_list_values').update(payload).eq('id', row.id).select().single());
  }
  return unwrap(await supabase.from('crm_list_values').insert(payload).select().single());
}

export const EXPORT_TABLES = [
  { table: 'crm_contacts', label: 'Contacts', file: 'contacts' },
  { table: 'crm_companies', label: 'Entreprises', file: 'entreprises' },
  { table: 'crm_deals', label: 'Transactions', file: 'transactions' },
  { table: 'crm_quotes', label: 'Devis', file: 'devis' },
  { table: 'crm_tasks', label: 'Tâches', file: 'taches' },
  { table: 'crm_activities', label: 'Activités', file: 'activites' },
  { table: 'crm_products', label: 'Produits', file: 'produits' },
];

/** Toutes les lignes d'une table CRM (pagination au-delà du plafond PostgREST). */
export async function fetchAllRows(table) {
  const pageSize = 1000;
  const rows = [];
  for (let from = 0; ; from += pageSize) {
    const page = unwrap(await supabase.from(table).select('*').order('created_at').range(from, from + pageSize - 1));
    rows.push(...(page || []));
    if (!page || page.length < pageSize) return rows;
  }
}
