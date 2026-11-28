import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Archive, ArchiveRestore, GitMerge, ListTodo, Pencil, Plus, Trash2, X } from 'lucide-react';
import ContactFormDialog from '@/components/crm/ContactFormDialog';
import CrmShell from '@/components/crm/CrmShell';
import { useCrm } from '@/components/crm/CrmContext';
import DealCreateDialog from '@/components/crm/DealCreateDialog';
import PickRecordDialog from '@/components/crm/PickRecordDialog';
import { DealsTable, InfoCard, InfoRow, QuotesTable } from '@/components/crm/RecordParts';
import TaskPanel, { TaskDialog } from '@/components/crm/TaskPanel';
import Timeline from '@/components/crm/Timeline';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/use-toast';
import { formatVat } from '@/lib/crm/companies';
import { contactDisplayName, formatPhone } from '@/lib/crm/contacts';
import { shortDate } from '@/lib/crm/format';

/** Écran 03 – fiche contact (CA-CON-5..8, CA-ACT-1..5). */
const CrmContactPage = () => {
  const { id } = useParams();
  const crm = useCrm();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [contact, setContact] = useState(undefined);
  const [companies, setCompanies] = useState([]);
  const [activities, setActivities] = useState([]);
  const [related, setRelated] = useState({ deals: [], quotes: [], tasks: [] });
  const [tasks, setTasks] = useState([]);
  const [tasksKey, setTasksKey] = useState(0);
  const [dialog, setDialog] = useState(null);

  const load = useCallback(async () => {
    try {
      const [c, links, acts, rel] = await Promise.all([
        crm.records.getContact(id),
        crm.records.contactCompanies(id),
        crm.records.listActivities({ contactId: id }),
        crm.records.related({ contactIds: [id] }),
      ]);
      const ts = await crm.records.listTasks({ contactId: id, dealIds: rel.deals.map((d) => d.id) });
      setContact(c);
      setCompanies(links.filter((l) => l.company));
      setActivities(acts);
      setRelated(rel);
      setTasks(ts.filter((t) => t.status === 'todo').sort((a, b) => String(a.due_date).localeCompare(String(b.due_date))));
      setTasksKey((k) => k + 1);
    } catch (error) {
      console.error(error);
      setContact(null);
    }
  }, [crm.records, id]);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (fn, title) => {
    try {
      await fn();
      if (title) toast({ title });
      await load();
    } catch (error) {
      toast({ variant: 'destructive', title: 'Action refusée', description: error.message });
    }
  };

  const searchCompanies = useCallback((q) => crm.records.listCompanies({ q }), [crm.records]);
  const searchContacts = useCallback((q) => crm.records.listContacts({ q, archived: 'all' }), [crm.records]);
  const linkedIds = useMemo(() => companies.map((l) => l.company.id), [companies]);
  const selfId = useMemo(() => [id], [id]);

  if (contact === undefined) return <CrmShell title="Fiche contact" breadcrumb="CRM › Contacts">{null}</CrmShell>;
  if (contact === null) {
    return (
      <CrmShell title="Contact introuvable" breadcrumb="CRM › Contacts">
        <Link className="text-sm underline" to={crm.path('/contacts')}>Retour aux contacts</Link>
      </CrmShell>
    );
  }
  if (contact.merged_into) {
    return (
      <CrmShell title="Contact fusionné" breadcrumb="CRM › Contacts">
        <p className="text-sm">Ce contact a été fusionné. <Link className="underline" to={crm.path(`/contacts/${contact.merged_into}`)}>Ouvrir la fiche conservée</Link></p>
      </CrmShell>
    );
  }

  const name = contactDisplayName(contact);
  const nextTask = tasks[0];
  const dealOptions = related.deals.map((d) => ({ value: d.id, label: d.name }));
  const address = [[contact.street, contact.street_number].filter(Boolean).join(' '), [contact.postal_code, contact.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');

  const remove = () => {
    if (related.deals.length) {
      toast({ variant: 'destructive', title: 'Suppression refusée', description: 'Ce contact a des transactions : archivez-le.' });
      return;
    }
    if (!window.confirm(`Supprimer définitivement ${name} ?`)) return;
    run(async () => {
      await crm.records.deleteContact(contact.id);
      navigate(crm.path('/contacts'));
    }, 'Contact supprimé');
  };

  return (
    <CrmShell title="Fiche contact" breadcrumb={`CRM › Contacts › ${name}`}>
      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-4">
          <Card>
            <CardContent className="flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0">
                <h2 className="text-lg font-semibold">{name}</h2>
                <div className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
                  {contact.client_type && <span>{crm.label('client_type', contact.client_type)} ·</span>}
                  <Badge variant="secondary">{crm.label('contact_status', contact.status)}</Badge>
                  <span>· {(contact.language || '').toUpperCase()}</span>
                  {contact.owner_id && <span>· Owner : {crm.profileName(contact.owner_id)}</span>}
                  {contact.archived_at && <Badge variant="outline">Archivé le {shortDate(contact.archived_at)}</Badge>}
                  {contact.do_not_contact && <Badge variant="destructive">Ne pas contacter</Badge>}
                </div>
              </div>
              <div className="ml-auto flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => setDialog('edit')}><Pencil className="mr-1.5 h-4 w-4" />Modifier</Button>
                <Button variant="outline" size="sm" onClick={() => setDialog('merge')}><GitMerge className="mr-1.5 h-4 w-4" />Fusionner…</Button>
                <Button variant="outline" size="sm"
                  onClick={() => run(() => crm.records.setContactArchived(contact.id, !contact.archived_at), contact.archived_at ? 'Contact désarchivé' : 'Contact archivé')}>
                  {contact.archived_at ? <><ArchiveRestore className="mr-1.5 h-4 w-4" />Désarchiver</> : <><Archive className="mr-1.5 h-4 w-4" />Archiver</>}
                </Button>
                {crm.isAdmin && (
                  <Button variant="outline" size="sm" onClick={remove} title={related.deals.length ? 'Impossible : transactions liées' : 'Supprimer'}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
                <Button variant="outline" size="sm" onClick={() => setDialog('task')}><ListTodo className="mr-1.5 h-4 w-4" />Tâche</Button>
                <Button size="sm" onClick={() => setDialog('deal')}><Plus className="mr-1.5 h-4 w-4" />Transaction</Button>
              </div>
            </CardContent>
          </Card>

          <Tabs defaultValue="activity">
            <TabsList>
              <TabsTrigger value="activity">Activité</TabsTrigger>
              <TabsTrigger value="deals">Transactions ({related.deals.length})</TabsTrigger>
              <TabsTrigger value="quotes">Devis ({related.quotes.length})</TabsTrigger>
              <TabsTrigger value="tasks">Tâches ({tasks.length})</TabsTrigger>
            </TabsList>
            <TabsContent value="activity">
              <Timeline activities={activities} links={{ contact_id: contact.id }} onChanged={load} />
            </TabsContent>
            <TabsContent value="deals"><DealsTable deals={related.deals} /></TabsContent>
            <TabsContent value="quotes"><QuotesTable quotes={related.quotes} /></TabsContent>
            <TabsContent value="tasks">
              <TaskPanel query={{ contactId: contact.id, dealIds: related.deals.map((d) => d.id) }} links={{ contact_id: contact.id }}
                dealOptions={dealOptions} refreshKey={tasksKey} onChanged={load} />
            </TabsContent>
          </Tabs>
        </div>

        <aside className="space-y-4">
          <InfoCard title="Coordonnées">
            <InfoRow label="E-mail" value={contact.email && <a className="underline" href={`mailto:${contact.email}`}>{contact.email}</a>} />
            <InfoRow label="Téléphone" value={contact.phone && <a className="underline" href={`tel:${contact.phone}`}>{formatPhone(contact.phone)}</a>} />
            <InfoRow label="Adresse" value={address} />
            <InfoRow label="Langue" value={crm.label('language', contact.language)} />
            <InfoRow label="Source" value={crm.label('source', contact.source)} />
            {contact.hubspot_id && <InfoRow label="HubSpot" value={`#${contact.hubspot_id}`} />}
          </InfoCard>
          <InfoCard title="Entreprises liées">
            {companies.length === 0 && <p className="text-sm text-muted-foreground">— aucune —</p>}
            <ul className="space-y-1 text-sm">
              {companies.map(({ company, role }) => (
                <li key={company.id} className="flex items-center gap-2">
                  <Link className="font-medium underline" to={crm.path(`/entreprises/${company.id}`)}>{company.name}</Link>
                  {role && <span className="text-muted-foreground">— {role}</span>}
                  <button type="button" className="ml-auto text-muted-foreground hover:text-destructive" aria-label={`Retirer ${company.name}`}
                    onClick={() => run(() => crm.records.unlinkContactCompany(contact.id, company), 'Lien retiré')}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
            <Button variant="outline" size="sm" className="mt-2" onClick={() => setDialog('link')}>+ Lier une entreprise (rôle)</Button>
          </InfoCard>
          <InfoCard title="Prochaine action">
            {nextTask ? <p className="text-sm">☐ {nextTask.title}{nextTask.due_date ? ` — ${shortDate(nextTask.due_date)}` : ''}</p>
              : <p className="text-sm text-muted-foreground">Aucune tâche ouverte.</p>}
          </InfoCard>
        </aside>
      </div>

      <ContactFormDialog open={dialog === 'edit'} onOpenChange={(o) => setDialog(o ? 'edit' : null)} contact={contact} onSaved={load} />
      <TaskDialog open={dialog === 'task'} onOpenChange={(o) => setDialog(o ? 'task' : null)} links={{ contact_id: contact.id }}
        dealOptions={dealOptions} onSaved={load} />
      <DealCreateDialog open={dialog === 'deal'} onOpenChange={(o) => setDialog(o ? 'deal' : null)} contacts={[contact]}
        company={companies[0]?.company || null} defaultContactId={contact.id} onCreated={(d) => navigate(crm.path(`/transactions/${d.id}`))} />
      <PickRecordDialog open={dialog === 'link'} onOpenChange={(o) => setDialog(o ? 'link' : null)} title="Lier une entreprise"
        search={searchCompanies} excludeIds={linkedIds} withRole confirmLabel="Lier"
        describe={(c) => ({ title: c.name, subtitle: [formatVat(c.vat_number), c.city].filter(Boolean).join(' · ') })}
        onPick={(company, role) => run(async () => {
          await crm.records.linkContactCompany(contact.id, company, role);
          setDialog(null);
        }, 'Entreprise liée')} />
      <PickRecordDialog open={dialog === 'merge'} onOpenChange={(o) => setDialog(o ? 'merge' : null)} title={`Fusionner dans ${name}`}
        description="Le contact choisi sera absorbé : ses transactions, devis, tâches, activités et entreprises passent sur cette fiche, qui est conservée."
        search={searchContacts} excludeIds={selfId} confirmLabel="Fusionner"
        describe={(c) => ({ title: contactDisplayName(c), subtitle: [c.email, formatPhone(c.phone), c.city].filter(Boolean).join(' · ') })}
        onPick={(other) => window.confirm(`Fusionner ${contactDisplayName(other)} dans ${name} ? Cette action est définitive.`) && run(async () => {
          await crm.records.mergeContacts(contact.id, other.id);
          setDialog(null);
        }, 'Contacts fusionnés')} />
    </CrmShell>
  );
};

export default CrmContactPage;
