/** Entreprises (F2) : n° de TVA belge, validation, doublons, filtres. */
import { searchTerms } from './contacts.js';

/**
 * CA-ENT-1 : « BE 0123.456.749 », « 0123456749 » → « BE0123456749 ».
 * 10 chiffres commençant par 0 ou 1, clé modulo 97. Retourne { value } ou { error }.
 */
export function normalizeVat(input) {
  const raw = String(input || '').trim();
  if (!raw) return { value: null };
  let digits = raw.toUpperCase().replace(/^BE/, '').replace(/[\s.\-/]/g, '');
  if (!/^\d+$/.test(digits)) return { error: 'N° de TVA invalide (format BE0xxx.xxx.xxx)' };
  if (digits.length === 9) digits = `0${digits}`;
  if (digits.length !== 10 || !/^[01]/.test(digits)) return { error: 'N° de TVA belge : 10 chiffres commençant par 0 ou 1' };
  const base = Number(digits.slice(0, 8));
  const check = Number(digits.slice(8));
  if (97 - (base % 97) !== check) return { error: 'N° de TVA invalide (clé de contrôle)' };
  return { value: `BE${digits}` };
}

export function formatVat(value) {
  const m = /^BE(\d{4})(\d{3})(\d{3})$/.exec(value || '');
  return m ? `BE ${m[1]}.${m[2]}.${m[3]}` : value || '';
}

const trimOrNull = (v) => {
  const s = String(v ?? '').trim();
  return s || null;
};

export function companyPayload(form) {
  const vat = normalizeVat(form.vat_number);
  return {
    payload: {
      name: String(form.name || '').trim(),
      vat_number: vat.value ?? null,
      domain: trimOrNull(form.domain)?.toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '') || null,
      street: trimOrNull(form.street),
      street_number: trimOrNull(form.street_number),
      postal_code: trimOrNull(form.postal_code),
      city: trimOrNull(form.city),
      country: trimOrNull(form.country)?.toUpperCase() || 'BE',
      phone: form.phone ? form.phone : null,
      type: form.type || null,
      status: form.status || null,
      owner_id: form.owner_id || null,
    },
    vatError: vat.error,
  };
}

export function validateCompany(payload, vatError, lists = {}) {
  const errors = {};
  if (!payload.name) errors.name = 'Nom obligatoire';
  if (vatError) errors.vat_number = vatError;
  if (payload.type && lists.company_type && !lists.company_type.includes(payload.type)) errors.type = 'Valeur hors liste';
  return errors;
}

/** CA-ENT-2 : même TVA (bloquant) ; même nom + même code postal (alerte). */
export function findCompanyDuplicates(payload, companies, excludeId = null) {
  const matches = [];
  const name = payload.name.trim().toLowerCase();
  for (const c of companies) {
    if (c.id === excludeId) continue;
    const reasons = [];
    if (payload.vat_number && c.vat_number === payload.vat_number) reasons.push('vat');
    if (name && payload.postal_code && c.postal_code === payload.postal_code && c.name.trim().toLowerCase() === name) {
      reasons.push('name_postal');
    }
    if (reasons.length) matches.push({ company: c, reasons });
  }
  return { matches, blocking: matches.some((m) => m.reasons.includes('vat')) };
}

export const COMPANY_DUPLICATE_LABEL = { vat: 'même n° de TVA', name_postal: 'même nom et code postal' };

export function matchCompany(company, filters = {}) {
  if (!filters.archived && company.archived_at) return false;
  if (filters.archived === 'only' && !company.archived_at) return false;
  for (const key of ['type', 'status', 'owner_id']) {
    if (filters[key] && company[key] !== filters[key]) return false;
  }
  for (const term of searchTerms(filters.q)) {
    const t = term.toLowerCase().replace(/[\s.]/g, '');
    const fields = [company.name, company.domain, company.city, company.postal_code, company.street, company.vat_number];
    if (!fields.some((f) => String(f || '').toLowerCase().replace(/[\s.]/g, '').includes(t))) return false;
  }
  return true;
}

/**
 * Colonnes de la liste des entreprises : nombre de contacts, de transactions et € signés HTVA.
 * Une transaction compte pour l'entreprise si elle y est rattachée ou si son contact y est lié
 * (même règle que la fiche entreprise, CA-ENT-3).
 */
export function companyAggregates(links, deals, stageFamily) {
  const contactsBy = {};
  const companiesOfContact = {};
  for (const l of links) {
    (contactsBy[l.company_id] ||= new Set()).add(l.contact_id);
    (companiesOfContact[l.contact_id] ||= new Set()).add(l.company_id);
  }
  const out = {};
  const row = (id) => (out[id] ||= { contacts: contactsBy[id]?.size || 0, deals: 0, signed: 0 });
  for (const id of Object.keys(contactsBy)) row(id);
  for (const d of deals) {
    const ids = new Set(companiesOfContact[d.contact_id] || []);
    if (d.company_id) ids.add(d.company_id);
    for (const id of ids) {
      const r = row(id);
      r.deals += 1;
      if (stageFamily(d.stage) === 'won' && !d.is_test) r.signed += Number(d.amount_ht || 0);
    }
  }
  return out;
}
