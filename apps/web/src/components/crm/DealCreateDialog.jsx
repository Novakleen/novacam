import React, { useEffect, useState } from 'react';
import { useCrm } from '@/components/crm/CrmContext';
import { FormField, ListSelect, TextField } from '@/components/crm/FormBits';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { contactDisplayName } from '@/lib/crm/contacts';
import { dealPayload, suggestDealName, validateDealCreate } from '@/lib/crm/deals';

/**
 * Nouvelle transaction depuis une fiche (CA-ENT-5) : entreprise pré-remplie,
 * contacts de l'entreprise proposés, adresse du contact reprise par défaut.
 */
const DealCreateDialog = ({ open, onOpenChange, company = null, contacts = [], defaultContactId = '', onCreated }) => {
  const crm = useCrm();
  const { toast } = useToast();
  const [form, setForm] = useState({});
  const [nameTouched, setNameTouched] = useState(false);
  const [errors, setErrors] = useState({});

  useEffect(() => {
    if (!open) return;
    const contact = contacts.find((c) => c.id === defaultContactId) || contacts[0];
    const site = contact?.street || contact?.city ? contact : company;
    setForm({
      contact_id: contact?.id || '', company_id: company?.id || '', owner_id: crm.userId || '', prestation_type: '', source: contact?.source || '',
      site_street: site?.street || '', site_number: site?.street_number || '', site_postal_code: site?.postal_code || '', site_city: site?.city || '',
      surface_m2: '', name: '',
    });
    setNameTouched(false);
    setErrors({});
  }, [open, company, contacts, defaultContactId, crm.userId]);

  const set = (key) => (value) => setForm((f) => {
    const next = { ...f, [key]: value };
    if (key === 'name') setNameTouched(true);
    else if (!nameTouched) next.name = suggestDealName({ ...next, prestationLabel: crm.label('prestation', next.prestation_type) || null });
    return next;
  });

  const submit = async () => {
    const payload = dealPayload(form);
    const v = validateDealCreate(payload);
    setErrors(v);
    if (Object.keys(v).length) return;
    try {
      const deal = await crm.records.createDeal(payload);
      toast({ title: 'Transaction créée', description: deal.name });
      onOpenChange(false);
      onCreated?.(deal);
    } catch (error) {
      toast({ variant: 'destructive', title: 'Création refusée', description: error.message });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader><DialogTitle>Nouvelle transaction{company ? ` – ${company.name}` : ''}</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField id="d-contact" label="Contact principal" required error={errors.contact_id}>
            <ListSelect id="d-contact" value={form.contact_id} options={contacts.map((c) => ({ value: c.id, label: contactDisplayName(c) }))} onChange={set('contact_id')} />
          </FormField>
          <FormField id="d-owner" label="Owner" required error={errors.owner_id}>
            <ListSelect id="d-owner" value={form.owner_id} options={crm.owners} onChange={set('owner_id')} />
          </FormField>
          <FormField id="d-prest" label="Type de prestation" required error={errors.prestation_type}>
            <ListSelect id="d-prest" value={form.prestation_type} options={crm.options('prestation')} onChange={set('prestation_type')} />
          </FormField>
          <FormField id="d-source" label="Source" required error={errors.source}>
            <ListSelect id="d-source" value={form.source} options={crm.options('source')} onChange={set('source')} />
          </FormField>
          <TextField id="d-street" label="Rue du chantier" value={form.site_street} onChange={set('site_street')} error={errors.site} />
          <div className="grid grid-cols-[6rem_1fr] gap-3">
            <TextField id="d-num" label="N°" value={form.site_number} onChange={set('site_number')} />
            <TextField id="d-cp" label="Code postal" value={form.site_postal_code} onChange={set('site_postal_code')} />
          </div>
          <TextField id="d-city" label="Commune" value={form.site_city} onChange={set('site_city')} />
          <TextField id="d-surface" label="Surface (m²)" inputMode="decimal" value={form.surface_m2} onChange={set('surface_m2')} error={errors.surface_m2} />
          <TextField id="d-name" className="sm:col-span-2" label="Nom de la transaction" required value={form.name} onChange={set('name')} error={errors.name} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button onClick={submit}>Créer la transaction</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default DealCreateDialog;
