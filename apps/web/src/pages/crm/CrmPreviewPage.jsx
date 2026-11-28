import React, { useMemo } from 'react';
import { Navigate, Route, Routes, useSearchParams } from 'react-router-dom';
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
import CrmQuotePage from '@/pages/crm/CrmQuotePage';
import CrmQuotePreviewPage from '@/pages/crm/CrmQuotePreviewPage';
import CrmQuotesPage from '@/pages/crm/CrmQuotesPage';
import CrmTemplatesPage from '@/pages/crm/CrmTemplatesPage';
import CrmQuoteDossierPage from '@/pages/crm/CrmQuoteDossierPage';
import CrmFollowUpsPage from '@/pages/crm/CrmFollowUpsPage';
import CrmDashboardPage from '@/pages/crm/CrmDashboardPage';

/** Aperçu dev des écrans 01 à 16 sur données fictives en mémoire (aucun appel Supabase). */
const CrmPreviewPage = () => {
  // ?as=p2 : vue « commercial » (non admin) pour vérifier les écrans en lecture seule.
  const [params] = useSearchParams();
  const as = params.get('as');
  const records = useMemo(() => createMemoryRecords({ ...PREVIEW_CRM_RECORDS, userId: as || PREVIEW_CRM_RECORDS.userId }), [as]);
  return (
    <CrmProvider records={records} base="/dev/crm">
      <Routes>
        <Route path="contacts" element={<CrmContactsPage />} />
        <Route path="contacts/:id" element={<CrmContactPage />} />
        <Route path="entreprises" element={<CrmCompaniesPage />} />
        <Route path="entreprises/:id" element={<CrmCompanyPage />} />
        <Route path="transactions" element={<CrmDealsPage />} />
        <Route path="transactions/:id" element={<CrmDealPage />} />
        <Route path="devis" element={<CrmQuotesPage />} />
        <Route path="devis/:id" element={<CrmQuotePage />} />
        <Route path="devis/:id/apercu" element={<CrmQuotePreviewPage />} />
        <Route path="devis/:id/dossier" element={<CrmQuoteDossierPage />} />
        <Route path="relances" element={<CrmFollowUpsPage />} />
        <Route path="tableau-de-bord" element={<CrmDashboardPage />} />
        <Route path="modeles" element={<CrmTemplatesPage />} />
        <Route path="parametres" element={<CrmSettingsPage preview={PREVIEW_CRM_SETTINGS} />} />
        <Route path="*" element={<Navigate to="contacts" replace />} />
      </Routes>
    </CrmProvider>
  );
};

export default CrmPreviewPage;
