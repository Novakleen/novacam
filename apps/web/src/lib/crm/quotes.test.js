import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  acceptPatch, contentErrors, duplicatePayload, formulaTotals, isIncludedBonus, isTtForbidden, lineFromProduct, lineTotals,
  newQuoteDefaults, nextVersionPayload, productPrice, quoteAmount, renderQuote, substitute, templateErrors, trancheQty,
  unknownVariables, validateDiscount, BLOCKS, maxFormulas, storedQuoteAmount, VAT6_BLOCKER,
} from './quotes.js';

const tiers = [{ tier: 0, label: 'Bonus', max_pct: 0 }, { tier: 1, label: 'Palier 1', max_pct: 5 }];
const t = (fr, nl = fr, en = fr) => ({ fr, nl, en });
const template = {
  id: 'tpl', version: 2, name: 'Standard',
  blocks: BLOCKS.map((b) => ({ key: b.key, active: b.key !== 'faq', items: [] })).map((b) => {
    if (b.key === 'result') b.items = [{ key: 'banner', label: 'Bandeau', text: t('Prix tenu jusqu’au {{validite}}') }, { key: 'payment', label: 'Paiement', text: t('{{conditions.paiement}}') }];
    if (b.key === 'guarantee') b.items = [{ key: 'g24', label: 'Garantie', text: t('Garantie 24 mois') }, { key: 'clean_roof', label: 'Toit propre', condition: 'clean_roof', text: t('Toit propre garanti') }];
    if (b.key === 'bonus') b.items = [{ key: 'bonus', label: 'Bonus', text: t('1re visite offerte') }];
    if (b.key === 'conditions') b.items = [
      { key: 'payment', label: 'Paiement', text: t('Payable à {{delai_paiement}} jours. {{acompte}} {{clause_tolerance}}') },
      { key: 'deposit_no', condition: 'deposit_no', text: t('Aucun acompte.') },
      { key: 'deposit_yes', condition: 'deposit_yes', text: t('Acompte {{acompte_pct}} %.') },
      { key: 'tolerance', condition: 'tolerance', text: t('Tolérance {{tolerance_pct}} %.') },
      { key: 'cancel', label: 'Annulation', to_confirm: true, hide_unconfirmed: true, text: t('Indemnité') },
    ];
    if (b.key === 'internal_note') b.items = [{ key: 'note', label: 'Note', text: t('SECRET') }];
    return b;
  }),
};
const settings = { pricing_mode: 'ferme', payment_delay_days: 7, deposit: { allowed: 'no' }, measure_tolerance_pct: null, discount_tiers: tiers, third_formula: { enabled: false } };
const line = (qty, pu, discount = null) => ({ code: 'SC', labels: t('Nettoyage'), qty, unit_price: pu, discount });
const quote = (over = {}) => ({ language: 'fr', vat_rate: 6, vat6_attestation: true, validity_date: '2027-01-31', variant: 'standard', formulas: [{ name: 'F1', recommended: true, lines: [line(21, 10)] }], ...over });

test('CA-DEV-3 tranches', () => {
  assert.equal(trancheQty(420, 20), 21);
  assert.equal(trancheQty(421, 20), 22);
  assert.equal(trancheQty(null, 20), null);
  assert.equal(lineFromProduct({ id: 'p', code: 'SC', unit: 'm2_tranche', tranche_m2: 20, names: t('SC') }, { surface: 420 }).qty, 21);
});

test('prix gouttières lus dans les paramètres, vides = PU manuel', () => {
  assert.equal(productPrice({ code: 'GUT', price_ht: null }, { gutter_price_accessible: null }), null);
  assert.equal(productPrice({ code: 'GUTH', price_ht: null }, { gutter_price_high: 9 }), 9);
  assert.equal(productPrice({ code: 'SC', price_ht: 10 }, {}), 10);
});

test('CA-DEV-2/18 totaux HTVA, TVA, TVAC et prix/m²', () => {
  assert.deepEqual(lineTotals(line(21, 10), 6), { gross: 210, discount: 0, ht: 210, tva: 12.6, ttc: 222.6 });
  const f = formulaTotals({ lines: [line(21, 10), line(1, 90)] }, 21, 100);
  assert.equal(f.ht, 300);
  assert.equal(f.tva, 63);
  assert.equal(f.ttc, 363);
  assert.equal(f.per_m2, 3);
  assert.equal(quoteAmount([{ lines: [line(1, 5)] }, { recommended: true, lines: [line(1, 7)] }], 6), 7);
});

