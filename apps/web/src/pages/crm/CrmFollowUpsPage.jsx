import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import CrmShell from '@/components/crm/CrmShell';
import { useCrm } from '@/components/crm/CrmContext';
import { ListSelect } from '@/components/crm/FormBits';
import { StageBadge } from '@/components/crm/RecordParts';
import ResponseReceivedDialog from '@/components/crm/ResponseReceivedDialog';
import { useStageMover } from '@/components/crm/StageDialogs';
import { TaskMessageDialog } from '@/components/crm/TaskPanel';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { daysWithoutContact, dormantDeals, dueTasks, expiringQuotes, hasNextAction, postponeDate, readyUnsent, stageAlerts } from '@/lib/crm/alerts';
import { euro, shortDate } from '@/lib/crm/format';
import { TASK_TYPE_OPTIONS, taskStatusPatch, todayIso } from '@/lib/crm/tasks';

const typeLabel = (v) => TASK_TYPE_OPTIONS.find((t) => t.value === v)?.label ?? v;
const CADENCE_OPTIONS = [
  { value: 'standard', label: 'Cadence Standard' },
  { value: 'syndic', label: 'Cadence Syndic' },
  { value: 'none', label: 'Hors cadence' },
];

function dueLabel(due, today) {
  if (due === today) return <span>Aujourd’hui</span>;
  const late = Math.round((new Date(`${today}T12:00:00Z`) - new Date(`${due}T12:00:00Z`)) / 86400000);
  return <Badge variant="destructive">en retard {late} j</Badge>;
}

