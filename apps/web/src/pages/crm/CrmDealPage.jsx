import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ChevronRight, MessageCircleReply, Pencil, RotateCcw } from 'lucide-react';
import CrmShell from '@/components/crm/CrmShell';
import { useCrm } from '@/components/crm/CrmContext';
import { useToast } from '@/components/ui/use-toast';
import DealCreateDialog from '@/components/crm/DealCreateDialog';
import { InfoCard, InfoRow, QuotesTable, StageBadge } from '@/components/crm/RecordParts';
import { LossDialog, useStageMover } from '@/components/crm/StageDialogs';
import ResponseReceivedDialog from '@/components/crm/ResponseReceivedDialog';
import TaskPanel from '@/components/crm/TaskPanel';
import Timeline from '@/components/crm/Timeline';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { REAL_CONTACT_KINDS } from '@/lib/crm/activities';
import { contactDisplayName } from '@/lib/crm/contacts';
import { dateTime, euro, relativeDays, shortDate } from '@/lib/crm/format';
import { newQuoteDefaults } from '@/lib/crm/quotes';
import { AMOUNT_ORIGIN_LABEL, crmErrorMessage, KANBAN_STAGES, hasInactiveOwner, isDormant, isOutOfZone, lastRealContact } from '@/lib/crm/pipeline';

