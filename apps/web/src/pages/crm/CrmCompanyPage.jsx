import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Archive, ArchiveRestore, Pencil, Plus, X } from 'lucide-react';
import CompanyFormDialog from '@/components/crm/CompanyFormDialog';
import CrmShell from '@/components/crm/CrmShell';
import { useCrm } from '@/components/crm/CrmContext';
import DealCreateDialog from '@/components/crm/DealCreateDialog';
import PickRecordDialog from '@/components/crm/PickRecordDialog';
import { DealsTable, InfoCard, InfoRow, QuotesTable } from '@/components/crm/RecordParts';
import Timeline from '@/components/crm/Timeline';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/use-toast';
import { REAL_CONTACT_KINDS } from '@/lib/crm/activities';
import { formatVat } from '@/lib/crm/companies';
import { contactDisplayName, formatPhone } from '@/lib/crm/contacts';
import { signedTotal } from '@/lib/crm/deals';
import { euro, relativeDays, shortDate } from '@/lib/crm/format';

const Kpi = ({ value, label }) => (
  <Card><CardContent className="p-4"><p className="text-2xl font-semibold">{value}</p><p className="text-sm text-muted-foreground">{label}</p></CardContent></Card>
);

/** Écran 04 – fiche entreprise (CA-ENT-3..5). */
const CrmCompanyPage = () => {
  const { id } = useParams();
  const crm = useCrm();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [company, setCompany] = useState(undefined);
  const [links, setLinks] = useState([]);
  const [activities, setActivities] = useState([]);
  const [related, setRelated] = useState({ deals: [], quotes: [], tasks: [] });
  const [dialog, setDialog] = useState(null);

  const load = useCallback(async () => {
    try {
      const [c, ls] = await Promise.all([crm.records.getCompany(id), crm.records.companyContacts(id)]);
      const valid = ls.filter((l) => l.contact && !l.contact.merged_into);
      const contactIds = valid.map((l) => l.contact.id);
      const [acts, rel] = await Promise.all([
        crm.records.listActivities({ companyId: id, contactIds }),
        crm.records.related({ contactIds, companyId: id }),
      ]);
      setCompany(c);
      setLinks(valid);
      setActivities(acts);
      setRelated(rel);
    } catch (error) {
      console.error(error);
      setCompany(null);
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

  const contacts = useMemo(() => links.map((l) => l.contact), [links]);
  const contactsById = useMemo(() => Object.fromEntries(contacts.map((c) => [c.id, c])), [contacts]);
  const linkedIds = useMemo(() => contacts.map((c) => c.id), [contacts]);
  const searchContacts = useCallback((q) => crm.records.listContacts({ q }), [crm.records]);

  if (company === undefined) return <CrmShell title="Fiche entreprise" breadcrumb="CRM › Entreprises">{null}</CrmShell>;
  if (company === null) {
    return (
      <CrmShell title="Entreprise introuvable" breadcrumb="CRM › Entreprises">
        <Link className="text-sm underline" to={crm.path('/entreprises')}>Retour aux entreprises</Link>
      </CrmShell>
    );
  }

  const lastContact = activities.filter((a) => REAL_CONTACT_KINDS.includes(a.kind)).map((a) => a.occurred_at).sort().pop();
  const address = [[company.street, company.street_number].filter(Boolean).join(' '), [company.postal_code, company.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');

  return (
    <CrmShell title="Fiche entreprise" breadcrumb={`CRM › Entreprises › ${company.name}`}>
      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-4">
          <Card>
            <CardContent className="flex flex-wrap items-center gap-3 p-4">
              <div>
                <h2 className="text-lg font-semibold">{company.name}</h2>
                <div className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
                  {company.type && <span>{crm.label('company_type', company.type)}</span>}
                  {company.vat_number && <span>· {formatVat(company.vat_number)}</span>}
                  {company.owner_id && <span>· Owner : {crm.profileName(company.owner_id)}</span>}
                  {company.archived_at && <Badge variant="outline">Archivée le {shortDate(company.archived_at)}</Badge>}
                </div>
              </div>
              <div className="ml-auto flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => setDialog('edit')}><Pencil className="mr-1.5 h-4 w-4" />Modifier</Button>
                <Button variant="outline" size="sm"
                  onClick={() => run(() => crm.records.setCompanyArchived(company.id, !company.archived_at), company.archived_at ? 'Entreprise désarchivée' : 'Entreprise archivée')}>
                  {company.archived_at ? <><ArchiveRestore className="mr-1.5 h-4 w-4" />Désarchiver</> : <><Archive className="mr-1.5 h-4 w-4" />Archiver</>}
                </Button>
                <Button size="sm" onClick={() => setDialog('deal')} disabled={!contacts.length} title={contacts.length ? '' : 'Liez d\'abord un contact'}>
                  <Plus className="mr-1.5 h-4 w-4" />Transaction
                </Button>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-3 sm:grid-cols-3">
            <Kpi value={related.deals.length} label="Transactions" />
            <Kpi value={euro(signedTotal(related.deals, crm.stageFamily))} label="€ signés HTVA" />
            <Kpi value={lastContact ? relativeDays(lastContact) : '—'} label="Dernier contact" />
          </div>

          <Tabs defaultValue="deals">
            <TabsList>
              <TabsTrigger value="deals">Transactions</TabsTrigger>
              <TabsTrigger value="quotes">Devis</TabsTrigger>
              <TabsTrigger value="activity">Activité</TabsTrigger>
            </TabsList>
            <TabsContent value="deals"><DealsTable deals={related.deals} contactsById={contactsById} /></TabsContent>
            <TabsContent value="quotes"><QuotesTable quotes={related.quotes} /></TabsContent>
            <TabsContent value="activity">
              <Timeline activities={activities} links={{ company_id: company.id }} onChanged={load} />
            </TabsContent>
          </Tabs>
        </div>

        <aside className="space-y-4">
          <InfoCard title="Informations">
            <InfoRow label="N° de TVA" value={formatVat(company.vat_number)} />
            <InfoRow label="Domaine" value={company.domain} />
            <InfoRow label="Adresse" value={address} />
            <InfoRow label="Téléphone" value={formatPhone(company.phone)} />
          </InfoCard>
          <InfoCard title="Contacts liés">
            {contacts.length === 0 && <p className="text-sm text-muted-foreground">— aucun —</p>}
            <ul className="space-y-1 text-sm">
              {links.map(({ contact, role }) => (
                <li key={contact.id} className="flex items-center gap-2">
                  <Link className="font-medium underline" to={crm.path(`/contacts/${contact.id}`)}>{contactDisplayName(contact)}</Link>
                  {role && <span className="text-muted-foreground">— {role}</span>}
                  <button type="button" className="ml-auto text-muted-foreground hover:text-destructive" aria-label={`Retirer ${contactDisplayName(contact)}`}
                    onClick={() => run(() => crm.records.unlinkContactCompany(contact.id, company), 'Lien retiré')}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
            <Button variant="outline" size="sm" className="mt-2" onClick={() => setDialog('link')}>+ Lier un contact</Button>
          </InfoCard>
        </aside>
      </div>

      <CompanyFormDialog open={dialog === 'edit'} onOpenChange={(o) => setDialog(o ? 'edit' : null)} company={company} onSaved={load} />
      <DealCreateDialog open={dialog === 'deal'} onOpenChange={(o) => setDialog(o ? 'deal' : null)} company={company} contacts={contacts} onCreated={(d) => navigate(crm.path(`/transactions/${d.id}`))} />
      <PickRecordDialog open={dialog === 'link'} onOpenChange={(o) => setDialog(o ? 'link' : null)} title="Lier un contact"
        search={searchContacts} excludeIds={linkedIds} withRole confirmLabel="Lier"
        describe={(c) => ({ title: contactDisplayName(c), subtitle: [c.email, formatPhone(c.phone)].filter(Boolean).join(' · ') })}
        onPick={(contact, role) => run(async () => {
          await crm.records.linkContactCompany(contact.id, company, role);
          setDialog(null);
        }, 'Contact lié')} />
    </CrmShell>
  );
};

export default CrmCompanyPage;
