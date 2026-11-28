/**
 * Devis par blocs (sous-lot 1.4) : lignes, formules, totaux, remises, rendu du modèle,
 * contrôles d'envoi. Aucun texte commercial ni prix ici : les textes viennent du modèle
 * (crm_quote_templates.blocks), les prix du catalogue ou des paramètres admin.
 */
import { addDays, todayIso } from './tasks.js';

export const LANGS = ['fr', 'nl', 'en'];
export const VAT_RATES = [
  { value: 6, label: '6 %' },
  { value: 21, label: '21 %' },
  { value: 0, label: 'Autoliquidation 0 %' },
];
export const QUOTE_STATUS_TONE = {
  brouillon: 'outline', pret: 'secondary', envoye: 'default', accepte: 'default', refuse: 'destructive', expire: 'destructive', remplace: 'outline',
};
export const EDITABLE_STATUSES = ['brouillon', 'pret'];
export const ACCEPT_CHANNELS = [
  { value: 'email', label: 'E-mail' },
  { value: 'phone', label: 'Téléphone' },
  { value: 'on_site', label: 'Sur place' },
];
export const UNIT_LABEL = { m2_tranche: 'tranche', ml: 'm', piece: 'pièce', forfait: 'forfait' };

/** Les 14 blocs actifs du § 12.2 (8 et 13 sont hors lot 1). Libellés d'écran seulement. */
export const BLOCKS = [
  { key: 'result', num: 1, label: 'Résultat en tête + bandeau validité' },
  { key: 'measure', num: 2, label: 'Mesure' },
  { key: 'before_after', num: 3, label: 'Avant / après' },
  { key: 'included', num: 4, label: 'Ce qui est inclus' },
  { key: 'guarantee', num: 5, label: 'Garantie 24 mois + ce qu’elle inclut' },
  { key: 'bonus', num: 6, label: 'Bonus (pas une remise)' },
  { key: 'formulas', num: 7, label: 'Formules' },
  { key: 'proofs', num: 9, label: 'Preuves' },
  { key: 'validity', num: 10, label: 'Date de validité (rappel)' },
  { key: 'next_steps', num: 11, label: 'Prochaines étapes' },
  { key: 'detail', num: 12, label: 'Détail ligne par ligne + TVA' },
  { key: 'conditions', num: 14, label: 'Conditions (source du texte de paiement)' },
  { key: 'faq', num: 15, label: 'FAQ du conseil (syndic)' },
  { key: 'internal_note', num: 16, label: 'Note interne (jamais imprimée)' },
];
export const blockDef = (key) => BLOCKS.find((b) => b.key === key);

/** Variables reconnues dans les textes de modèle (CA-MOD-2). */
export const VARIABLES = [
  'client.nom', 'contact.prenom', 'entreprise', 'adresse', 'numero', 'date', 'owner.prenom', 'owner.nom', 'langue',
  'montant_htva', 'montant_tva', 'montant_tvac', 'taux_tva', 'validite', 'validite_motif', 'conditions.paiement',
  'delai_paiement', 'acompte', 'clause_tolerance', 'surface_m2', 'support', 'nom_offre', 'gouttieres_m', 'duree',
  'garantie_24m', 'garantie_24m_inclus', 'garantie_toit_propre', 'bonus', 'assurance.police', 'references', 'phrase_acceptation',
  'tolerance_pct', 'acompte_pct', 'facturation', 'mode_prix',
];
const FORMULA_VAR = /^formule\[(\d)\]\.(nom|prix_htva|prix_tva|prix_tvac|prix_m2)$/;
const VAR_RE = /\{\{\s*([^{}]+?)\s*\}\}/g;

export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const num = (v) => (v === '' || v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));
const txt = (map, lang) => (map && typeof map === 'object' ? String(map[lang] ?? '') : String(map ?? ''));

/** Toit Tranquille n'est jamais une ligne, une formule, une grille ni un prix (CA-DEV-4, 16). */
const TT_RE = /toit[\s-]*tranquille|rustig[\s-]*dak|abonnement|subscription/i;
export const isTtForbidden = (text) => TT_RE.test(String(text || ''));

/** CA-DEV-3 : 420 m² en tranches de 20 m² → 21. */
const isTtLine = (line = {}) => isTtForbidden(line.code) || Object.values(line.labels || {}).some(isTtForbidden);

