/**
 * Accès aux données CRM (contacts, entreprises, activités, vues…).
 * Deux implémentations du même contrat : Supabase (prod) et mémoire (aperçus dev).
 */
import { supabase } from '@/lib/customSupabaseClient';
import { findContactDuplicates, isPhoneQuery, matchContact, phoneNeedle, searchTerms } from './contacts.js';
import { findCompanyDuplicates, matchCompany } from './companies.js';
import { settingsFromRows } from './settings.js';

export const LIST_LIMIT = 500;
export const DEAL_LIMIT = 2000;
const DEAL_SELECT = '*, contact:crm_contacts(id, first_name, last_name, email, phone, language), company:crm_companies(id, name)';

function unwrap({ data, error }) {
  if (error) throw error;
  return data;
}

const clean = (term) => term.replace(/[,()*%\\]/g, ' ').trim();

function applyContactSearch(query, q) {
  const text = String(q || '').trim();
  if (!text) return query;
  if (isPhoneQuery(text)) return query.or(`phone.ilike.*${phoneNeedle(text)}*,postal_code.eq.${clean(text)}`);
  let next = query;
  for (const raw of searchTerms(text)) {
    const t = clean(raw);
    if (!t) continue;
    const parts = ['first_name', 'last_name', 'email', 'street', 'city', 'postal_code'].map((c) => `${c}.ilike.*${t}*`);
    const needle = phoneNeedle(t);
    if (needle) parts.push(`phone.ilike.*${needle}*`);
    next = next.or(parts.join(','));
  }
  return next;
}

function applyCompanySearch(query, q) {
  let next = query;
  for (const raw of searchTerms(q)) {
    const t = clean(raw);
    if (!t) continue;
    const vat = t.replace(/[\s.]/g, '').toUpperCase();
    next = next.or(['name', 'domain', 'city', 'postal_code', 'street'].map((c) => `${c}.ilike.*${t}*`).concat(`vat_number.ilike.*${vat}*`).join(','));
  }
  return next;
}

function applyArchive(query, archived) {
  if (archived === 'only') return query.not('archived_at', 'is', null);
  if (archived === 'all') return query;
  return query.is('archived_at', null);
}