test('CA-TAC-7 remises par palier', () => {
  const ctx = { tiers, pricePhrase: 'Budget annoncé', bonusText: '1re visite Toit Tranquille offerte' };
  assert.equal(validateDiscount({ tier: '', pct: 5, counterpart: 'x' }, ctx), 'Palier obligatoire');
  assert.match(validateDiscount({ tier: 1, pct: 6, counterpart: 'Paiement comptant' }, ctx), /dépasse/);
  assert.equal(validateDiscount({ tier: 1, pct: 5, counterpart: '' }, ctx), 'Contrepartie obligatoire');
  assert.match(validateDiscount({ tier: 1, pct: 5, counterpart: 'Date libre' }, { ...ctx, pricePhrase: '' }), /phrase de prix/);
  assert.match(validateDiscount({ tier: 1, pct: 5, counterpart: 'Première visite offerte' }, ctx), /bonus déjà inclus/);
  assert.equal(validateDiscount({ tier: 1, pct: 5, counterpart: 'Date choisie par nous' }, ctx), null);
  assert.equal(validateDiscount({ tier: 0, pct: 0, counterpart: 'Photos drone' }, { ...ctx, pricePhrase: '' }), null);
  assert.match(validateDiscount({ tier: 0, pct: 2, counterpart: 'x' }, ctx), /dépasse/);
  assert.ok(isIncludedBonus('1re visite TT', ''));
});

test('CA-DEV-4/16 Toit Tranquille jamais ligne ni formule ; 2 formules max sauf 3e activée', () => {
  assert.ok(isTtForbidden('Abonnement Toit Tranquille'));
  const q = quote({ formulas: [{ name: 'Toit Tranquille', lines: [{ ...line(1, 1), labels: t('Abonnement') }] }, { name: 'B', lines: [] }, { name: 'C', lines: [] }] });
  const errs = contentErrors(q, { settings });
  assert.ok(errs.some((e) => /2 formules/.test(e)));
  assert.ok(errs.some((e) => /jamais une formule/.test(e)));
  assert.ok(errs.some((e) => /jamais une ligne/.test(e)));
  assert.equal(maxFormulas({ third_formula: { enabled: true } }), 3);
});

test('variables : substitution et inconnues', () => {
  assert.deepEqual(unknownVariables('{{validite}} {{formule[2].prix_htva}} {{foo}}'), ['foo']);
  assert.equal(substitute('A {{x}} {{formule[1].nom}}', { x: 1, formules: [{ nom: 'F' }] }), 'A 1 F');
});

test('CA-DEV-17/9/8 rendu : paiement depuis le bloc 14, note interne exclue, à confirmer masqué non bloquant', () => {
  const r = renderQuote({ quote: quote({ clean_roof_guarantee: false }), template, settings, deal: { surface_m2: 100 }, today: '2026-11-28' });
  assert.equal(r.vars['conditions.paiement'], 'Payable à 7 jours. Aucun acompte.');
  const result = r.blocks.find((b) => b.key === 'result');
  assert.equal(result.items[1].text, 'Payable à 7 jours. Aucun acompte.');
  assert.ok(!r.blocks.some((b) => b.key === 'internal_note'));
  assert.ok(!JSON.stringify(r.blocks).includes('Indemnité'));
  assert.ok(!JSON.stringify(r.blocks).includes('Toit propre garanti'));
  assert.deepEqual(r.blockers, []);
  const withTol = renderQuote({ quote: quote({ clean_roof_guarantee: true }), template, settings: { ...settings, measure_tolerance_pct: 5 }, deal: {}, today: '2026-11-28' });
  assert.match(withTol.vars['conditions.paiement'], /Tolérance 5 %/);
  assert.ok(JSON.stringify(withTol.blocks).includes('Toit propre garanti'));
});

test('CA-DEV-8/5/7 bloqueurs : à confirmer visible, validité, traduction, PU', () => {
  const tpl = JSON.parse(JSON.stringify(template));
  tpl.blocks.find((b) => b.key === 'guarantee').items[0].to_confirm = true;
  tpl.blocks.find((b) => b.key === 'bonus').items[0].text.nl = '';
  const r = renderQuote({ quote: quote({ validity_date: null, language: 'nl', formulas: [{ name: 'F', lines: [line(1, null)] }] }), template: tpl, settings, deal: {}, today: '2026-11-28' });
  assert.ok(r.draft);
  assert.ok(r.blockers.some((b) => /À confirmer/.test(b)));
  assert.ok(r.blockers.includes('Date de validité obligatoire'));
  assert.ok(r.blockers.some((b) => /texte NL manquant/.test(b)));
  assert.ok(r.blockers.some((b) => /PU à saisir/.test(b)));
  const expired = renderQuote({ quote: quote({ validity_date: '2026-11-01' }), template, settings, deal: {}, today: '2026-11-28' });
  assert.ok(expired.blockers.some((b) => /dépassée/.test(b)));
});

