import React, { useCallback, useEffect, useState } from 'react';
import { useCrm } from '@/components/crm/CrmContext';
import { FormField, ListSelect, TextField } from '@/components/crm/FormBits';
import SearchSelect from '@/components/crm/SearchSelect';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { contactDisplayName } from '@/lib/crm/contacts';
import { dealEditPatch, dealPayload, suggestDealName, validateDealCreate, validateDealEdit } from '@/lib/crm/deals';
import { AMOUNT_ORIGIN_LABEL, ROOF_SUPPORTS, crmErrorMessage } from '@/lib/crm/pipeline';

const CADENCE_OPTIONS = [{ value: 'standard', label: 'Standard' }, { value: 'syndic', label: 'Syndic' }];

const ServicesPicker = ({ id, value, options, onChange }) => (
  <div id={id} role="group" aria-label="Services" className="flex flex-wrap gap-1.5 rounded-md border p-2">
    {options.map((o) => {
      const on = value.includes(o.value);
      return (
        <button key={o.value} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}>
          <Badge variant={on ? 'default' : 'outline'}>{o.label}</Badge>
        </button>
      );
    })}
  </div>
);

/**
 * Écran 06 – nouvelle transaction (CA-TRA-1, CA-TRA-9, CA-ENT-5) et modification (CA-TRA-2, CA-TRA-8).
 * Création depuis une entreprise : entreprise préremplie, ses contacts proposés.
 */
const NO_CONTACTS = [];

