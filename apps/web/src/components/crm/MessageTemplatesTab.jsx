import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useCrm } from '@/components/crm/CrmContext';
import { FormField, ListSelect, TextField } from '@/components/crm/FormBits';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import {
  MESSAGE_CATEGORIES, MESSAGE_CHANNELS, MESSAGE_LANGS, MESSAGE_VARIABLES, groupMessageTemplates, messageUsage, smsSegments, unknownMessageVariables,
} from '@/lib/crm/messages';
import { slugCode } from '@/lib/crm/settings';

const channelLabel = (v) => MESSAGE_CHANNELS.find((c) => c.value === v)?.label ?? v;
const LANG_OPTIONS = MESSAGE_LANGS.map((l) => ({ value: l, label: l.toUpperCase() }));

/** Éditeur d'un modèle dans une langue (la ligne est créée à l'enregistrement si la langue manque). */
const MessageEditor = ({ group, lang, setLang, readOnly, onSaved }) => {
  const crm = useCrm();
  const { toast } = useToast();
  const row = group.langs[lang];
  const [form, setForm] = useState({});
  useEffect(() => {
    setForm({ name: row?.name ?? group.name, subject: row?.subject ?? '', body: row?.body ?? '', active: row ? row.active !== false : true });
  }, [row, group.name]);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  const unknown = unknownMessageVariables(`${form.subject || ''} ${form.body || ''}`);
  const sms = group.channel === 'sms' ? smsSegments(form.body) : null;
  const save = async () => {
    if (!String(form.name || '').trim() || !String(form.body || '').trim()) {
      toast({ variant: 'destructive', title: 'Nom et texte obligatoires' });
      return;
    }
    const patch = { name: form.name.trim(), subject: group.channel === 'email' ? (form.subject || '').trim() || null : null, body: form.body, active: !!form.active };
    try {
      if (row) await crm.records.updateMessageTemplate(row.id, patch);
      else await crm.records.createMessageTemplate({ ...patch, code: group.code, category: group.category, channel: group.channel, language: lang });
      toast({ title: 'Modèle enregistré', description: 'Les tâches déjà créées gardent leur texte.' });
      onSaved();
    } catch (e) {
      toast({ variant: 'destructive', title: 'Enregistrement refusé', description: e.message });
    }
  };
  const remove = async () => {
    if (!row) return;
    try {
      await crm.records.deleteMessageTemplate(row.id);
      toast({ title: `Modèle ${lang.toUpperCase()} supprimé`, description: 'Les tâches qui l’utilisaient gardent leur texte.' });
      onSaved();
    } catch (e) {
      toast({ variant: 'destructive', title: 'Suppression refusée', description: e.message });
    }
  };
  return (
    <Card>
      <CardContent className="space-y-3 p-4" data-testid="message-editor">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold">{form.name || group.name} · {channelLabel(group.channel)}</h3>
          <div className="ml-auto flex gap-1">
            {MESSAGE_LANGS.map((l) => (
              <Button key={l} size="sm" variant={l === lang ? 'default' : 'outline'} className="h-7 px-2 text-xs" onClick={() => setLang(l)}>
                {l.toUpperCase()}{group.langs[l] ? '' : ' +'}
              </Button>
            ))}
          </div>
        </div>
        {!row && <p className="text-xs text-amber-700">Pas encore de texte {lang.toUpperCase()} : les tâches de ces contacts utiliseront le FR.</p>}
        <TextField id="msg-name" label="Nom" value={form.name} onChange={set('name')} disabled={readOnly} />
        {group.channel === 'email' && <TextField id="msg-subject" label="Objet" value={form.subject} onChange={set('subject')} disabled={readOnly} />}
        <FormField id="msg-body" label={group.channel === 'call_note' ? 'Script d’appel' : 'Texte'}>
          <Textarea id="msg-body" rows={9} value={form.body} onChange={(e) => set('body')(e.target.value)} disabled={readOnly} />
        </FormField>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {sms && <Badge variant={sms.segments > 1 ? 'destructive' : 'secondary'}>{sms.units} car. · {sms.segments} SMS ({sms.encoding})</Badge>}
          {unknown.length > 0 && <span className="text-destructive">Variable inconnue : {unknown.map((v) => `{{${v}}}`).join(', ')}</span>}
          <span>Variables : {MESSAGE_VARIABLES.map((v) => `{{${v}}}`).join(' ')}</span>
        </div>
        <p className="text-xs text-muted-foreground">Texte éditable par l’équipe, jamais codé en dur. Rien n’est envoyé automatiquement : la tâche propose le texte à copier.</p>
        {!readOnly && (
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2">
              <Switch id="msg-active" checked={!!form.active} onCheckedChange={set('active')} />
              <Label htmlFor="msg-active" className="text-sm">Actif</Label>
            </div>
            <div className="ml-auto flex gap-2">
              {row && <Button variant="outline" size="sm" onClick={remove}><Trash2 className="mr-1 h-4 w-4" />Supprimer {lang.toUpperCase()}</Button>}
              <Button size="sm" onClick={save} disabled={unknown.length > 0}>Enregistrer</Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
};

const NewMessageDialog = ({ open, onOpenChange, existing, onCreated }) => {
  const crm = useCrm();
  const { toast } = useToast();
  const [form, setForm] = useState({ name: '', channel: 'email', category: 'autre' });
  useEffect(() => {
    if (open) setForm({ name: '', channel: 'email', category: 'autre' });
  }, [open]);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  const create = async () => {
    const code = slugCode(form.name);
    if (!code) return toast({ variant: 'destructive', title: 'Nom obligatoire' });
    if (existing.includes(code)) return toast({ variant: 'destructive', title: 'Un modèle porte déjà ce nom' });
    try {
      await crm.records.createMessageTemplate({ code, name: form.name.trim(), channel: form.channel, category: form.category, language: 'fr', subject: null, body: 'Bonjour {{contact.prenom}},\n\n' });
      onOpenChange(false);
      onCreated(code);
    } catch (e) {
      toast({ variant: 'destructive', title: 'Création refusée', description: e.message });
    }
    return null;
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Nouveau modèle de message</DialogTitle>
          <DialogDescription>Créé en FR ; ajoutez ensuite le NL et l’EN dans l’éditeur.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <TextField id="new-msg-name" label="Nom" required value={form.name} onChange={set('name')} />
          <FormField id="new-msg-channel" label="Canal"><ListSelect id="new-msg-channel" value={form.channel} options={MESSAGE_CHANNELS} onChange={set('channel')} /></FormField>
          <FormField id="new-msg-cat" label="Catégorie"><ListSelect id="new-msg-cat" value={form.category} options={MESSAGE_CATEGORIES} onChange={set('category')} /></FormField>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button onClick={create}>Créer</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/** Écran 13 (CA-MOD-4) : modèles de messages des relances, FR/NL/EN, éditables par l'admin. */
const MessageTemplatesTab = ({ readOnly }) => {
  const crm = useCrm();
  const [rows, setRows] = useState(null);
  const [filters, setFilters] = useState({ channel: '', lang: '', category: '' });
  const [selected, setSelected] = useState(null);
  const [lang, setLang] = useState('fr');
  const [creating, setCreating] = useState(false);
  const load = async (keep) => {
    const r = await crm.records.listMessageTemplates().catch(() => []);
    setRows(r);
    if (keep) setSelected(keep);
  };
  useEffect(() => {
    load();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const groups = useMemo(() => groupMessageTemplates(rows || []), [rows]);
  const shown = groups.filter((g) => (!filters.channel || g.channel === filters.channel) && (!filters.category || g.category === filters.category) && (!filters.lang || g.langs[filters.lang]));
  const group = groups.find((g) => g.code === selected) || shown[0];
  const setFilter = (k) => (v) => setFilters((f) => ({ ...f, [k]: v }));
  if (rows === null) return <p className="text-sm text-muted-foreground">Chargement…</p>;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <ListSelect className="h-8 w-40" ariaLabel="Canal" value={filters.channel} options={MESSAGE_CHANNELS} onChange={setFilter('channel')} allLabel="Canal : tous" />
        <ListSelect className="h-8 w-36" ariaLabel="Langue" value={filters.lang} options={LANG_OPTIONS} onChange={setFilter('lang')} allLabel="Langue : toutes" />
        <ListSelect className="h-8 w-48" ariaLabel="Catégorie" value={filters.category} options={MESSAGE_CATEGORIES} onChange={setFilter('category')} allLabel="Catégorie : toutes" />
        {!readOnly && <Button size="sm" className="ml-auto" onClick={() => setCreating(true)}><Plus className="mr-1 h-4 w-4" />Nouveau modèle</Button>}
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow><TableHead>Nom</TableHead><TableHead>Canal</TableHead><TableHead>Langues</TableHead><TableHead>Utilisé par</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((g) => {
                const usage = messageUsage(g.code, crm.settings, g.category);
                return (
                  <TableRow key={g.code} className={`cursor-pointer ${group?.code === g.code ? 'bg-primary/5' : ''}`} onClick={() => setSelected(g.code)}>
                    <TableCell className={group?.code === g.code ? 'font-semibold' : ''}>{g.name}{!g.active && <span className="text-muted-foreground"> (inactif)</span>}</TableCell>
                    <TableCell>{channelLabel(g.channel)}</TableCell>
                    <TableCell className="whitespace-nowrap">{MESSAGE_LANGS.filter((l) => g.langs[l]).map((l) => l.toUpperCase()).join(' ')}</TableCell>
                    <TableCell className="text-sm">{usage.length ? usage.join(' · ') : <span className="text-muted-foreground">—</span>}</TableCell>
                  </TableRow>
                );
              })}
              {shown.length === 0 && <TableRow><TableCell colSpan={4} className="text-sm text-muted-foreground">Aucun modèle.</TableCell></TableRow>}
            </TableBody>
          </Table>
        </div>
        {group ? <MessageEditor group={group} lang={lang} setLang={setLang} readOnly={readOnly} onSaved={() => load(group.code)} /> : null}
      </div>
      <div className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
        <strong>Règles :</strong> aucun texte codé en dur · une tâche garde son texte si le modèle est modifié ou supprimé · envoi automatique hors lot ·
        les cadences choisissent leur modèle dans Paramètres › Cadences de relance.
      </div>
      <NewMessageDialog open={creating} onOpenChange={setCreating} existing={groups.map((g) => g.code)} onCreated={(code) => { setLang('fr'); load(code); }} />
    </div>
  );
};

export default MessageTemplatesTab;
