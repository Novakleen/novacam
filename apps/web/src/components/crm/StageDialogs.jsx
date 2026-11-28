import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useCrm } from '@/components/crm/CrmContext';
import { FormField, ListSelect, TextField } from '@/components/crm/FormBits';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { euro } from '@/lib/crm/format';
import {
  REOPEN_STAGES, allowsReopenDate, crmErrorMessage, isOutOfZone, lossClass, lossPatch, moveIntent, needsExitWarning, reopenPatch, validateLoss,
} from '@/lib/crm/pipeline';
import { acceptPatch, formulaTotals } from '@/lib/crm/quotes';
import { todayIso } from '@/lib/crm/tasks';

const CLASS_HELP = 'KEEP = à relancer · HOLD = à rouvrir plus tard · DQ = écarté (hors KPI si doublon)';
const CHANNELS = [
  { value: 'email', label: 'E-mail' },
  { value: 'phone', label: 'Téléphone' },
  { value: 'on_site', label: 'Sur place' },
];

const DealLine = ({ deal }) => {
  const crm = useCrm();
  return (
    <DialogDescription>
      {deal.name}{deal.amount_ht ? ` · ${euro(deal.amount_ht)} HTVA` : ''} · Owner : {crm.profileName(deal.owner_id) || '—'}
    </DialogDescription>
  );
};