export function trancheQty(surface, tranche) {
  const s = num(surface);
  const t = num(tranche);
  if (!s || !t || s <= 0 || t <= 0) return null;
  return Math.ceil(round2(s / t));
}

/** Prix par défaut d'un produit : prix catalogue, ou paramètre gouttières (vide = PU manuel). */
export function productPrice(product, settings = {}) {
  if (product.code === 'GUTH') return num(settings.gutter_price_high) ?? num(product.price_ht);
  if (product.code === 'GUT') return num(settings.gutter_price_accessible) ?? num(product.price_ht);
  return num(product.price_ht);
}

export function lineFromProduct(product, { settings = {}, surface = null } = {}) {
  const qty = product.unit === 'm2_tranche' ? trancheQty(surface, product.tranche_m2) ?? 1 : 1;
  return {
    id: `l-${Math.random().toString(36).slice(2, 9)}`,
    product_id: product.id,
    code: product.code,
    labels: { ...(product.names || {}) },
    descriptions: { ...(product.descriptions || {}) },
    unit: product.unit,
    tranche_m2: num(product.tranche_m2),
    qty,
    unit_price: productPrice(product, settings),
    discount: null,
  };
}

export function freeLine(lang = 'fr') {
  return { id: `l-${Math.random().toString(36).slice(2, 9)}`, product_id: null, code: '', labels: { [lang]: '' }, descriptions: {}, unit: 'piece', qty: 1, unit_price: null, discount: null };
}

export const emptyFormula = (name = '') => ({ name, recommended: false, lines: [], discount: null });

/** Totaux d'une ligne : HTVA après remise, TVA, TVAC (CA-DEV-2). */
export function lineTotals(line, vatRate) {
  const gross = round2((num(line.qty) ?? 0) * (num(line.unit_price) ?? 0));
  const pct = num(line.discount?.pct) ?? 0;
  const ht = round2(gross * (1 - pct / 100));
  const tva = round2((ht * Number(vatRate || 0)) / 100);
  return { gross, discount: round2(gross - ht), ht, tva, ttc: round2(ht + tva) };
}

/** Totaux d'une formule (remise de formule après remises de lignes), prix/m² HTVA. */
export function formulaTotals(formula, vatRate, surface) {
  const lines = (formula.lines || []).map((l) => lineTotals(l, vatRate));
  // Une ligne Toit Tranquille / abonnement n'entre jamais dans le montant (CA-DEV-16, comme crm_quote_formula_ht).
  const sub = round2(lines.reduce((s, l, i) => (isTtLine(formula.lines[i]) ? s : s + l.ht), 0));
  const pct = num(formula.discount?.pct) ?? 0;
  const ht = round2(sub * (1 - pct / 100));
  const tva = round2((ht * Number(vatRate || 0)) / 100);
  const s = num(surface);
  return { lines, sub, discount: round2(sub - ht), ht, tva, ttc: round2(ht + tva), per_m2: s ? round2(ht / s) : null };
}

/** Montant du devis : formule recommandée, sinon la première (CA-TRA-8). */
export function quoteAmount(formulas = [], vatRate = 0, surface = null) {
  if (!formulas.length) return null;
  const f = formulas.find((x) => x.recommended) || formulas[0];
  return formulaTotals(f, vatRate, surface).ht;
}

/** Montant enregistré (miroir de crm_quotes_guard) : formule acceptée, sinon recommandée. */
export function storedQuoteAmount(quote) {
  const formulas = quote.formulas || [];
  if (!formulas.length) return null;
  const accepted = quote.status === 'accepte' ? formulas[quote.accepted_formula] : null;
  return accepted ? formulaTotals(accepted, quote.vat_rate).ht : quoteAmount(formulas, quote.vat_rate);
}

export const maxFormulas = (settings = {}) => (settings.third_formula?.enabled ? 3 : 2);

