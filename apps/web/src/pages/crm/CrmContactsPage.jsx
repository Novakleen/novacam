import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import ContactFormDialog from '@/components/crm/ContactFormDialog';
import CrmShell from '@/components/crm/CrmShell';
import { useCrm } from '@/components/crm/CrmContext';
import { ListSelect } from '@/components/crm/FormBits';
import { shortDate } from '@/lib/crm/format';
import RecordList from '@/components/crm/RecordList';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { daysWithoutContact } from '@/lib/crm/alerts';
import { contactDisplayName, formatPhone } from '@/lib/crm/contacts';
import { ARCHIVE_OPTIONS } from '@/lib/crm/views';

/** Écran 01 – liste des contacts (CA-CON-1..4, CA-REC-1/3/4/5). */
const CrmContactsPage = () => {
  const crm = useCrm();
  const navigate = useNavigate();
  const [filters, setFilters] = useState({});
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    crm.records.listContacts(filters)
      .then((r) => !cancelled && setRows(r))
      .catch(() => !cancelled && setRows([]))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [filters, crm.records]);

  const columns = useMemo(() => [
    { key: 'name', label: 'Nom', value: contactDisplayName, render: (r) => <span className="font-medium">{contactDisplayName(r)}</span> },
    { key: 'email', label: 'E-mail', value: (r) => r.email || '' },
    { key: 'phone', label: 'Téléphone', value: (r) => formatPhone(r.phone), render: (r) => <span className="whitespace-nowrap">{formatPhone(r.phone)}</span> },
    { key: 'client_type', label: 'Type de client', value: (r) => crm.label('client_type', r.client_type) },
    { key: 'status', label: 'Statut', value: (r) => crm.label('contact_status', r.status),
      render: (r) => <Badge variant="secondary">{crm.label('contact_status', r.status)}</Badge> },
    { key: 'language', label: 'Langue', value: (r) => (r.language || '').toUpperCase() },
    { key: 'source', label: 'Source', value: (r) => crm.label('source', r.source) },
    { key: 'owner', label: 'Owner', value: (r) => crm.profileName(r.owner_id) },
    { key: 'last_activity', label: 'Dernière activité', value: (r) => (r.last_real_contact_at ? String(daysWithoutContact(r)) : ''),
      render: (r) => (r.last_real_contact_at ? <span title="Jours depuis le dernier contact réel (note de contact, appel, e-mail, SMS, WhatsApp)">{daysWithoutContact(r)} j</span> : <span className="text-muted-foreground">—</span>) },
    { key: 'address', label: 'Adresse', value: (r) => [[r.street, r.street_number].filter(Boolean).join(' '), [r.postal_code, r.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') },
    { key: 'city', label: 'Commune', value: (r) => r.city || '' },
    { key: 'created_at', label: 'Créé le', value: (r) => shortDate(r.created_at) },
  ], [crm]);

  const setFilter = useCallback((key) => (value) => setFilters((f) => ({ ...f, [key]: value })), []);

  const filterControls = (
    <>
      <ListSelect ariaLabel="Type" className="h-9 w-40" value={filters.client_type} options={crm.options('client_type')} allLabel="Type : tous" onChange={setFilter('client_type')} />
      <ListSelect ariaLabel="Statut" className="h-9 w-40" value={filters.status} options={crm.options('contact_status')} allLabel="Statut : tous" onChange={setFilter('status')} />
      <ListSelect ariaLabel="Langue" className="h-9 w-36" value={filters.language} options={crm.options('language')} allLabel="Langue : toutes" onChange={setFilter('language')} />
      <ListSelect ariaLabel="Source" className="h-9 w-40" value={filters.source} options={crm.options('source')} allLabel="Source : toutes" onChange={setFilter('source')} />
      <ListSelect ariaLabel="Owner" className="h-9 w-40" value={filters.owner_id} options={crm.owners} allLabel="Owner : tous" onChange={setFilter('owner_id')} />
      <ListSelect ariaLabel="Archivage" className="h-9 w-44" value={filters.archived} options={ARCHIVE_OPTIONS} allLabel="Actifs" onChange={setFilter('archived')} />
    </>
  );

  return (
    <CrmShell title="Contacts" breadcrumb="CRM › Contacts"
      actions={<Button onClick={() => setCreateOpen(true)}><Plus className="mr-1.5 h-4 w-4" />Nouveau contact</Button>}>
      <RecordList object="contacts" columns={columns} defaultColumns={['name', 'email', 'phone', 'client_type', 'status', 'language', 'source', 'owner', 'last_activity']}
        rows={rows} loading={loading} filters={filters} onFiltersChange={setFilters} filterControls={filterControls}
        rowHref={(r) => crm.path(`/contacts/${r.id}`)} exportName="contacts" emptyText="Aucun contact." />
      <ContactFormDialog open={createOpen} onOpenChange={setCreateOpen} onSaved={(c) => navigate(crm.path(`/contacts/${c.id}`))} />
    </CrmShell>
  );
};

export default CrmContactsPage;
