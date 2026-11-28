import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { Helmet } from 'react-helmet';
import { AuthProvider, useAuth } from '@/contexts/SupabaseAuthContext';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { UploadProvider } from '@/contexts/UploadContext';
import { InvitationProvider } from '@/contexts/InvitationContext';
import { Toaster } from '@/components/ui/toaster';
import ErrorBoundary from '@/components/ui/ErrorBoundary';
import LoginPage from '@/pages/LoginPage';
import ResetPasswordPage from '@/pages/ResetPasswordPage';
import DashboardPage from '@/pages/DashboardPage';
import PhotosPage from '@/pages/PhotosPage';
import ProjectDetailPage from '@/pages/ProjectDetailPage';
import ProfilePage from '@/pages/ProfilePage';
import PortfolioPage from '@/pages/PortfolioPage';
import MapPage from '@/pages/MapPage';
import UsersPage from '@/pages/UsersPage';
import SharedGalleryPage from '@/pages/SharedGalleryPage';
import UserManagementPage from '@/pages/UserManagementPage';
import InvitationAcceptancePage from '@/pages/InvitationAcceptancePage';
import LargeFileUploadPage from '@/pages/LargeFileUploadPage';
import HubSpotContactsPage from '@/pages/HubSpotContactsPage';
import HubSpotTestSync from '@/components/hubspot/HubSpotTestSync';
import HubSpotDebugPage from '@/pages/HubSpotDebugPage';
import HubSpotDashboardPage from '@/pages/HubSpotDashboardPage';
import CompanyCamExplorer from '@/pages/CompanyCamExplorer';
import Direct7DebugPage from '@/pages/Direct7DebugPage';
import UploadManager from '@/components/uploads/UploadManager';
import BugHunterPage from '@/pages/BugHunterPage';
import TimeTrackerPage from '@/pages/TimeTrackerPage';
import SprayTrackerPage from '@/pages/SprayTrackerPage';
import MarginsPage from '@/pages/MarginsPage';
import FleetPage from '@/pages/FleetPage';
import CompanyCamProjectDetailPage from '@/pages/CompanyCamProjectDetailPage';
import TresoImportPage from '@/pages/TresoImportPage';
import TresoAValiderPage from '@/pages/TresoAValiderPage';
import TresoDashboardPage from '@/pages/TresoDashboardPage';
import TresoEcheancesPage from '@/pages/TresoEcheancesPage';
import TresoParametresPage from '@/pages/TresoParametresPage';
import CrmSettingsPage from '@/pages/CrmSettingsPage';
import { CrmProvider } from '@/components/crm/CrmContext';
import CrmContactsPage from '@/pages/crm/CrmContactsPage';
import CrmContactPage from '@/pages/crm/CrmContactPage';
import CrmCompaniesPage from '@/pages/crm/CrmCompaniesPage';
import CrmCompanyPage from '@/pages/crm/CrmCompanyPage';
import CrmDealsPage from '@/pages/crm/CrmDealsPage';
import CrmDealPage from '@/pages/crm/CrmDealPage';
import CrmQuotesPage from '@/pages/crm/CrmQuotesPage';
import CrmQuotePage from '@/pages/crm/CrmQuotePage';
import CrmQuotePreviewPage from '@/pages/crm/CrmQuotePreviewPage';
import CrmTemplatesPage from '@/pages/crm/CrmTemplatesPage';
import CrmQuoteDossierPage from '@/pages/crm/CrmQuoteDossierPage';
import CrmFollowUpsPage from '@/pages/crm/CrmFollowUpsPage';
import CrmDashboardPage from '@/pages/crm/CrmDashboardPage';
import { CRM_ADMIN_ROLES, CRM_ROLES, TREASURY_ROLES } from '@/lib/roles';
import { Button } from '@/components/ui/button';
const devRoutes = import.meta.env.DEV
  ? [
      { path: '/dev/photo-preview', Page: React.lazy(() => import('@/pages/PhotoPreviewPage')) },
      { path: '/dev/v116', Page: React.lazy(() => import('@/pages/V116PreviewPage')) },
      { path: '/dev/treso-import', Page: React.lazy(() => import('@/pages/TresoImportPreviewPage')) },
      { path: '/dev/treso-a-valider', Page: React.lazy(() => import('@/pages/TresoAValiderPreviewPage')) },
      { path: '/dev/treso', Page: React.lazy(() => import('@/pages/TresoDashboardPreviewPage')) },
      { path: '/dev/treso-whatif', Page: React.lazy(() => import('@/pages/TresoWhatIfPreviewPage')) },
      { path: '/dev/treso-echeances', Page: React.lazy(() => import('@/pages/TresoEcheancesPreviewPage')) },
      { path: '/dev/treso-parametres', Page: React.lazy(() => import('@/pages/TresoParametresPreviewPage')) },
      { path: '/dev/treso-access', Page: React.lazy(() => import('@/pages/TresoAccessPreviewPage')) },
      { path: '/dev/crm-parametres', Page: React.lazy(() => import('@/pages/CrmSettingsPreviewPage')) },
      { path: '/dev/crm/*', Page: React.lazy(() => import('@/pages/crm/CrmPreviewPage')) },
      { path: '/dev/dashboard-margin', Page: React.lazy(() => import('@/pages/DashboardMarginPreviewPage')) },
    ]
  : [];