/** CA-TAC-7 / CA-DEV-14 : remise par palier. `bonusText` = bonus déjà inclus (bloc 6). */
export function validateDiscount(discount, { tiers = [], pricePhrase = '', bonusText = '' } = {}) {
  if (!discount) return null;
  const pct = num(discount.pct) ?? 0;
  const tier = tiers.find((t) => Number(t.tier) === Number(discount.tier));
  if (discount.tier === null || discount.tier === undefined || discount.tier === '' || !tier) return 'Palier obligatoire';
  if (pct < 0) return 'Remise négative interdite';
  if (pct > Number(tier.max_pct ?? 0)) return `La remise dépasse le palier « ${tier.label} » (${tier.max_pct} % max)`;
  const counterpart = String(discount.counterpart || '').trim();
  if (!counterpart) return pct > 0 ? 'Contrepartie obligatoire' : 'Décrivez le bonus accordé (palier 0)';
  if (pct > 0 && !String(pricePhrase || '').trim()) return 'Notez d’abord la « phrase de prix » sur la transaction';
  if (isIncludedBonus(counterpart, bonusText)) return 'La contrepartie ne peut pas être le bonus déjà inclus dans le devis';
  return null;
}

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const FIRST_VISIT_RE = /\b(1re|1ere|premiere|first|eerste|1e|1st)\b.*\b(visite|visit|bezoek)\b/;
export function isIncludedBonus(counterpart, bonusText) {
  const c = norm(counterpart);
  if (!c) return false;
  if (FIRST_VISIT_RE.test(c)) return true;
  const b = norm(bonusText);
  return !!b && (b === c || (c.length > 6 && b.includes(c)) || (b.length > 6 && c.includes(b)));
}

/** Toutes les remises du devis, pour le journal et les contrôles. */
export function quoteDiscounts(formulas = []) {
  const out = [];
  formulas.forEach((f, fi) => {
    if (f.discount) out.push({ formula: fi, line: null, ...f.discount });
    (f.lines || []).forEach((l, li) => l.discount && out.push({ formula: fi, line: li, code: l.code, ...l.discount }));
  });
  return out;
}

/** Erreurs de contenu (enregistrement) : formules, Toit Tranquille, remises. */
export function contentErrors(quote, { settings = {}, pricePhrase = '', bonusText = '' } = {}) {
  const errors = [];
  const formulas = quote.formulas || [];
  if (!formulas.length) errors.push('Au moins une formule');
  if (formulas.length > maxFormulas(settings)) errors.push(`${maxFormulas(settings)} formules au maximum`);
  if (formulas.filter((f) => f.recommended).length > 1) errors.push('Une seule formule recommandée');
  formulas.forEach((f, fi) => {
    if (isTtForbidden(f.name)) errors.push(`Formule ${fi + 1} : l’abonnement Toit Tranquille n’est jamais une formule`);
    (f.lines || []).forEach((l, li) => {
      const where = `Formule ${fi + 1}, ligne ${li + 1}`;
      if (LANGS.some((lang) => isTtForbidden(txt(l.labels, lang))) || isTtForbidden(l.code)) errors.push(`${where} : Toit Tranquille n’est jamais une ligne du devis`);
      if (num(l.qty) === null || num(l.qty) <= 0) errors.push(`${where} : quantité obligatoire`);
      if (num(l.unit_price) !== null && num(l.unit_price) < 0) errors.push(`${where} : PU négatif`);
    });
  });
  const tiers = settings.discount_tiers || [];
  for (const d of quoteDiscounts(formulas)) {
    const err = validateDiscount(d, { tiers, pricePhrase, bonusText });
    if (err) errors.push(`Remise formule ${d.formula + 1}${d.line !== null ? `, ligne ${d.line + 1}` : ''} : ${err}`);
  }
  return errors;
}

/** Variables inconnues d'un texte (CA-MOD-2). */
export function unknownVariables(text) {
  const out = [];
  for (const m of String(text || '').matchAll(VAR_RE)) {
    const name = m[1];
    if (!VARIABLES.includes(name) && !FORMULA_VAR.test(name)) out.push(name);
  }
  return [...new Set(out)];
}

export function substitute(text, vars) {
  return String(text || '').replace(VAR_RE, (all, name) => {
    const f = FORMULA_VAR.exec(name);
    if (f) return String(vars.formules?.[Number(f[1]) - 1]?.[f[2]] ?? '');
    return name in vars ? String(vars[name] ?? '') : all;
  });
}

