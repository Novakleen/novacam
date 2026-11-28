/** Pipeline Prospects (F3/F4) : colonnes, filtres, clôture, messages d'erreur. */

export const KANBAN_STAGES = ['nouveau', 'devis_envoye', 'decision', 'signe', 'planifie', 'realise', 'facture'];
export const SIDE_STAGES = ['parque', 'perdu'];
export const FAMILIES = [
  { value: 'open', label: 'Ouverte' },
  { value: 'won', label: 'Gagnée' },
  { value: 'lost', label: 'Perdue' },
  { value: 'parked', label: 'Parquée' },
];
export const CREATED_PERIODS = [
  { value: '30', label: '30 derniers jours' },
  { value: '90', label: '90 derniers jours' },
  { value: '365', label: '12 derniers mois' },
  { value: 'year', label: 'Cette année' },
];
export const AMOUNT_ORIGIN_LABEL = {
  accepted: 'devis accepté',
  recommended: 'formule recommandée du dernier devis envoyé',
  manual: 'saisi à la main',
};
export const ROOF_SUPPORTS = ['Tuiles', 'Ardoises', 'Tôle', 'Toit plat / roofing', 'Fibrociment', 'Autre'];

const DAY = 86400000;

/** Dernier contact réel connu (CA-TAC-9) ; à défaut la création. */
export const lastRealContact = (deal) => deal.last_real_contact_at || deal.created_at;

export function daysSince(iso, now = new Date()) {
  if (!iso) return null;
  return Math.floor((now - new Date(iso)) / DAY);
}

/** Transaction ouverte sans contact réel depuis plus de `dormantDays` jours. */
export function isDormant(deal, family, dormantDays, now = new Date()) {
  if (family !== 'open' || !dormantDays) return false;
  return daysSince(lastRealContact(deal), now) > Number(dormantDays);
}

/** CA-TRA-2 : owner vide ou qui n'a plus de rôle CRM. */
export const hasInactiveOwner = (deal, activeOwnerIds) => !deal.owner_id || !activeOwnerIds.includes(deal.owner_id);

function createdSince(period, now) {
  if (period === 'year') return new Date(now.getFullYear(), 0, 1);
  return new Date(now.getTime() - Number(period) * DAY);
}

const num = (v) => (v === '' || v === null || v === undefined ? null : Number(String(v).replace(',', '.')));

/**
 * CA-TRA-3 / CA-REC-2 : filtres du kanban et de la liste.
 * ctx = { family(stage), activeOwnerIds, dormantDays, now }
 */
export function matchDeal(deal, filters, ctx) {
  const now = ctx.now || new Date();
  const family = ctx.family(deal.stage);
  for (const key of ['owner_id', 'stage', 'prestation_type', 'source', 'segment', 'contact_id', 'company_id']) {
    if (filters[key] && deal[key] !== filters[key]) return false;
  }
  if (filters.family && family !== filters.family) return false;
  if (filters.period && new Date(deal.created_at) < createdSince(filters.period, now)) return false;
  const min = num(filters.amount_min);
  const max = num(filters.amount_max);
  if (min !== null && !(Number(deal.amount_ht || 0) >= min)) return false;
  if (max !== null && !(Number(deal.amount_ht || 0) <= max)) return false;
  if (filters.no_active_owner && !hasInactiveOwner(deal, ctx.activeOwnerIds)) return false;
  if (filters.dormant && !isDormant(deal, family, ctx.dormantDays, now)) return false;
  const q = String(filters.q || '').trim().toLowerCase();
  if (q) {
    const hay = [deal.name, deal.site_street, deal.site_city, deal.site_postal_code, ctx.contactName?.(deal)].join(' ').toLowerCase();
    if (!q.split(/\s+/).every((t) => hay.includes(t))) return false;
  }
  return true;
}

/** CA-TRA-3 : nombre et total HTVA par colonne. */
export function columnSummary(deals) {
  return { count: deals.length, total: deals.reduce((s, d) => s + Number(d.amount_ht || 0), 0) };
}

/**
 * Ce que l'écran doit faire quand on dépose une carte (CA-TRA-4/5/6).
 * 'direct' | 'accept' | 'lost' | 'park' | 'plan' | 'reopen' | 'none'
 */
export function moveIntent(from, to) {
  if (from === to) return 'none';
  if (from === 'perdu') return 'reopen';
  if (to === 'perdu') return 'lost';
  if (to === 'parque') return 'park';
  if (to === 'signe') return 'accept';
  if (to === 'planifie') return 'plan';
  return 'direct';
}

/** Hors zone = hors des pays du paramètre (défaut : Belgique). */
export function isOutOfZone(deal, setting) {
  const countries = setting?.countries?.length ? setting.countries : ['BE'];
  const country = String(deal.site_country || 'BE').toUpperCase();
  return !countries.includes(country);
}

/** CA-PER-1..3 + décision KOOK (« Autre » ⇒ commentaire). `reason` = ligne crm_list_values. */
export function validateLoss(form, reason) {
  const errors = {};
  if (!reason) {
    errors.loss_reason = 'Motif obligatoire';
    return errors;
  }
  const requires = reason.meta?.requires;
  if (requires === 'competitor' && !String(form.loss_comment || '').trim()) errors.loss_comment = 'Qui et pourquoi : obligatoire pour « Concurrent »';
  if (requires === 'comment' && !String(form.loss_comment || '').trim()) errors.loss_comment = `Commentaire obligatoire pour « ${reason.label} »`;
  if (requires === 'reopen_date' && !form.reopen_date) errors.reopen_date = `Date de réouverture obligatoire pour « ${reason.label} »`;
  return errors;
}

