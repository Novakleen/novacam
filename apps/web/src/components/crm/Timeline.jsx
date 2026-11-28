import React, { useState } from 'react';
import { Pencil, Pin, PinOff, Trash2 } from 'lucide-react';
import { useCrm } from '@/components/crm/CrmContext';
import { ListSelect } from '@/components/crm/FormBits';
import { dateTime } from '@/lib/crm/format';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import {
  ACTIVITY_KINDS, CALL_DIRECTIONS, CALL_RESULTS, MANUAL_KINDS, PERIODS,
  activityPayload, canDeleteActivity, canEditActivity, filterTimeline, kindLabel, systemEventText,
} from '@/lib/crm/activities';

const EMPTY = { kind: 'note_contact', body: '', direction: 'out', result: 'answered', duration_min: '', subject: '' };

const Composer = ({ links, onAdded }) => {
  const { records } = useCrm();
  const { toast } = useToast();
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));

  const submit = async () => {
    const { errors: v, payload } = activityPayload(form, links);
    setErrors(v);
    if (Object.keys(v).length) return;
    try {
      await records.addActivity(payload);
      setForm({ ...EMPTY, kind: form.kind });
      onAdded();
    } catch (error) {
      toast({ variant: 'destructive', title: 'Activité non enregistrée', description: error.message });
    }
  };

  return (
    <div className="space-y-2 rounded-md border p-3">
      <div className="flex flex-wrap gap-2">
        <ListSelect ariaLabel="Type d'activité" className="w-44" value={form.kind} options={MANUAL_KINDS} onChange={set('kind')} />
        {form.kind === 'call' && (
          <>
            <ListSelect ariaLabel="Sens" className="w-32" value={form.direction} options={CALL_DIRECTIONS} onChange={set('direction')} />
            <ListSelect ariaLabel="Résultat" className="w-40" value={form.result} options={CALL_RESULTS} onChange={set('result')} />
            <Input aria-label="Durée (min)" className="w-28" placeholder="Durée min" value={form.duration_min} onChange={(e) => set('duration_min')(e.target.value)} />
          </>
        )}
        {form.kind === 'email' && (
          <Input aria-label="Objet" className="w-64" placeholder="Objet" value={form.subject} onChange={(e) => set('subject')(e.target.value)} />
        )}
      </div>
      <Textarea aria-label="Texte de l'activité" rows={2} placeholder={form.kind === 'note_internal' ? 'Note interne (non visible du client)' : 'Résumé de l’échange'}
        value={form.body} onChange={(e) => set('body')(e.target.value)} />
      {Object.values(errors)[0] && <p className="text-xs text-destructive">{Object.values(errors)[0]}</p>}
      <div className="flex justify-end"><Button size="sm" type="button" onClick={submit}>Ajouter</Button></div>
    </div>
  );
};

const ActivityItem = ({ activity, onChanged }) => {
  const crm = useCrm();
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(activity.body || '');
  const system = activity.kind === 'system';

  const run = async (fn, okTitle) => {
    try {
      await fn();
      if (okTitle) toast({ title: okTitle });
      onChanged();
    } catch (error) {
      toast({ variant: 'destructive', title: 'Action refusée', description: error.message });
    }
  };

  const meta = activity.meta || {};
  const callInfo = activity.kind === 'call'
    ? [CALL_DIRECTIONS.find((d) => d.value === meta.direction)?.label, CALL_RESULTS.find((r) => r.value === meta.result)?.label,
      meta.duration_min !== undefined ? `${meta.duration_min} min` : null].filter(Boolean).join(' · ')
    : null;

  return (
    <li className={`rounded-md border p-3 text-sm ${activity.pinned ? 'border-primary/50 bg-primary/5' : ''} ${system ? 'bg-muted/40' : ''}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={system ? 'outline' : activity.kind === 'note_internal' ? 'secondary' : 'default'}>{kindLabel(activity.kind)}</Badge>
        {activity.pinned && <Pin className="h-3.5 w-3.5 text-primary" aria-label="Épinglée" />}
        <span className="text-xs text-muted-foreground">
          {dateTime(activity.occurred_at)}{activity.author_id ? ` · ${crm.profileName(activity.author_id)}` : ''}
          {activity.edited_at && ' · modifié'}
        </span>
        {!system && (
          <div className="ml-auto flex gap-1">
            <Button size="icon" variant="ghost" className="h-7 w-7" title={activity.pinned ? 'Désépingler' : 'Épingler'}
              onClick={() => run(() => crm.records.updateActivity(activity.id, { pinned: !activity.pinned }))}>
              {activity.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
            </Button>
            {canEditActivity(activity) && (
              <Button size="icon" variant="ghost" className="h-7 w-7" title="Modifier" onClick={() => setEditing((v) => !v)}>
                <Pencil className="h-3.5 w-3.5" />
              </Button>
            )}
            {canDeleteActivity(activity, { userId: crm.userId, isAdmin: crm.isAdmin }) && (
              <Button size="icon" variant="ghost" className="h-7 w-7" title="Supprimer"
                onClick={() => window.confirm('Supprimer cette activité ?') && run(() => crm.records.deleteActivity(activity.id), 'Activité supprimée')}>
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        )}
      </div>
      {callInfo && <p className="mt-1 text-xs text-muted-foreground">{callInfo}</p>}
      {meta.subject && <p className="mt-1 font-medium">{meta.subject}</p>}
      {editing ? (
        <div className="mt-2 space-y-2">
          <Textarea aria-label="Modifier le texte" rows={2} value={body} onChange={(e) => setBody(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="outline" onClick={() => setEditing(false)}>Annuler</Button>
            <Button size="sm" onClick={() => run(async () => {
              await crm.records.updateActivity(activity.id, { body: body.trim() || null });
              setEditing(false);
            })}>Enregistrer</Button>
          </div>
        </div>
      ) : (
        <p className="mt-1 whitespace-pre-wrap">{system ? systemEventText(activity, (s) => crm.label('stage', s), (s) => crm.label('loss_reason', s)) : activity.body}</p>
      )}
    </li>
  );
};

/** Timeline d'une fiche : composeur, filtres type/période, épinglées en tête (CA-ACT-1..5). */
const Timeline = ({ activities, links, onChanged }) => {
  const [kind, setKind] = useState('all');
  const [period, setPeriod] = useState('all');
  const shown = filterTimeline(activities, { kind, period });
  return (
    <section className="space-y-3">
      <h2 className="text-base font-semibold">Activités</h2>
      <Composer links={links} onAdded={onChanged} />
      <div className="flex flex-wrap gap-2">
        <ListSelect ariaLabel="Filtrer par type" className="w-44" value={kind === 'all' ? '' : kind} options={ACTIVITY_KINDS}
          allLabel="Tous les types" onChange={(v) => setKind(v || 'all')} />
        <ListSelect ariaLabel="Filtrer par période" className="w-44" value={period} options={PERIODS} onChange={setPeriod} />
      </div>
      {shown.length === 0 ? <p className="text-sm text-muted-foreground">Aucune activité.</p> : (
        <ul className="space-y-2">{shown.map((a) => <ActivityItem key={a.id} activity={a} onChanged={onChanged} />)}</ul>
      )}
    </section>
  );
};

export default Timeline;