/** Contrôles d'un modèle avant enregistrement (CA-MOD-1/2). */
export function templateErrors(template) {
  const errors = [];
  if (!String(template.name || '').trim()) errors.push('Nom obligatoire');
  const keys = (template.blocks || []).map((b) => b.key);
  for (const b of BLOCKS) if (!keys.includes(b.key)) errors.push(`Bloc ${b.num} manquant`);
  for (const block of template.blocks || []) {
    const def = blockDef(block.key);
    if (!def) {
      errors.push(`Bloc inconnu : ${block.key}`);
      continue;
    }
    for (const item of block.items || []) {
      for (const lang of LANGS) {
        for (const field of ['title', 'text']) {
          if (isTtForbidden(txt(item[field], lang)) && /prix|price|prijs|grille|grid|€/i.test(txt(item[field], lang))) errors.push(`Bloc ${def.num} : aucune grille ni prix Toit Tranquille`);
          for (const v of unknownVariables(txt(item[field], lang))) errors.push(`Bloc ${def.num} (${lang.toUpperCase()}) : variable inconnue {{${v}}}`);
        }
      }
    }
  }
  return [...new Set(errors)];
}

/** Blocs dans l'ordre, avec une colonne « traduit » par langue (FR ✓ NL ✓ EN ✓). */
export function translationStatus(block) {
  const items = (block.items || []).filter((i) => !i.computed);
  return Object.fromEntries(LANGS.map((lang) => [lang, items.every((i) => (!i.text || txt(i.text, lang).trim()) && (!i.title || txt(i.title, lang).trim()))]));
}

export function moveBlock(blocks, index, dir) {
  const next = [...blocks];
  const to = index + dir;
  if (to < 0 || to >= next.length) return next;
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

const fmtDate = (iso, lang) => {
  if (!iso) return '';
  const locale = { fr: 'fr-BE', nl: 'nl-BE', en: 'en-GB' }[lang] || 'fr-BE';
  return new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));
};
export const money = (n, lang = 'fr') => new Intl.NumberFormat({ fr: 'fr-BE', nl: 'nl-BE', en: 'en-GB' }[lang] || 'fr-BE', { style: 'currency', currency: 'EUR' }).format(Number(n || 0));

// Un élément « à confirmer » masqué ne s'imprime pas, même lu via une variable.
const itemText = (template, blockKey, itemKey, lang) => {
  const item = (template?.blocks || []).find((b) => b.key === blockKey)?.items?.find((i) => i.key === itemKey);
  return item && !(item.to_confirm && item.hide_unconfirmed) ? txt(item.text, lang) : '';
};

/**
 * Valeurs des variables. Le texte de paiement est rendu depuis le bloc 14 (CA-DEV-17),
 * avec délai, acompte et clause de tolérance lus dans les paramètres (vide = non imprimée).
 */