test('CA-MOD-2 contrôles de modèle', () => {
  assert.deepEqual(templateErrors(template), []);
  const bad = JSON.parse(JSON.stringify(template));
  bad.blocks[0].items[0].text.fr = '{{inconnue}}';
  bad.blocks = bad.blocks.filter((b) => b.key !== 'proofs');
  const errs = templateErrors(bad);
  assert.ok(errs.some((e) => /variable inconnue \{\{inconnue\}\}/.test(e)));
  assert.ok(errs.includes('Bloc 9 manquant'));
});

test('CA-DEV-1 préremplissage particulier 90 j, syndic date de réunion', () => {
  const templates = [{ id: 's', variant: 'standard', active: true, version: 1 }, { id: 'y', variant: 'syndic', active: true, version: 3 }];
  const clientTypes = [{ code: 'syndic', meta: { variant: 'syndic' } }];
  const deal = { id: 'd', contact_id: 'c', owner_id: 'o', name: 'Rue X', segment: 'particulier', meeting_date: '2027-01-31' };
  const p = newQuoteDefaults({ deal, contact: { language: 'nl' }, templates, settings: { default_validity_days: 90 }, clientTypes, today: '2026-11-28' });
  assert.equal(p.validity_date, '2027-02-26');
  assert.equal(p.language, 'nl');
  assert.equal(p.template_id, 's');
  assert.equal(p.vat_rate, 6);
  const s = newQuoteDefaults({ deal: { ...deal, segment: 'b2b' }, contact: { client_type: 'syndic' }, templates, settings: {}, clientTypes, today: '2026-11-28' });
  assert.equal(s.validity_date, '2027-01-31');
  assert.equal(s.validity_reason, 'réunion du conseil');
  assert.equal(s.template_id, 'y');
  assert.equal(s.variant, 'syndic');
});

test('CA-DEV-10/15 version et duplication ; CA-DEV-11 acceptation', () => {
  const q = { id: 'q1', deal_id: 'd1', version: 2, status: 'envoye', number: 'D-2026-0001', vat_rate: 6, formulas: [{ name: 'A', lines: [line(2, 10)] }, { name: 'B', lines: [line(3, 10)] }] };
  const v = nextVersionPayload(q);
  assert.equal(v.previous_quote_id, 'q1');
  assert.equal(v.version, 3);
  assert.equal(v.status, 'brouillon');
  assert.equal(v.number, undefined);
  const d = duplicatePayload(q, { id: 'd2', contact_id: 'c2', owner_id: 'o2', name: 'Autre' });
  assert.equal(d.deal_id, 'd2');
  assert.equal(d.previous_quote_id, undefined);
  assert.ok(acceptPatch(q, { formula: 1, date: '', channel: 'x', proof: '' }).errors.date);
  const ok = acceptPatch(q, { formula: 1, date: '2026-11-28', channel: 'email', proof: 'mail' });
  assert.equal(ok.patch.amount_ht, 30);
  assert.equal(ok.patch.accepted_formula, 1);
});

test('TAC-7: palier 0 – le bonus accordé ne peut pas être la 1re visite déjà incluse', () => {
  const tiers = [{ tier: 0, label: 'Bonus', max_pct: 0 }];
  assert.match(validateDiscount({ tier: 0, pct: 0, counterpart: 'Première visite de contrôle offerte' }, { tiers }), /bonus déjà inclus/);
  assert.equal(validateDiscount({ tier: 0, pct: 0, counterpart: 'Nettoyage des gouttières offert' }, { tiers }), null);
});

test('CA-TRA-8: montant enregistré = formule recommandée, puis acceptée ; jamais Toit Tranquille (miroir SQL)', () => {
  const formulas = [
    { name: 'Toit seul', lines: [{ code: 'SC', qty: 3, unit_price: 1 }] },
    { name: 'Toit + gouttières', recommended: true, discount: { tier: 1, pct: 5 },
      lines: [{ code: 'SC', qty: 3, unit_price: 1 }, { code: 'GUT', qty: 7, unit_price: 1, discount: { tier: 1, pct: 5 } }] },
  ];
  assert.equal(storedQuoteAmount({ status: 'envoye', formulas, vat_rate: 6 }), 9.17);
  assert.equal(storedQuoteAmount({ status: 'accepte', accepted_formula: 0, formulas, vat_rate: 6 }), 3);
  const withTt = [{ name: 'F', lines: [{ code: 'SC', qty: 2, unit_price: 1 }, { code: 'X', labels: { fr: 'Abonnement Toit Tranquille' }, qty: 1, unit_price: 1 }] }];
  assert.equal(storedQuoteAmount({ status: 'envoye', formulas: withTt }), 2);
});

