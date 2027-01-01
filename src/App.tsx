import { lazy, Suspense, useCallback, useEffect, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate, type Location } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { RouteErrorBoundary } from './components/RouteErrorBoundary';
import { ScrollRevealObserver } from './components/ScrollRevealObserver';
import { ProtectedAdminRoute } from './components/ProtectedAdminRoute';
import { ToastProvider } from './components/ui';
import { AuthProvider } from './lib/AuthContext';
import { OfflineProvider } from './lib/OfflineContext';
import { TooltipProvider } from './components/ui/tooltip';
import { Toaster } from './components/ui/sonner';
import { PwaStatus } from './components/pwa/PwaStatus';

const HomePage = lazy(() => import('./pages/HomePage').then((module) => ({ default: module.HomePage })));
const InternshipsPage = lazy(() => import('./pages/InternshipsPage').then((module) => ({ default: module.InternshipsPage })));
const LoginPage = lazy(() => import('./pages/LoginPage').then((module) => ({ default: module.LoginPage })));
const SignupPage = lazy(() => import('./pages/SignupPage').then((module) => ({ default: module.SignupPage })));
const EmailConfirmationPage = lazy(() => import('./pages/EmailConfirmationPage').then((module) => ({ default: module.EmailConfirmationPage })));
const NewsletterPage = lazy(() => import('./pages/NewsletterPage').then((module) => ({ default: module.NewsletterPage })));
const DashboardPage = lazy(() => import('./pages/DashboardPage').then((module) => ({ default: module.DashboardPage })));
const OrganizationDashboardPage = lazy(() => import('./pages/OrganizationDashboardPage').then((module) => ({ default: module.OrganizationDashboardPage })));
const StudentDocumentsPage = lazy(() => import('./pages/StudentDocumentsPage').then((module) => ({ default: module.StudentDocumentsPage })));
const StudentServiceRequestsPage = lazy(() => import('./pages/StudentServiceRequestsPage').then((module) => ({ default: module.StudentServiceRequestsPage })));
const StudentServiceRequestDetailsPage = lazy(() => import('./pages/StudentServiceRequestsPage').then((module) => ({ default: module.StudentServiceRequestDetailsPage })));
const HostPlacementRequestPage = lazy(() => import('./pages/HostPlacementRequestPage').then((module) => ({ default: module.HostPlacementRequestPage })));
const LogbookPage = lazy(() => import('./pages/LogbookPage').then((module) => ({ default: module.LogbookPage })));
const SkillsPage = lazy(() => import('./pages/SkillsPage').then((module) => ({ default: module.SkillsPage })));
const CvPage = lazy(() => import('./pages/CvPage').then((module) => ({ default: module.CvPage })));
const ReportPage = lazy(() => import('./pages/ReportPage').then((module) => ({ default: module.ReportPage })));
const EventsPage = lazy(() => import('./pages/EventsPage').then((module) => ({ default: module.EventsPage })));
const ResourcesPage = lazy(() => import('./pages/ResourcesPage').then((module) => ({ default: module.ResourcesPage })));
const AdminDashboardApp = lazy(() => import('./admin-dashboard/AdminDashboardApp'));
const UnauthorizedPage = lazy(() => import('./pages/UnauthorizedPage').then((module) => ({ default: module.UnauthorizedPage })));
const PrivacyPage = lazy(() => import('./pages/PolicyPages').then((module) => ({ default: module.PrivacyPage })));
const TermsPage = lazy(() => import('./pages/PolicyPages').then((module) => ({ default: module.TermsPage })));
const LegalPoliciesPage = lazy(() => import('./pages/LegalPoliciesPage').then((module) => ({ default: module.PublicLegalPoliciesPage })));
const LegalPolicyPage = lazy(() => import('./pages/LegalPoliciesPage').then((module) => ({ default: module.PublicLegalPolicyPage })));
const ProfilePage = lazy(() => import('./pages/ProfilePage').then((module) => ({ default: module.ProfilePage })));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage').then((module) => ({ default: module.NotificationsPage })));
const CoordinatorDashboardPage = lazy(() => import('./pages/CoordinatorDashboardPage').then((module) => ({ default: module.CoordinatorDashboardPage })));
const InstitutionDashboardPage = lazy(() => import('./pages/InstitutionDashboardPage').then((module) => ({ default: module.InstitutionDashboardPage })));
const UniversitySupervisionPage = lazy(() => import('./pages/UniversitySupervisionPage').then((module) => ({ default: module.UniversitySupervisionPage })));
const InstitutionConfigurationPage = lazy(() => import('./pages/InstitutionConfigurationPage').then((module) => ({ default: module.InstitutionConfigurationPage })));
const AboutPage = lazy(() => import('./pages/AboutContactPages').then((module) => ({ default: module.AboutPage })));
const FeaturesPage = lazy(() => import('./pages/FeaturesPage').then((module) => ({ default: module.FeaturesPage })));
const CmsSections = lazy(() => import('./components/CmsSections').then((module) => ({ default: module.CmsSections })));
const ContactPage = lazy(() => import('./pages/AboutContactPages').then((module) => ({ default: module.ContactPage })));
const AssessmentsPage = lazy(() => import('./pages/PlacementExtensions').then((module) => ({ default: module.AssessmentsPage })));
const DeadlineCalendarPage = lazy(() => import('./pages/PlacementExtensions').then((module) => ({ default: module.DeadlineCalendarPage })));
const InsightsPage = lazy(() => import('./pages/PlacementExtensions').then((module) => ({ default: module.InsightsPage })));
const OrganizationsPage = lazy(() => import('./pages/PlacementExtensions').then((module) => ({ default: module.OrganizationsPage })));
const OrganizationProfilePage = lazy(() => import('./pages/PlacementExtensions').then((module) => ({ default: module.OrganizationProfilePage })));
const InstitutionProfilePage = lazy(() => import('./pages/PlacementExtensions').then((module) => ({ default: module.InstitutionProfilePage })));
const InstitutionsPage = lazy(() => import('./pages/PlacementExtensions').then((module) => ({ default: module.InstitutionsPage })));
const PlacementDetailPage = lazy(() => import('./pages/PlacementExtensions').then((module) => ({ default: module.PlacementDetailPage })));
const StudentDirectoryPage = lazy(() => import('./pages/PlacementExtensions').then((module) => ({ default: module.StudentDirectoryPage })));
const StudentProfilePage = lazy(() => import('./pages/PlacementExtensions').then((module) => ({ default: module.StudentProfilePage })));
const SupportServicePage = lazy(() => import('./pages/PublicSupportPages').then((module) => ({ default: module.SupportServicePage })));
const HelpCentrePage = lazy(() => import('./pages/PublicSupportPages').then((module) => ({ default: module.HelpCentrePage })));
const ProfileRoutePage = lazy(() => import('./pages/StudentPages').then((module) => ({ default: module.ProfileRoutePage })));
const MyApplicationsPage = lazy(() => import('./pages/StudentPages').then((module) => ({ default: module.MyApplicationsPage })));
const ApplicationDetailsPage = lazy(() => import('./pages/StudentPages').then((module) => ({ default: module.ApplicationDetailsPage })));
const SavedPlacementsPage = lazy(() => import('./pages/StudentPages').then((module) => ({ default: module.SavedPlacementsPage })));