export function quoteVariables({ quote, deal = {}, contact = {}, company = null, owner = null, settings = {}, template, lang }) {
  const surface = num(deal.surface_m2);
  const totals = (quote.formulas || []).map((f) => formulaTotals(f, quote.vat_rate, surface));
  const main = totals[(quote.formulas || []).findIndex((f) => f.recommended)] || totals[0] || { ht: 0, tva: 0, ttc: 0 };
  const dep = settings.deposit || {};
  const depText = itemText(template, 'conditions', dep.allowed === 'yes' ? 'deposit_yes' : 'deposit_no', lang);
  const tol = num(settings.measure_tolerance_pct);
  const base = {
    'client.nom': [contact.first_name, contact.last_name].filter(Boolean).join(' '),
    'contact.prenom': contact.first_name || '',
    entreprise: company?.name || '',
    adresse: [[deal.site_street, deal.site_number].filter(Boolean).join(' '), [deal.site_postal_code, deal.site_city].filter(Boolean).join(' ')].filter(Boolean).join(', '),
    numero: quote.number || '',
    date: fmtDate((quote.sent_at || quote.created_at || new Date().toISOString()).slice(0, 10), lang),
    'owner.prenom': (owner?.full_name || '').split(' ')[0] || '',
    'owner.nom': (owner?.full_name || '').split(' ').slice(1).join(' '),
    langue: lang.toUpperCase(),
    montant_htva: money(main.ht, lang),
    montant_tva: money(main.tva, lang),
    montant_tvac: money(main.ttc, lang),
    taux_tva: Number(quote.vat_rate) === 0 ? '0 %' : `${Number(quote.vat_rate)} %`,
    validite: fmtDate(quote.validity_date, lang),
    validite_motif: quote.validity_reason || '',
    delai_paiement: num(settings.payment_delay_days) ?? '',
    acompte_pct: dep.pct ?? '',
    tolerance_pct: tol ?? '',
    surface_m2: surface ?? '',
    support: deal.roof_support || '',
    nom_offre: quote.title || '',
    gouttieres_m: (quote.formulas || []).flatMap((f) => f.lines || []).filter((l) => ['GUT', 'GUTH'].includes(l.code)).reduce((m, l) => Math.max(m, num(l.qty) ?? 0), 0) || '',
    duree: quote.duration || '',
    'assurance.police': settings.insurance_policy || '',
    references: '',
    formules: (quote.formulas || []).map((f, i) => ({ nom: f.name, prix_htva: money(totals[i].ht, lang), prix_tva: money(totals[i].tva, lang), prix_tvac: money(totals[i].ttc, lang), prix_m2: totals[i].per_m2 !== null ? money(totals[i].per_m2, lang) : '' })),
  };
  base.acompte = substitute(depText, base);
  // Bloc 14 piloté par le mode de prix : prix ferme (avec tolérance) ou m² réellement exécutés.
  const mode = settings.pricing_mode;
  base.facturation = itemText(template, 'conditions', 'invoice', lang);
  base.mode_prix = mode === 'ferme' || mode === 'execute' ? itemText(template, 'conditions', `pricing_${mode}`, lang) : '';
  base.clause_tolerance = tol && mode === 'ferme' ? substitute(itemText(template, 'conditions', 'tolerance', lang), base) : '';
  // Le texte du bloc 14 peut utiliser les variables ci-dessus ; les autres blocs lisent son rendu.
  base['conditions.paiement'] = substitute(itemText(template, 'conditions', 'payment', lang), base).replace(/\s+/g, ' ').trim();
  base.garantie_24m = substitute(itemText(template, 'guarantee', 'g24', lang), base);
  base.garantie_24m_inclus = substitute(itemText(template, 'guarantee', 'g24_included', lang), base);
  base.garantie_toit_propre = quote.clean_roof_guarantee ? substitute(itemText(template, 'guarantee', 'clean_roof', lang), base) : '';
  base.bonus = substitute(itemText(template, 'bonus', 'bonus', lang), base);
  base.phrase_acceptation = substitute(itemText(template, 'next_steps', 'acceptance', lang), base);
  return { vars: base, totals, main };
}

// CA-DEV-20 : TVA 6 % → attestation « logement de plus de 10 ans » obligatoire avant l'envoi.
export const VAT6_LABEL = 'Logement de plus de 10 ans, attestation du client reçue';
export const VAT6_BLOCKER = 'TVA 6 % : cochez « logement de plus de 10 ans, attestation du client reçue »';
export const vat6Missing = (quote) => Number(quote?.vat_rate) === 6 && !quote?.vat6_attestation;

/** Un élément est imprimé ? (bloc actif, condition remplie, élément non masqué). */
const VARIABLE_ONLY = ['deposit_yes', 'deposit_no', 'tolerance', 'invoice', 'pricing_ferme', 'pricing_execute'];
function itemPrinted(item, quote, settings = {}) {
  if (item.condition === 'clean_roof' && !quote.clean_roof_guarantee) return false;
  if (item.condition === 'insurance' && !String(settings.insurance_policy || '').trim()) return false; // n° de police vide
  if (VARIABLE_ONLY.includes(item.condition)) return false; // lus via variables
  if (item.to_confirm && item.hide_unconfirmed) return false; // « à confirmer », non imprimé tant que non validé
  return true;
}

/**
 * Rendu du devis dans une langue : blocs imprimés, bloqueurs d'envoi, avertissements.
 * CA-DEV-7/8/9 : note interne exclue, « À confirmer » visible ⇒ BROUILLON + envoi bloqué,
 * texte manquant dans la langue ⇒ signalé (bloquant).
 */
