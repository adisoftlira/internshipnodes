import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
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
import { AboutPage, ContactPage } from './pages/AboutContactPages';
import { AssessmentsPage, DeadlineCalendarPage, InsightsPage, InstitutionsPage, PlacementDetailPage, StudentDirectoryPage } from './pages/PlacementExtensions';

function AppRoutes() {
  const location = useLocation();

  return (
    <AppShell>
      <Routes key={`${location.pathname}${location.search}`}>
              <Route path="/" element={<HomePage />} />
              <Route path="/about" element={<AboutPage />} />
              <Route path="/contact" element={<ContactPage />} />
              <Route path="/internships" element={<InternshipsPage />} />
              <Route path="/internships/:id" element={<PlacementDetailPage />} />
              <Route path="/deadlines" element={<DeadlineCalendarPage />} />
              <Route path="/institutions" element={<InstitutionsPage />} />
              <Route path="/students" element={<StudentDirectoryPage />} />
              <Route path="/insights" element={<InsightsPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/signup" element={<SignupPage />} />
              <Route path="/terms" element={<TermsPage />} />
              <Route path="/privacy" element={<PrivacyPage />} />
              <Route path="/auth/callback" element={<EmailConfirmationPage />} />
              <Route path="/admin/login" element={<Navigate to="/login" replace />} />
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/profile" element={<ProfilePage />} />
              <Route path="/notifications" element={<NotificationsPage />} />
              <Route path="/organization" element={<OrganizationDashboardPage />} />
              <Route path="/coordinator" element={<CoordinatorDashboardPage />} />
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
