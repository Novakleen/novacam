import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import CompanyFormDialog from '@/components/crm/CompanyFormDialog';
import CrmShell from '@/components/crm/CrmShell';
import { useCrm } from '@/components/crm/CrmContext';
import { ListSelect } from '@/components/crm/FormBits';
import { shortDate } from '@/lib/crm/format';
import RecordList from '@/components/crm/RecordList';
import { Button } from '@/components/ui/button';
import { companyAggregates, formatVat } from '@/lib/crm/companies';
import { euro } from '@/lib/crm/format';
import { formatPhone } from '@/lib/crm/contacts';
import { ARCHIVE_OPTIONS } from '@/lib/crm/views';

/** Écran 02 – liste des entreprises (CA-ENT-1/2, CA-REC-3/4/5). */
const CrmCompaniesPage = () => {
  const crm = useCrm();
  const navigate = useNavigate();
  const [filters, setFilters] = useState({});
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [stats, setStats] = useState({});

  useEffect(() => {
    crm.records.companyStats()
      .then(({ links, deals }) => setStats(companyAggregates(links, deals, crm.stageFamily)))
      .catch(() => setStats({}));
  }, [crm.records, crm.stageFamily]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    crm.records.listCompanies(filters)
      .then((r) => !cancelled && setRows(r))
      .catch(() => !cancelled && setRows([]))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [filters, crm.records]);

  const columns = useMemo(() => [
    { key: 'name', label: 'Nom', value: (r) => r.name, render: (r) => <span className="font-medium">{r.name}</span> },
    { key: 'type', label: 'Type', value: (r) => crm.label('company_type', r.type) },
    { key: 'vat_number', label: 'N° de TVA', value: (r) => formatVat(r.vat_number) },
    { key: 'city', label: 'Commune', value: (r) => [r.postal_code, r.city].filter(Boolean).join(' ') },
    { key: 'domain', label: 'Domaine', value: (r) => r.domain || '' },
    { key: 'phone', label: 'Téléphone', value: (r) => formatPhone(r.phone) },
    { key: 'owner', label: 'Owner', value: (r) => crm.profileName(r.owner_id) },
    { key: 'contacts_count', label: 'Contacts', value: (r) => String(stats[r.id]?.contacts ?? 0) },
    { key: 'deals_count', label: 'Transactions', value: (r) => String(stats[r.id]?.deals ?? 0) },
    { key: 'signed_ht', label: '€ signés HTVA', value: (r) => (stats[r.id]?.signed ?? 0).toFixed(2), render: (r) => euro(stats[r.id]?.signed ?? 0) },
    { key: 'created_at', label: 'Créée le', value: (r) => shortDate(r.created_at) },
  ], [crm, stats]);

  const setFilter = useCallback((key) => (value) => setFilters((f) => ({ ...f, [key]: value })), []);

  return (
    <CrmShell title="Entreprises" breadcrumb="CRM › Entreprises"
      actions={<Button onClick={() => setCreateOpen(true)}><Plus className="mr-1.5 h-4 w-4" />Nouvelle entreprise</Button>}>
      <RecordList object="companies" columns={columns} defaultColumns={['name', 'type', 'vat_number', 'city', 'contacts_count', 'deals_count', 'signed_ht', 'owner']}
        rows={rows} loading={loading} filters={filters} onFiltersChange={setFilters}
        filterControls={(
          <>
            <ListSelect ariaLabel="Type" className="h-9 w-44" value={filters.type} options={crm.options('company_type')} allLabel="Type : tous" onChange={setFilter('type')} />
            <ListSelect ariaLabel="Owner" className="h-9 w-40" value={filters.owner_id} options={crm.owners} allLabel="Owner : tous" onChange={setFilter('owner_id')} />
            <ListSelect ariaLabel="Archivage" className="h-9 w-44" value={filters.archived} options={ARCHIVE_OPTIONS} allLabel="Actives" onChange={setFilter('archived')} />
          </>
        )}
        rowHref={(r) => crm.path(`/entreprises/${r.id}`)} exportName="entreprises" emptyText="Aucune entreprise." />
      <CompanyFormDialog open={createOpen} onOpenChange={setCreateOpen} onSaved={(c) => navigate(crm.path(`/entreprises/${c.id}`))} />
    </CrmShell>
  );
};

export default CrmCompaniesPage;