const PrivateRoute = ({ children }) => {
  const { user, loading, connectionError } = useAuth();
  
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  if (connectionError) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-4 text-center">
        <div className="text-red-500 mb-4 text-xl">Connection Error</div>
        <p className="mb-4">Unable to verify authentication status.</p>
        <Button variant="plain" size="auto" 
          onClick={() => window.location.reload()}
          className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700"
        >
          Retry
        </Button>
      </div>
    );
  }
  
  return user ? children : <Navigate to="/login" />;
};

const PublicRoute = ({ children }) => {
  const { user, loading } = useAuth();
  
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }
  
  return user ? <Navigate to="/dashboard" /> : children;
};

const MEMBER_ALLOWED_PREFIXES = [
  '/dashboard',
  '/map',
  '/photos',
  '/time-tracker',
  '/spray-tracker',
  '/fleet',
  '/profile',
  '/project/',
  '/project-cc/',
  '/share/',
];

const isMemberAllowedPath = (pathname) => {
  if (pathname === '/') return true;
  return MEMBER_ALLOWED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix)
  );
};

/** Restricts a route to specific roles. Redirects unauthorized users to /dashboard. */
const RoleRoute = ({ children, allowedRoles }) => {
  const { user, loading, connectionError } = useAuth();
  const location = useLocation();
  const [role, setRole] = React.useState(null);
  const [roleLoading, setRoleLoading] = React.useState(true);

  React.useEffect(() => {
    let cancelled = false;

    const loadRole = async () => {
      if (!user) {
        if (!cancelled) {
          setRole(null);
          setRoleLoading(false);
        }
        return;
      }

      setRoleLoading(true);
      const { supabase } = await import('@/lib/customSupabaseClient');
      const { data } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', user.id)
        .single();

      if (!cancelled) {
        setRole(data?.role ?? null);
        setRoleLoading(false);
      }
    };

    loadRole();
    return () => {
      cancelled = true;
    };
  }, [user]);

  if (loading || roleLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  if (connectionError) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-4 text-center">
        <div className="text-red-500 mb-4 text-xl">Connection Error</div>
        <p className="mb-4">Unable to verify authentication status.</p>
        <Button variant="plain" size="auto" 
          onClick={() => window.location.reload()}
          className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700"
        >
          Retry
        </Button>
      </div>
    );
  }

  if (!user) return <Navigate to="/login" />;

  if (allowedRoles && !allowedRoles.includes(role)) {
    return <Navigate to="/dashboard" replace />;
  }

  // Member/Viewer: block deep-links to tools/marketing/debug
  if ((role === 'Member' || role === 'Viewer') && !isMemberAllowedPath(location.pathname)) {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
};

