/**
 * LOT 1 CRM — paramètres admin (§ 11.1). Aucune valeur commerciale n'est définie ici :
 * les valeurs vivent dans crm_settings (seed de la migration 20261128130849).
 * Ce module ne connaît que la forme des paramètres et leurs garde-fous.
 */

export const PENDING = 'a_confirmer';

export const PRICING_MODES = [
  { value: PENDING, label: 'À confirmer' },
  { value: 'ferme', label: 'Prix ferme sur m² mesurés (avec tolérance %)' },
  { value: 'execute', label: 'Facture sur m² réellement exécutés' },
];

export const SYNDIC_EXIT_MODES = [
  { value: PENDING, label: 'À confirmer' },
  { value: 'after_send', label: 'J+N après l\u2019envoi' },
  { value: 'before_meeting', label: 'J−N avant la réunion du conseil' },
];

export const TT_MOMENTS = [
  { value: PENDING, label: 'À confirmer' },
  { value: 'invoice_mail', label: 'Dans le mail de facture' },
  { value: 'day_after', label: 'J+1 après l\u2019intervention' },
  { value: 'after_site_check', label: 'Après le contrôle sur place' },
];

export const DEPOSIT_CHOICES = [
  { value: PENDING, label: 'À confirmer' },
  { value: 'yes', label: 'Oui' },
  { value: 'no', label: 'Non' },
];

export const TASK_TYPES = [
  { value: 'email', label: 'E-mail' },
  { value: 'call', label: 'Appel' },
  { value: 'sms', label: 'SMS' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'visit', label: 'Visite' },
  { value: 'other', label: 'Autre' },
];

export const LOSS_CLASSES = ['KEEP', 'HOLD', 'DQ'];

export const LOSS_REQUIREMENTS = [
  { value: '', label: 'Aucune précision obligatoire' },
  { value: 'comment', label: 'Commentaire obligatoire' },
  { value: 'competitor', label: 'Qui / pourquoi obligatoire' },
  { value: 'reopen_date', label: 'Date de réouverture obligatoire' },
];

/** Tous les paramètres attendus par l'écran (CA-PAR-1). */
export const SETTING_KEYS = [
  'default_validity_days',
  'pricing_mode',
  'measure_tolerance_pct',
  'payment_delay_days',
  'deposit',
  'gutter_price_high',
  'gutter_price_accessible',
  'third_formula',
  'cadence_standard',
  'cadence_syndic',
  'syndic_threshold_ht',
  'tt_proposal',
  'out_of_zone',
  'discount_tiers',
  'validity_alert_days',
  'dormant_days',
  'ready_unsent_hours',
  'won_stale_days',
  'cadence_closing',
  'insurance_policy',
  'dashboard_baseline',
  'dashboard_target_per_quote',
];

export function settingsFromRows(rows = []) {
  const map = {};
  for (const row of rows) map[row.key] = row.value ?? null;
  return map;
}

export function missingSettingKeys(settings) {
  return SETTING_KEYS.filter((key) => !(key in (settings || {})));
}

/** Champ vide → null ; sinon nombre (virgule acceptée). NaN → erreur. */
export function parseOptionalNumber(input, { min = 0, integer = false } = {}) {
  if (input === null || input === undefined) return { value: null };
  const text = String(input).trim().replace(',', '.');
  if (text === '') return { value: null };
  const value = Number(text);
  if (!Number.isFinite(value)) return { error: 'Nombre invalide' };
  if (integer && !Number.isInteger(value)) return { error: 'Nombre entier attendu' };
  if (value < min) return { error: `Minimum ${min}` };
  return { value };
}

/** Un paramètre est « à confirmer » tant qu'il est vide ou porte la valeur PENDING. */
export function isPending(value) {
  if (value === null || value === undefined || value === '' || value === PENDING) return true;
  if (typeof value === 'object' && !Array.isArray(value)) {
    if ('mode' in value && 'days' in value) return isPending(value.mode) || value.days === null;
    if ('allowed' in value) return isPending(value.allowed);
    if ('moment' in value) return isPending(value.moment);
  }
  return false;
}

/** Cadence : étapes triées, délais entiers ≥ 0, une seule étape de sortie. */
export function validateCadenceSteps(steps) {
  const errors = [];
  if (!Array.isArray(steps)) return { errors: ['Cadence invalide'] };
  const types = new Set(TASK_TYPES.map((t) => t.value));
  steps.forEach((step, index) => {
    if (!Number.isInteger(step.day) || step.day < 0) errors.push(`Étape ${index + 1} : délai en jours entier attendu`);
    if (!types.has(step.type)) errors.push(`Étape ${index + 1} : type inconnu`);
    if (!String(step.title || '').trim()) errors.push(`Étape ${index + 1} : titre obligatoire`);
  });
  if (steps.filter((s) => s.exit).length > 1) errors.push('Une seule étape de sortie par cadence');
  const sorted = [...steps].sort((a, b) => a.day - b.day);
  return { errors, steps: sorted };
}