export function createSupabaseRecords() {
  const db = supabase;
  const logSystem = (meta, links) => db.from('crm_activities').insert({ kind: 'system', origin: 'system', meta, ...links }).then(unwrap);
  return {
    async currentUserId() {
      const { data } = await db.auth.getUser();
      return data?.user?.id ?? null;
    },
    getLists: async () => unwrap(await db.from('crm_list_values').select('*').order('list').order('sort')),
    getProfiles: async () => unwrap(await db.from('profiles').select('id, full_name, email, role').order('full_name')),

    async listContacts(filters = {}) {
      let query = db.from('crm_contacts').select('*').is('merged_into', null);
      query = applyArchive(query, filters.archived);
      for (const key of ['status', 'client_type', 'language', 'owner_id', 'source']) if (filters[key]) query = query.eq(key, filters[key]);
      query = applyContactSearch(query, filters.q);
      return unwrap(await query.order('created_at', { ascending: false }).limit(LIST_LIMIT));
    },
    getContact: async (id) => unwrap(await db.from('crm_contacts').select('*').eq('id', id).maybeSingle()),
    createContact: async (payload) => unwrap(await db.from('crm_contacts').insert(payload).select().single()),
    updateContact: async (id, patch) => unwrap(await db.from('crm_contacts').update(patch).eq('id', id).select().single()),
    async setContactArchived(id, archived) {
      const row = unwrap(await db.from('crm_contacts').update({ archived_at: archived ? new Date().toISOString() : null }).eq('id', id).select().single());
      await logSystem({ event: archived ? 'archived' : 'unarchived' }, { contact_id: id });
      return row;
    },
    async deleteContact(id) {
      const { count } = await db.from('crm_deals').select('id', { count: 'exact', head: true }).eq('contact_id', id);
      if (count > 0) throw new Error('Ce contact a des transactions : archivez-le au lieu de le supprimer.');
      unwrap(await db.from('crm_contacts').delete().eq('id', id));
    },
    mergeContacts: async (keepId, absorbId) => unwrap(await db.rpc('crm_merge_contacts', { keep_id: keepId, absorb_id: absorbId })),
    async contactDuplicates(payload, excludeId) {
      const ors = [];
      if (payload.email) ors.push(`email.eq.${clean(payload.email)}`);
      if (payload.phone) ors.push(`phone.eq.${clean(payload.phone)}`);
      if (payload.postal_code) ors.push(`postal_code.eq.${clean(payload.postal_code)}`);
      if (!ors.length) return { matches: [], blocking: false };
      const rows = unwrap(await db.from('crm_contacts').select('*').is('merged_into', null).or(ors.join(',')).limit(50));
      return findContactDuplicates(payload, rows, excludeId);
    },

    async listCompanies(filters = {}) {
      let query = db.from('crm_companies').select('*');
      query = applyArchive(query, filters.archived);
      for (const key of ['type', 'status', 'owner_id']) if (filters[key]) query = query.eq(key, filters[key]);
      query = applyCompanySearch(query, filters.q);
      return unwrap(await query.order('name').limit(LIST_LIMIT));
    },
    getCompany: async (id) => unwrap(await db.from('crm_companies').select('*').eq('id', id).maybeSingle()),
    createCompany: async (payload) => unwrap(await db.from('crm_companies').insert(payload).select().single()),
    updateCompany: async (id, patch) => unwrap(await db.from('crm_companies').update(patch).eq('id', id).select().single()),
    async setCompanyArchived(id, archived) {
      const row = unwrap(await db.from('crm_companies').update({ archived_at: archived ? new Date().toISOString() : null }).eq('id', id).select().single());
      await logSystem({ event: archived ? 'archived' : 'unarchived' }, { company_id: id });
      return row;
    },
    async companyDuplicates(payload, excludeId) {
      const ors = [];
      if (payload.vat_number) ors.push(`vat_number.eq.${payload.vat_number}`);
      if (payload.postal_code) ors.push(`postal_code.eq.${clean(payload.postal_code)}`);
      if (!ors.length) return { matches: [], blocking: false };
      const rows = unwrap(await db.from('crm_companies').select('*').or(ors.join(',')).limit(50));
      return findCompanyDuplicates(payload, rows, excludeId);
    },

    contactCompanies: async (contactId) => unwrap(await db.from('crm_contact_companies').select('role, company:crm_companies(*)').eq('contact_id', contactId)),
    companyContacts: async (companyId) => unwrap(await db.from('crm_contact_companies').select('role, contact:crm_contacts(*)').eq('company_id', companyId)),
    async linkContactCompany(contactId, company, role) {
      unwrap(await db.from('crm_contact_companies').upsert({ contact_id: contactId, company_id: company.id, role: role || null }, { onConflict: 'contact_id,company_id' }));
      await logSystem({ event: 'company_linked', company_name: company.name }, { contact_id: contactId, company_id: company.id });
    },
    async unlinkContactCompany(contactId, company) {
      unwrap(await db.from('crm_contact_companies').delete().eq('contact_id', contactId).eq('company_id', company.id));
      await logSystem({ event: 'company_unlinked', company_name: company.name }, { contact_id: contactId, company_id: company.id });
    },

    async listActivities({ dealId, contactId, companyId, contactIds = [] }) {
      let query = db.from('crm_activities').select('*');
      if (dealId) query = query.eq('deal_id', dealId);
      else if (contactId) query = query.eq('contact_id', contactId);
      else if (companyId) {
        const ids = contactIds.length ? `,contact_id.in.(${contactIds.join(',')})` : '';
        query = query.or(`company_id.eq.${companyId}${ids}`);
      }
      return unwrap(await query.order('occurred_at', { ascending: false }).limit(500));
    },
    addActivity: async (payload) => unwrap(await db.from('crm_activities').insert(payload).select().single()),
    updateActivity: async (id, patch) => unwrap(await db.from('crm_activities').update(patch).eq('id', id).select().single()),
    deleteActivity: async (id) => unwrap(await db.from('crm_activities').delete().eq('id', id)),

    async related({ contactIds = [], companyId = null }) {
      const filter = (q) => {
        const ors = [];
        if (contactIds.length) ors.push(`contact_id.in.(${contactIds.join(',')})`);
        if (companyId) ors.push(`company_id.eq.${companyId}`);
        return ors.length ? q.or(ors.join(',')) : q.eq('id', '00000000-0000-0000-0000-000000000000');
      };
      const [deals, quotes, tasks] = await Promise.all([
        filter(db.from('crm_deals').select('*')).order('created_at', { ascending: false }).then(unwrap),
        filter(db.from('crm_quotes').select('*')).order('created_at', { ascending: false }).then(unwrap),
        contactIds.length
          ? db.from('crm_tasks').select('*').in('contact_id', contactIds).eq('status', 'todo').order('due_date').then(unwrap)
          : Promise.resolve([]),
      ]);
      return { deals, quotes, tasks };
    },
    createDeal: async (payload) => unwrap(await db.from('crm_deals').insert(payload).select().single()),

    async companyStats() {
      const [links, deals] = await Promise.all([
        db.from('crm_contact_companies').select('contact_id, company_id').limit(10000).then(unwrap),
        db.from('crm_deals').select('contact_id, company_id, stage, amount_ht, is_test').limit(10000).then(unwrap),
      ]);
      return { links, deals };
    },
    getSettings: async () => settingsFromRows(unwrap(await db.from('crm_settings').select('key, value'))),
    listDeals: async () => unwrap(await db.from('crm_deals').select(DEAL_SELECT).order('created_at', { ascending: false }).limit(DEAL_LIMIT)),
    getDeal: async (id) => unwrap(await db.from('crm_deals').select(DEAL_SELECT).eq('id', id).maybeSingle()),
    updateDeal: async (id, patch) => unwrap(await db.from('crm_deals').update(patch).eq('id', id).select(DEAL_SELECT).single()),
    dealQuotes: async (dealId) => unwrap(await db.from('crm_quotes').select('*').eq('deal_id', dealId).order('created_at', { ascending: false })),
    acceptQuote: async (id, fields) => unwrap(await db.from('crm_quotes').update({ ...fields, status: 'accepte' }).eq('id', id).select().single()),
    async listTasks({ dealId, contactId, dealIds = [] }) {
      let query = db.from('crm_tasks').select('*');
      if (dealId) query = query.eq('deal_id', dealId);
      else query = query.or([`contact_id.eq.${contactId}`, ...(dealIds.length ? [`deal_id.in.(${dealIds.join(',')})`] : [])].join(','));
      return unwrap(await query.order('due_date').limit(500));
    },
    createTask: async (payload) => unwrap(await db.from('crm_tasks').insert(payload).select().single()),
    updateTask: async (id, patch) => unwrap(await db.from('crm_tasks').update(patch).eq('id', id).select().single()),

    listViews: async (object) => unwrap(await db.from('crm_saved_views').select('*').eq('object', object).order('name')),
    saveView: async (view) => unwrap(await db.from('crm_saved_views').insert(view).select().single()),
    deleteView: async (id) => unwrap(await db.from('crm_saved_views').delete().eq('id', id)),

    async globalSearch(q) {
      const text = String(q || '').trim();
      if (text.length < 2) return { contacts: [], companies: [], quotes: [] };
      const [contacts, companies, quotes] = await Promise.all([
        applyContactSearch(db.from('crm_contacts').select('id, first_name, last_name, email, phone, city').is('merged_into', null), text).limit(8).then(unwrap),
        applyCompanySearch(db.from('crm_companies').select('id, name, city'), text).limit(5).then(unwrap),
        db.from('crm_quotes').select('id, number, title, deal_id, contact_id').ilike('number', `%${clean(text)}%`).limit(5).then(unwrap),
      ]);
      return { contacts, companies, quotes };
    },
  };
}