const AccountSettingsPage = lazy(() => import('./pages/StudentPages').then((module) => ({ default: module.AccountSettingsPage })));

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
  const searchParams = new URLSearchParams(location.search);
  const modalRequested = searchParams.get('modal') === '1';
  const standaloneRequested = searchParams.get('standalone') === '1';
  const isAuthRoute = location.pathname === '/login' || location.pathname === '/signup';
  const routeLocation = backgroundLocation || (isAuthRoute && modalRequested ? fallbackBackgroundLocation : location);
  const modalUrl = new URLSearchParams(location.search);
  modalUrl.set('modal', '1');
  const authModalPath = `${location.pathname}?${modalUrl.toString()}`;

  if (isAuthRoute && standaloneRequested && !modalRequested) {
    return <Suspense fallback={<div className="route-chunk-loading" role="status">Loading account access…</div>}>
      {location.pathname === '/login' ? <LoginPage /> : <SignupPage />}
    </Suspense>;
  }

  return (
    <>
      <AppShell>
        <Suspense fallback={<div className="route-chunk-loading" role="status">Loading page…</div>}>
        <Routes location={routeLocation} key={`${routeLocation.pathname}${routeLocation.search}`}>
              <Route path="/" element={<><HomePage /><CmsSections pageKey="home" /></>} />
              <Route path="/about" element={<AboutPage />} />
              <Route path="/features" element={<FeaturesPage />} />
              <Route path="/contact" element={<ContactPage />} />
              <Route path="/internships" element={<InternshipsPage />} />
              <Route path="/internships/:id" element={<PlacementDetailPage />} />
              <Route path="/deadlines" element={<DeadlineCalendarPage />} />
              <Route path="/institutions" element={<InstitutionsPage />} />
              <Route path="/institutions/:id" element={<InstitutionProfilePage />} />
              <Route path="/organizations" element={<OrganizationsPage />} />
              <Route path="/organizations/:id" element={<OrganizationProfilePage />} />
              <Route path="/students" element={<StudentDirectoryPage />} />
              <Route path="/students/:id" element={<StudentProfilePage />} />
              <Route path="/insights" element={<InsightsPage />} />
              <Route path="/login" element={<Navigate to={authModalPath} replace state={routeState} />} />
              <Route path="/signup" element={<Navigate to={authModalPath} replace state={routeState} />} />
              <Route path="/terms" element={<TermsPage />} />
              <Route path="/policies" element={<LegalPoliciesPage />} />
              <Route path="/policies/:slug" element={<LegalPolicyPage />} />
              <Route path="/privacy" element={<PrivacyPage />} />
              <Route path="/auth/callback" element={<EmailConfirmationPage />} />
              <Route path="/newsletter/confirm" element={<NewsletterPage mode="confirm" />} />
              <Route path="/newsletter/unsubscribe" element={<NewsletterPage mode="unsubscribe" />} />
              <Route path="/admin/login" element={<Navigate to="/login?modal=1" replace />} />
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/profile" element={<ProfileRoutePage />} />
              <Route path="/profile/edit" element={<ProfilePage />} />
              <Route path="/applications" element={<MyApplicationsPage />} />
              <Route path="/applications/:applicationId" element={<ApplicationDetailsPage />} />
              <Route path="/saved-placements" element={<SavedPlacementsPage />} />
              <Route path="/academic-services" element={<StudentServiceRequestsPage />} />
              <Route path="/academic-services/requests/:requestId" element={<StudentServiceRequestDetailsPage />} />
              <Route path="/account/settings" element={<AccountSettingsPage />} />
              <Route path="/notifications" element={<NotificationsPage />} />
              <Route path="/organization/requests/new" element={<HostPlacementRequestPage />} />
              <Route path="/organization" element={<OrganizationDashboardPage />} />
              <Route path="/coordinator" element={<CoordinatorDashboardPage />} />
              <Route path="/institution" element={<InstitutionDashboardPage />} />
              <Route path="/supervision" element={<UniversitySupervisionPage />} />
              <Route path="/institution-admin" element={<InstitutionConfigurationPage />} />
              <Route path="/assessments" element={<AssessmentsPage />} />
              <Route path="/logbook" element={<LogbookPage />} />
              <Route path="/skills" element={<SkillsPage />} />
              <Route path="/cv/:cvId" element={<CvPage />} />
              <Route path="/cv" element={<CvPage />} />
              <Route path="/documents" element={<StudentDocumentsPage />} />
              <Route path="/report" element={<ReportPage />} />
              <Route path="/events" element={<EventsPage />} />
              <Route path="/resources" element={<ResourcesPage />} />
              <Route path="/career-support" element={<SupportServicePage serviceKey="career" />} />
              <Route path="/support/coursework" element={<SupportServicePage serviceKey="coursework" />} />
              <Route path="/support/research-proposal" element={<SupportServicePage serviceKey="research-proposal" />} />
              <Route path="/support/dissertation" element={<SupportServicePage serviceKey="dissertation" />} />
              <Route path="/support/internship-report" element={<SupportServicePage serviceKey="internship-report" />} />
              <Route path="/help" element={<HelpCentrePage />} />
              <Route path="/unauthorized" element={<UnauthorizedPage />} />
              <Route path="/admin/*" element={<ProtectedAdminRoute><AdminDashboardApp /></ProtectedAdminRoute>} />
              {import.meta.env.DEV && <Route path="/admin-preview/*" element={<AdminDashboardApp />} />}
              <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
      </AppShell>
      {isAuthRoute && !modalRequested && !standaloneRequested && <Navigate to={authModalPath} replace state={routeState} />}
      {modalRequested && location.pathname === '/login' && <AuthModal key={`${location.pathname}${location.search}`} backgroundLocation={backgroundLocation}><Suspense fallback={<div className="route-chunk-loading" role="status">Loading sign-in…</div>}><LoginPage /></Suspense></AuthModal>}
      {modalRequested && location.pathname === '/signup' && <AuthModal key={`${location.pathname}${location.search}`} backgroundLocation={backgroundLocation}><Suspense fallback={<div className="route-chunk-loading" role="status">Loading sign-up…</div>}><SignupPage /></Suspense></AuthModal>}
    </>
  );
}

function ProtectedRoutes() {
  const location = useLocation();
  return <RouteErrorBoundary resetKey={`${location.pathname}${location.search}`}><AppRoutes /></RouteErrorBoundary>;
}

export default function App() {
  return (
    <BrowserRouter>
      <TooltipProvider>
        <ToastProvider>
          <AuthProvider>
            <OfflineProvider>
              <ProtectedRoutes />
              <ScrollRevealObserver />
              <PwaStatus />
              <Toaster position="bottom-right" />
            </OfflineProvider>
          </AuthProvider>
        </ToastProvider>
      </TooltipProvider>
    </BrowserRouter>
  );
}
