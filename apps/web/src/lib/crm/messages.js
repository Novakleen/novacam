/**
 * LOT 1 CRM 1.5 — modèles de messages (CA-MOD-4) et cadences de relance (CA-TAC-2..6, 11).
 * Même logique que crm_quotes_cadence / crm_cadence_add_task (migration *_crm_lot1_cadences.sql),
 * pour l'aperçu dev et l'écran. Aucun envoi : la cadence crée des tâches avec leur texte.
 */
import { addDays } from './tasks.js';

export const MESSAGE_CHANNELS = [
  { value: 'email', label: 'E-mail' },
  { value: 'sms', label: 'SMS' },
  { value: 'call_note', label: 'Script d’appel' },
  { value: 'whatsapp', label: 'WhatsApp' },
];
export const MESSAGE_CATEGORIES = [
  { value: 'cadence_standard', label: 'Cadence Standard' },
  { value: 'cadence_syndic', label: 'Cadence Syndic' },
  { value: 'alerte', label: 'Alertes devis' },
  { value: 'toit_tranquille', label: 'Toit Tranquille' },
  { value: 'autre', label: 'Autre' },
];
export const MESSAGE_LANGS = ['fr', 'nl', 'en'];
export const MESSAGE_VARIABLES = ['contact.prenom', 'contact.nom', 'adresse', 'numero', 'owner.prenom', 'date_reunion', 'validite'];

const VAR_RE = /\{\{\s*([^{}]+?)\s*\}\}/g;

/** Remplace {{variable}} ; les variables inconnues restent visibles. */
export function fillMessage(text, vars = {}) {
  if (text === null || text === undefined) return null;
  return String(text).replace(VAR_RE, (all, name) => (name in vars ? String(vars[name] ?? '') : all));
}

export function unknownMessageVariables(text) {
  return [...new Set([...String(text || '').matchAll(VAR_RE)].map((m) => m[1]).filter((v) => !MESSAGE_VARIABLES.includes(v)))];
}

// GSM 03.38 (alphabet de base + extension) : au-delà, le SMS passe en UCS-2.
const GSM = '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM_EXT = '^{}\\[~]|€';

/** Nombre de SMS : GSM-7 160 / 153 par segment, UCS-2 70 / 67. */
export function smsSegments(text) {
  const chars = [...String(text || '')];
  const gsm = chars.every((c) => GSM.includes(c) || GSM_EXT.includes(c));
  if (gsm) {
    const units = chars.reduce((n, c) => n + (GSM_EXT.includes(c) ? 2 : 1), 0);
    return { encoding: 'GSM-7', units, segments: units === 0 ? 0 : units <= 160 ? 1 : Math.ceil(units / 153) };
  }
  const units = chars.reduce((n, c) => n + (c.codePointAt(0) > 0xffff ? 2 : 1), 0);
  return { encoding: 'UCS-2', units, segments: units <= 70 ? 1 : Math.ceil(units / 67) };
}

const frDate = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');

/** Variables d'une tâche de cadence (comme crm_cadence_vars). */
export function cadenceVars({ quote = {}, deal = {}, contact = {}, owner = null }) {
  const street = [deal.site_street, deal.site_number].filter(Boolean).join(' ');
  const city = [deal.site_postal_code, deal.site_city].filter(Boolean).join(' ');
  return {
    'contact.prenom': contact?.first_name || '',
    'contact.nom': contact?.last_name || '',
    adresse: [street, city].filter(Boolean).join(', ') || deal.name || '',
    numero: quote.number || '',
    'owner.prenom': (owner?.full_name || '').split(' ')[0] || '',
    date_reunion: frDate(deal.meeting_date),
    validite: frDate(quote.validity_date),
    _lang: contact?.language || quote.language || 'fr',
  };
}

/** Modèle actif d'un code dans la langue, sinon FR. */
export function pickTemplate(templates = [], code, lang) {
  if (!code) return null;
  const active = templates.filter((t) => t.code === code && t.active !== false);
  return active.find((t) => t.language === lang) || active.find((t) => t.language === 'fr') || null;
}

/** Tâche prête à créer depuis une étape (titre, type, texte figé : CA-TAC-11). */
export function cadenceTask(step, { templates, vars }) {
  const tpl = pickTemplate(templates, step.template, vars._lang);
  const types = ['call', 'email', 'sms', 'whatsapp', 'visit', 'other'];
  return {
    title: String(step.title || '').trim() || tpl?.name || 'Relance',
    type: types.includes(step.type) ? step.type : 'other',
    message_template_id: tpl?.id ?? null,
    message_subject: tpl ? fillMessage(tpl.subject, vars) : null,
    message_body: tpl ? fillMessage(tpl.body, vars) : null,
  };
}

