import CrmSettingsPage from '@/pages/CrmSettingsPage';
import { PREVIEW_CRM_SETTINGS } from '@/lib/crm/previewFixture';

/** Dev-only settings screen fed by the migration seed (no Supabase call). */
const CrmSettingsPreviewPage = () => <CrmSettingsPage preview={PREVIEW_CRM_SETTINGS} />;

export default CrmSettingsPreviewPage;