function AppRoutes() {
  const { user } = useAuth();

  return (
    <Router>
      <Helmet>
        <title>Novakleen - Project Management</title>
        <meta name="description" content="Professional cleaning service project management system for Novakleen" />
      </Helmet>
      <ErrorBoundary>
        <Routes>
          <Route path="/login" element={<PublicRoute><LoginPage /></PublicRoute>} />
          <Route path="/signup" element={<Navigate to="/login" />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          
          <Route path="/invitations/:token" element={<InvitationAcceptancePage />} />
          
          <Route path="/dashboard" element={<PrivateRoute><DashboardPage /></PrivateRoute>} />
          <Route path="/photos" element={<PrivateRoute><PhotosPage /></PrivateRoute>} />
          <Route path="/map" element={<PrivateRoute><MapPage /></PrivateRoute>} />
          <Route path="/users" element={<RoleRoute allowedRoles={['Admin']}><UsersPage /></RoleRoute>} />
          <Route path="/admin/users" element={<RoleRoute allowedRoles={['Admin']}><UserManagementPage /></RoleRoute>} />
          <Route path="/project/:id" element={<PrivateRoute><ProjectDetailPage /></PrivateRoute>} />
          <Route path="/project-cc/:ccId" element={<PrivateRoute><CompanyCamProjectDetailPage /></PrivateRoute>} />
          <Route path="/portfolio" element={<RoleRoute allowedRoles={['Admin', 'Manager']}><PortfolioPage /></RoleRoute>} />
          <Route path="/profile" element={<PrivateRoute><ProfilePage /></PrivateRoute>} />
          
          <Route path="/upload-large" element={<RoleRoute allowedRoles={['Admin', 'Manager']}><LargeFileUploadPage /></RoleRoute>} />

          <Route path="/crm-hubspot" element={<RoleRoute allowedRoles={['Admin', 'Manager']}><HubSpotContactsPage /></RoleRoute>} />
          <Route path="/hubspot-test" element={<RoleRoute allowedRoles={['Admin', 'Manager']}><HubSpotTestSync /></RoleRoute>} />
          <Route path="/hubspot-debug" element={<RoleRoute allowedRoles={['Admin', 'Manager']}><HubSpotDebugPage /></RoleRoute>} />
          <Route path="/hubspot-dashboard" element={<RoleRoute allowedRoles={['Admin', 'Manager']}><HubSpotDashboardPage /></RoleRoute>} />
          
          {/* Note: The CompanyCam Explorer has been refactored into a full Project Manager */}
          <Route path="/companycam-explorer" element={<RoleRoute allowedRoles={['Admin', 'Manager']}><CompanyCamExplorer /></RoleRoute>} />
          
          <Route path="/direct7-debug" element={<RoleRoute allowedRoles={['Admin', 'Manager']}><Direct7DebugPage /></RoleRoute>} />

          <Route path="/bug-hunter" element={<RoleRoute allowedRoles={['Admin', 'Manager']}><BugHunterPage /></RoleRoute>} />

          <Route path="/time-tracker" element={<PrivateRoute><TimeTrackerPage /></PrivateRoute>} />
          <Route path="/spray-tracker" element={<PrivateRoute><SprayTrackerPage /></PrivateRoute>} />
          <Route path="/fleet" element={<PrivateRoute><FleetPage /></PrivateRoute>} />
          <Route path="/fleet/:section" element={<PrivateRoute><FleetPage /></PrivateRoute>} />
          <Route path="/fleet/:section/:id" element={<PrivateRoute><FleetPage /></PrivateRoute>} />
          <Route path="/margins" element={<RoleRoute allowedRoles={['Admin', 'Manager']}><MarginsPage /></RoleRoute>} />
          <Route path="/tresorerie" element={<RoleRoute allowedRoles={TREASURY_ROLES}><TresoDashboardPage /></RoleRoute>} />
          <Route path="/tresorerie/import" element={<RoleRoute allowedRoles={TREASURY_ROLES}><TresoImportPage /></RoleRoute>} />
          <Route path="/tresorerie/a-valider" element={<RoleRoute allowedRoles={TREASURY_ROLES}><TresoAValiderPage /></RoleRoute>} />
          <Route path="/tresorerie/echeances" element={<RoleRoute allowedRoles={TREASURY_ROLES}><TresoEcheancesPage /></RoleRoute>} />
          <Route path="/tresorerie/parametres" element={<RoleRoute allowedRoles={TREASURY_ROLES}><TresoParametresPage /></RoleRoute>} />
          <Route path="/crm/parametres" element={<RoleRoute allowedRoles={CRM_ADMIN_ROLES}><CrmSettingsPage /></RoleRoute>} />
          <Route path="/crm" element={<Navigate to="/crm/contacts" replace />} />
          <Route path="/crm/contacts" element={<RoleRoute allowedRoles={CRM_ROLES}><CrmProvider><CrmContactsPage /></CrmProvider></RoleRoute>} />
          <Route path="/crm/contacts/:id" element={<RoleRoute allowedRoles={CRM_ROLES}><CrmProvider><CrmContactPage /></CrmProvider></RoleRoute>} />
          <Route path="/crm/entreprises" element={<RoleRoute allowedRoles={CRM_ROLES}><CrmProvider><CrmCompaniesPage /></CrmProvider></RoleRoute>} />
          <Route path="/crm/entreprises/:id" element={<RoleRoute allowedRoles={CRM_ROLES}><CrmProvider><CrmCompanyPage /></CrmProvider></RoleRoute>} />
          <Route path="/crm/transactions" element={<RoleRoute allowedRoles={CRM_ROLES}><CrmProvider><CrmDealsPage /></CrmProvider></RoleRoute>} />
          <Route path="/crm/transactions/:id" element={<RoleRoute allowedRoles={CRM_ROLES}><CrmProvider><CrmDealPage /></CrmProvider></RoleRoute>} />
          <Route path="/crm/devis" element={<RoleRoute allowedRoles={CRM_ROLES}><CrmProvider><CrmQuotesPage /></CrmProvider></RoleRoute>} />
          <Route path="/crm/devis/:id" element={<RoleRoute allowedRoles={CRM_ROLES}><CrmProvider><CrmQuotePage /></CrmProvider></RoleRoute>} />
          <Route path="/crm/devis/:id/apercu" element={<RoleRoute allowedRoles={CRM_ROLES}><CrmProvider><CrmQuotePreviewPage /></CrmProvider></RoleRoute>} />
          <Route path="/crm/devis/:id/dossier" element={<RoleRoute allowedRoles={CRM_ROLES}><CrmProvider><CrmQuoteDossierPage /></CrmProvider></RoleRoute>} />
          <Route path="/crm/relances" element={<RoleRoute allowedRoles={CRM_ROLES}><CrmProvider><CrmFollowUpsPage /></CrmProvider></RoleRoute>} />
          <Route path="/crm/tableau-de-bord" element={<RoleRoute allowedRoles={CRM_ROLES}><CrmProvider><CrmDashboardPage /></CrmProvider></RoleRoute>} />
          <Route path="/crm/modeles" element={<RoleRoute allowedRoles={CRM_ROLES}><CrmProvider><CrmTemplatesPage /></CrmProvider></RoleRoute>} />
          
          <Route path="/share/:shareId" element={<SharedGalleryPage />} />
          {devRoutes.map(({ path, Page }) => (
            <Route
              key={path}
              path={path}
              element={(
                <React.Suspense fallback={null}>
                  <Page />
                </React.Suspense>
              )}
            />
          ))}
          
          <Route path="/" element={<Navigate to="/dashboard" />} />
        </Routes>
      </ErrorBoundary>
      <Toaster />
      {user && <UploadManager />}
    </Router>
  );
}

function App() {
  return (
    <ThemeProvider>
      <ErrorBoundary>
        <AuthProvider>
          <InvitationProvider>
            <UploadProvider>
              <AppRoutes />
            </UploadProvider>
          </InvitationProvider>
        </AuthProvider>
      </ErrorBoundary>
    </ThemeProvider>
  );
}

export default App;