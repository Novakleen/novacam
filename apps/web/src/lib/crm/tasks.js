/** Tâches (F5, CA-TAC-1) : création, report, statut. */

export const TASK_TYPE_OPTIONS = [
  { value: 'call', label: 'Appel' },
  { value: 'email', label: 'E-mail' },
  { value: 'sms', label: 'SMS' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'visit', label: 'Visite' },
  { value: 'other', label: 'Autre' },
];
export const TASK_PRIORITIES = [
  { value: 'low', label: 'Basse' },
  { value: 'normal', label: 'Normale' },
  { value: 'high', label: 'Haute' },
];
export const TASK_STATUS_LABEL = { todo: 'À faire', done: 'Faite', cancelled: 'Annulée' };
export const TASK_ORIGIN_LABEL = { manual: 'manuelle', cadence: 'cadence', review: 'réexamen', alert: 'alerte' };

/** Date du jour à Bruxelles, AAAA-MM-JJ. */
export function todayIso(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels' }).format(now);
}

export function addDays(isoDate, days) {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Formulaire → ligne crm_tasks ; une tâche liée à une transaction l'est aussi à son contact. */
export function taskPayload(form, links = {}) {
  const errors = {};
  const title = String(form.title || '').trim();
  if (!title) errors.title = 'Titre obligatoire';
  if (!form.due_date || !/^\d{4}-\d{2}-\d{2}$/.test(form.due_date)) errors.due_date = 'Échéance obligatoire';
  if (!form.owner_id) errors.owner_id = 'Owner obligatoire';
  if (!TASK_TYPE_OPTIONS.some((t) => t.value === form.type)) errors.type = 'Type inconnu';
  const deal_id = links.deal_id ?? form.deal_id ?? null;
  const contact_id = links.contact_id ?? form.contact_id ?? null;
  const quote_id = links.quote_id ?? form.quote_id ?? null;
  if (!deal_id && !contact_id && !quote_id) errors.links = 'Tâche non rattachée';
  return {
    errors,
    payload: {
      title, type: form.type, due_date: form.due_date, owner_id: form.owner_id || null,
      priority: form.priority || 'normal', deal_id, contact_id, quote_id,
    },
  };
}

/** Statut : terminer / annuler / rouvrir. */
export function taskStatusPatch(status, result = null, now = new Date()) {
  if (status === 'done') return { status, done_at: now.toISOString(), result: result || null };
  if (status === 'cancelled') return { status, done_at: null, result: result || null };
  return { status: 'todo', done_at: null, result: null };
}

/** Ouvertes d'abord (par échéance), puis faites / annulées (plus récentes d'abord). */
export function sortTasks(tasks) {
  return [...tasks].sort((a, b) => {
    if ((a.status === 'todo') !== (b.status === 'todo')) return a.status === 'todo' ? -1 : 1;
    if (a.status === 'todo') return String(a.due_date).localeCompare(String(b.due_date));
    return String(b.done_at || b.updated_at || '').localeCompare(String(a.done_at || a.updated_at || ''));
  });
}

export const isOverdue = (task, today = todayIso()) => task.status === 'todo' && task.due_date < today;