/** Écran 08 – clôture « Perdu » (CA-PER-1..3, 9, 10 ; décisions KOOK). `edit` = modifier le motif d'une perdue. */
export const LossDialog = ({ deal, open, onOpenChange, onDone, edit = false }) => {
  const crm = useCrm();
  const { toast } = useToast();
  const [form, setForm] = useState({});
  const [errors, setErrors] = useState({});
  const [tasks, setTasks] = useState([]);
  const [warned, setWarned] = useState(false);
  const outOfZone = deal ? isOutOfZone(deal, crm.settings.out_of_zone) : false;

  useEffect(() => {
    if (!open || !deal) return;
    setForm(edit
      ? { loss_reason: deal.loss_reason || '', loss_comment: deal.loss_comment || '', reopen_date: deal.reopen_date || '', loss_unconfirmed: !!deal.loss_unconfirmed }
      : { loss_reason: outOfZone ? 'hors_zone' : '', loss_comment: '', reopen_date: '', loss_unconfirmed: false });
    setErrors({});
    setWarned(false);
    crm.records.listTasks({ dealId: deal.id }).then(setTasks).catch(() => setTasks([]));
  }, [open, deal, edit, outOfZone, crm.records]);

  if (!deal) return null;
  const reason = form.loss_reason ? crm.row('loss_reason', form.loss_reason) : null;
  const set = (key) => (value) => {
    setForm((f) => ({ ...f, [key]: value }));
    if (key === 'loss_reason') {
      setWarned(false);
      // Les exigences changent avec le motif : on retire les erreurs liées à l'ancien motif.
      setErrors((e) => ({ ...e, loss_reason: undefined, loss_comment: undefined, reopen_date: undefined }));
    }
  };
  const exitWarning = needsExitWarning(reason, tasks);
  const commentLabel = reason?.meta?.requires === 'competitor' ? 'Qui et pourquoi (obligatoire pour « Concurrent »)'
    : reason?.meta?.requires === 'comment' ? `Commentaire (obligatoire pour « ${reason.label} »)` : 'Commentaire';

  const submit = async () => {
    const v = validateLoss(form, reason);
    setErrors(v);
    if (Object.keys(v).length) return;
    if (exitWarning && !warned) {
      setWarned(true);
      return;
    }
    try {
      await crm.records.updateDeal(deal.id, lossPatch(form, reason));
      toast({ title: edit ? 'Motif de perte mis à jour' : 'Transaction clôturée en perdu' });
      onOpenChange(false);
      onDone?.();
    } catch (error) {
      toast({ variant: 'destructive', title: 'Clôture refusée', description: crmErrorMessage(error) });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{edit ? 'Modifier le motif de perte' : 'Clôturer en « Perdu »'}</DialogTitle>
          <DealLine deal={deal} />
        </DialogHeader>
        {outOfZone && (
          <p className="rounded-md border border-sky-200 bg-sky-50 p-2 text-sm text-sky-900">
            Adresse du chantier hors Belgique ({deal.site_country}) : motif « Hors zone » (DQ) proposé.
          </p>
        )}
        <div className="space-y-3">
          <FormField id="loss-reason" label="Motif de perte" required error={errors.loss_reason}>
            <ListSelect id="loss-reason" value={form.loss_reason} options={crm.options('loss_reason')} onChange={set('loss_reason')} placeholder="Choisir un motif" />
          </FormField>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            Classe automatique : {reason ? <Badge variant={lossClass(reason) === 'DQ' ? 'destructive' : 'secondary'}>{lossClass(reason)}</Badge> : '—'}
            <span className="text-xs text-muted-foreground">({CLASS_HELP})</span>
          </div>
          <FormField id="loss-comment" label={commentLabel} required={['comment', 'competitor'].includes(reason?.meta?.requires)} error={errors.loss_comment}>
            <Textarea id="loss-comment" rows={2} value={form.loss_comment || ''} onChange={(e) => set('loss_comment')(e.target.value)} />
          </FormField>
          {allowsReopenDate(reason) && (
            <TextField id="loss-reopen" type="date" label={reason?.meta?.requires === 'reopen_date' ? 'Date de réouverture (obligatoire)' : 'Date de réouverture (conseillée en HOLD)'}
              required={reason?.meta?.requires === 'reopen_date'} value={form.reopen_date} onChange={set('reopen_date')} error={errors.reopen_date} />
          )}
          {reason && !allowsReopenDate(reason) && <p className="text-xs text-muted-foreground">Motif DQ : pas de date de réouverture.</p>}
          <div className="flex items-center gap-2">
            <Checkbox id="loss-unconfirmed" checked={!!form.loss_unconfirmed} onCheckedChange={(v) => set('loss_unconfirmed')(!!v)} />
            <Label htmlFor="loss-unconfirmed" className="text-sm font-normal">Raison non confirmée par le client</Label>
          </div>
          {exitWarning && (
            <p className="flex gap-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900" role="alert">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              Le message de sortie de la cadence n’est pas marqué fait. « Pas de réponse » ne doit pas servir de fourre-tout.
              {warned ? ' Cliquez à nouveau pour confirmer.' : ''}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button variant="destructive" disabled={!reason} onClick={submit}>
            {edit ? 'Enregistrer' : warned ? 'Confirmer la clôture' : 'Clôturer en perdu'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/** Une date obligatoire avant de changer d'étape (Parqué : réveil ; Planifié : intervention). */
const DateStepDialog = ({ deal, open, onOpenChange, title, label, field, stage, onDone, min }) => {
  const crm = useCrm();
  const { toast } = useToast();
  const [date, setDate] = useState('');
  useEffect(() => {
    if (open) setDate(deal?.[field] || '');
  }, [open, deal, field]);
  if (!deal) return null;
  const submit = async () => {
    try {
      await crm.records.updateDeal(deal.id, { stage, [field]: date });
      toast({ title: `Étape : ${crm.label('stage', stage)}` });
      onOpenChange(false);
      onDone?.();
    } catch (error) {
      toast({ variant: 'destructive', title: 'Changement refusé', description: crmErrorMessage(error) });
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader><DialogTitle>{title}</DialogTitle><DealLine deal={deal} /></DialogHeader>
        <TextField id={`step-${field}`} type="date" label={label} required value={date} min={min} onChange={setDate} />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button disabled={!date} onClick={submit}>Valider</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/** CA-TRA-5 : pas de « Signé » sans devis accepté ; sinon on enregistre l'acceptation puis on déplace. */
export const AcceptDialog = ({ deal, open, onOpenChange, onDone, quoteId = null }) => {
  const crm = useCrm();
  const { toast } = useToast();
  const [quotes, setQuotes] = useState(null);
  const [form, setForm] = useState({});
  const [errors, setErrors] = useState({});
  useEffect(() => {
    if (!open || !deal) return;
    setQuotes(null);
    setErrors({});
    crm.records.dealQuotes(deal.id).then((qs) => {
      const sent = qs.filter((q) => q.status === 'envoye');
      setQuotes(sent);
      const first = sent.find((q) => q.id === quoteId) || sent[0];
      const rec = Math.max(0, (first?.formulas || []).findIndex((f) => f.recommended));
      setForm({ quote_id: first?.id || '', formula: String(rec), date: todayIso(), channel: 'email', proof: '', month: '' });
    }).catch(() => setQuotes([]));
  }, [open, deal, crm.records, quoteId]);
  if (!deal) return null;
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const quote = quotes?.find((q) => q.id === form.quote_id);
  const formulas = Array.isArray(quote?.formulas) && quote.formulas.length ? quote.formulas : [];

  const submit = async () => {
    const { errors: errs, patch } = acceptPatch(quote, form, deal.surface_m2);
    setErrors(errs || {});
    if (errs) return;
    try {
      await crm.records.acceptQuote(quote.id, patch);
      // Le serveur passe la transaction en « Signé » (CA-DEV-11) ; filet si elle est restée ouverte.
      const fresh = await crm.records.getDeal(deal.id);
      if (fresh && crm.stageFamily(fresh.stage) === 'open') await crm.records.updateDeal(deal.id, { stage: 'signe' });
      toast({ title: 'Acceptation enregistrée', description: 'Devis « Accepté », transaction en « Signé – à planifier », cadence arrêtée' });
      onOpenChange(false);
      onDone?.();
    } catch (error) {
      toast({ variant: 'destructive', title: 'Enregistrement refusé', description: crmErrorMessage(error) });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Enregistrer l’acceptation du devis</DialogTitle><DealLine deal={deal} /></DialogHeader>
        {quotes === null && <p className="text-sm text-muted-foreground">Chargement…</p>}
        {quotes?.length === 0 && (
          <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
            « Signé – à planifier » exige un devis accepté, et cette transaction n’a aucun devis envoyé (un devis expiré doit d’abord être prolongé).
          </p>
        )}
        {quotes?.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id="acc-quote" label="Devis" required className="sm:col-span-2">
              <ListSelect id="acc-quote" value={form.quote_id} onChange={set('quote_id')}
                options={quotes.map((q) => ({ value: q.id, label: `${q.number}${q.amount_ht ? ` · ${euro(q.amount_ht)}` : ''}` }))} />
            </FormField>
            <FormField id="acc-formula" label="Formule retenue" required error={errors.formula}>
              <ListSelect id="acc-formula" value={form.formula} onChange={set('formula')}
                options={formulas.map((f, i) => ({ value: String(i), label: `${i + 1} · ${f.name || 'Formule'} · ${euro(formulaTotals(f, quote.vat_rate, deal.surface_m2).ht)} HTVA` }))} />
            </FormField>
            <TextField id="acc-date" type="date" label="Date d’acceptation" required value={form.date} onChange={set('date')} error={errors.date} />
            <FormField id="acc-channel" label="Canal" required error={errors.channel}>
              <ListSelect id="acc-channel" value={form.channel} options={CHANNELS} onChange={set('channel')} />
            </FormField>
            <TextField id="acc-month" label="Mois souhaité" placeholder="ex. mars 2027" value={form.month} onChange={set('month')} />
            <TextField id="acc-proof" label="Preuve (e-mail, note, pièce…)" required className="sm:col-span-2" value={form.proof} onChange={set('proof')} error={errors.proof} />
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button disabled={!quote || !form.date} onClick={submit}>Enregistrer et passer en « Signé »</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/** CA-PER-8 : rouvrir une perdue (commentaire obligatoire, ancien motif gardé dans l'historique). */
const ReopenDialog = ({ deal, open, onOpenChange, onDone, initialStage }) => {
  const crm = useCrm();
  const { toast } = useToast();
  const [stage, setStage] = useState('devis_envoye');
  const [comment, setComment] = useState('');
  useEffect(() => {
    if (open) {
      setStage(REOPEN_STAGES.includes(initialStage) ? initialStage : 'devis_envoye');
      setComment('');
    }
  }, [open, initialStage]);
  if (!deal) return null;
  const submit = async () => {
    try {
      await crm.records.updateDeal(deal.id, reopenPatch(stage));
      await crm.records.addActivity({ kind: 'note_internal', body: `Réouverture : ${comment.trim()}`, meta: {}, deal_id: deal.id, contact_id: deal.contact_id, origin: 'manual' });
      toast({ title: 'Transaction rouverte' });
      onOpenChange(false);
      onDone?.();
    } catch (error) {
      toast({ variant: 'destructive', title: 'Réouverture refusée', description: crmErrorMessage(error) });
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Rouvrir la transaction</DialogTitle><DealLine deal={deal} /></DialogHeader>
        <p className="text-sm">Motif actuel : <strong>{crm.label('loss_reason', deal.loss_reason)}</strong> (conservé dans l’historique)</p>
        <FormField id="reopen-stage" label="Nouvelle étape" required>
          <ListSelect id="reopen-stage" value={stage} onChange={setStage} options={REOPEN_STAGES.map((s) => ({ value: s, label: crm.label('stage', s) }))} />
        </FormField>
        <FormField id="reopen-comment" label="Commentaire (obligatoire)" required>
          <Textarea id="reopen-comment" rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
        </FormField>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button disabled={!comment.trim()} onClick={submit}>Rouvrir</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/**
 * Changement d'étape avec les contrôles bloquants (CA-TRA-4/5/6, CA-PER-8).
 * Renvoie `requestMove(deal, stage)` et les dialogues à rendre.
 */
export function useStageMover(onMoved) {
  const crm = useCrm();
  const { toast } = useToast();
  const [pending, setPending] = useState(null);

  const requestMove = useCallback(async (deal, stage) => {
    const intent = moveIntent(deal.stage, stage);
    if (intent === 'none') return;
    let direct = intent === 'direct';
    if (intent === 'accept') {
      const quotes = await crm.records.dealQuotes(deal.id).catch(() => []);
      direct = quotes.some((q) => q.status === 'accepte');
    }
    if (!direct) {
      setPending({ deal, stage, intent });
      return;
    }
    try {
      await crm.records.updateDeal(deal.id, { stage });
      toast({ title: `Étape : ${crm.label('stage', stage)}` });
      onMoved?.();
    } catch (error) {
      toast({ variant: 'destructive', title: 'Déplacement refusé', description: crmErrorMessage(error) });
    }
  }, [crm, toast, onMoved]);

  const close = (open) => !open && setPending(null);
  const deal = pending?.deal || null;
  const dialogs = (
    <>
      <LossDialog deal={deal} open={pending?.intent === 'lost'} onOpenChange={close} onDone={onMoved} />
      <DateStepDialog deal={deal} open={pending?.intent === 'park'} onOpenChange={close} onDone={onMoved} stage="parque" field="wake_date"
        title="Parquer pour plus tard" label="Date de réveil" min={todayIso()} />
      <DateStepDialog deal={deal} open={pending?.intent === 'plan'} onOpenChange={close} onDone={onMoved} stage="planifie" field="intervention_date"
        title="Planifier l’intervention" label="Date d’intervention" />
      <AcceptDialog deal={deal} open={pending?.intent === 'accept'} onOpenChange={close} onDone={onMoved} />
      <ReopenDialog deal={deal} open={pending?.intent === 'reopen'} onOpenChange={close} onDone={onMoved} initialStage={pending?.stage} />
    </>
  );
  return { requestMove, dialogs };
}
