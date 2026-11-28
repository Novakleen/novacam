/**
 * Accès aux données CRM (contacts, entreprises, activités, vues…).
 * Deux implémentations du même contrat : Supabase (prod) et mémoire (aperçus dev).
 */
import { supabase } from '@/lib/customSupabaseClient';
import { WORDMARK_SRC, fetchCompanyLogoUrl } from '@/lib/companyBranding';
import { findContactDuplicates, isPhoneQuery, matchContact, phoneNeedle, searchTerms } from './contacts.js';
import { findCompanyDuplicates, matchCompany } from './companies.js';
import { settingsFromRows } from './settings.js';
import { isTtForbidden, maxFormulas, quoteDiscounts, storedQuoteAmount, validateDiscount } from './quotes.js';
import { dealsTouchedByRealContact } from './alerts.js';
import { addDays, todayIso } from './tasks.js';
import { cadencePlan, cadenceTask, cadenceVars, fillMessage, pickTemplate } from './messages.js';

export const LIST_LIMIT = 500;
export const DEAL_LIMIT = 2000;
const DEAL_SELECT = '*, contact:crm_contacts(id, first_name, last_name, email, phone, language, client_type), company:crm_companies(id, name)';
const QUOTE_SELECT = '*, deal:crm_deals(*), contact:crm_contacts(id, first_name, last_name, email, phone, language, client_type), company:crm_companies(id, name)';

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