let seq = 0;
const uid = () => `mem-${Date.now().toString(36)}-${(seq += 1)}`;
const nowIso = () => new Date().toISOString();

/** Implémentation mémoire (aperçus /dev/crm-*) : mêmes règles que le serveur pour ces écrans. */
export function createMemoryRecords(seed) {
  const t = {
    lists: seed.lists || [],
    profiles: seed.profiles || [],
    contacts: [...(seed.contacts || [])],
    companies: [...(seed.companies || [])],
    links: [...(seed.links || [])],
    activities: [...(seed.activities || [])],
    deals: [...(seed.deals || [])],
    quotes: [...(seed.quotes || [])],
    tasks: [...(seed.tasks || [])],
    views: [...(seed.views || [])],
  };
  const userId = seed.userId;
  const insert = (table, row) => {
    const full = { id: uid(), created_at: nowIso(), updated_at: nowIso(), hubspot_id: null, hubspot_created_at: null, hubspot_source: null, import_batch_id: null, ...row };
    t[table].unshift(full);
    return { ...full };
  };
  const update = (table, id, patch) => {
    const row = t[table].find((r) => r.id === id);
    if (!row) throw new Error('Introuvable');
    Object.assign(row, patch, { updated_at: nowIso() });
    return { ...row };
  };
  const logSystem = (meta, links) => insert('activities', { kind: 'system', origin: 'system', meta, author_id: userId, occurred_at: nowIso(), pinned: false, ...links });
  const withLinks = (d) => ({
    ...d,
    contact: t.contacts.find((c) => c.id === d.contact_id) || null,
    company: t.companies.find((c) => c.id === d.company_id) || null,
  });
  const fail = (code) => {
    throw new Error(code);
  };
  // Mêmes règles que crm_deals_guard / crm_deals_after_change (aperçu dev).
  const applyDealUpdate = (id, patch) => {
    const old = { ...t.deals.find((x) => x.id === id) };
    const next = { ...old, ...patch };
    if (!next.owner_id || !next.contact_id || !next.prestation_type || !next.source) fail('crm_deals_required');
    if (next.stage === 'parque' && !next.wake_date) fail('crm_deals_parked_wake');
    if (next.stage === 'perdu') {
      const reason = t.lists.find((r) => r.list === 'loss_reason' && r.code === next.loss_reason);
      if (!reason) fail('crm_loss_reason_unknown');
      if (reason.meta?.requires === 'reopen_date' && !next.reopen_date) fail('crm_loss_requires_reopen_date');
      if (['comment', 'competitor'].includes(reason.meta?.requires) && !String(next.loss_comment || '').trim()) fail('crm_loss_requires_comment');
      next.loss_class = reason.meta?.class || 'KEEP';
    }
    const quotes = t.quotes.filter((q) => q.deal_id === id);
    const moved = next.stage !== old.stage;
    if (moved && next.stage === 'devis_envoye' && !['perdu', 'parque'].includes(old.stage)
      && !quotes.some((q) => ['envoye', 'accepte', 'expire'].includes(q.status))) fail('crm_stage_requires_sent_quote');
    if (moved && next.stage === 'signe' && !quotes.some((q) => q.status === 'accepte')) fail('crm_stage_requires_accepted_quote');
    const row = update('deals', id, { ...patch, loss_class: next.loss_class ?? patch.loss_class ?? old.loss_class ?? null, ...(moved ? { stage_changed_at: nowIso() } : {}) });
    const links = { deal_id: id, contact_id: row.contact_id };
    const addTask = (task) => insert('tasks', { status: 'todo', priority: 'normal', is_exit: false, owner_id: row.owner_id, ...links, ...task });
    if (moved) logSystem({ event: 'stage_change', from: old.stage, to: row.stage, loss_reason: row.loss_reason }, links);
    if (moved && ['perdu', 'parque'].includes(row.stage)) {
      for (const task of t.tasks) if (task.deal_id === id && task.origin === 'cadence' && task.status === 'todo') task.status = 'cancelled';
    }
    if (row.stage === 'perdu' && row.reopen_date && (old.stage !== 'perdu' || old.reopen_date !== row.reopen_date)) {
      addTask({ title: `Réexamen – ${row.name}`, type: 'call', due_date: row.reopen_date, origin: 'review' });
    }
    if (old.stage === 'perdu' && row.stage !== 'perdu') {
      logSystem({ event: 'reopened', to: row.stage, old_loss_reason: old.loss_reason, old_loss_class: old.loss_class, old_loss_comment: old.loss_comment }, links);
    } else if (old.stage === 'perdu' && row.stage === 'perdu' && (old.loss_reason !== row.loss_reason || old.loss_unconfirmed !== row.loss_unconfirmed)) {
      logSystem({ event: 'loss_updated', loss_reason: row.loss_reason, loss_class: row.loss_class, loss_unconfirmed: row.loss_unconfirmed, old_loss_reason: old.loss_reason }, links);
    }
    if (moved && row.stage === 'realise' && !t.tasks.some((x) => x.deal_id === id && x.title.startsWith('Proposer Toit Tranquille') && x.status !== 'cancelled')) {
      addTask({ title: `Proposer Toit Tranquille – ${row.name}`, type: 'email', due_date: nowIso().slice(0, 10), origin: 'alert' });
    }
    return row;
  };
  return {
    currentUserId: async () => userId,
    getLists: async () => t.lists,
    getProfiles: async () => t.profiles,
    listContacts: async (filters = {}) => t.contacts.filter((c) => matchContact(c, filters)).slice(0, LIST_LIMIT),
    getContact: async (id) => t.contacts.find((c) => c.id === id) || null,
    createContact: async (payload) => insert('contacts', { ...payload, archived_at: null, merged_into: null }),
    updateContact: async (id, patch) => update('contacts', id, patch),
    async setContactArchived(id, archived) {
      const row = update('contacts', id, { archived_at: archived ? nowIso() : null });
      logSystem({ event: archived ? 'archived' : 'unarchived' }, { contact_id: id });
      return row;
    },
    async deleteContact(id) {
      if (t.deals.some((d) => d.contact_id === id)) throw new Error('Ce contact a des transactions : archivez-le au lieu de le supprimer.');
      t.contacts = t.contacts.filter((c) => c.id !== id);
    },
    async mergeContacts(keepId, absorbId) {
      const absorbed = t.contacts.find((c) => c.id === absorbId);
      for (const table of ['deals', 'quotes', 'tasks', 'activities']) for (const r of t[table]) if (r.contact_id === absorbId) r.contact_id = keepId;
      for (const l of t.links.filter((x) => x.contact_id === absorbId)) {
        if (!t.links.some((x) => x.contact_id === keepId && x.company_id === l.company_id)) t.links.push({ ...l, contact_id: keepId });
      }
      t.links = t.links.filter((x) => x.contact_id !== absorbId);
      update('contacts', absorbId, { merged_into: keepId, archived_at: absorbed.archived_at || nowIso() });
      logSystem({ event: 'contact_merged', absorbed_id: absorbId, absorbed_name: `${absorbed.first_name || ''} ${absorbed.last_name || ''}`.trim(), absorbed_email: absorbed.email }, { contact_id: keepId });
    },
    contactDuplicates: async (payload, excludeId) => findContactDuplicates(payload, t.contacts, excludeId),
    listCompanies: async (filters = {}) => t.companies.filter((c) => matchCompany(c, filters)).sort((a, b) => a.name.localeCompare(b.name)),
    getCompany: async (id) => t.companies.find((c) => c.id === id) || null,
    async createCompany(payload) {
      if (payload.vat_number && t.companies.some((c) => c.vat_number === payload.vat_number)) throw new Error('duplicate key value violates unique constraint "crm_companies_vat_number_key"');
      return insert('companies', { ...payload, archived_at: null });
    },
    updateCompany: async (id, patch) => update('companies', id, patch),
    async setCompanyArchived(id, archived) {
      const row = update('companies', id, { archived_at: archived ? nowIso() : null });
      logSystem({ event: archived ? 'archived' : 'unarchived' }, { company_id: id });
      return row;
    },
    companyDuplicates: async (payload, excludeId) => findCompanyDuplicates(payload, t.companies, excludeId),
    contactCompanies: async (contactId) => t.links.filter((l) => l.contact_id === contactId).map((l) => ({ role: l.role, company: t.companies.find((c) => c.id === l.company_id) })),
    companyContacts: async (companyId) => t.links.filter((l) => l.company_id === companyId).map((l) => ({ role: l.role, contact: t.contacts.find((c) => c.id === l.contact_id) })),
    async linkContactCompany(contactId, company, role) {
      const existing = t.links.find((l) => l.contact_id === contactId && l.company_id === company.id);
      if (existing) existing.role = role || null;
      else t.links.push({ contact_id: contactId, company_id: company.id, role: role || null });
      logSystem({ event: 'company_linked', company_name: company.name }, { contact_id: contactId, company_id: company.id });
    },
    async unlinkContactCompany(contactId, company) {
      t.links = t.links.filter((l) => !(l.contact_id === contactId && l.company_id === company.id));
      logSystem({ event: 'company_unlinked', company_name: company.name }, { contact_id: contactId, company_id: company.id });
    },
    listActivities: async ({ dealId, contactId, companyId, contactIds = [] }) => t.activities.filter((a) => (dealId ? a.deal_id === dealId : contactId
      ? a.contact_id === contactId
      : a.company_id === companyId || contactIds.includes(a.contact_id))),
    addActivity: async (payload) => insert('activities', { author_id: userId, occurred_at: nowIso(), pinned: false, edited_at: null, ...payload }),
    async updateActivity(id, patch) {
      const row = t.activities.find((a) => a.id === id);
      if (row.kind === 'system') throw new Error('crm_system_activity_readonly');
      const edited = 'body' in patch && patch.body !== row.body ? { edited_at: nowIso() } : {};
      return update('activities', id, { ...patch, ...edited });
    },
    async deleteActivity(id) {
      if (t.activities.find((a) => a.id === id)?.kind === 'system') throw new Error('Événement système non supprimable');
      t.activities = t.activities.filter((a) => a.id !== id);
    },
    related: async ({ contactIds = [], companyId = null }) => {
      const hit = (r) => contactIds.includes(r.contact_id) || (companyId && r.company_id === companyId);
      return {
        deals: t.deals.filter(hit),
        quotes: t.quotes.filter(hit),
        tasks: t.tasks.filter((x) => contactIds.includes(x.contact_id) && x.status === 'todo'),
      };
    },
    createDeal: async (payload) => insert('deals', { ...payload, amount_ht: null }),
    companyStats: async () => ({ links: t.links, deals: t.deals }),
    getSettings: async () => ({ ...(seed.settings || {}) }),
    listDeals: async () => t.deals.map(withLinks),
    getDeal: async (id) => {
      const d = t.deals.find((x) => x.id === id);
      return d ? withLinks(d) : null;
    },
    updateDeal: async (id, patch) => withLinks(applyDealUpdate(id, patch)),
    dealQuotes: async (dealId) => t.quotes.filter((q) => q.deal_id === dealId),
    async acceptQuote(id, fields) {
      const q = update('quotes', id, { ...fields, status: 'accepte' });
      const d = t.deals.find((x) => x.id === q.deal_id);
      if (d && q.amount_ht !== null && q.amount_ht !== undefined) Object.assign(d, { amount_ht: q.amount_ht, amount_origin: 'accepted' });
      return q;
    },
    listTasks: async ({ dealId, contactId, dealIds = [] }) => t.tasks.filter((x) => (dealId ? x.deal_id === dealId : x.contact_id === contactId || dealIds.includes(x.deal_id))),
    createTask: async (payload) => insert('tasks', { status: 'todo', origin: 'manual', priority: 'normal', is_exit: false, ...payload }),
    updateTask: async (id, patch) => update('tasks', id, patch),
    listViews: async (object) => t.views.filter((v) => v.object === object && (v.owner_id === userId || v.shared)),
    saveView: async (view) => insert('views', { owner_id: userId, ...view }),
    async deleteView(id) {
      t.views = t.views.filter((v) => v.id !== id);
    },
    async globalSearch(q) {
      const text = String(q || '').trim();
      if (text.length < 2) return { contacts: [], companies: [], quotes: [] };
      return {
        contacts: t.contacts.filter((c) => matchContact(c, { q: text })).slice(0, 8),
        companies: t.companies.filter((c) => matchCompany(c, { q: text })).slice(0, 5),
        quotes: t.quotes.filter((x) => String(x.number || '').toLowerCase().includes(text.toLowerCase())).slice(0, 5),
      };
    },
  };
}
