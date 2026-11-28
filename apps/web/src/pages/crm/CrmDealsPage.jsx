import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Columns3, List, Plus } from 'lucide-react';
import CrmShell from '@/components/crm/CrmShell';
import { useCrm } from '@/components/crm/CrmContext';
import DealCreateDialog from '@/components/crm/DealCreateDialog';
import { ListSelect } from '@/components/crm/FormBits';
import RecordList from '@/components/crm/RecordList';
import { StageBadge } from '@/components/crm/RecordParts';
import { useStageMover } from '@/components/crm/StageDialogs';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { contactDisplayName } from '@/lib/crm/contacts';
import { daysWithoutContact, hasNextAction } from '@/lib/crm/alerts';
import { euro, shortDate } from '@/lib/crm/format';
import { todayIso } from '@/lib/crm/tasks';
import {
  AMOUNT_ORIGIN_LABEL, CREATED_PERIODS, FAMILIES, KANBAN_STAGES, SIDE_STAGES, columnSummary, daysSince, hasInactiveOwner, isDormant,
  isOutOfZone, lastRealContact, lossStats, matchDeal,
} from '@/lib/crm/pipeline';

const shortName = (c) => (c ? [c.first_name, c.last_name ? `${c.last_name[0]}.` : ''].filter(Boolean).join(' ') || contactDisplayName(c) : '');

