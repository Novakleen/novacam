import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { closedLists, useCrm } from '@/components/crm/CrmContext';
import { FormField, ListSelect, TextField } from '@/components/crm/FormBits';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/use-toast';
import { DUPLICATE_REASON_LABEL, contactDisplayName, contactPayload, validateContact } from '@/lib/crm/contacts';

const EMPTY = {
  first_name: '', last_name: '', email: '', phone: '', street: '', street_number: '', postal_code: '', city: '',
  country: 'BE', language: 'fr', client_type: '', status: 'prospect', source: '', owner_id: '', do_not_contact: false,
};

/** Création / modification d'un contact avec alerte de doublon (CA-CON-1..4). */
const ContactFormDialog = ({ open, onOpenChange, contact = null, onSaved }) => {
  const crm = useCrm();
  const { toast } = useToast();
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [dupes, setDupes] = useState(null);
  const [confirmEmail, setConfirmEmail] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(contact ? { ...EMPTY, ...Object.fromEntries(Object.entries(contact).map(([k, v]) => [k, v ?? ''])) } : { ...EMPTY, owner_id: crm.userId || '' });
    setErrors({});
    setDupes(null);
    setConfirmEmail(false);
  }, [open, contact, crm.userId]);

  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));

  const checkDuplicates = async (payload) => {
    if (!payload.email && !payload.phone && !payload.postal_code) return { matches: [], blocking: false };
    const found = await crm.records.contactDuplicates(payload, contact?.id);
    setDupes(found.matches.length ? found : null);
    return found;
  };

  const submit = async (force = false) => {
    const payload = contactPayload(form);
    const v = validateContact(payload, closedLists(crm));
    setErrors(v);
    if (Object.keys(v).length) return;
    setSaving(true);
    try {
      const found = await checkDuplicates(payload);
      if (found.matches.length && !force) return;
      if (found.blocking && !confirmEmail) return;
      const saved = contact ? await crm.records.updateContact(contact.id, payload) : await crm.records.createContact(payload);
      toast({ title: contact ? 'Contact mis à jour' : 'Contact créé' });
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
        <DialogHeader><DialogTitle>{contact ? 'Modifier le contact' : 'Nouveau contact'}</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField id="c-first" label="Prénom" value={form.first_name} onChange={set('first_name')} error={errors.name} />
          <TextField id="c-last" label="Nom" value={form.last_name} onChange={set('last_name')} />
          <TextField id="c-email" label="E-mail" type="email" value={form.email} onChange={set('email')} error={errors.email || errors.contact}
            onBlur={() => checkDuplicates(contactPayload(form)).catch(() => {})} />
          <TextField id="c-phone" label="Téléphone" value={form.phone} onChange={set('phone')} error={errors.phone} placeholder="0471 23 45 67"
            onBlur={() => checkDuplicates(contactPayload(form)).catch(() => {})} />
          <TextField id="c-street" label="Rue" value={form.street} onChange={set('street')} />
          <div className="grid grid-cols-[6rem_1fr] gap-3">
            <TextField id="c-num" label="N°" value={form.street_number} onChange={set('street_number')} />
            <TextField id="c-cp" label="Code postal" value={form.postal_code} onChange={set('postal_code')} />
          </div>
          <TextField id="c-city" label="Commune" value={form.city} onChange={set('city')} />
          <TextField id="c-country" label="Pays" value={form.country} onChange={set('country')} maxLength={2} />
          <FormField id="c-lang" label="Langue" required error={errors.language}>
            <ListSelect id="c-lang" value={form.language} options={crm.options('language')} onChange={set('language')} />
          </FormField>
          <FormField id="c-type" label="Type de client" error={errors.client_type}>
            <ListSelect id="c-type" value={form.client_type} options={crm.options('client_type')} onChange={set('client_type')} noneLabel="Non précisé" />
          </FormField>
          <FormField id="c-status" label="Statut" required error={errors.status}>
            <ListSelect id="c-status" value={form.status} options={crm.options('contact_status')} onChange={set('status')} />
          </FormField>
          <FormField id="c-source" label="Source" error={errors.source}>
            <ListSelect id="c-source" value={form.source} options={crm.options('source')} onChange={set('source')} noneLabel="Non précisée" />
          </FormField>
          <FormField id="c-owner" label="Owner">
            <ListSelect id="c-owner" value={form.owner_id} options={crm.owners} onChange={set('owner_id')} noneLabel="Aucun" />
          </FormField>
          <div className="flex items-center gap-2 self-end pb-2">
            <Checkbox id="c-dnc" checked={!!form.do_not_contact} onCheckedChange={(v) => set('do_not_contact')(!!v)} />
            <Label htmlFor="c-dnc" className="text-sm font-normal">Ne pas contacter</Label>
          </div>
        </div>

        {dupes && (
          <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="alert">
            <p className="flex items-center gap-2 font-medium"><AlertTriangle className="h-4 w-4" /> Doublon possible</p>
            <ul className="space-y-1">
              {dupes.matches.map(({ contact: c, reasons }) => (
                <li key={c.id}>
                  <Link className="underline" to={crm.path(`/contacts/${c.id}`)} onClick={() => onOpenChange(false)}>{contactDisplayName(c)}</Link>
                  {' '}({reasons.map((r) => DUPLICATE_REASON_LABEL[r]).join(', ')})
                </li>
              ))}
            </ul>
            {dupes.blocking && (
              <div className="flex items-center gap-2">
                <Checkbox id="c-confirm" checked={confirmEmail} onCheckedChange={(v) => setConfirmEmail(!!v)} />
                <Label htmlFor="c-confirm" className="text-sm font-normal">Je confirme : enregistrer un second contact avec le même e-mail</Label>
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          {dupes ? (
            <Button type="button" disabled={saving || (dupes.blocking && !confirmEmail)} onClick={() => submit(true)}>
              {contact ? 'Enregistrer quand même' : 'Créer quand même'}
            </Button>
          ) : (
            <Button type="button" disabled={saving} onClick={() => submit(false)}>{contact ? 'Enregistrer' : 'Créer le contact'}</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ContactFormDialog;
