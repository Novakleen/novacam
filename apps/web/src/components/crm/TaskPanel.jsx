import React, { useCallback, useEffect, useState } from 'react';
import { CalendarClock, Copy, MessageSquareText, Pencil, Plus, RotateCcw, X } from 'lucide-react';
import { useCrm } from '@/components/crm/CrmContext';
import { LinkedSearch } from '@/components/crm/RecordParts';
import { FormField, ListSelect, TextField } from '@/components/crm/FormBits';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useToast } from '@/components/ui/use-toast';
import { shortDate } from '@/lib/crm/format';
import { matchesText } from '@/lib/crm/views';
import {
  TASK_ORIGIN_LABEL, TASK_PRIORITIES, TASK_STATUS_LABEL, TASK_TYPE_OPTIONS, addDays, isOverdue, sortTasks, taskPayload, taskStatusPatch, todayIso,
} from '@/lib/crm/tasks';

const typeLabel = (v) => TASK_TYPE_OPTIONS.find((t) => t.value === v)?.label ?? v;

/** Création / modification d'une tâche (CA-TAC-1). */
export const TaskDialog = ({ open, onOpenChange, task = null, links, dealOptions = [], onSaved }) => {
  const crm = useCrm();
  const { toast } = useToast();
  const [form, setForm] = useState({});
  const [errors, setErrors] = useState({});
  useEffect(() => {
    if (!open) return;
    setForm(task
      ? { ...task }
      : { title: '', type: 'call', due_date: addDays(todayIso(), 1), owner_id: crm.userId || '', priority: 'normal', deal_id: links.deal_id || '' });
    setErrors({});
  }, [open, task, links.deal_id, crm.userId]);
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));

  const submit = async () => {
    const chosenDeal = form.deal_id || null;
    const { errors: v, payload } = taskPayload(form, { ...links, deal_id: links.deal_id ?? chosenDeal });
    setErrors(v);
    if (Object.keys(v).length) return;
    try {
      if (task) await crm.records.updateTask(task.id, payload);
      else await crm.records.createTask({ ...payload, origin: 'manual' });
      toast({ title: task ? 'Tâche modifiée' : 'Tâche créée' });
      onOpenChange(false);
      onSaved?.();
    } catch (error) {
      toast({ variant: 'destructive', title: 'Enregistrement refusé', description: error.message });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>{task ? 'Modifier la tâche' : 'Nouvelle tâche'}</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField id="t-title" className="sm:col-span-2" label="Titre" required value={form.title} onChange={set('title')} error={errors.title} />
          <FormField id="t-type" label="Type" required error={errors.type}>
            <ListSelect id="t-type" value={form.type} options={TASK_TYPE_OPTIONS} onChange={set('type')} />
          </FormField>
          <TextField id="t-due" type="date" label="Échéance" required value={form.due_date} onChange={set('due_date')} error={errors.due_date} />
          <FormField id="t-owner" label="Owner" required error={errors.owner_id}>
            <ListSelect id="t-owner" value={form.owner_id} options={crm.owners} onChange={set('owner_id')} />
          </FormField>
          <FormField id="t-priority" label="Priorité">
            <ListSelect id="t-priority" value={form.priority} options={TASK_PRIORITIES} onChange={set('priority')} />
          </FormField>
          {!links.deal_id && dealOptions.length > 0 && (
            <FormField id="t-deal" label="Transaction (facultatif)" className="sm:col-span-2">
              <ListSelect id="t-deal" value={form.deal_id} options={dealOptions} onChange={set('deal_id')} noneLabel="Aucune" />
            </FormField>
          )}
        </div>
        {errors.links && <p className="text-xs text-destructive">{errors.links}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button onClick={submit}>{task ? 'Enregistrer' : 'Créer la tâche'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/** Message préparé d'une tâche de cadence (CA-TAC-11) : texte figé, à copier. Aucun envoi. */
export const TaskMessageDialog = ({ task, onOpenChange }) => {
  const { toast } = useToast();
  const text = task ? [task.message_subject && `Objet : ${task.message_subject}`, task.message_body].filter(Boolean).join('\n\n') : '';
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: 'Message copié' });
    } catch {
      toast({ variant: 'destructive', title: 'Copie impossible', description: 'Sélectionnez le texte et copiez-le.' });
    }
  };
  return (
    <Dialog open={!!task} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader><DialogTitle>{task?.title}</DialogTitle></DialogHeader>
        {task?.message_subject && <p className="text-sm"><span className="text-muted-foreground">Objet : </span>{task.message_subject}</p>}
        <pre className="max-h-[50vh] overflow-auto whitespace-pre-wrap rounded-md border bg-muted/40 p-3 font-sans text-sm">{task?.message_body}</pre>
        <p className="text-xs text-muted-foreground">Texte préparé à la création de la tâche ; il ne change pas si le modèle est modifié ou supprimé. Rien n’est envoyé automatiquement.</p>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Fermer</Button>
          <Button onClick={copy}><Copy className="mr-1 h-4 w-4" />Copier</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/**
 * Tâches et relances d'une fiche : créer, modifier, reporter, terminer, annuler (CA-TAC-1).
 * `query` = { dealId } ou { contactId, dealIds } ; `links` = rattachement des nouvelles tâches.
 */
const TaskPanel = ({ query, links, dealOptions = [], title = 'Tâches et relances', onChanged, refreshKey }) => {
  const crm = useCrm();
  const { toast } = useToast();
  const [tasks, setTasks] = useState([]);
  const [showClosed, setShowClosed] = useState(false);
  const [q, setQ] = useState('');
  const [dialog, setDialog] = useState(null);
  const [message, setMessage] = useState(null);
  const queryKey = JSON.stringify(query);

  const load = useCallback(() => {
    crm.records.listTasks(JSON.parse(queryKey)).then((r) => setTasks(sortTasks(r))).catch(() => setTasks([]));
  }, [crm.records, queryKey]);
  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const run = async (id, patch, okTitle) => {
    try {
      await crm.records.updateTask(id, patch);
      if (okTitle) toast({ title: okTitle });
      load();
      onChanged?.();
    } catch (error) {
      toast({ variant: 'destructive', title: 'Action refusée', description: error.message });
    }
  };

  const today = todayIso();
  const shown = (showClosed ? tasks : tasks.filter((t) => t.status === 'todo'))
    .filter((t) => matchesText(q, [t.title, typeLabel(t.type), crm.profileName(t.owner_id), TASK_ORIGIN_LABEL[t.origin]]));
  const closedCount = tasks.length - tasks.filter((t) => t.status === 'todo').length;

  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-semibold">{title}</h2>
        {closedCount > 0 && (
          <button type="button" className="text-xs text-muted-foreground underline" onClick={() => setShowClosed((v) => !v)}>
            {showClosed ? 'Masquer les terminées' : `Afficher les terminées (${closedCount})`}
          </button>
        )}
        <div className="ml-auto flex gap-2">
          {tasks.length > 0 && <LinkedSearch label="Rechercher une tâche liée" value={q} onChange={setQ} />}
          <Button size="sm" variant="outline" onClick={() => setDialog({ task: null })}><Plus className="mr-1 h-4 w-4" />Tâche</Button>
        </div>
      </div>
      {shown.length === 0 ? <p className="text-sm text-muted-foreground">{q ? 'Aucun résultat.' : 'Aucune tâche ouverte.'}</p> : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-8" />
                <TableHead>Tâche</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Échéance</TableHead>
                <TableHead>Origine</TableHead>
                <TableHead>Owner</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((t) => (
                <TableRow key={t.id} className={t.status !== 'todo' ? 'text-muted-foreground' : ''}>
                  <TableCell>
                    <Checkbox aria-label={`Terminer ${t.title}`} checked={t.status === 'done'} disabled={t.status === 'cancelled'}
                      onCheckedChange={(v) => run(t.id, taskStatusPatch(v ? 'done' : 'todo'), v ? 'Tâche terminée' : 'Tâche rouverte')} />
                  </TableCell>
                  <TableCell className={t.status === 'todo' ? 'font-medium' : 'line-through'}>
                    {t.title}
                    {t.status === 'cancelled' && <Badge variant="outline" className="ml-2">{TASK_STATUS_LABEL.cancelled}</Badge>}
                    {t.message_body && (
                      <button type="button" className="mt-0.5 flex items-center gap-1 text-left text-xs font-normal text-primary underline-offset-2 hover:underline" onClick={() => setMessage(t)}>
                        <MessageSquareText className="h-3 w-3 shrink-0" />{t.message_subject || 'Voir le message préparé'}
                      </button>
                    )}
                  </TableCell>
                  <TableCell>{typeLabel(t.type)}</TableCell>
                  <TableCell className={isOverdue(t, today) ? 'font-semibold text-destructive' : ''}>{shortDate(t.due_date)}</TableCell>
                  <TableCell>
                    <Badge variant="secondary">{t.origin === 'cadence' && t.cadence ? `cadence ${t.cadence === 'syndic' ? 'Syndic' : 'Standard'}` : TASK_ORIGIN_LABEL[t.origin] || t.origin}</Badge>
                    {t.is_exit && <Badge variant="outline" className="ml-1">sortie</Badge>}
                  </TableCell>
                  <TableCell>{crm.profileName(t.owner_id)}</TableCell>
                  <TableCell className="text-right">
                    {t.status === 'todo' ? (
                      <div className="flex justify-end gap-1">
                        <Button size="icon" variant="ghost" className="h-7 w-7" title="Reporter d’un jour"
                          onClick={() => run(t.id, { due_date: addDays(t.due_date < today ? today : t.due_date, 1) }, 'Tâche reportée')}>
                          <CalendarClock className="h-3.5 w-3.5" />
                        </Button>
                        <Button size="icon" variant="ghost" className="h-7 w-7" title="Modifier" onClick={() => setDialog({ task: t })}>
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button size="icon" variant="ghost" className="h-7 w-7" title="Annuler la tâche"
                          onClick={() => run(t.id, taskStatusPatch('cancelled'), 'Tâche annulée')}>
                          <X className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    ) : (
                      <Button size="icon" variant="ghost" className="h-7 w-7" title="Rouvrir" onClick={() => run(t.id, taskStatusPatch('todo'), 'Tâche rouverte')}>
                        <RotateCcw className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <TaskMessageDialog task={message} onOpenChange={(o) => !o && setMessage(null)} />
      <TaskDialog open={!!dialog} onOpenChange={(o) => !o && setDialog(null)} task={dialog?.task || null} links={links} dealOptions={dealOptions}
        onSaved={() => {
          load();
          onChanged?.();
        }} />
    </section>
  );
};

export default TaskPanel;
