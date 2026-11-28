import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { closedLists, useCrm } from '@/components/crm/CrmContext';
import { FormField, ListSelect, TextField } from '@/components/crm/FormBits';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { COMPANY_DUPLICATE_LABEL, companyPayload, formatVat, validateCompany } from '@/lib/crm/companies';
import { normalizePhone } from '@/lib/crm/contacts';

const EMPTY = { name: '', vat_number: '', domain: '', street: '', street_number: '', postal_code: '', city: '', country: 'BE', phone: '', type: '', status: '', owner_id: '' };

/** Création / modification d'une entreprise (CA-ENT-1/2). */
const CompanyFormDialog = ({ open, onOpenChange, company = null, onSaved }) => {
  const crm = useCrm();
  const { toast } = useToast();
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [dupes, setDupes] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(company
      ? { ...EMPTY, ...Object.fromEntries(Object.entries(company).map(([k, v]) => [k, v ?? ''])), vat_number: formatVat(company.vat_number) }
      : { ...EMPTY, owner_id: crm.userId || '' });
    setErrors({});
    setDupes(null);
  }, [open, company, crm.userId]);

  const set = (key) => (value) => {
    setForm((f) => ({ ...f, [key]: value }));
    setDupes(null);
  };

  const submit = async (force = false) => {
    const { payload, vatError } = companyPayload({ ...form, phone: normalizePhone(form.phone) });
    const v = validateCompany(payload, vatError, closedLists(crm));
    setErrors(v);
    if (Object.keys(v).length) return;
    setSaving(true);
    try {
      const found = await crm.records.companyDuplicates(payload, company?.id);
      if (found.matches.length && (!force || found.blocking)) {
        setDupes(found);
        return;
      }
      const saved = company ? await crm.records.updateCompany(company.id, payload) : await crm.records.createCompany(payload);
      toast({ title: company ? 'Entreprise mise à jour' : 'Entreprise créée' });
      onOpenChange(false);
      onSaved?.(saved);
    } catch (error) {
      toast({ variant: 'destructive', title: 'Enregistrement refusé', description: error.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader><DialogTitle>{company ? 'Modifier l’entreprise' : 'Nouvelle entreprise'}</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField id="e-name" label="Nom" required value={form.name} onChange={set('name')} error={errors.name} />
          <TextField id="e-vat" label="N° de TVA / BCE" value={form.vat_number} onChange={set('vat_number')} error={errors.vat_number} placeholder="BE0123.456.749" />
          <TextField id="e-domain" label="Domaine" value={form.domain} onChange={set('domain')} placeholder="exemple.be" />
          <TextField id="e-phone" label="Téléphone" value={form.phone} onChange={set('phone')} />
          <TextField id="e-street" label="Rue" value={form.street} onChange={set('street')} />
          <div className="grid grid-cols-[6rem_1fr] gap-3">
            <TextField id="e-num" label="N°" value={form.street_number} onChange={set('street_number')} />
            <TextField id="e-cp" label="Code postal" value={form.postal_code} onChange={set('postal_code')} />
          </div>
          <TextField id="e-city" label="Commune" value={form.city} onChange={set('city')} />
          <TextField id="e-country" label="Pays" value={form.country} onChange={set('country')} maxLength={2} />
          <FormField id="e-type" label="Type" error={errors.type}>
            <ListSelect id="e-type" value={form.type} options={crm.options('company_type')} onChange={set('type')} noneLabel="Non précisé" />
          </FormField>
          <FormField id="e-owner" label="Owner">
            <ListSelect id="e-owner" value={form.owner_id} options={crm.owners} onChange={set('owner_id')} noneLabel="Aucun" />
          </FormField>
        </div>
        {dupes && (
          <div className="space-y-1 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="alert">
            <p className="flex items-center gap-2 font-medium">
              <AlertTriangle className="h-4 w-4" /> {dupes.blocking ? 'Ce n° de TVA existe déjà' : 'Entreprise peut-être déjà présente'}
            </p>
            {dupes.matches.map(({ company: c, reasons }) => (
              <p key={c.id}>
                <Link className="underline" to={crm.path(`/entreprises/${c.id}`)} onClick={() => onOpenChange(false)}>{c.name}</Link>
                {' '}({reasons.map((r) => COMPANY_DUPLICATE_LABEL[r]).join(', ')})
              </p>
            ))}
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          {dupes && !dupes.blocking ? (
            <Button type="button" disabled={saving} onClick={() => submit(true)}>Enregistrer quand même</Button>
          ) : (
            <Button type="button" disabled={saving || dupes?.blocking} onClick={() => submit(false)}>{company ? 'Enregistrer' : 'Créer l’entreprise'}</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default CompanyFormDialog;