const DealCreateDialog = ({ open, onOpenChange, deal = null, company = null, contacts = NO_CONTACTS, defaultContactId = '', onCreated, onSaved }) => {
  const crm = useCrm();
  const { toast } = useToast();
  const [form, setForm] = useState({});
  const [labels, setLabels] = useState({ contact: '', company: '' });
  const [nameTouched, setNameTouched] = useState(false);
  const [errors, setErrors] = useState({});
  const edit = !!deal;

  useEffect(() => {
    if (!open) return;
    setErrors({});
    if (deal) {
      setForm({
        ...Object.fromEntries(Object.entries(deal).map(([k, v]) => [k, v ?? ''])),
        services: deal.services || [],
        amount_editable: !deal.amount_origin || deal.amount_origin === 'manual',
      });
      setLabels({ contact: contactDisplayName(deal.contact), company: deal.company?.name || '' });
      setNameTouched(true);
      return;
    }
    const contact = contacts.find((c) => c.id === defaultContactId) || contacts[0];
    const site = contact?.street || contact?.city ? contact : company;
    setForm({
      contact_id: contact?.id || '', company_id: company?.id || '', owner_id: crm.userId || '', prestation_type: '', services: [],
      source: contact?.source || '', segment: contact?.client_type === 'particulier' ? 'particulier' : contact?.client_type ? 'b2b' : '',
      site_street: site?.street || '', site_number: site?.street_number || '', site_postal_code: site?.postal_code || '', site_city: site?.city || '',
      site_country: site?.country || 'BE', surface_m2: '', roof_support: '', name: '',
    });
    setLabels({ contact: contactDisplayName(contact), company: company?.name || '' });
    setNameTouched(false);
  }, [open, deal, company, contacts, defaultContactId, crm.userId]);

  const update = (patch) => setForm((f) => {
    const next = { ...f, ...patch };
    if (!nameTouched && !('name' in patch)) next.name = suggestDealName({ ...next, prestationLabel: crm.label('prestation', next.prestation_type) || null });
    return next;
  });
  const set = (key) => (value) => {
    if (key === 'name') setNameTouched(true);
    update({ [key]: value });
  };
  const pickContact = (row) => {
    setLabels((l) => ({ ...l, contact: row ? contactDisplayName(row) : '' }));
    if (!row) return update({ contact_id: '' });
    const patch = { contact_id: row.id };
    if (!form.site_street && !form.site_city) {
      Object.assign(patch, { site_street: row.street || '', site_number: row.street_number || '', site_postal_code: row.postal_code || '', site_city: row.city || '', site_country: row.country || 'BE' });
    }
    if (!form.source && row.source) patch.source = row.source;
    return update(patch);
  };
  const pickCompany = (row) => {
    setLabels((l) => ({ ...l, company: row?.name || '' }));
    update({ company_id: row?.id || '' });
  };
  const searchContacts = useCallback((q) => crm.records.listContacts({ q }), [crm.records]);
  const searchCompanies = useCallback((q) => crm.records.listCompanies({ q }), [crm.records]);

  const submit = async () => {
    const payload = edit ? dealEditPatch(form) : dealPayload(form);
    const v = edit ? validateDealEdit(payload) : validateDealCreate(payload);
    setErrors(v);
    if (Object.keys(v).length) return;
    try {
      const saved = edit ? await crm.records.updateDeal(deal.id, payload) : await crm.records.createDeal(payload);
      toast({ title: edit ? 'Transaction mise à jour' : 'Transaction créée', description: saved.name });
      onOpenChange(false);
      if (edit) onSaved?.(saved);
      else onCreated?.(saved);
    } catch (error) {
      toast({ variant: 'destructive', title: 'Enregistrement refusé', description: crmErrorMessage(error) });
    }
  };

  const missing = ['contact_id', 'owner_id', 'prestation_type', 'source', 'segment'].filter((k) => !form[k]);
  const ownerOptions = edit && deal.owner_id && !crm.owners.some((o) => o.value === deal.owner_id)
    ? [...crm.owners, { value: deal.owner_id, label: `${crm.profileName(deal.owner_id) || 'Owner'} (inactif)` }]
    : crm.owners;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
        <DialogHeader><DialogTitle>{edit ? 'Modifier la transaction' : 'Nouvelle transaction'}</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField id="d-contact" label="Contact principal" required error={errors.contact_id}>
            {contacts.length > 0 && !edit ? (
              <ListSelect id="d-contact" value={form.contact_id} options={contacts.map((c) => ({ value: c.id, label: contactDisplayName(c) }))}
                onChange={(id) => pickContact(contacts.find((c) => c.id === id))} />
            ) : (
              <SearchSelect id="d-contact" value={form.contact_id} selectedLabel={labels.contact} search={searchContacts} invalid={!!errors.contact_id}
                labelOf={(c) => `${contactDisplayName(c)}${c.city ? ` · ${c.city}` : ''}`} onChange={pickContact} placeholder="Rechercher un contact" />
            )}
          </FormField>
          <FormField id="d-owner" label="Owner" required error={errors.owner_id}>
            <ListSelect id="d-owner" value={form.owner_id} options={ownerOptions} onChange={set('owner_id')} placeholder="⚠ non choisi — obligatoire" />
          </FormField>
          <FormField id="d-company" label="Entreprise (facultatif)">
            <SearchSelect id="d-company" value={form.company_id} selectedLabel={labels.company} search={searchCompanies}
              labelOf={(c) => `${c.name}${c.city ? ` · ${c.city}` : ''}`} onChange={pickCompany} placeholder="Rechercher une entreprise" />
          </FormField>
          <FormField id="d-prest" label="Type de prestation" required error={errors.prestation_type}>
            <ListSelect id="d-prest" value={form.prestation_type} options={crm.options('prestation')} onChange={set('prestation_type')} />
          </FormField>
          <TextField id="d-street" label="Rue du chantier" required value={form.site_street} onChange={set('site_street')} error={errors.site} />
          <FormField id="d-services" label="Services">
            <ServicesPicker id="d-services" value={form.services || []} options={crm.options('service')} onChange={set('services')} />
          </FormField>
          <div className="grid grid-cols-[5rem_1fr] gap-3">
            <TextField id="d-num" label="N°" value={form.site_number} onChange={set('site_number')} />
            <TextField id="d-cp" label="Code postal" value={form.site_postal_code} onChange={set('site_postal_code')} />
          </div>
          <FormField id="d-source" label="Source" required error={errors.source}>
            <ListSelect id="d-source" value={form.source} options={crm.options('source')} onChange={set('source')} />
          </FormField>
          <div className="grid grid-cols-[1fr_5rem] gap-3">
            <TextField id="d-city" label="Commune" value={form.site_city} onChange={set('site_city')} />
            <TextField id="d-country" label="Pays" maxLength={2} value={form.site_country} onChange={set('site_country')} />
          </div>
          <FormField id="d-segment" label="Segment" required error={errors.segment}>
            <ListSelect id="d-segment" value={form.segment} options={crm.options('segment')} onChange={set('segment')} />
          </FormField>
          <TextField id="d-surface" label="Surface (m²)" inputMode="decimal" value={form.surface_m2} onChange={set('surface_m2')} error={errors.surface_m2} />
          <FormField id="d-roof" label="Support de toiture">
            <Input id="d-roof" list="d-roof-list" value={form.roof_support || ''} onChange={(e) => set('roof_support')(e.target.value)} />
            <datalist id="d-roof-list">{ROOF_SUPPORTS.map((r) => <option key={r} value={r} />)}</datalist>
          </FormField>
          {edit && (
            <>
              <TextField id="d-intervention" type="date" label="Date d’intervention" value={form.intervention_date} onChange={set('intervention_date')} />
              {form.segment === 'b2b' && (
                <TextField id="d-meeting" type="date" label="Réunion du conseil (validité et relances syndic)" value={form.meeting_date} onChange={set('meeting_date')} />
              )}
              <FormField id="d-cadence" label="Cadence de relance">
                <ListSelect id="d-cadence" value={form.cadence} options={CADENCE_OPTIONS} onChange={set('cadence')} noneLabel="Automatique" />
              </FormField>
              <FormField id="d-amount" label="Montant HTVA" error={errors.amount_ht}>
                {form.amount_editable ? (
                  <Input id="d-amount" inputMode="decimal" value={form.amount_ht ?? ''} onChange={(e) => set('amount_ht')(e.target.value)} placeholder="saisi à la main" />
                ) : (
                  <p className="pt-2 text-sm text-muted-foreground">Calculé : {AMOUNT_ORIGIN_LABEL[deal.amount_origin]}</p>
                )}
              </FormField>
            </>
          )}
          <FormField id="d-pipeline" label="Pipeline">
            <p className="pt-2 text-sm">Prospects</p>
          </FormField>
          <TextField id="d-name" className="sm:col-span-2" label="Nom de la transaction (généré, modifiable)" required value={form.name} onChange={set('name')} error={errors.name} />
        </div>
        {missing.length > 0 && (
          <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
            Obligatoires : contact principal, owner, type de prestation, source, segment, adresse ou commune. L’owner est proposé par défaut et ne peut pas être vidé.
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button disabled={missing.length > 0} onClick={submit}>{edit ? 'Enregistrer' : missing.length ? 'Créer (champ manquant)' : 'Créer la transaction'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default DealCreateDialog;
