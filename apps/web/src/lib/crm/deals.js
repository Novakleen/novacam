/** Transactions : création depuis une fiche (CA-ENT-5, règles CA-TRA-1). */

const trimOrNull = (v) => {
  const s = String(v ?? '').trim();
  return s || null;
};

/** Nom généré « adresse – surface m² – type », modifiable. */
export function suggestDealName({ site_street, site_number, site_city, surface_m2, prestationLabel }) {
  const address = [[site_street, site_number].filter(Boolean).join(' '), site_city].filter(Boolean).join(', ');
  const surface = surface_m2 ? `${surface_m2} m²` : null;
  return [address, surface, prestationLabel].filter(Boolean).join(' – ');
}

export function dealPayload(form) {
  const surface = trimOrNull(form.surface_m2);
  return {
    name: trimOrNull(form.name),
    contact_id: form.contact_id || null,
    company_id: form.company_id || null,
    owner_id: form.owner_id || null,
    prestation_type: form.prestation_type || null,
    source: form.source || null,
    segment: form.segment || null,
    site_street: trimOrNull(form.site_street),
    site_number: trimOrNull(form.site_number),
    site_postal_code: trimOrNull(form.site_postal_code),
    site_city: trimOrNull(form.site_city),
    site_country: trimOrNull(form.site_country)?.toUpperCase() || 'BE',
    surface_m2: surface === null ? null : Number(surface.replace(',', '.')),
    stage: 'nouveau',
    pipeline: 'prospects',
  };
}

/** CA-TRA-1 : contact principal, owner, type de prestation, source et adresse (ou commune). */
export function validateDealCreate(payload) {
  const errors = {};
  if (!payload.contact_id) errors.contact_id = 'Contact principal obligatoire';
  if (!payload.owner_id) errors.owner_id = 'Owner obligatoire';
  if (!payload.prestation_type) errors.prestation_type = 'Type de prestation obligatoire';
  if (!payload.source) errors.source = 'Source obligatoire';
  if (!payload.site_street && !payload.site_city) errors.site = 'Adresse du chantier ou commune obligatoire';
  if (payload.surface_m2 !== null && (!Number.isFinite(payload.surface_m2) || payload.surface_m2 <= 0)) {
    errors.surface_m2 = 'Surface invalide';
  }
  if (!payload.name) errors.name = 'Nom obligatoire';
  return errors;
}

/** Total € signés HTVA : transactions de la famille « gagnée » (dès « Signé – à planifier »). */
export function signedTotal(deals, stageFamily) {
  return deals
    .filter((d) => stageFamily(d.stage) === 'won' && !d.is_test)
    .reduce((sum, d) => sum + Number(d.amount_ht || 0), 0);
}