export function renderQuote(ctx) {
  const { quote, template, settings = {}, today = todayIso() } = ctx;
  const lang = ctx.lang || quote.language || 'fr';
  const { vars, totals, main } = quoteVariables({ ...ctx, lang });
  if (ctx.keepValidity) {
    // Instantané : la validité reste une variable, pour qu'une prolongation s'imprime (CA-DEV-6).
    vars.validite = '{{validite}}';
    vars.validite_motif = '{{validite_motif}}';
  }
  const blockers = [];
  const warnings = [];
  const blocks = [];
  for (const block of template?.blocks || []) {
    const def = blockDef(block.key);
    if (!def || !block.active || block.key === 'internal_note') continue;
    if (block.key === 'faq' && quote.variant !== 'syndic') continue;
    const items = [];
    for (const item of block.items || []) {
      if (!itemPrinted(item, quote, settings)) continue;
      const label = item.label || item.key;
      if (item.to_confirm) blockers.push(`Bloc ${def.num} « ${label} » est « À confirmer »`);
      for (const field of ['title', 'text']) {
        if (item[field] && !txt(item[field], lang).trim()) blockers.push(`Bloc ${def.num} « ${label} » : texte ${lang.toUpperCase()} manquant`);
      }
      const text = substitute(txt(item.text, lang), vars);
      const title = item.title ? substitute(txt(item.title, lang), vars) : '';
      for (const v of unknownVariables(text + title)) blockers.push(`Bloc ${def.num} : variable inconnue {{${v}}}`);
      items.push({ key: item.key, title, text });
    }
    blocks.push({ key: block.key, num: def.num, items });
  }
  if (!template) blockers.push('Modèle de devis manquant');
  if (!quote.validity_date) blockers.push('Date de validité obligatoire');
  else if (quote.validity_date < today) blockers.push('Date de validité dépassée : prolongez-la');
  if (!blocks.some((b) => b.key === 'result' || b.key === 'validity')) warnings.push('Validité visible : activez les blocs 1 et 10');
  if (!blocks.some((b) => b.key === 'conditions')) blockers.push('Le bloc 14 (conditions) doit être actif');
  (quote.formulas || []).forEach((f, fi) => {
    if (!f.lines?.length) blockers.push(`Formule ${fi + 1} : aucune ligne`);
    if (!String(f.name || '').trim()) blockers.push(`Formule ${fi + 1} : nom manquant`);
    (f.lines || []).forEach((l, li) => {
      if (num(l.unit_price) === null) blockers.push(`Formule ${fi + 1}, ligne ${li + 1} : PU à saisir${['GUT', 'GUTH'].includes(l.code) ? ' (prix gouttières encore vide dans les paramètres)' : ''}`);
      if (!txt(l.labels, lang).trim()) blockers.push(`Formule ${fi + 1}, ligne ${li + 1} : libellé ${lang.toUpperCase()} manquant`);
    });
  });
  for (const e of contentErrors(quote, { settings, pricePhrase: ctx.deal?.price_phrase, bonusText: vars.bonus })) blockers.push(e);
  if (vat6Missing(quote)) blockers.push(VAT6_BLOCKER);
  const lines = (quote.formulas || []).map((f, fi) => ({
    name: f.name,
    recommended: !!f.recommended,
    totals: totals[fi],
    discount: f.discount || null,
    lines: (f.lines || []).map((l, li) => ({ code: l.code, label: txt(l.labels, lang), description: txt(l.descriptions, lang), qty: num(l.qty), unit: l.unit, unit_price: num(l.unit_price), discount: l.discount || null, ...totals[fi].lines[li] })),
  }));
  return { lang, blocks, formulas: lines, main, vars, blockers: [...new Set(blockers)], warnings, draft: blockers.length > 0 };
}

/** Instantané figé à l'envoi (CA-DEV-10) : ce qui est imprimé, dans la langue du devis. */
export function quoteSnapshot(rendered, { template }) {
  return {
    lang: rendered.lang,
    template_id: template?.id ?? null,
    template_version: template?.version ?? null,
    blocks: rendered.blocks,
    formulas: rendered.formulas,
    vars: Object.fromEntries(Object.entries(rendered.vars).filter(([k]) => k !== 'formules')),
    blockers: [],
    frozen_at: new Date().toISOString(),
  };
}

/** Document imprimable d'un devis envoyé : l'instantané, avec la validité en cours. */
export function snapshotDoc(snapshot, quote) {
  const lang = snapshot.lang || quote.language || 'fr';
  const vars = { validite: fmtDate(quote.validity_date, lang), validite_motif: quote.validity_reason || '' };
  return {
    ...snapshot,
    vars: { ...snapshot.vars, ...vars },
    blocks: (snapshot.blocks || []).map((b) => ({ ...b, items: b.items.map((i) => ({ ...i, text: substitute(i.text, vars), title: substitute(i.title, vars) })) })),
    blockers: [],
    warnings: [],
    draft: false,
  };
}

