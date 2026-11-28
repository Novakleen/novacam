/** Alertes in-app du sous-lot 1.6 (F5, F11) : relances du jour, dormantes, étapes à mettre à jour. */
import { addDays } from './tasks.js';
import { isDormant, lastRealContact } from './pipeline.js';

const HOUR = 3600000;
const DAY = 86400000;

/** CA-TAC-8 : tâches à faire échues ou du jour, triées par échéance puis montant décroissant. */
export function dueTasks(tasks, { ownerId = null, today, dealsById = {} }) {
  return tasks
    .filter((t) => t.status === 'todo' && t.due_date <= today && (!ownerId || t.owner_id === ownerId))
    .map((t) => ({ ...t, deal: dealsById[t.deal_id] || null }))
    .sort((a, b) => a.due_date.localeCompare(b.due_date) || Number(b.deal?.amount_ht || 0) - Number(a.deal?.amount_ht || 0));
}

/** CA-TAC-10 : transaction ouverte sans tâche à faire datée d'aujourd'hui ou plus tard. */
export function hasNextAction(dealId, tasks, today) {
  return tasks.some((t) => t.deal_id === dealId && t.status === 'todo' && t.due_date >= today);
}

/** CA-TAC-9 : transactions ouvertes dormantes, la plus ancienne d'abord. */
export function dormantDeals(deals, family, dormantDays, now = new Date()) {
  return deals
    .filter((d) => !d.is_test && isDormant(d, family(d.stage), dormantDays, now))
    .sort((a, b) => String(lastRealContact(a)).localeCompare(String(lastRealContact(b))));
}

/** Nombre de jours depuis le dernier contact réel (CA-ACT-6), à défaut depuis la création. */
export function daysWithoutContact(row, now = new Date()) {
  const iso = row.last_real_contact_at || row.created_at;
  return iso ? Math.max(0, Math.floor((now - new Date(iso)) / DAY)) : null;
}

/**
 * CA-TRA-12 / CA-TRA-13 : « probablement gagnée, étape à mettre à jour ».
 * - « Devis envoyé » / « Décision » avec une date d'intervention, sans changement d'étape depuis `delayDays` jours ;
 * - « Planifié » dont la date d'intervention est dépassée.
 */
export function stageAlerts(deals, { delayDays = 7, today, now = new Date() }) {
  const out = [];
  const delay = Number(delayDays) || 7;
  for (const d of deals) {
    if (d.is_test) continue;
    if (['devis_envoye', 'decision'].includes(d.stage) && d.intervention_date) {
      const since = d.stage_changed_at || d.created_at;
      if (since && now - new Date(since) >= delay * DAY) out.push({ deal: d, rule: 'TRA-12' });
    } else if (d.stage === 'planifie' && d.intervention_date && d.intervention_date < today) {
      out.push({ deal: d, rule: 'TRA-13' });
    }
  }
  return out;
}

/** CA-TDB-6 : devis « prêt » non envoyé depuis plus de `hours` heures. */
export function readyUnsent(quotes, hours = 48, now = new Date()) {
  const limit = (Number(hours) || 48) * HOUR;
  return quotes.filter((q) => q.status === 'pret' && !q.is_test && now - new Date(q.ready_at || q.updated_at) > limit);
}

/** Devis envoyés arrivant à échéance dans `days` jours (affichage des alertes J−7). */
export function expiringQuotes(quotes, days = 7, today) {
  const until = addDays(today, Number(days) || 7);
  return quotes.filter((q) => q.status === 'envoye' && q.validity_date && q.validity_date >= today && q.validity_date <= until);
}

/** Report d'une tâche : +n jours à partir d'aujourd'hui ou de l'échéance si elle est future. */
export const postponeDate = (task, today, days = 1) => addDays(task.due_date > today ? task.due_date : today, days);


/** Transactions dont last_real_contact_at doit avancer pour cette activité (CA-TAC-9 / CA-ACT-6). */
export function dealsTouchedByRealContact(deals, activity, family = () => 'open') {
  if (!['note_contact', 'call', 'email', 'sms', 'whatsapp'].includes(activity.kind)) return [];
  if (activity.deal_id) return deals.filter((d) => d.id === activity.deal_id);
  if (activity.contact_id) return deals.filter((d) => d.contact_id === activity.contact_id && family(d.stage) === 'open');
  return [];
}