const stepText = (step = {}) => ({
  type: TASK_TYPES.some((t) => t.value === step.type) ? step.type : 'email',
  title: String(step.title || '').trim(),
  ...(step.template ? { template: step.template } : {}),
});

/** Sortie de la cadence Syndic : mode à confirmer → aucune tâche de sortie (CA-PAR-5). */
export function validateSyndicExit(exit) {
  const text = stepText(exit);
  if (!exit || isPending(exit.mode)) return { errors: [], exit: { mode: PENDING, days: null, ...text } };
  if (!Number.isInteger(exit.days) || exit.days < 0) return { errors: ['Nombre de jours entier attendu'] };
  return { errors: [], exit: { mode: exit.mode, days: exit.days, ...text, title: text.title || 'Message de sortie' } };
}

/** Tâche unique (sans date de réunion, proposition de clôture) : délai entier ≥ 0, titre obligatoire. */
export function validateSingleTask(task, dayKey = 'day') {
  const text = stepText(task);
  if (!Number.isInteger(task?.[dayKey]) || task[dayKey] < 0) return { errors: ['Délai en jours entier attendu'] };
  if (!text.title) return { errors: ['Titre obligatoire'] };
  return { errors: [], task: { [dayKey]: task[dayKey], ...text } };
}

/** Paliers de remise : le palier 0 (bonus sans baisse) existe toujours ; % croissants. */
export function validateDiscountTiers(tiers) {
  const errors = [];
  if (!Array.isArray(tiers) || !tiers.some((t) => t.tier === 0 && t.max_pct === 0)) {
    errors.push('Le palier 0 (bonus sans baisse de prix) est obligatoire');
  }
  (tiers || []).forEach((t, index) => {
    if (!Number.isFinite(t.max_pct) || t.max_pct < 0 || t.max_pct > 100) errors.push(`Palier ${index}: % entre 0 et 100`);
  });
  const sorted = [...(tiers || [])].sort((a, b) => a.tier - b.tier);
  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i].max_pct < sorted[i - 1].max_pct) {
      errors.push('Les % maximum doivent croître avec le palier');
      break;
    }
  }
  return { errors };
}

/** Motif de perte (CA-PER-6) : libellé et classe obligatoires, code stable. */
export function validateLossReason(reason, existing = []) {
  const errors = [];
  if (!String(reason.label || '').trim()) errors.push('Libellé obligatoire');
  if (!LOSS_CLASSES.includes(reason.meta?.class)) errors.push('Classe KEEP, HOLD ou DQ obligatoire');
  const code = reason.code || slugCode(reason.label);
  if (!code) errors.push('Code invalide');
  if (!reason.id && existing.some((r) => r.code === code)) errors.push('Un motif avec ce code existe déjà');
  return { errors, code };
}

