/** Contacts (F1) : normalisation, validation, doublons, filtres. */

const digitsOnly = (value) => String(value || '').replace(/\D/g, '');

/**
 * CA-CON-4 : « 0471 23 45 67 » → « +32471234567 ». Numéros belges par défaut ;
 * « 00 » ou « + » gardent l'indicatif saisi. Retourne null si vide, et le texte
 * d'origine (trim) s'il ne ressemble pas à un numéro.
 */
export function normalizePhone(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  const compact = raw.replace(/[\s./()-]/g, '');
  if (!/^\+?\d+$/.test(compact)) return raw;
  if (compact.startsWith('+')) return compact;
  if (compact.startsWith('00')) return `+${compact.slice(2)}`;
  if (compact.startsWith('0')) return `+32${compact.slice(1)}`;
  return `+32${compact}`;
}

/** Affichage lisible : +32 471 23 45 67 (mobile), +32 2 123 45 67 (Bruxelles)… */
export function formatPhone(value) {
  if (!value) return '';
  const match = /^\+32(\d{8,9})$/.exec(value);
  if (!match) return value;
  const n = match[1];
  const pairs = (s) => s.match(/.{1,2}/g).join(' ');
  if (n.length === 9) return `+32 ${n.slice(0, 3)} ${pairs(n.slice(3))}`;
  if (/^[2349]/.test(n)) return `+32 ${n[0]} ${n.slice(1, 4)} ${pairs(n.slice(4))}`;
  return `+32 ${n.slice(0, 2)} ${pairs(n.slice(2))}`;
}

export function normalizeEmail(input) {
  const email = String(input || '').trim().toLowerCase();
  return email || null;
}

export const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

export function contactDisplayName(contact) {
  if (!contact) return '';
  const name = [contact.first_name, contact.last_name].filter((s) => String(s || '').trim()).join(' ');
  return name || contact.email || contact.phone || 'Sans nom';
}

const trimOrNull = (v) => {
  const s = String(v ?? '').trim();
  return s || null;
};

/** Formulaire → ligne crm_contacts normalisée. */
export function contactPayload(form) {
  return {
    first_name: trimOrNull(form.first_name),
    last_name: trimOrNull(form.last_name),
    email: normalizeEmail(form.email),
    phone: normalizePhone(form.phone),
    street: trimOrNull(form.street),
    street_number: trimOrNull(form.street_number),
    postal_code: trimOrNull(form.postal_code),
    city: trimOrNull(form.city),
    country: trimOrNull(form.country)?.toUpperCase() || 'BE',
    language: form.language || 'fr',
    client_type: form.client_type || null,
    status: form.status || 'prospect',
    source: form.source || null,
    owner_id: form.owner_id || null,
    do_not_contact: !!form.do_not_contact,
  };
}

/** CA-CON-1 / CA-CON-2 : identité et contact obligatoires, listes fermées. */
export function validateContact(payload, lists = {}) {
  const errors = {};
  if (!payload.first_name && !payload.last_name) errors.name = 'Prénom ou nom obligatoire';
  if (!payload.email && !payload.phone) errors.contact = 'E-mail ou téléphone obligatoire';
  if (payload.email && !isValidEmail(payload.email)) errors.email = 'E-mail invalide';
  if (payload.phone && !/^\+\d{8,15}$/.test(payload.phone)) errors.phone = 'Téléphone invalide';
  const closed = { language: 'language', client_type: 'client_type', status: 'contact_status', source: 'source' };
  for (const [field, list] of Object.entries(closed)) {
    const allowed = lists[list];
    if (payload[field] && allowed && !allowed.includes(payload[field])) errors[field] = 'Valeur hors liste';
  }
  return errors;
}

const nameKey = (c) => `${String(c.first_name || '').trim().toLowerCase()}|${String(c.last_name || '').trim().toLowerCase()}`;

/**
 * CA-CON-3 : doublons possibles (e-mail, téléphone normalisé, nom + code postal).
 * `blocking` = e-mail identique : refusé sauf confirmation explicite.
 */
export function findContactDuplicates(payload, contacts, excludeId = null) {
  const matches = [];
  for (const c of contacts) {
    if (c.id === excludeId || c.merged_into) continue;
    const reasons = [];
    if (payload.email && c.email && c.email.toLowerCase() === payload.email) reasons.push('email');
    if (payload.phone && c.phone && c.phone === payload.phone) reasons.push('phone');
    if (payload.postal_code && c.postal_code === payload.postal_code && (payload.first_name || payload.last_name)
      && nameKey(c) === nameKey(payload)) reasons.push('name_postal');
    if (reasons.length) matches.push({ contact: c, reasons });
  }
  return { matches, blocking: matches.some((m) => m.reasons.includes('email')) };
}

export const DUPLICATE_REASON_LABEL = {
  email: 'même e-mail',
  phone: 'même téléphone',
  name_postal: 'même nom et code postal',
};

/** Termes de recherche : chaque terme doit correspondre à un champ (CA-REC-1). */
export function searchTerms(query) {
  return String(query || '').trim().split(/\s+/).filter(Boolean);
}

/** Un terme qui ressemble à un numéro est aussi cherché sans espaces et en +32. */
export function phoneNeedle(term) {
  const d = digitsOnly(term);
  if (d.length < 3) return null;
  return d.startsWith('0') ? d.slice(1) : d;
}

/** Requête composée seulement de chiffres et séparateurs : recherche par téléphone. */
export const isPhoneQuery = (q) => /^[+\d\s./-]+$/.test(q) && digitsOnly(q).length >= 3;

export function matchContact(contact, filters = {}) {
  if (!filters.archived && contact.archived_at) return false;
  if (filters.archived === 'only' && !contact.archived_at) return false;
  if (contact.merged_into) return false;
  for (const key of ['status', 'client_type', 'language', 'owner_id', 'source']) {
    if (filters[key] && contact[key] !== filters[key]) return false;
  }
  const q = String(filters.q || '').trim();
  if (isPhoneQuery(q)) {
    const needle = phoneNeedle(q);
    return digitsOnly(contact.phone).includes(needle) || String(contact.postal_code || '') === q;
  }
  for (const term of searchTerms(q)) {
    const t = term.toLowerCase();
    const fields = [contact.first_name, contact.last_name, contact.email, contact.street, contact.city, contact.postal_code];
    const textHit = fields.some((f) => String(f || '').toLowerCase().includes(t));
    const needle = phoneNeedle(term);
    const phoneHit = needle && digitsOnly(contact.phone).includes(needle);
    if (!textHit && !phoneHit) return false;
  }
  return true;
}