export const lossClass = (reason) => (reason ? reason.meta?.class || 'KEEP' : null);
export const allowsReopenDate = (reason) => !!reason && lossClass(reason) !== 'DQ' && !reason.meta?.no_reopen;

/** Champs envoyés à la clôture ; la classe est recalculée par le serveur. */
export function lossPatch(form, reason) {
  return {
    stage: 'perdu',
    loss_reason: reason.code,
    loss_class: lossClass(reason),
    loss_comment: String(form.loss_comment || '').trim() || null,
    reopen_date: allowsReopenDate(reason) ? form.reopen_date || null : null,
    loss_unconfirmed: !!form.loss_unconfirmed,
  };
}

/** CA-PER-10 : « Pas de réponse » sans message de sortie fait ⇒ avertissement. */
export function needsExitWarning(reason, tasks) {
  if (!reason?.meta?.warn_exit_message) return false;
  return !tasks.some((t) => t.is_exit && t.status === 'done');
}

/** Réouverture : retour en « Devis envoyé » ou « Décision en cours », champs de perte remis à zéro. */
export const REOPEN_STAGES = ['devis_envoye', 'decision'];
export function reopenPatch(stage) {
  return { stage, loss_reason: null, loss_class: null, loss_comment: null, reopen_date: null, loss_unconfirmed: false, closed_at: null };
}

/** CA-PER-7 : répartition des pertes (hors transactions de test). */
export function lossStats(deals, reasonLabel = (c) => c) {
  const lost = deals.filter((d) => d.stage === 'perdu' && !d.is_test);
  const byReason = {};
  const byClass = { KEEP: 0, HOLD: 0, DQ: 0 };
  let noReason = 0;
  let unconfirmed = 0;
  for (const d of lost) {
    if (!d.loss_reason) noReason += 1;
    else byReason[d.loss_reason] = (byReason[d.loss_reason] || 0) + 1;
    if (d.loss_class) byClass[d.loss_class] = (byClass[d.loss_class] || 0) + 1;
    if (d.loss_unconfirmed) unconfirmed += 1;
  }
  return {
    total: lost.length,
    noReason,
    unconfirmedShare: lost.length ? unconfirmed / lost.length : 0,
    byClass,
    byReason: Object.entries(byReason).map(([code, n]) => ({ code, label: reasonLabel(code), n })).sort((a, b) => b.n - a.n),
  };
}

const ERRORS = [
  ['crm_stage_requires_sent_quote', 'Impossible : aucun devis envoyé sur cette transaction.'],
  ['crm_stage_requires_accepted_quote', 'Impossible : enregistrez d’abord l’acceptation d’un devis.'],
  ['crm_loss_requires_comment', 'Commentaire obligatoire pour ce motif.'],
  ['crm_loss_requires_reopen_date', 'Date de réouverture obligatoire pour ce motif.'],
  ['crm_loss_reason_unknown', 'Motif de perte obligatoire.'],
  ['crm_deals_lost_reason', 'Motif de perte obligatoire.'],
  ['crm_deals_parked_wake', 'Date de réveil obligatoire pour « Parqué ».'],
  ['crm_deals_required', 'Owner, contact principal, type de prestation et source sont obligatoires.'],
  ['crm_quotes_validity', 'Le devis doit avoir une date de validité.'],
  ['crm_quote_formula_count', 'Trop de formules : 2 au maximum (3 si la 3e formule est activée dans les paramètres).'],
  ['crm_quote_tt_forbidden', 'Toit Tranquille n’est jamais une ligne ni une formule du devis.'],
  ['crm_discount_tier_required', 'Remise : palier obligatoire.'],
  ['crm_discount_over_tier', 'Remise : le pourcentage dépasse le palier.'],
  ['crm_discount_counterpart_required', 'Remise : contrepartie obligatoire.'],
  ['crm_discount_price_phrase_required', 'Remise : notez d’abord la « phrase de prix » sur la transaction.'],
  ['crm_discount_counterpart_is_bonus', 'Remise : la contrepartie ne peut pas être le bonus déjà inclus (1re visite offerte).'],
  ['crm_quote_extension_invalid', 'Prolongation : nouvelle date plus tardive et motif obligatoires.'],
  ['crm_quote_frozen', 'Devis envoyé : créez une nouvelle version pour le modifier.'],
  ['crm_quote_expired', 'Date de validité dépassée : prolongez la validité d’abord.'],
  ['crm_quote_vat6_attestation', 'TVA 6 % : cochez « logement de plus de 10 ans, attestation du client reçue » avant l’envoi.'],
  ['crm_quote_send_blocked', 'Envoi bloqué : un élément « À confirmer » ou une information manque.'],
  ['crm_quote_accept_incomplete', 'Acceptation : formule, date, canal et preuve obligatoires.'],
  ['crm_quote_transition', 'Changement de statut du devis impossible.'],
];

/** Message lisible pour une erreur renvoyée par les règles serveur. */
export function crmErrorMessage(error) {
  const text = `${error?.message || ''} ${error?.details || ''}`;
  return ERRORS.find(([code]) => text.includes(code))?.[1] || error?.message || 'Erreur inconnue';
}