const DealCard = ({ deal, dormant, noNext, onDragStart, href }) => {
  const crm = useCrm();
  return (
    <Link to={href} draggable onDragStart={(e) => onDragStart(e, deal)} data-deal-id={deal.id}
      className="block break-words rounded-md border bg-card p-2 text-[13px] shadow-sm transition hover:border-primary/60">
      <p className="font-medium leading-snug">{deal.name}</p>
      <p className="text-xs text-muted-foreground">{shortName(deal.contact)}{deal.owner_id ? ` · ${crm.profileName(deal.owner_id)}` : ''}</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <span className="font-semibold">{deal.amount_ht !== null && deal.amount_ht !== undefined ? euro(deal.amount_ht) : '—'}</span>
        {deal.intervention_date && <Badge variant="outline">📅 {shortDate(deal.intervention_date)}</Badge>}
        {dormant && <Badge variant="destructive">dormante {daysSince(lastRealContact(deal))} j</Badge>}
        {noNext && <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-900">sans prochaine action</Badge>}
        {isOutOfZone(deal, crm.settings.out_of_zone) && <Badge variant="outline">hors zone</Badge>}
        {hasInactiveOwner(deal, crm.owners.map((o) => o.value)) && <Badge variant="destructive">sans owner actif</Badge>}
      </div>
    </Link>
  );
};

const DropZone = ({ stage, onDrop, className, children }) => {
  const [over, setOver] = useState(false);
  return (
    <div data-stage={stage} className={`${className} ${over ? 'ring-2 ring-primary' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onDrop(e.dataTransfer.getData('text/deal-id'), stage);
      }}>
      {children}
    </div>
  );
};

const LossPanel = ({ deals }) => {
  const crm = useCrm();
  const s = lossStats(deals, (c) => crm.label('loss_reason', c));
  if (!s.total) return null;
  return (
    <div className="rounded-md border p-3 text-sm">
      <p className="font-medium">Pertes affichées : {s.total} · sans motif : {s.noReason} · motifs non confirmés : {Math.round(s.unconfirmedShare * 100)} %</p>
      <p className="mt-1 text-muted-foreground">Classes : KEEP {s.byClass.KEEP} · HOLD {s.byClass.HOLD} · DQ {s.byClass.DQ}</p>
      <p className="mt-1 text-muted-foreground">{s.byReason.map((r) => `${r.label} ${r.n}`).join(' · ')}</p>
    </div>
  );
};

/** Écran 05 – pipeline Prospects en kanban ou en liste (CA-TRA-3..6, CA-REC-2). */
const CrmDealsPage = () => {
  const crm = useCrm();
  const navigate = useNavigate();
  const [deals, setDeals] = useState([]);
  const [openTasks, setOpenTasks] = useState(null);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({});
  const [mode, setMode] = useState('kanban');
  const [createOpen, setCreateOpen] = useState(false);

  const load = useCallback(() => {
    crm.records.listDeals().then(setDeals).catch(() => setDeals([])).finally(() => setLoading(false));
    crm.records.listOpenTasks().then(setOpenTasks).catch(() => setOpenTasks(null));
  }, [crm.records]);
  useEffect(() => {
    load();
  }, [load]);
  const { requestMove, dialogs } = useStageMover(load);

  const activeOwnerIds = useMemo(() => crm.owners.map((o) => o.value), [crm.owners]);
  const dormantDays = crm.settings.dormant_days;
  const ctx = useMemo(() => ({ family: crm.stageFamily, activeOwnerIds, dormantDays, contactName: (d) => contactDisplayName(d.contact) }),
    [crm.stageFamily, activeOwnerIds, dormantDays]);
  const shown = useMemo(() => deals.filter((d) => matchDeal(d, filters, ctx)), [deals, filters, ctx]);
  const dormant = (d) => isDormant(d, crm.stageFamily(d.stage), dormantDays);
  // CA-TAC-10 : transaction ouverte sans tâche à faire aujourd'hui ou plus tard.
  const today = todayIso();
  const noNext = (d) => !!openTasks && crm.stageFamily(d.stage) === 'open' && !hasNextAction(d.id, openTasks, today);

  const setFilter = useCallback((key) => (value) => setFilters((f) => ({ ...f, [key]: value })), []);
  const toggle = (key) => setFilters((f) => ({ ...f, [key]: !f[key] }));

  const onDragStart = (e, deal) => {
    e.dataTransfer.setData('text/deal-id', deal.id);
    e.dataTransfer.effectAllowed = 'move';
  };
  const onDrop = (id, stage) => {
    const deal = deals.find((d) => d.id === id);
    if (deal) requestMove(deal, stage);
  };

  const filterControls = (
    <>
      <ListSelect ariaLabel="Owner" className="h-9 w-36" value={filters.owner_id} options={crm.owners} allLabel="Owner : tous" onChange={setFilter('owner_id')} />
      <ListSelect ariaLabel="Type de prestation" className="h-9 w-44" value={filters.prestation_type} options={crm.options('prestation')} allLabel="Type : tous" onChange={setFilter('prestation_type')} />
      <ListSelect ariaLabel="Source" className="h-9 w-40" value={filters.source} options={crm.options('source')} allLabel="Source : toutes" onChange={setFilter('source')} />
      <ListSelect ariaLabel="Segment" className="h-9 w-40" value={filters.segment} options={crm.options('segment')} allLabel="Segment : tous" onChange={setFilter('segment')} />
      <ListSelect ariaLabel="Période de création" className="h-9 w-44" value={filters.period} options={CREATED_PERIODS} allLabel="Période : toute" onChange={setFilter('period')} />
      {mode === 'list' && (
        <>
          <ListSelect ariaLabel="Étape" className="h-9 w-44" value={filters.stage} options={crm.options('stage')} allLabel="Étape : toutes" onChange={setFilter('stage')} />
          <ListSelect ariaLabel="Famille" className="h-9 w-40" value={filters.family} options={FAMILIES} allLabel="Famille : toutes" onChange={setFilter('family')} />
          <Input aria-label="Montant min" className="h-9 w-28" placeholder="Montant min" inputMode="decimal" value={filters.amount_min || ''} onChange={(e) => setFilter('amount_min')(e.target.value)} />
          <Input aria-label="Montant max" className="h-9 w-28" placeholder="Montant max" inputMode="decimal" value={filters.amount_max || ''} onChange={(e) => setFilter('amount_max')(e.target.value)} />
        </>
      )}
      <Button size="sm" variant={filters.dormant ? 'default' : 'outline'} aria-pressed={!!filters.dormant} onClick={() => toggle('dormant')}>Dormantes</Button>
      <Button size="sm" variant={filters.no_active_owner ? 'default' : 'outline'} aria-pressed={!!filters.no_active_owner} onClick={() => toggle('no_active_owner')}>Sans owner actif</Button>
    </>
  );

  const columns = useMemo(() => [
    { key: 'name', label: 'Transaction', value: (d) => d.name, render: (d) => <span className="font-medium">{d.name}</span> },
    { key: 'contact', label: 'Contact', value: (d) => contactDisplayName(d.contact) },
    { key: 'company', label: 'Entreprise', value: (d) => d.company?.name || '' },
    { key: 'stage', label: 'Étape', value: (d) => crm.label('stage', d.stage), render: (d) => <StageBadge deal={d} /> },
    { key: 'amount_ht', label: 'Montant HTVA', value: (d) => (d.amount_ht === null || d.amount_ht === undefined ? '' : Number(d.amount_ht).toFixed(2)),
      render: (d) => (d.amount_ht !== null && d.amount_ht !== undefined ? euro(d.amount_ht) : '—') },
    { key: 'amount_origin', label: 'Origine du montant', value: (d) => AMOUNT_ORIGIN_LABEL[d.amount_origin] || '' },
    { key: 'owner', label: 'Owner', value: (d) => crm.profileName(d.owner_id) },
    { key: 'prestation_type', label: 'Type', value: (d) => crm.label('prestation', d.prestation_type) },
    { key: 'source', label: 'Source', value: (d) => crm.label('source', d.source) },
    { key: 'segment', label: 'Segment', value: (d) => crm.label('segment', d.segment) },
    { key: 'loss_reason', label: 'Motif de perte', value: (d) => (d.loss_reason ? crm.label('loss_reason', d.loss_reason) : '') },
    { key: 'last_activity', label: 'Dernière activité', value: (d) => String(daysWithoutContact(d) ?? ''),
      render: (d) => <span className={dormant(d) ? 'font-medium text-destructive' : ''} title="Jours depuis le dernier contact réel (note de contact, appel, e-mail, SMS, WhatsApp)">{daysWithoutContact(d) ?? '—'} j</span> },
    { key: 'next_action', label: 'Prochaine action', value: (d) => (noNext(d) ? 'sans prochaine action' : ''),
      render: (d) => (noNext(d) ? <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-900">sans prochaine action</Badge> : '') },
    { key: 'last_contact', label: 'Dernier contact réel', value: (d) => shortDate(lastRealContact(d)),
      render: (d) => <span className={dormant(d) ? 'font-medium text-destructive' : ''}>{shortDate(lastRealContact(d))}</span> },
    { key: 'created_at', label: 'Créée le', value: (d) => shortDate(d.created_at) },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [crm, dormantDays, openTasks]);

  const byStage = (stage) => shown.filter((d) => d.stage === stage);
  const listFilters = useMemo(() => filters, [filters]);

  return (
    <CrmShell title="Transactions · Pipeline Prospects" breadcrumb="CRM › Transactions"
      actions={(
        <>
          <div className="flex rounded-md border p-0.5">
            <Button size="sm" variant={mode === 'kanban' ? 'default' : 'ghost'} onClick={() => setMode('kanban')}><Columns3 className="mr-1 h-4 w-4" />Kanban</Button>
            <Button size="sm" variant={mode === 'list' ? 'default' : 'ghost'} onClick={() => setMode('list')}><List className="mr-1 h-4 w-4" />Liste</Button>
          </div>
          <Button onClick={() => setCreateOpen(true)}><Plus className="mr-1.5 h-4 w-4" />Nouvelle transaction</Button>
        </>
      )}>
      {mode === 'kanban' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input aria-label="Rechercher une transaction" className="h-9 w-56" placeholder="Rechercher" value={filters.q || ''} onChange={(e) => setFilter('q')(e.target.value)} />
            {filterControls}
          </div>
          {loading ? <p className="text-sm text-muted-foreground">Chargement…</p> : (
            <>
              <div className="flex gap-2 overflow-x-auto pb-2" data-testid="kanban">
                {KANBAN_STAGES.map((stage) => {
                  const items = byStage(stage);
                  const sum = columnSummary(items);
                  return (
                    <DropZone key={stage} stage={stage} onDrop={onDrop} className="flex min-w-[8rem] flex-1 basis-0 flex-col gap-2 rounded-lg bg-muted/60 p-1.5">
                      <div className="px-1">
                        <p className="text-sm font-semibold">{crm.label('stage', stage)}</p>
                        <p className="text-xs text-muted-foreground">{sum.count} · {euro(sum.total)}</p>
                      </div>
                      {items.map((d) => <DealCard key={d.id} deal={d} dormant={dormant(d)} noNext={noNext(d)} onDragStart={onDragStart} href={crm.path(`/transactions/${d.id}`)} />)}
                    </DropZone>
                  );
                })}
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:max-w-2xl">
                {SIDE_STAGES.map((stage) => {
                  const sum = columnSummary(byStage(stage));
                  return (
                    <DropZone key={stage} stage={stage} onDrop={onDrop} className="rounded-lg border bg-card p-3">
                      <button type="button" className="text-left" onClick={() => {
                        setMode('list');
                        setFilters((f) => ({ ...f, stage, family: '' }));
                      }}>
                        <p className="font-semibold">{crm.label('stage', stage)}</p>
                        <p className="text-xs text-muted-foreground">
                          {sum.count} · {euro(sum.total)} · {stage === 'parque' ? 'date de réveil obligatoire' : 'motif obligatoire'} · déposer ici
                        </p>
                      </button>
                    </DropZone>
                  );
                })}
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <RecordList object="deals" columns={columns} defaultColumns={['name', 'contact', 'stage', 'amount_ht', 'owner', 'prestation_type', 'source', 'last_activity', 'next_action']}
            rows={shown} loading={loading} filters={listFilters} onFiltersChange={setFilters} filterControls={filterControls}
            rowHref={(d) => crm.path(`/transactions/${d.id}`)} exportName="transactions" emptyText="Aucune transaction." />
          {(filters.family === 'lost' || filters.stage === 'perdu') && <LossPanel deals={shown} />}
        </div>
      )}
      {dialogs}
      <DealCreateDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={(d) => navigate(crm.path(`/transactions/${d.id}`))} />
    </CrmShell>
  );
};

export default CrmDealsPage;