/** Cadence de la transaction : choix manuel, sinon Syndic (contact syndic / ACP ou devis ≥ seuil), sinon Standard. */
export function chooseCadence({ deal = {}, contact = {}, quote = {}, settings = {}, lists = [] }) {
  if (deal.cadence) return deal.cadence;
  const type = lists.find((l) => l.list === 'client_type' && l.code === contact?.client_type);
  const threshold = settings.syndic_threshold_ht;
  if (type?.meta?.variant === 'syndic') return 'syndic';
  if (threshold !== null && threshold !== undefined && Number(quote.amount_ht || 0) >= Number(threshold)) return 'syndic';
  return 'standard';
}

const sortByDay = (steps) => [...(Array.isArray(steps) ? steps : [])].sort((a, b) => Number(a.day) - Number(b.day));

/**
 * Plan de la cadence à l'envoi (CA-TAC-2) : étapes datées.
 * Syndic : sortie J−N avant la réunion (ou J+N après l'envoi) ; une étape postérieure à la sortie
 * n'est pas créée ; sans date de réunion → Standard + « Demander la date de réunion ».
 */
export function cadencePlan({ base, deal = {}, contact = {}, quote = {}, settings = {}, lists = [] }) {
  let cadence = chooseCadence({ deal, contact, quote, settings, lists });
  const syndic = settings.cadence_syndic || {};
  const ex = syndic.exit || {};
  let ask = false;
  if (cadence === 'syndic' && ex.mode === 'before_meeting' && !deal.meeting_date) {
    cadence = 'standard';
    ask = true;
  }
  const out = [];
  let exitDate = null;
  if (cadence === 'syndic') {
    if (ex.mode === 'before_meeting' && Number.isInteger(ex.days)) {
      const d = addDays(deal.meeting_date, -ex.days);
      exitDate = d > base ? d : base;
    } else if (ex.mode === 'after_send' && Number.isInteger(ex.days)) exitDate = addDays(base, ex.days);
    let i = 0;
    for (const s of sortByDay(syndic.steps)) {
      i += 1;
      const due = addDays(base, Number(s.day) || 0);
      if (exitDate && due > exitDate) continue;
      out.push({ step: s, due_date: due, cadence_step: i, is_exit: false });
    }
    if (exitDate) out.push({ step: ex, due_date: exitDate, cadence_step: i + 1, is_exit: true });
  } else {
    sortByDay(settings.cadence_standard).forEach((s, idx) => out.push({ step: s, due_date: addDays(base, Number(s.day) || 0), cadence_step: idx + 1, is_exit: !!s.exit }));
    if (ask) {
      const s = syndic.no_meeting || { day: 0, type: 'email', title: 'Demander la date de réunion' };
      out.push({ step: s, due_date: addDays(base, Number(s.day) || 0), cadence_step: 0, is_exit: false });
    }
  }
  return { cadence, ask, exitDate, steps: out };
}

/** Modèles regroupés par code (une ligne par modèle, ses langues dedans) pour l'écran 13. */
export function groupMessageTemplates(templates = []) {
  const groups = new Map();
  for (const t of templates) {
    const key = t.code || t.id;
    if (!groups.has(key)) groups.set(key, { code: key, name: t.name, channel: t.channel, category: t.category || 'autre', active: t.active !== false, langs: {} });
    const g = groups.get(key);
    g.langs[t.language] = t;
    if (t.language === 'fr') g.name = t.name;
  }
  return [...groups.values()].sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
}

/** « Utilisé par » (écran 13) : étapes de cadence qui pointent sur ce modèle. */
export function messageUsage(code, settings = {}, category = null) {
  const out = [];
  for (const s of Array.isArray(settings.cadence_standard) ? settings.cadence_standard : []) if (s.template === code) out.push(`Standard (J+${s.day})`);
  const syn = settings.cadence_syndic || {};
  for (const s of syn.steps || []) if (s.template === code) out.push(`Syndic (J+${s.day})`);
  if (syn.exit?.template === code) out.push(syn.exit.mode === 'after_send' ? `Syndic (sortie J+${syn.exit.days ?? '?'})` : `Syndic (J−${syn.exit.days ?? '?'} avant réunion)`);
  if (syn.no_meeting?.template === code) out.push('Syndic sans date de réunion');
  if (settings.cadence_closing?.template === code) out.push(`Après la sortie (J+${settings.cadence_closing.days})`);
  if (!out.length && category === 'alerte') out.push('Alertes devis (sous-lot 1.6)');
  if (!out.length && category === 'toit_tranquille') out.push('Proposition Toit Tranquille (sous-lot 1.6)');
  return out;
}