/** « Fait + résultat » : la tâche est terminée avec un résultat court (facultatif). */
const DoneDialog = ({ task, onOpenChange, onDone }) => {
  const [result, setResult] = useState('');
  useEffect(() => setResult(''), [task]);
  return (
    <Dialog open={!!task} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Fait + résultat</DialogTitle>
          <DialogDescription>{task?.title}. Terminer une tâche ne remet pas à zéro le compteur de dormance : loggez l’échange (appel, e-mail…) sur la fiche.</DialogDescription>
        </DialogHeader>
        <Textarea aria-label="Résultat" rows={3} value={result} onChange={(e) => setResult(e.target.value)} placeholder="Ex. : message laissé, rappeler lundi" />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button onClick={() => onDone(task, result)}>Marquer fait</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/** Écran 14 : relances du jour, dormantes et alertes (CA-TAC-8/9/10/12, CA-TRA-12/13, CA-TDB-6). Alertes in-app uniquement. */
const CrmFollowUpsPage = () => {
  const crm = useCrm();
  const { toast } = useToast();
  const [params, setParams] = useSearchParams();
  const tab = params.get('onglet') || 'jour';
  const [data, setData] = useState(null);
  const [ownerChoice, setOwner] = useState(null); // null = utilisateur connecté, '' = tous
  const owner = ownerChoice === null ? crm.userId : ownerChoice;
  const [cadence, setCadence] = useState('');
  const [message, setMessage] = useState(null);
  const [done, setDone] = useState(null);
  const [response, setResponse] = useState(null);
  const today = todayIso();
  const settings = crm.settings || {};

  const load = useCallback(async () => {
    try {
      await crm.records.runAlerts(); // CA-TAC-12 : tâches J−N créées aussi à l'ouverture (idempotent)
      const [deals, quotes, tasks] = await Promise.all([crm.records.listDeals(), crm.records.listQuotes(), crm.records.listOpenTasks()]);
      setData({ deals, quotes, tasks });
    } catch (error) {
      console.error(error);
      setData({ deals: [], quotes: [], tasks: [], error });
    }
  }, [crm.records]);
  useEffect(() => {
    load();
  }, [load]);
  const { requestMove, dialogs } = useStageMover(load);

  const view = useMemo(() => {
    if (!data) return null;
    const dealsById = Object.fromEntries(data.deals.map((d) => [d.id, d]));
    const ownerId = crm.isAdmin ? owner || null : crm.userId;
    const due = dueTasks(data.tasks, { ownerId, today, dealsById })
      .filter((t) => !cadence || (cadence === 'none' ? t.origin !== 'cadence' : t.origin === 'cadence' && t.cadence === cadence));
    const mine = (d) => !ownerId || d.owner_id === ownerId;
    const dormant = dormantDeals(data.deals.filter(mine), crm.stageFamily, settings.dormant_days);
    const stale = stageAlerts(data.deals.filter(mine), { delayDays: settings.won_stale_days, today });
    const ready = readyUnsent(data.quotes.filter((q) => !ownerId || (q.owner_id || q.deal?.owner_id) === ownerId), settings.ready_unsent_hours);
    const expiring = expiringQuotes(data.quotes.filter((q) => !ownerId || q.deal?.owner_id === ownerId), settings.validity_alert_days, today);
    const noNext = data.deals.filter((d) => mine(d) && !d.is_test && crm.stageFamily(d.stage) === 'open' && !hasNextAction(d.id, data.tasks, today));
    return { dealsById, due, dormant, stale, ready, expiring, noNext };
  }, [data, owner, cadence, crm, today, settings.dormant_days, settings.won_stale_days, settings.ready_unsent_hours, settings.validity_alert_days]);

  const run = async (id, patch, okTitle) => {
    try {
      await crm.records.updateTask(id, patch);
      toast({ title: okTitle });
      load();
    } catch (error) {
      toast({ variant: 'destructive', title: 'Action refusée', description: error.message });
    }
  };
  const nextTask = (dealId) => data?.tasks.filter((t) => t.deal_id === dealId && t.due_date >= today).sort((a, b) => a.due_date.localeCompare(b.due_date))[0];
  const dealLink = (d) => (d ? <Link className="hover:underline" to={crm.path(`/transactions/${d.id}`)}>{d.name}</Link> : '—');
  const alertCount = view ? view.stale.length + view.ready.length + view.expiring.length + view.noNext.length : 0;

  return (
    <CrmShell title="Relances du jour et dormantes" breadcrumb="CRM › Relances"
      actions={<span className="text-sm text-muted-foreground">{new Intl.DateTimeFormat('fr-BE', { dateStyle: 'full', timeZone: 'Europe/Brussels' }).format(new Date())}</span>}>
      {!view ? <p className="text-sm text-muted-foreground">Chargement…</p> : (
        <Tabs value={tab} onValueChange={(v) => setParams(v === 'jour' ? {} : { onglet: v }, { replace: true })}>
          <div className="flex flex-wrap items-center gap-2">
            <TabsList>
              <TabsTrigger value="jour">Relances du jour ({view.due.length})</TabsTrigger>
              <TabsTrigger value="dormantes">Dormantes ({view.dormant.length})</TabsTrigger>
              <TabsTrigger value="alertes">Alertes ({alertCount})</TabsTrigger>
            </TabsList>
            <div className="ml-auto flex flex-wrap gap-2">
              {crm.isAdmin
                ? <ListSelect ariaLabel="Owner affiché" className="h-9 w-48" value={owner || ''} options={crm.owners} allLabel="Owner : tous" onChange={setOwner} />
                : <Badge variant="secondary">Owner : {crm.profileName(crm.userId)}</Badge>}
              {tab === 'jour' && <ListSelect ariaLabel="Cadence" className="h-9 w-44" value={cadence} options={CADENCE_OPTIONS} allLabel="Cadence : toutes" onChange={setCadence} />}
            </div>
          </div>

          <TabsContent value="jour">
            {view.due.length === 0 ? <p className="py-6 text-sm text-muted-foreground">Aucune relance échue ou du jour.</p> : (
              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Échéance</TableHead>
                      <TableHead>Tâche</TableHead>
                      <TableHead>Transaction</TableHead>
                      <TableHead className="text-right">Montant</TableHead>
                      <TableHead>Type</TableHead>
                      {crm.isAdmin && !owner && <TableHead>Owner</TableHead>}
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {view.due.map((t) => (
                      <TableRow key={t.id}>
                        <TableCell className="whitespace-nowrap">{dueLabel(t.due_date, today)}</TableCell>
                        <TableCell className="font-medium">
                          {t.title}
                          {t.origin === 'cadence' && <Badge variant="secondary" className="ml-2">cadence {t.cadence === 'syndic' ? 'Syndic' : 'Standard'}</Badge>}
                          {t.origin === 'alert' && <Badge variant="outline" className="ml-2">alerte</Badge>}
                          {t.is_exit && <Badge variant="outline" className="ml-1">sortie</Badge>}
                        </TableCell>
                        <TableCell>{dealLink(t.deal)}</TableCell>
                        <TableCell className="text-right whitespace-nowrap">{t.deal?.amount_ht !== null && t.deal?.amount_ht !== undefined ? euro(t.deal.amount_ht) : '—'}</TableCell>
                        <TableCell>{typeLabel(t.type)}</TableCell>
                        {crm.isAdmin && !owner && <TableCell>{crm.profileName(t.owner_id)}</TableCell>}
                        <TableCell>
                          <div className="flex flex-wrap justify-end gap-1">
                            <Button size="sm" onClick={() => (t.message_body ? setMessage(t) : setDone(t))}>Faire</Button>
                            <Button size="sm" variant="outline" onClick={() => setDone(t)}>Fait…</Button>
                            <Button size="sm" variant="outline" onClick={() => run(t.id, { due_date: postponeDate(t, today) }, 'Tâche reportée au lendemain')}>Reporter</Button>
                            {t.deal && crm.stageFamily(t.deal.stage) === 'open' && <Button size="sm" variant="outline" onClick={() => setResponse(t.deal)}>Réponse reçue</Button>}
                            {t.deal && crm.stageFamily(t.deal.stage) === 'open' && <Button size="sm" variant="outline" onClick={() => requestMove(t.deal, 'perdu')}>Clôturer…</Button>}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </TabsContent>

          <TabsContent value="dormantes">
            <p className="mb-2 text-sm text-muted-foreground">
              Transactions ouvertes sans <b>contact réel</b> (note de contact, appel, e-mail, SMS, WhatsApp) depuis plus de {settings.dormant_days ?? '—'} jours.
              Cocher une tâche ou envoyer un devis ne retire pas la dormance.
            </p>
            {view.dormant.length === 0 ? <p className="py-6 text-sm text-muted-foreground">Aucune transaction dormante.</p> : (
              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Transaction</TableHead>
                      <TableHead>Étape</TableHead>
                      <TableHead className="text-right">Montant</TableHead>
                      <TableHead>Dernier contact réel</TableHead>
                      <TableHead>Prochaine action</TableHead>
                      <TableHead>Owner</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {view.dormant.map((d) => {
                      const next = nextTask(d.id);
                      return (
                        <TableRow key={d.id}>
                          <TableCell className="font-medium">{dealLink(d)}</TableCell>
                          <TableCell><StageBadge deal={d} /></TableCell>
                          <TableCell className="text-right">{d.amount_ht !== null && d.amount_ht !== undefined ? euro(d.amount_ht) : '—'}</TableCell>
                          <TableCell><Badge variant="destructive">{daysWithoutContact(d)} jours</Badge></TableCell>
                          <TableCell>{next ? `${shortDate(next.due_date)} · ${next.title}` : <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-900">sans prochaine action</Badge>}</TableCell>
                          <TableCell>{crm.profileName(d.owner_id) || '—'}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
            <p className="mt-2 text-xs text-muted-foreground">
              Total dormant : {view.dormant.length} transaction{view.dormant.length > 1 ? 's' : ''} · {euro(view.dormant.reduce((s, d) => s + Number(d.amount_ht || 0), 0))} HTVA.
            </p>
          </TabsContent>

          <TabsContent value="alertes" className="space-y-4">
            <AlertSection title="Probablement gagnée, étape à mettre à jour" hint={`Devis envoyé / Décision avec date d’intervention depuis ${settings.won_stale_days ?? 7} j ou plus ; Planifié dont l’intervention est passée.`}
              rows={view.stale} empty="Aucune transaction à mettre à jour."
              render={(a) => <>{dealLink(a.deal)} <StageBadge deal={a.deal} /> <span className="text-muted-foreground">— {a.rule === 'TRA-12'
                ? `date d’intervention le ${shortDate(a.deal.intervention_date)}, étape inchangée depuis ${settings.won_stale_days ?? 7} j ou plus`
                : `intervention prévue le ${shortDate(a.deal.intervention_date)}, pas encore « Réalisé »`}</span></>} />
            <AlertSection title={`Devis prêts non envoyés depuis plus de ${settings.ready_unsent_hours ?? 48} h`} hint="Un devis prêt doit partir : ne pas l’envoyer n’améliore pas le KPI."
              rows={view.ready} empty="Aucun devis prêt en attente."
              render={(q) => <><Link className="font-medium hover:underline" to={crm.path(`/devis/${q.id}`)}>{q.number}</Link> <span className="text-muted-foreground">— {q.deal?.name || q.title} · prêt depuis le {shortDate(q.ready_at || q.updated_at)}</span></>} />
            <AlertSection title={`Devis envoyés qui expirent dans ${settings.validity_alert_days ?? 7} jours`} hint="Une tâche « Prolonger ou relancer » est créée pour l’owner (chaque nuit et à l’ouverture de cet écran)."
              rows={view.expiring} empty="Aucun devis proche de l’expiration."
              render={(q) => <><Link className="font-medium hover:underline" to={crm.path(`/devis/${q.id}`)}>{q.number}</Link> <span className="text-muted-foreground">— {q.deal?.name} · valide jusqu’au {shortDate(q.validity_date)} ({Math.round((new Date(`${q.validity_date}T12:00:00Z`) - new Date(`${today}T12:00:00Z`)) / 86400000)} j)</span></>} />
            <AlertSection title="Sans prochaine action" hint="Transaction ouverte sans tâche à faire aujourd’hui ou plus tard."
              rows={view.noNext} empty="Toutes les transactions ouvertes ont une prochaine action."
              render={(d) => <>{dealLink(d)} <StageBadge deal={d} /> <span className="text-muted-foreground">— {crm.profileName(d.owner_id) || 'sans owner'}</span></>} />
          </TabsContent>
        </Tabs>
      )}
      <TaskMessageDialog task={message} onOpenChange={(o) => {
        if (!o) {
          const t = message;
          setMessage(null);
          if (t) setDone(t);
        }
      }} />
      <DoneDialog task={done} onOpenChange={(o) => !o && setDone(null)}
        onDone={(t, result) => {
          setDone(null);
          run(t.id, { ...taskStatusPatch('done'), result: result.trim() || null }, 'Tâche terminée');
        }} />
      <ResponseReceivedDialog deal={response} open={!!response} onOpenChange={(o) => !o && setResponse(null)} onDone={load} />
      {dialogs}
    </CrmShell>
  );
};

const AlertSection = ({ title, hint, rows, empty, render }) => (
  <section className="rounded-md border p-3">
    <h2 className="flex items-center gap-2 text-sm font-semibold">{title} <Badge variant={rows.length ? 'destructive' : 'secondary'}>{rows.length}</Badge></h2>
    <p className="mb-2 text-xs text-muted-foreground">{hint}</p>
    {rows.length === 0 ? <p className="text-sm text-muted-foreground">{empty}</p> : (
      <ul className="space-y-1 text-sm">{rows.map((r, i) => <li key={r.id || r.deal?.id || i} className="flex flex-wrap items-center gap-1">{render(r)}</li>)}</ul>
    )}
  </section>
);

export default CrmFollowUpsPage;
