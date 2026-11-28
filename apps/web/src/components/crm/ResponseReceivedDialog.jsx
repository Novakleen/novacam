import React, { useEffect, useState } from 'react';
import { useCrm } from '@/components/crm/CrmContext';
import { FormField, ListSelect } from '@/components/crm/FormBits';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { ACTIVITY_KINDS } from '@/lib/crm/activities';

const CHANNELS = ACTIVITY_KINDS.filter((k) => ['call', 'email', 'sms', 'whatsapp', 'note_contact'].includes(k.value));

/** CA-TAC-4 « Réponse reçue » : journalise l'échange et arrête la cadence (tâches à faire annulées). */
const ResponseReceivedDialog = ({ deal, open, onOpenChange, onDone }) => {
  const crm = useCrm();
  const { toast } = useToast();
  const [channel, setChannel] = useState('call');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (open) {
      setChannel('call');
      setNote('');
      setError('');
    }
  }, [open]);
  const submit = async () => {
    if (!note.trim()) {
      setError('Résumé obligatoire');
      return;
    }
    try {
      const n = await crm.records.responseReceived({ deal, channel, note });
      toast({ title: 'Réponse enregistrée', description: n ? `Cadence arrêtée : ${n} tâche${n > 1 ? 's' : ''} annulée${n > 1 ? 's' : ''}.` : 'Aucune relance en cours.' });
      onOpenChange(false);
      onDone?.();
    } catch (e) {
      toast({ variant: 'destructive', title: 'Enregistrement refusé', description: e.message });
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Réponse reçue</DialogTitle>
          <DialogDescription>Le client a répondu : l’échange est ajouté au fil et les relances de cadence encore à faire sont annulées.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <FormField id="resp-channel" label="Canal" required>
            <ListSelect id="resp-channel" value={channel} options={CHANNELS} onChange={setChannel} />
          </FormField>
          <FormField id="resp-note" label="Résumé de la réponse" required error={error}>
            <Textarea id="resp-note" rows={3} value={note} onChange={(e) => {
              setNote(e.target.value);
              if (error && e.target.value.trim()) setError('');
            }} placeholder="Ex. : veut en parler au conseil, rappeler après la réunion" />
          </FormField>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button onClick={submit}>Enregistrer et arrêter la cadence</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ResponseReceivedDialog;