test('CA-DEV-20 : TVA 6 % sans attestation bloque l’envoi, pas à 21 % ni en autoliquidation', () => {
  const r = (over) => renderQuote({ quote: quote(over), template, settings, deal: {}, today: '2026-11-28' }).blockers;
  assert.ok(r({ vat6_attestation: false }).includes(VAT6_BLOCKER));
  assert.ok(!r({ vat6_attestation: true }).includes(VAT6_BLOCKER));
  assert.ok(!r({ vat_rate: 21, vat6_attestation: false }).includes(VAT6_BLOCKER));
  assert.ok(!r({ vat_rate: 0, vat6_attestation: false }).includes(VAT6_BLOCKER));
});

// Modèles réels : version écrite par la migration 1.5 (textes validés par Remy le 28/11).
const dir = new URL('../../../../../supabase/migrations/', import.meta.url);
const cadencesSql = fs.readFileSync(new URL(fs.readdirSync(dir).find((f) => f.endsWith('_crm_lot1_cadences.sql')), dir), 'utf8');
const seeded = Object.fromEntries([...cadencesSql.matchAll(/set blocks = \$seed\$(.*?)\$seed\$::jsonb\s+where variant = '(standard|syndic)'/gs)].map(([, b, v]) => [v, { id: v, variant: v, version: 2, blocks: JSON.parse(b) }]));
const realSettings = { ...settings, pricing_mode: 'ferme', insurance_policy: '011.901.262.092' };
const render = (variant, over = {}, set = realSettings, lang = 'fr') => renderQuote({
  quote: quote({ variant, language: lang, ...over }), template: seeded[variant], settings: set, today: '2026-11-28',
  deal: { surface_m2: 100, site_street: 'Rue Test', site_number: '1', site_city: 'Namur' }, contact: { first_name: 'Camille' },
});

test('1.5 : modèles validés envoyables (FR/NL/EN), détail garantie 24 mois et références non imprimés', () => {
  for (const variant of ['standard', 'syndic']) {
    for (const lang of ['fr', 'nl', 'en']) {
      const r = render(variant, { clean_roof_guarantee: true }, realSettings, lang);
      assert.deepEqual(r.blockers, [], `${variant} ${lang}`);
      assert.ok(!r.draft);
    }
    const text = JSON.stringify(render(variant, { clean_roof_guarantee: true }).blocks);
    assert.match(text, /Garantie écrite de 24 mois/);
    assert.doesNotMatch(text, /traitement préventif sans frais/);
    assert.doesNotMatch(text, /Références clients/);
    assert.match(text, /nous revenons/);
    assert.match(text, /AXA Talensia, police n° 011\.901\.262\.092/);
    assert.match(text, /Facture émise à la validation du résultat\. Paiement à 7 jours\./);
  }
  const faq = JSON.stringify(render('syndic').blocks.find((b) => b.key === 'faq'));
  assert.match(faq, /6 % si l’immeuble est un logement de plus de 10 ans/);
  assert.match(faq, /présentons le devis au conseil ou en assemblée/);
  assert.match(faq, /Oui, RC professionnelle AXA Talensia/);
});

test('1.5 : bloc 14 piloté par pricing_mode, assurance non imprimée sans n° de police', () => {
  const ferme = render('standard', {}, { ...realSettings, measure_tolerance_pct: 5 }).vars['conditions.paiement'];
  assert.match(ferme, /Prix ferme sur les m² mesurés\. Un écart de mesure jusqu’à 5 %/);
  const exec = render('standard', {}, { ...realSettings, pricing_mode: 'execute', measure_tolerance_pct: 5 }).vars['conditions.paiement'];
  assert.match(exec, /m² réellement traités/);
  assert.doesNotMatch(exec, /Prix ferme|écart de mesure/);
  const noPolicy = render('syndic', {}, { ...realSettings, insurance_policy: null });
  assert.doesNotMatch(JSON.stringify(noPolicy.blocks), /AXA/);
  assert.deepEqual(noPolicy.blockers, []);
});