/** CA-DEV-1 : valeurs préremplies à la création depuis une transaction. */
export function newQuoteDefaults({ deal, contact = {}, templates = [], settings = {}, clientTypes = [], today = todayIso() }) {
  const ctype = clientTypes.find((r) => r.code === contact.client_type);
  const syndic = ctype?.meta?.variant === 'syndic';
  const variant = syndic ? 'syndic' : 'standard';
  const active = templates.filter((t) => t.active);
  const template = active.find((t) => t.variant === variant) || active[0] || null;
  let validity_date = addDays(today, num(settings.default_validity_days) ?? 90);
  let validity_reason = '';
  if (syndic && deal.meeting_date && deal.meeting_date >= today) {
    validity_date = deal.meeting_date;
    validity_reason = 'réunion du conseil';
  }
  return {
    deal_id: deal.id,
    contact_id: deal.contact_id,
    company_id: deal.company_id || null,
    owner_id: deal.owner_id,
    title: deal.name,
    language: contact.language || 'fr',
    template_id: template?.id ?? null,
    template_version: template?.version ?? null,
    variant: template?.variant || variant,
    vat_rate: deal.segment === 'particulier' ? 6 : 21,
    validity_date,
    validity_reason,
    clean_roof_guarantee: false,
    status: 'brouillon',
    formulas: [{ ...emptyFormula('Formule 1'), recommended: true }],
  };
}

/** CA-DEV-10 : nouvelle version (l'ancienne passe « Remplacé » côté serveur). */
export function nextVersionPayload(quote) {
  return { ...copyContent(quote), deal_id: quote.deal_id, previous_quote_id: quote.id, version: (quote.version || 1) + 1 };
}

/** CA-DEV-15 : duplication en brouillon, même transaction ou une autre. */
export function duplicatePayload(quote, deal = null) {
  const base = copyContent(quote);
  if (!deal || deal.id === quote.deal_id) return { ...base, deal_id: quote.deal_id };
  return { ...base, deal_id: deal.id, contact_id: deal.contact_id, company_id: deal.company_id || null, owner_id: deal.owner_id, title: deal.name };
}

function copyContent(q) {
  return {
    contact_id: q.contact_id, company_id: q.company_id, owner_id: q.owner_id, title: q.title, language: q.language,
    template_id: q.template_id, template_version: q.template_version, variant: q.variant, vat_rate: q.vat_rate,
    validity_date: q.validity_date, validity_reason: q.validity_reason, clean_roof_guarantee: !!q.clean_roof_guarantee,
    internal_note: q.internal_note || null, status: 'brouillon', version: 1, formulas: JSON.parse(JSON.stringify(q.formulas || [])),
  };
}

/** Patch d'acceptation (CA-DEV-11) : montant = formule retenue. */
export function acceptPatch(quote, form, surface = null) {
  const errors = {};
  const index = Number(form.formula);
  if (!Number.isInteger(index) || !quote.formulas?.[index]) errors.formula = 'Formule retenue obligatoire';
  if (!form.date) errors.date = 'Date obligatoire';
  if (!ACCEPT_CHANNELS.some((c) => c.value === form.channel)) errors.channel = 'Canal obligatoire';
  if (!String(form.proof || '').trim()) errors.proof = 'Preuve obligatoire (note ou référence de pièce)';
  if (Object.keys(errors).length) return { errors };
  return {
    errors: null,
    patch: {
      status: 'accepte', accepted_formula: index, accepted_at: form.date, accepted_channel: form.channel,
      accepted_proof: String(form.proof).trim(), accepted_month: form.month || null,
      amount_ht: formulaTotals(quote.formulas[index], quote.vat_rate, surface).ht,
    },
  };
}

export const isExpiredDue = (quote, today = todayIso()) => quote.status === 'envoye' && !!quote.validity_date && quote.validity_date < today;

/** Données fictives de l'aperçu des modèles (CA-MOD-1). */
export const SAMPLE_CONTEXT = {
  deal: { site_street: 'Rue de l’Exemple', site_number: '1', site_postal_code: '1000', site_city: 'Ville-Exemple', surface_m2: 100, roof_support: 'Tuiles', price_phrase: '' },
  contact: { first_name: 'Prénom', last_name: 'Exemple' },
  owner: { full_name: 'Owner Exemple' },
};