/** Écran 07 – fiche transaction (CA-TRA-2, 5..10, CA-PER-8/9, CA-TAC-1). */
const CrmDealPage = () => {
  const { id } = useParams();
  const crm = useCrm();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [deal, setDeal] = useState(undefined);
  const [quotes, setQuotes] = useState([]);
  const [activities, setActivities] = useState([]);
  const [tasksKey, setTasksKey] = useState(0);
  const [nextTask, setNextTask] = useState(null);
  const [openCadence, setOpenCadence] = useState(0);
  const [dialog, setDialog] = useState(null);

  const load = useCallback(async () => {
    try {
      const [d, qs, acts, tasks] = await Promise.all([
        crm.records.getDeal(id), crm.records.dealQuotes(id), crm.records.listActivities({ dealId: id }), crm.records.listTasks({ dealId: id }),
      ]);
      setDeal(d);
      setQuotes(qs);
      setActivities(acts);
      setOpenCadence(tasks.filter((t) => t.origin === 'cadence' && t.status === 'todo').length);
      setNextTask(tasks.filter((t) => t.status === 'todo').sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)))[0] || null);
      setTasksKey((k) => k + 1);
    } catch (error) {
      console.error(error);
      setDeal(null);
    }
  }, [crm.records, id]);
  useEffect(() => {
    load();
  }, [load]);
  const { requestMove, dialogs } = useStageMover(load);

  const history = useMemo(() => activities
    .filter((a) => a.kind === 'system' && ['stage_change', 'reopened'].includes(a.meta?.event))
    .sort((a, b) => new Date(b.occurred_at) - new Date(a.occurred_at)), [activities]);

  if (deal === undefined) return <CrmShell title="Fiche transaction" breadcrumb="CRM › Transactions">{null}</CrmShell>;
  if (deal === null) {
    return (
      <CrmShell title="Transaction introuvable" breadcrumb="CRM › Transactions">
        <Link className="text-sm underline" to={crm.path('/transactions')}>Retour au pipeline</Link>
      </CrmShell>
    );
  }

  const family = crm.stageFamily(deal.stage);
  const newQuote = async () => {
    try {
      const templates = await crm.records.listQuoteTemplates();
      const payload = newQuoteDefaults({ deal, contact: deal.contact || {}, templates, settings: crm.settings, clientTypes: crm.rows('client_type') });
      const row = await crm.records.createQuote(payload);
      navigate(crm.path(`/devis/${row.id}`));
    } catch (error) {
      toast({ variant: 'destructive', title: 'Création du devis refusée', description: crmErrorMessage(error) });
    }
  };
  const lastReal = activities.filter((a) => REAL_CONTACT_KINDS.includes(a.kind)).map((a) => a.occurred_at).sort().pop() || deal.last_real_contact_at;
  const dormant = isDormant({ ...deal, last_real_contact_at: lastReal }, family, crm.settings.dormant_days);
  const address = [[deal.site_street, deal.site_number].filter(Boolean).join(' '), [deal.site_postal_code, deal.site_city].filter(Boolean).join(' '),
    deal.site_country && deal.site_country !== 'BE' ? deal.site_country : null].filter(Boolean).join(', ');
  const lastSent = quotes.filter((q) => q.sent_at).sort((a, b) => String(b.sent_at).localeCompare(String(a.sent_at)))[0];
  const amountNote = deal.amount_origin === 'accepted' ? 'devis accepté'
    : deal.amount_origin === 'recommended' ? `devis ${lastSent?.number || ''}, formule recommandée` : AMOUNT_ORIGIN_LABEL[deal.amount_origin];
  const inactiveOwner = hasInactiveOwner(deal, crm.owners.map((o) => o.value));

  return (
    <CrmShell title="Fiche transaction" breadcrumb={`CRM › Transactions › ${deal.name}`}>
      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-0">
              <h2 className="text-lg font-semibold">{deal.name}</h2>
              <div className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
                {deal.contact && <Link className="underline" to={crm.path(`/contacts/${deal.contact.id}`)}>{contactDisplayName(deal.contact)}</Link>}
                {deal.company && <>· <Link className="underline" to={crm.path(`/entreprises/${deal.company.id}`)}>{deal.company.name}</Link></>}
                <span>· Owner : {crm.profileName(deal.owner_id) || '—'}</span>
                {inactiveOwner && <Badge variant="destructive">owner inactif : à réaffecter</Badge>}
                <span>· Source : {crm.label('source', deal.source)}</span>
                {deal.segment && <span>· {crm.label('segment', deal.segment)}</span>}
                <span>· Pipeline Prospects</span>
              </div>
            </div>
            <div className="ml-auto flex flex-wrap gap-2">
              {openCadence > 0 && (
                <Button size="sm" onClick={() => setDialog('response')}><MessageCircleReply className="mr-1.5 h-4 w-4" />Réponse reçue</Button>
              )}
              <Button variant="outline" size="sm" onClick={() => setDialog('edit')}><Pencil className="mr-1.5 h-4 w-4" />Modifier</Button>
              {family === 'lost' ? (
                <>
                  <Button variant="outline" size="sm" onClick={() => setDialog('loss-edit')}>Modifier le motif</Button>
                  <Button size="sm" onClick={() => requestMove(deal, 'devis_envoye')}><RotateCcw className="mr-1.5 h-4 w-4" />Rouvrir</Button>
                </>
              ) : (
                <>
                  {deal.stage !== 'parque' && <Button variant="outline" size="sm" onClick={() => requestMove(deal, 'parque')}>Parquer</Button>}
                  <Button variant="destructive" size="sm" onClick={() => requestMove(deal, 'perdu')}>Perdu…</Button>
                </>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <nav aria-label="Étapes" className="flex flex-wrap items-center gap-1">
              {KANBAN_STAGES.map((stage, i) => (
                <React.Fragment key={stage}>
                  {i > 0 && <ChevronRight className="h-3 w-3 text-muted-foreground" />}
                  <button type="button" disabled={family === 'lost'} onClick={() => requestMove(deal, stage)}
                    className={`rounded-full px-2.5 py-1 text-xs font-medium ${deal.stage === stage ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:bg-accent'}`}>
                    {crm.label('stage', stage)}
                  </button>
                </React.Fragment>
              ))}
              {['parque', 'perdu'].includes(deal.stage) && <span className="ml-2"><StageBadge deal={deal} /></span>}
            </nav>
            <p className="ml-auto text-right">
              <span className="text-lg font-semibold">{deal.amount_ht !== null && deal.amount_ht !== undefined ? `${euro(deal.amount_ht)} HTVA` : 'Montant —'}</span>
              {amountNote && <span className="ml-2 text-xs text-muted-foreground">({amountNote})</span>}
            </p>
          </div>
          {family === 'lost' && (
            <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900">
              Perdu le {shortDate(deal.closed_at)} · motif : <strong>{crm.label('loss_reason', deal.loss_reason)}</strong> ({deal.loss_class})
              {deal.loss_comment && <> · « {deal.loss_comment} »</>}
              {deal.reopen_date && <> · réouverture le {shortDate(deal.reopen_date)}</>}
              {deal.loss_unconfirmed && <> · raison non confirmée par le client</>}
            </div>
          )}
          {deal.stage === 'parque' && <p className="text-sm text-muted-foreground">Parqué jusqu’au {shortDate(deal.wake_date)}.</p>}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-4">
          <Card><CardContent className="p-4">
            <TaskPanel query={{ dealId: deal.id }} links={{ deal_id: deal.id, contact_id: deal.contact_id }} refreshKey={tasksKey} onChanged={load} />
          </CardContent></Card>
          <Card><CardContent className="space-y-2 p-4">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold">Devis</h2>
              {quotes.some((q) => q.status === 'expire') && <Badge variant="destructive">devis expiré</Badge>}
              <Button size="sm" className="ml-auto" onClick={newQuote}>+ Nouveau devis</Button>
            </div>
            <QuotesTable quotes={quotes} />
          </CardContent></Card>
          <Card><CardContent className="p-4">
            <Timeline activities={activities} links={{ deal_id: deal.id, contact_id: deal.contact_id }} onChanged={load} />
          </CardContent></Card>
        </div>
        <aside className="space-y-4">
          <InfoCard title="Détails">
            <InfoRow label="Adresse du chantier" value={<>{address}{isOutOfZone(deal, crm.settings.out_of_zone) && <Badge variant="outline" className="ml-2">hors zone</Badge>}</>} />
            <InfoRow label="Type de prestation" value={crm.label('prestation', deal.prestation_type)} />
            <InfoRow label="Surface" value={[deal.surface_m2 ? `${Number(deal.surface_m2)} m²` : null, deal.roof_support ? `support : ${deal.roof_support}` : null].filter(Boolean).join(' · ')} />
            <InfoRow label="Services" value={(deal.services || []).join(' · ')} />
            <InfoRow label="Date d’intervention" value={shortDate(deal.intervention_date)} />
            <InfoRow label="Cadence de relance" value={deal.cadence ? `${deal.cadence === 'syndic' ? 'Syndic' : 'Standard'} (choisie)` : 'Automatique (Syndic si syndic / ACP ou au-delà du seuil)'} />
            <InfoRow label="Réunion du conseil" value={shortDate(deal.meeting_date)} />
            <InfoRow label="Chantier (photos)" value="— non lié (lien chantier : lot planning)" />
          </InfoCard>
          <InfoCard title="Santé de la transaction">
            <p className="text-sm">Dernier contact réel : {lastReal ? relativeDays(lastReal) : 'aucun'}</p>
            <div className="text-sm">Prochaine action : {nextTask ? `${shortDate(nextTask.due_date)} (${nextTask.title})` : <Badge variant="outline">sans prochaine action</Badge>}</div>
            {family === 'open' && (
              <div className="text-sm">
                {dormant ? <Badge variant="destructive">dormante</Badge> : <Badge variant="secondary">pas dormante</Badge>}
                <span className="ml-2 text-muted-foreground">seuil : {crm.settings.dormant_days ?? '—'} j</span>
              </div>
            )}
          </InfoCard>
          <InfoCard title="Historique des étapes">
            <ul className="space-y-1 text-sm">
              {history.map((a) => (
                <li key={a.id}>
                  {shortDate(a.occurred_at)} · {a.meta.event === 'reopened'
                    ? `rouverte → ${crm.label('stage', a.meta.to)} (ancien motif : ${crm.label('loss_reason', a.meta.old_loss_reason)})`
                    : `${crm.label('stage', a.meta.from)} → ${crm.label('stage', a.meta.to)}`}
                  <span className="text-muted-foreground"> · {crm.profileName(a.author_id) || 'Système'}</span>
                </li>
              ))}
              <li>{dateTime(deal.created_at)} · créée{deal.created_by ? ` par ${crm.profileName(deal.created_by)}` : ''}</li>
            </ul>
          </InfoCard>
        </aside>
      </div>

      {dialogs}
      <LossDialog deal={deal} edit open={dialog === 'loss-edit'} onOpenChange={(o) => setDialog(o ? 'loss-edit' : null)} onDone={load} />
      <ResponseReceivedDialog deal={deal} open={dialog === 'response'} onOpenChange={(o) => setDialog(o ? 'response' : null)} onDone={load} />
      <DealCreateDialog open={dialog === 'edit'} onOpenChange={(o) => setDialog(o ? 'edit' : null)} deal={deal} onSaved={load} />
    </CrmShell>
  );
};

export default CrmDealPage;
