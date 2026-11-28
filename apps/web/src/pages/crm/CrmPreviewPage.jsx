import React, { useMemo } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { CrmProvider } from '@/components/crm/CrmContext';
import { createMemoryRecords } from '@/lib/crm/records';
import { PREVIEW_CRM_RECORDS, PREVIEW_CRM_SETTINGS } from '@/lib/crm/previewFixture';
import CrmSettingsPage from '@/pages/CrmSettingsPage';
import CrmCompaniesPage from '@/pages/crm/CrmCompaniesPage';
import CrmCompanyPage from '@/pages/crm/CrmCompanyPage';
import CrmContactPage from '@/pages/crm/CrmContactPage';
import CrmContactsPage from '@/pages/crm/CrmContactsPage';
import CrmDealPage from '@/pages/crm/CrmDealPage';
import CrmDealsPage from '@/pages/crm/CrmDealsPage';

/** Aperçu dev des écrans 01 à 08 sur données fictives en mémoire (aucun appel Supabase). */
const CrmPreviewPage = () => {
  const records = useMemo(() => createMemoryRecords(PREVIEW_CRM_RECORDS), []);
  return (
    <CrmProvider records={records} base="/dev/crm">
      <Routes>
        <Route path="contacts" element={<CrmContactsPage />} />
        <Route path="contacts/:id" element={<CrmContactPage />} />
        <Route path="entreprises" element={<CrmCompaniesPage />} />
        <Route path="entreprises/:id" element={<CrmCompanyPage />} />
        <Route path="transactions" element={<CrmDealsPage />} />
        <Route path="transactions/:id" element={<CrmDealPage />} />
        <Route path="parametres" element={<CrmSettingsPage preview={PREVIEW_CRM_SETTINGS} />} />
        <Route path="*" element={<Navigate to="contacts" replace />} />
      </Routes>
    </CrmProvider>
  );
};

export default CrmPreviewPage;
