/** Notes et activités (F6) : types, filtres de timeline, épinglage. */

export const ACTIVITY_KINDS = [
  { value: 'note_contact', label: 'Note de contact' },
  { value: 'note_internal', label: 'Note interne' },
  { value: 'call', label: 'Appel' },
  { value: 'email', label: 'E-mail' },
  { value: 'sms', label: 'SMS' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'system', label: 'Événement' },
];

export const MANUAL_KINDS = ACTIVITY_KINDS.filter((k) => k.value !== 'system');
export const REAL_CONTACT_KINDS = ['note_contact', 'call', 'email', 'sms', 'whatsapp'];
export const CALL_DIRECTIONS = [
  { value: 'out', label: 'Sortant' },
  { value: 'in', label: 'Entrant' },
];
export const CALL_RESULTS = [
  { value: 'answered', label: 'Joint' },
  { value: 'voicemail', label: 'Messagerie' },
  { value: 'no_answer', label: 'Pas de réponse' },
  { value: 'wrong_number', label: 'Mauvais numéro' },
];

export const kindLabel = (kind) => ACTIVITY_KINDS.find((k) => k.value === kind)?.label ?? kind;

/** Formulaire du composeur → ligne crm_activities (CA-ACT-1). */
export function activityPayload(form, links) {
  const body = String(form.body || '').trim();
  const errors = {};
  if (!MANUAL_KINDS.some((k) => k.value === form.kind)) errors.kind = 'Type inconnu';
  const meta = {};
  if (form.kind === 'call') {
    meta.direction = form.direction || 'out';
    meta.result = form.result || 'answered';
    if (form.duration_min !== undefined && String(form.duration_min).trim() !== '') {
      const minutes = Number(String(form.duration_min).replace(',', '.'));
      if (!Number.isFinite(minutes) || minutes < 0) errors.duration_min = 'Durée invalide';
      else meta.duration_min = minutes;
    }
  } else if (!body) {
    errors.body = 'Texte obligatoire';
  }
  if (form.kind === 'email' && form.subject) meta.subject = String(form.subject).trim();
  if (!links.contact_id && !links.company_id && !links.deal_id) errors.links = 'Activité non rattachée';
  return {
    errors,
    payload: {
      kind: form.kind,
      body: body || null,
      meta,
      contact_id: links.contact_id ?? null,
      company_id: links.company_id ?? null,
      deal_id: links.deal_id ?? null,
      origin: 'manual',
    },
  };
}

export const PERIODS = [
  { value: 'all', label: 'Tout' },
  { value: '7', label: '7 derniers jours' },
  { value: '30', label: '30 derniers jours' },
  { value: '365', label: '12 derniers mois' },
];

/** CA-ACT-4 / CA-ACT-5 : filtre par type et période, épinglées en tête, puis du plus récent. */
export function filterTimeline(activities, { kind = 'all', period = 'all' } = {}, now = new Date()) {
  const since = period === 'all' ? null : new Date(now.getTime() - Number(period) * 86400000);
  return activities
    .filter((a) => kind === 'all' || a.kind === kind)
    .filter((a) => !since || new Date(a.occurred_at) >= since)
    .sort((a, b) => (b.pinned === a.pinned ? new Date(b.occurred_at) - new Date(a.occurred_at) : b.pinned ? 1 : -1));
}

/** CA-ACT-3 : un événement système n'est jamais supprimable ; une note l'est par son auteur ou l'admin. */
export function canDeleteActivity(activity, { userId, isAdmin }) {
  if (activity.kind === 'system') return false;
  return isAdmin || activity.author_id === userId;
}

export const canEditActivity = (activity) => activity.kind !== 'system';

const STAGE_EVENT = (meta, stageLabel) => `Étape : ${stageLabel(meta.from)} → ${stageLabel(meta.to)}`;

/** Texte d'un événement système. */
const QUOTE_STATUS_TEXT = { brouillon: 'Brouillon', pret: 'Prêt', envoye: 'Envoyé', accepte: 'Accepté', refuse: 'Refusé', expire: 'Expiré', remplace: 'Remplacé' };
const frDate = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '—');

export function systemEventText(activity, stageLabel = (s) => s, lossLabel = (s) => s) {
  const meta = activity.meta || {};
  if (meta.event === 'stage_change') {
    const reason = meta.to === 'perdu' && meta.loss_reason ? ` (motif : ${lossLabel(meta.loss_reason)})` : '';
    return STAGE_EVENT(meta, stageLabel) + reason;
  }
  if (meta.event === 'reopened') {
    return `Rouverte en « ${stageLabel(meta.to)} » ; ancien motif : ${lossLabel(meta.old_loss_reason)}${meta.old_loss_comment ? ` — ${meta.old_loss_comment}` : ''}`;
  }
  if (meta.event === 'loss_updated') {
    const unconfirmed = meta.loss_unconfirmed ? ' · raison non confirmée par le client' : '';
    return `Motif de perte : ${lossLabel(meta.old_loss_reason)} → ${lossLabel(meta.loss_reason)}${unconfirmed}`;
  }
  if (meta.event === 'contact_merged') {
    const who = meta.absorbed_name || meta.absorbed_email || meta.absorbed_phone || 'un contact';
    return `Fusion : ${who} a été fusionné dans ce contact`;
  }
  if (meta.event === 'company_linked') return `Lié à l'entreprise ${meta.company_name || ''}`.trim();
  if (meta.event === 'company_unlinked') return `Retiré de l'entreprise ${meta.company_name || ''}`.trim();
  if (meta.event === 'quote_status') return `Devis ${meta.number || ''} : ${QUOTE_STATUS_TEXT[meta.from] || meta.from} → ${QUOTE_STATUS_TEXT[meta.to] || meta.to}`;
  if (meta.event === 'validity_extended') return `Devis ${meta.number || ''} : validité prolongée du ${frDate(meta.from)} au ${frDate(meta.to)} (motif : ${meta.reason || '—'})`;
  if (meta.event === 'discount') {
    const where = meta.line === null || meta.line === undefined ? `formule ${Number(meta.formula) + 1}` : `formule ${Number(meta.formula) + 1}, ligne ${Number(meta.line) + 1}${meta.code ? ` (${meta.code})` : ''}`;
    const amount = meta.amount ? ` · ${Number(meta.amount).toLocaleString('fr-BE', { minimumFractionDigits: 2 })} € HTVA` : '';
    return `Remise devis ${meta.number || ''} : palier ${meta.tier}, ${meta.pct} %, ${where} · contrepartie : ${meta.counterpart || '—'}${amount}`;
  }
  if (meta.event === 'cadence_started') {
    const cad = meta.cadence === 'syndic' ? 'Syndic' : 'Standard';
    const ask = meta.ask_meeting ? ' · date de réunion à demander' : '';
    const exit = meta.exit_date ? ` · sortie le ${frDate(meta.exit_date)}` : '';
    return `Cadence ${cad} démarrée (devis ${meta.number || ''}) : ${meta.tasks} tâche${meta.tasks > 1 ? 's' : ''}${exit}${ask}`;
  }
  if (meta.event === 'cadence_stopped') return `Cadence arrêtée : réponse reçue (${kindLabel(meta.channel)}) · ${meta.cancelled} tâche${meta.cancelled > 1 ? 's' : ''} annulée${meta.cancelled > 1 ? 's' : ''}`;
  if (meta.event === 'archived') return 'Archivé';
  if (meta.event === 'unarchived') return 'Désarchivé';
  return meta.event || 'Événement';
}