const RESPONSE_RESULT = 'cadence arrêtée : réponse reçue';
const responseActivity = (channel, note) => ({
  kind: channel, body: String(note || '').trim(), origin: 'manual',
  meta: { response_received: true, ...(channel === 'call' ? { direction: 'in', result: 'answered' } : {}) },
});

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
    companyLogo: () => fetchCompanyLogoUrl(),
    async expireDueQuotes() {
      // CA-DEV-6 : passe en « Expiré » les devis envoyés dont la validité est dépassée.
      const { error } = await db.rpc('crm_quotes_expire_due');
      if (error) console.warn('crm_quotes_expire_due', error.message);
    },
    async dealQuotes(dealId) {
      await this.expireDueQuotes();
      return unwrap(await db.from('crm_quotes').select('*').eq('deal_id', dealId).order('created_at', { ascending: false }));
    },
    acceptQuote: async (id, fields) => unwrap(await db.from('crm_quotes').update({ ...fields, status: 'accepte' }).eq('id', id).select().single()),
    async listQuotes() {
      await this.expireDueQuotes();
      return unwrap(await db.from('crm_quotes').select(QUOTE_SELECT).order('created_at', { ascending: false }).limit(DEAL_LIMIT));
    },
    async getQuote(id) {
      await this.expireDueQuotes();
      return unwrap(await db.from('crm_quotes').select(QUOTE_SELECT).eq('id', id).maybeSingle());
    },
    createQuote: async (payload) => unwrap(await db.from('crm_quotes').insert(payload).select(QUOTE_SELECT).single()),
    updateQuote: async (id, patch) => unwrap(await db.from('crm_quotes').update(patch).eq('id', id).select(QUOTE_SELECT).single()),
    listQuoteTemplates: async () => unwrap(await db.from('crm_quote_templates').select('*').order('name')),
    createQuoteTemplate: async (payload) => unwrap(await db.from('crm_quote_templates').insert(payload).select().single()),
    updateQuoteTemplate: async (id, patch) => unwrap(await db.from('crm_quote_templates').update(patch).eq('id', id).select().single()),
    templateVersions: async (id) => unwrap(await db.from('crm_quote_template_versions').select('*').eq('template_id', id).order('version', { ascending: false })),
    listProducts: async () => unwrap(await db.from('crm_products').select('*').order('code')),
    createProduct: async (payload) => unwrap(await db.from('crm_products').insert(payload).select().single()),
    updateProduct: async (id, patch) => unwrap(await db.from('crm_products').update(patch).eq('id', id).select().single()),
    async listTasks({ dealId, contactId, dealIds = [] }) {
      let query = db.from('crm_tasks').select('*');
      if (dealId) query = query.eq('deal_id', dealId);
      else query = query.or([`contact_id.eq.${contactId}`, ...(dealIds.length ? [`deal_id.in.(${dealIds.join(',')})`] : [])].join(','));
      return unwrap(await query.order('due_date').limit(500));
    },
    createTask: async (payload) => unwrap(await db.from('crm_tasks').insert(payload).select().single()),
    updateTask: async (id, patch) => unwrap(await db.from('crm_tasks').update(patch).eq('id', id).select().single()),
    /** Toutes les tâches à faire (relances du jour, marqueur « sans prochaine action »). */
    listOpenTasks: async () => unwrap(await db.from('crm_tasks').select('*').eq('status', 'todo').order('due_date').limit(DEAL_LIMIT)),
    /** CA-TAC-12 : crée les tâches « Prolonger ou relancer » dues (idempotent, aussi lancé chaque nuit). */
    async runAlerts() {
      const { error } = await db.rpc('crm_alerts_run');
      if (error) console.warn('crm_alerts_run', error.message);
    },
    listMessageTemplates: async () => unwrap(await db.from('crm_message_templates').select('*').order('category').order('name').order('language')),
    createMessageTemplate: async (payload) => unwrap(await db.from('crm_message_templates').insert(payload).select().single()),
    updateMessageTemplate: async (id, patch) => unwrap(await db.from('crm_message_templates').update(patch).eq('id', id).select().single()),
    deleteMessageTemplate: async (id) => unwrap(await db.from('crm_message_templates').delete().eq('id', id)),
    /** CA-TAC-4 « Réponse reçue » : contact réel journalisé, tâches de cadence à faire annulées. */
    async responseReceived({ deal, channel, note }) {
      const links = { deal_id: deal.id, contact_id: deal.contact_id };
      const cancelled = unwrap(await db.from('crm_tasks').update({ status: 'cancelled', result: RESPONSE_RESULT })
        .eq('deal_id', deal.id).eq('origin', 'cadence').eq('status', 'todo').select('id'));
      await db.from('crm_activities').insert({ ...responseActivity(channel, note), ...links }).then(unwrap);
      await logSystem({ event: 'cadence_stopped', channel, cancelled: cancelled.length }, links);
      return cancelled.length;
    },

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
    templates: [...(seed.templates || [])],
    templateVersions: [],
    products: [...(seed.products || [])],
    messages: [...(seed.messageTemplates || [])],
  };
  let quoteCounter = (seed.quotes || []).length + 10;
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
  // CA-ACT-6 (comme crm_activities_guard / crm_activities_contact_touch) : un contact réel remet le compteur à zéro.
  const touchRealContact = (a) => {
    if (!['note_contact', 'call', 'email', 'sms', 'whatsapp'].includes(a.kind)) return;
    const stamp = (row) => {
      if (row && (!row.last_real_contact_at || row.last_real_contact_at < a.occurred_at)) row.last_real_contact_at = a.occurred_at;
    };
    stamp(t.contacts.find((c) => c.id === a.contact_id));
    const family = (stage) => t.lists.find((l) => l.list === 'stage' && l.code === stage)?.meta?.family || 'open';
    for (const d of dealsTouchedByRealContact(t.deals, a, family)) stamp(d);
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
      // CA-TAC-13 (comme crm_tasks_alert_message) : modèle « proposer_tt » dans la langue du contact.
      addTask({ title: `Proposer Toit Tranquille – ${row.name}`, type: 'email', due_date: todayIso(), origin: 'alert', alert_kind: 'tt_proposal', ...alertMessage('proposer_tt', row) });
    }
    return row;
  };
  const alertMessage = (code, deal, quote = null) => {
    const contact = t.contacts.find((c) => c.id === (quote?.contact_id || deal.contact_id));
    const q = quote || t.quotes.filter((x) => x.deal_id === deal.id).sort((a, b) => (b.status === 'accepte') - (a.status === 'accepte') || String(b.sent_at || '').localeCompare(String(a.sent_at || '')))[0] || {};
    const vars = cadenceVars({ quote: q, deal, contact, owner: t.profiles.find((p) => p.id === deal.owner_id) });
    const m = pickTemplate(t.messages, code, contact?.language || q.language || 'fr');
    return m ? { message_template_id: m.id, message_subject: fillMessage(m.subject, vars), message_body: fillMessage(m.body, vars) } : {};
  };
  // Comme crm_alerts_run (aperçu dev) : J−N avant validité → « Prolonger ou relancer ».
  const runAlerts = () => {
    const today = todayIso();
    const days = Number((seed.settings || {}).validity_alert_days) || 7;
    for (const q of t.quotes) {
      if (q.status !== 'envoye' || !q.validity_date || q.validity_date < today || addDays(q.validity_date, -days) > today) continue;
      const kind = `validity_${q.validity_date.replace(/-/g, '')}`;
      const deal = t.deals.find((d) => d.id === q.deal_id);
      if (!deal || ['perdu', 'parque'].includes(deal.stage) || t.tasks.some((x) => x.quote_id === q.id && x.alert_kind === kind)) continue;
      const due = addDays(q.validity_date, -days);
      insert('tasks', { title: `Prolonger ou relancer – ${q.number}`, type: 'email', due_date: due > today ? due : today, owner_id: deal.owner_id, status: 'todo', priority: 'normal',
        origin: 'alert', alert_kind: kind, is_exit: false, deal_id: q.deal_id, contact_id: q.contact_id || deal.contact_id, quote_id: q.id, ...alertMessage('prolonger_relancer', deal, q) });
    }
  };
  const quoteLinks = (q) => ({
    ...q,
    deal: t.deals.find((d) => d.id === q.deal_id) || null,
    contact: t.contacts.find((c) => c.id === q.contact_id) || null,
    company: t.companies.find((c) => c.id === q.company_id) || null,
  });
  const cancelCadence = (dealId, result) => {
    const open = t.tasks.filter((task) => task.deal_id === dealId && task.origin === 'cadence' && task.status === 'todo');
    for (const task of open) Object.assign(task, { status: 'cancelled', result: result ?? task.result ?? null });
    return open.length;
  };
  const addCadenceTask = (q, step, due, cadence, cadenceStep, isExit) => {
    const deal = t.deals.find((d) => d.id === q.deal_id) || {};
    const contact = t.contacts.find((c) => c.id === (q.contact_id || deal.contact_id));
    const vars = cadenceVars({ quote: q, deal, contact, owner: t.profiles.find((p) => p.id === deal.owner_id) });
    insert('tasks', {
      ...cadenceTask(step, { templates: t.messages, vars }), due_date: due, owner_id: deal.owner_id, status: 'todo', priority: 'normal', origin: 'cadence',
      cadence, cadence_step: cadenceStep, is_exit: isExit, deal_id: q.deal_id, contact_id: q.contact_id || deal.contact_id, quote_id: q.id,
    });
  };
  // Comme crm_quotes_cadence (aperçu dev).
  const startCadence = (q) => {
    const deal = t.deals.find((d) => d.id === q.deal_id) || {};
    const contact = t.contacts.find((c) => c.id === (q.contact_id || deal.contact_id));
    const plan = cadencePlan({ base: String(q.sent_at || nowIso()).slice(0, 10), deal, contact, quote: q, settings: seed.settings || {}, lists: t.lists });
    cancelCadence(q.deal_id, 'cadence remplacée : nouvel envoi');
    for (const s of plan.steps) addCadenceTask(q, s.step, s.due_date, plan.cadence, s.cadence_step, s.is_exit);
    quoteLog(q, { event: 'cadence_started', cadence: plan.cadence, tasks: plan.steps.length, ask_meeting: plan.ask, exit_date: plan.exitDate });
  };
  const QUOTE_NEXT = { brouillon: ['pret', 'envoye', 'remplace'], pret: ['brouillon', 'envoye', 'remplace'], envoye: ['accepte', 'refuse', 'expire', 'remplace'], expire: ['envoye', 'refuse', 'remplace'], refuse: ['remplace'] };
  const quoteLog = (q, meta) => logSystem({ number: q.number, ...meta }, { deal_id: q.deal_id, contact_id: q.contact_id, quote_id: q.id });
  // Mêmes règles que crm_quotes_guard / crm_quotes_lifecycle / crm_quotes_freeze (aperçu dev).
  const writeQuote = (id, patch) => {
    const settings = seed.settings || {};
    const today = todayIso();
    const old = id ? { ...t.quotes.find((x) => x.id === id) } : null;
    const next = { ...(old || { status: 'brouillon', version: 1, formulas: [], vat_rate: 21, language: 'fr', variant: 'standard', clean_roof_guarantee: false }), ...patch };
    // CA-DEV-20 (comme crm_quotes_send_checks).
    if (old && !['brouillon', 'pret'].includes(old.status) && 'vat6_attestation' in patch && !!patch.vat6_attestation !== !!old.vat6_attestation) fail('crm_quote_frozen');
    if (Number(next.vat_rate) !== 6) next.vat6_attestation = false;
    if (!next.vat6_attestation) Object.assign(next, { vat6_attestation: false, vat6_attested_at: null, vat6_attested_by: null });
    else if (!old?.vat6_attestation) Object.assign(next, { vat6_attested_at: nowIso(), vat6_attested_by: userId });
    if (old && !['brouillon', 'pret'].includes(old.status)) {
      for (const k of ['formulas', 'vat_rate', 'language', 'snapshot']) if (k in patch && JSON.stringify(patch[k]) !== JSON.stringify(old[k])) fail('crm_quote_frozen');
    }
    if (!old || JSON.stringify(next.formulas) !== JSON.stringify(old.formulas)) {
      if (next.formulas.length > maxFormulas(settings)) fail('crm_quote_formula_count');
      if (next.formulas.some((f) => isTtForbidden(f.name) || (f.lines || []).some((l) => isTtForbidden(l.code) || Object.values(l.labels || {}).some(isTtForbidden)))) fail('crm_quote_tt_forbidden');
      const phrase = t.deals.find((d) => d.id === next.deal_id)?.price_phrase;
      for (const d of quoteDiscounts(next.formulas)) {
        const err = validateDiscount(d, { tiers: settings.discount_tiers || [], pricePhrase: phrase });
        if (err) fail(/palier obligatoire/i.test(err) ? 'crm_discount_tier_required' : /dépasse|négative/.test(err) ? 'crm_discount_over_tier'
          : /phrase/.test(err) ? 'crm_discount_price_phrase_required' : /bonus déjà/.test(err) ? 'crm_discount_counterpart_is_bonus' : 'crm_discount_counterpart_required');
      }
    }
    if (old && ['envoye', 'expire'].includes(old.status) && next.validity_date !== old.validity_date) {
      if (!next.validity_date || next.validity_date <= old.validity_date || !String(next.extension_reason || '').trim()) fail('crm_quote_extension_invalid');
      if (old.status === 'expire' && next.status === 'expire' && next.validity_date >= today) next.status = 'envoye';
    } else if (old && !['brouillon', 'pret'].includes(old.status) && next.validity_date !== old.validity_date) fail('crm_quote_frozen');
    if (!old && !['brouillon', 'pret'].includes(next.status)) fail('crm_quote_transition');
    if (old && next.status !== old.status) {
      if (!(QUOTE_NEXT[old.status] || []).includes(next.status)) fail('crm_quote_transition');
      if (next.status === 'envoye') {
        if (!next.validity_date || next.validity_date < today) fail('crm_quote_expired');
        if (!next.snapshot || (next.snapshot.blockers || []).length) fail('crm_quote_send_blocked');
        if (['brouillon', 'pret'].includes(old.status) && Number(next.vat_rate) === 6 && !next.vat6_attestation) fail('crm_quote_vat6_attestation');
        next.sent_at = next.sent_at || nowIso();
      }
      if (next.status === 'accepte') {
        if (old.validity_date < today) fail('crm_quote_expired');
        if (next.accepted_formula === null || next.accepted_formula === undefined || !next.accepted_at || !next.accepted_channel || !String(next.accepted_proof || '').trim()) fail('crm_quote_accept_incomplete');
      }
    }
    next.amount_ht = storedQuoteAmount(next);
    // Comme crm_quotes_ready_at : depuis quand le devis est « prêt » (CA-TDB-6).
    if (next.status === 'pret') next.ready_at = old?.status === 'pret' ? old.ready_at ?? nowIso() : nowIso();
    else next.ready_at = null;
    let row;
    if (old) row = update('quotes', id, next);
    else {
      quoteCounter += 1;
      row = insert('quotes', { ...next, number: `D-${today.slice(0, 4)}-${String(quoteCounter).padStart(4, '0')}`, created_by: userId });
    }
    // Effets après écriture.
    if (!old && row.previous_quote_id) {
      const prev = t.quotes.find((x) => x.id === row.previous_quote_id);
      if (prev && ['brouillon', 'pret', 'envoye', 'expire', 'refuse'].includes(prev.status)) {
        quoteLog(prev, { event: 'quote_status', from: prev.status, to: 'remplace' });
        prev.status = 'remplace';
      }
    }
    if (old && row.status !== old.status) {
      quoteLog(row, { event: 'quote_status', from: old.status, to: row.status });
      if (['accepte', 'refuse'].includes(row.status)) cancelCadence(row.deal_id);
      if (row.status === 'envoye' && ['brouillon', 'pret'].includes(old.status)) startCadence(row);
      const deal = t.deals.find((d) => d.id === row.deal_id);
      if (row.status === 'envoye' && deal?.stage === 'nouveau') applyDealUpdate(deal.id, { stage: 'devis_envoye' });
      if (row.status === 'accepte' && deal && ['nouveau', 'devis_envoye', 'decision'].includes(deal.stage)) applyDealUpdate(deal.id, { stage: 'signe' });
    }
    if (old && row.validity_date !== old.validity_date && ['envoye', 'expire'].includes(old.status)) {
      quoteLog(row, { event: 'validity_extended', from: old.validity_date, to: row.validity_date, reason: row.extension_reason });
    }
    if (!old || JSON.stringify(row.formulas) !== JSON.stringify(old.formulas)) {
      const before = old ? quoteDiscounts(old.formulas).map((d) => JSON.stringify(d)) : [];
      for (const d of quoteDiscounts(row.formulas)) if (!before.includes(JSON.stringify(d))) quoteLog(row, { event: 'discount', ...d });
    }
    // Montant de la transaction (CA-TRA-8).
    const deal = t.deals.find((d) => d.id === row.deal_id);
    if (deal) {
      const quotes = t.quotes.filter((q) => q.deal_id === deal.id);
      const accepted = quotes.find((q) => q.status === 'accepte' && q.amount_ht !== null && q.amount_ht !== undefined);
      const sent = quotes.filter((q) => q.sent_at && q.status !== 'remplace' && q.amount_ht !== null && q.amount_ht !== undefined).sort((a, b) => String(b.sent_at).localeCompare(String(a.sent_at)))[0];
      if (accepted) Object.assign(deal, { amount_ht: accepted.amount_ht, amount_origin: 'accepted' });
      else if (sent) Object.assign(deal, { amount_ht: sent.amount_ht, amount_origin: 'recommended' });
    }
    return { ...t.quotes.find((x) => x.id === row.id) };
  };
  const expireDue = () => {
    const today = todayIso();
    for (const q of t.quotes) if (q.status === 'envoye' && q.validity_date && q.validity_date < today) writeQuote(q.id, { status: 'expire' });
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
    async addActivity(payload) {
      const row = insert('activities', { author_id: userId, occurred_at: nowIso(), pinned: false, edited_at: null, ...payload });
      touchRealContact(row);
      return row;
    },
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
    companyLogo: async () => WORDMARK_SRC,
    expireDueQuotes: async () => expireDue(),
    dealQuotes: async (dealId) => {
      expireDue();
      return t.quotes.filter((q) => q.deal_id === dealId);
    },
    acceptQuote: async (id, fields) => writeQuote(id, { ...fields, status: 'accepte' }),
    listQuotes: async () => {
      expireDue();
      return t.quotes.map(quoteLinks);
    },
    getQuote: async (id) => {
      expireDue();
      const q = t.quotes.find((x) => x.id === id);
      return q ? quoteLinks(q) : null;
    },
    createQuote: async (payload) => quoteLinks(writeQuote(null, payload)),
    updateQuote: async (id, patch) => quoteLinks(writeQuote(id, patch)),
    listQuoteTemplates: async () => [...t.templates].sort((a, b) => a.name.localeCompare(b.name)),
    createQuoteTemplate: async (payload) => insert('templates', { version: 1, active: true, variant: 'standard', ...payload }),
    async updateQuoteTemplate(id, patch) {
      const old = t.templates.find((x) => x.id === id);
      if ('blocks' in patch && JSON.stringify(patch.blocks) !== JSON.stringify(old.blocks)) {
        t.templateVersions.unshift({ id: uid(), template_id: id, version: old.version, blocks: old.blocks, created_at: nowIso(), created_by: userId });
        return update('templates', id, { ...patch, version: old.version + 1 });
      }
      return update('templates', id, patch);
    },
    templateVersions: async (id) => t.templateVersions.filter((v) => v.template_id === id),
    listProducts: async () => [...t.products].sort((a, b) => a.code.localeCompare(b.code)),
    createProduct: async (payload) => insert('products', { active: true, names: {}, descriptions: {}, ...payload }),
    updateProduct: async (id, patch) => update('products', id, patch),
    listTasks: async ({ dealId, contactId, dealIds = [] }) => t.tasks.filter((x) => (dealId ? x.deal_id === dealId : x.contact_id === contactId || dealIds.includes(x.deal_id))),
    createTask: async (payload) => insert('tasks', { status: 'todo', origin: 'manual', priority: 'normal', is_exit: false, ...payload }),
    listOpenTasks: async () => t.tasks.filter((x) => x.status === 'todo'),
    runAlerts: async () => runAlerts(),
    updateTask: async (id, patch) => {
      const old = { ...t.tasks.find((x) => x.id === id) };
      const row = update('tasks', id, patch);
      // CA-TAC-6 (comme crm_tasks_cadence_exit_done) : sortie faite, transaction ouverte → proposer la clôture.
      const deal = t.deals.find((d) => d.id === row.deal_id);
      const open = t.lists.find((l) => l.list === 'stage' && l.code === deal?.stage)?.meta?.family === 'open';
      if (row.origin === 'cadence' && row.is_exit && row.status === 'done' && old.status !== 'done' && row.quote_id && open) {
        const cfg = (seed.settings || {}).cadence_closing || { days: 7, type: 'call', title: 'Proposer la clôture : pas de réponse' };
        addCadenceTask(t.quotes.find((q) => q.id === row.quote_id), cfg, addDays(todayIso(), Number(cfg.days) || 7), row.cadence, null, false);
      }
      return row;
    },
    listMessageTemplates: async () => [...t.messages],
    createMessageTemplate: async (payload) => insert('messages', { active: true, ...payload }),
    updateMessageTemplate: async (id, patch) => update('messages', id, patch),
    async deleteMessageTemplate(id) {
      t.messages = t.messages.filter((m) => m.id !== id);
      for (const task of t.tasks) if (task.message_template_id === id) task.message_template_id = null; // le texte reste (CA-TAC-11)
    },
    async responseReceived({ deal, channel, note }) {
      const links = { deal_id: deal.id, contact_id: deal.contact_id };
      const cancelled = cancelCadence(deal.id, RESPONSE_RESULT);
      touchRealContact(insert('activities', { author_id: userId, occurred_at: nowIso(), pinned: false, edited_at: null, ...responseActivity(channel, note), ...links }));
      logSystem({ event: 'cadence_stopped', channel, cancelled }, links);
      return cancelled;
    },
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