export function slugCode(label) {
  return String(label || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

/** Correspondance rôle Novacam → rôle CRM (profils existants, aucun compte créé). */
export function crmRoleFor(profileRole) {
  if (profileRole === 'Admin') return 'admin';
  if (profileRole === 'Manager') return 'commercial';
  return null;
}

const BASELINE_LABELS = { value: 'Baseline', quotes: 'Devis de la cohorte', amount_ht: 'Montant HTVA', old_value: 'Ancienne définition' };
const INTEGER_KEYS = ['default_validity_days', 'payment_delay_days', 'validity_alert_days', 'dormant_days', 'ready_unsent_hours', 'won_stale_days'];
const DECIMAL_KEYS = ['measure_tolerance_pct', 'gutter_price_high', 'gutter_price_accessible', 'syndic_threshold_ht', 'dashboard_target_per_quote'];
const toNumberOrNull = (v) => {
  const parsed = parseOptionalNumber(v);
  return parsed.error ? NaN : parsed.value;
};

/**
 * Formulaire → valeurs à enregistrer. Les champs numériques arrivent en texte.
 * Retourne { values, errors } ; errors est indexé par clé de paramètre.
 */
export function normalizeSettingsDraft(draft) {
  const values = {};
  const errors = {};
  for (const key of INTEGER_KEYS) {
    const parsed = parseOptionalNumber(draft[key], { integer: true });
    if (parsed.error) errors[key] = parsed.error;
    else values[key] = parsed.value;
  }
  for (const key of DECIMAL_KEYS) {
    const parsed = parseOptionalNumber(draft[key]);
    if (parsed.error) errors[key] = parsed.error;
    else values[key] = parsed.value;
  }
  values.pricing_mode = draft.pricing_mode || PENDING;
  if (!PRICING_MODES.some((m) => m.value === values.pricing_mode)) errors.pricing_mode = 'Mode inconnu';

  const depositPct = parseOptionalNumber(draft.deposit?.pct);
  if (depositPct.error) errors.deposit = depositPct.error;
  values.deposit = { allowed: draft.deposit?.allowed || PENDING, pct: depositPct.value ?? null };

  values.third_formula = {
    enabled: !!draft.third_formula?.enabled,
    label: String(draft.third_formula?.label || '').trim(),
  };
  if (values.third_formula.enabled && !values.third_formula.label) errors.third_formula = 'Libellé obligatoire si activée';

  const standard = validateCadenceSteps(draft.cadence_standard || []);
  if (standard.errors.length) errors.cadence_standard = standard.errors.join(' · ');
  else values.cadence_standard = standard.steps;

  const syndicSteps = validateCadenceSteps((draft.cadence_syndic?.steps || []).map(({ exit: _exit, ...s }) => s)); // la sortie Syndic est réglée à part
  const syndicExit = validateSyndicExit(draft.cadence_syndic?.exit);
  const noMeeting = draft.cadence_syndic?.no_meeting ? validateSingleTask(draft.cadence_syndic.no_meeting) : { errors: [] };
  if (syndicSteps.errors.length || syndicExit.errors.length || noMeeting.errors.length) {
    errors.cadence_syndic = [...syndicSteps.errors, ...syndicExit.errors, ...noMeeting.errors].join(' · ');
  } else {
    values.cadence_syndic = { steps: syndicSteps.steps, exit: syndicExit.exit, ...(noMeeting.task ? { no_meeting: noMeeting.task } : {}) };
  }
  if (draft.cadence_closing) {
    const closing = validateSingleTask(draft.cadence_closing, 'days');
    if (closing.errors.length) errors.cadence_closing = closing.errors.join(' · ');
    else values.cadence_closing = closing.task;
  }

  values.insurance_policy = String(draft.insurance_policy ?? '').trim() || null;

  // Baseline du tableau de bord (CA-TDB-3) : saisie par l'admin, vide par défaut.
  if ('dashboard_baseline' in draft) {
    const b = draft.dashboard_baseline || {};
    const baseline = { period: String(b.period ?? '').trim() || null };
    for (const [k, integer] of [['value', false], ['quotes', true], ['amount_ht', false], ['old_value', false]]) {
      const parsed = parseOptionalNumber(b[k], { integer });
      if (parsed.error) errors.dashboard_baseline = `${BASELINE_LABELS[k]} : ${parsed.error}`;
      else baseline[k] = parsed.value;
    }
    if (!errors.dashboard_baseline) values.dashboard_baseline = baseline;
  }

  values.tt_proposal = {
    moment: draft.tt_proposal?.moment || PENDING,
    channel: draft.tt_proposal?.channel || 'email',
  };

  const splitList = (text) => (Array.isArray(text) ? text : String(text || '').split(','))
    .map((s) => String(s).trim())
    .filter(Boolean);
  values.out_of_zone = {
    mode: 'outside_countries',
    countries: splitList(draft.out_of_zone?.countries).map((c) => c.toUpperCase()),
    communes: splitList(draft.out_of_zone?.communes),
  };

  const tiers = (draft.discount_tiers || []).map((t, index) => ({
    tier: index,
    label: String(t.label || '').trim(),
    max_pct: toNumberOrNull(t.max_pct) ?? NaN,
  }));
  const tiersCheck = validateDiscountTiers(tiers);
  if (tiersCheck.errors.length) errors.discount_tiers = tiersCheck.errors.join(' · ');
  else values.discount_tiers = tiers;

  return { values, errors };
}

// jsonb ne garde pas l'ordre des clés : on compare sans en tenir compte.
const stable = (v) => (Array.isArray(v) ? v.map(stable)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, stable(v[k])])) : v);
const same = (a, b) => JSON.stringify(stable(a ?? null)) === JSON.stringify(stable(b ?? null));

/** Clés dont la valeur a changé (CA-PAR-3 : on n'écrit que ce qui change). */
export function changedSettings(before, after) {
  const patch = {};
  for (const [key, value] of Object.entries(after)) {
    if (!same(before?.[key], value)) patch[key] = value;
  }
  return patch;
}
