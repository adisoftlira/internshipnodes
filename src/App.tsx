import { useCallback, useEffect, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate, type Location } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { ProtectedAdminRoute } from './components/ProtectedAdminRoute';
import { ToastProvider } from './components/ui';
import { AuthProvider } from './lib/AuthContext';
import { HomePage } from './pages/HomePage';
import { InternshipsPage } from './pages/InternshipsPage';
import { LoginPage } from './pages/LoginPage';
import { SignupPage } from './pages/SignupPage';
import { EmailConfirmationPage } from './pages/EmailConfirmationPage';
import { DashboardPage } from './pages/DashboardPage';
import { OrganizationDashboardPage } from './pages/OrganizationDashboardPage';
import { LogbookPage } from './pages/LogbookPage';
import { SkillsPage } from './pages/SkillsPage';
import { CvPage } from './pages/CvPage';
import { ReportPage } from './pages/ReportPage';
import { EventsPage } from './pages/EventsPage';
import { ResourcesPage } from './pages/ResourcesPage';
import { AdminPage } from './pages/AdminPage';
import { UnauthorizedPage } from './pages/UnauthorizedPage';
import { PrivacyPage, TermsPage } from './pages/PolicyPages';
import { ProfilePage } from './pages/ProfilePage';
import { NotificationsPage } from './pages/NotificationsPage';
import { CoordinatorDashboardPage } from './pages/CoordinatorDashboardPage';
import { UniversitySupervisionPage } from './pages/UniversitySupervisionPage';
import { InstitutionConfigurationPage } from './pages/InstitutionConfigurationPage';
import { AboutPage, ContactPage } from './pages/AboutContactPages';
import { AssessmentsPage, DeadlineCalendarPage, InsightsPage, InstitutionsPage, PlacementDetailPage, StudentDirectoryPage } from './pages/PlacementExtensions';

type RouteState = { backgroundLocation?: Location; from?: string; modalHistoryEntry?: boolean } | null;
const fallbackBackgroundLocation: Location = { pathname: '/', search: '', hash: '', state: null, key: 'default' };

function AuthModal({ children, backgroundLocation }: { children: ReactNode; backgroundLocation?: Location }) {
  const navigate = useNavigate();
  const location = useLocation();
  const returnFromModal = useCallback(() => {
    if ((location.state as RouteState)?.modalHistoryEntry) navigate(-1);
    else navigate(backgroundLocation || '/', { replace: true, state: null });
  }, [backgroundLocation, location.state, navigate]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') returnFromModal(); };
    document.addEventListener('keydown', closeOnEscape);
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener('keydown', closeOnEscape); };
  }, [returnFromModal]);

  return (
    <div className="auth-modal" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) returnFromModal(); }}>
      <div className="auth-modal__panel" role="dialog" aria-modal="true" aria-label={location.pathname === '/signup' ? 'Create an account' : 'Sign in'}>
        <button className="auth-modal__close" type="button" aria-label="Close" onClick={returnFromModal}>×</button>
        {children}
      </div>
    </div>
  );
}

function AppRoutes() {
  const location = useLocation();
  const routeState = location.state as RouteState;
  const historyState = typeof window !== 'undefined' ? window.history.state?.usr as RouteState : null;
  const backgroundLocation = routeState?.backgroundLocation || historyState?.backgroundLocation;
  const modalRequested = new URLSearchParams(location.search).get('modal') === '1';
  const isAuthRoute = location.pathname === '/login' || location.pathname === '/signup';
  const routeLocation = backgroundLocation || (isAuthRoute ? fallbackBackgroundLocation : location);
  const modalUrl = new URLSearchParams(location.search);
  modalUrl.set('modal', '1');
  const authModalPath = `${location.pathname}?${modalUrl.toString()}`;

  return (
    <>
      <AppShell>
        <Routes location={routeLocation} key={`${routeLocation.pathname}${routeLocation.search}`}>
              <Route path="/" element={<HomePage />} />
              <Route path="/about" element={<AboutPage />} />
              <Route path="/contact" element={<ContactPage />} />
              <Route path="/internships" element={<InternshipsPage />} />
              <Route path="/internships/:id" element={<PlacementDetailPage />} />
              <Route path="/deadlines" element={<DeadlineCalendarPage />} />
              <Route path="/institutions" element={<InstitutionsPage />} />
              <Route path="/students" element={<StudentDirectoryPage />} />
              <Route path="/insights" element={<InsightsPage />} />
              <Route path="/login" element={<Navigate to={authModalPath} replace state={routeState} />} />
              <Route path="/signup" element={<Navigate to={authModalPath} replace state={routeState} />} />
              <Route path="/terms" element={<TermsPage />} />
              <Route path="/privacy" element={<PrivacyPage />} />
              <Route path="/auth/callback" element={<EmailConfirmationPage />} />
              <Route path="/admin/login" element={<Navigate to="/login?modal=1" replace />} />
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/profile" element={<ProfilePage />} />
              <Route path="/notifications" element={<NotificationsPage />} />
              <Route path="/organization" element={<OrganizationDashboardPage />} />
              <Route path="/coordinator" element={<CoordinatorDashboardPage />} />
              <Route path="/supervision" element={<UniversitySupervisionPage />} />
              <Route path="/institution-admin" element={<InstitutionConfigurationPage />} />
              <Route path="/assessments" element={<AssessmentsPage />} />
              <Route path="/logbook" element={<LogbookPage />} />
              <Route path="/skills" element={<SkillsPage />} />
              <Route path="/cv" element={<CvPage />} />
              <Route path="/report" element={<ReportPage />} />
              <Route path="/events" element={<EventsPage />} />
              <Route path="/resources" element={<ResourcesPage />} />
              <Route path="/unauthorized" element={<UnauthorizedPage />} />
              <Route path="/admin/*" element={<ProtectedAdminRoute><AdminPage /></ProtectedAdminRoute>} />
              <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AppShell>
      {isAuthRoute && !modalRequested && <Navigate to={authModalPath} replace state={routeState} />}
      {modalRequested && location.pathname === '/login' && <AuthModal key={`${location.pathname}${location.search}`} backgroundLocation={backgroundLocation}><LoginPage /></AuthModal>}
      {modalRequested && location.pathname === '/signup' && <AuthModal key={`${location.pathname}${location.search}`} backgroundLocation={backgroundLocation}><SignupPage /></AuthModal>}
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
