import { Navigate, useLocation } from 'react-router-dom';
import { Card, PageHeading } from './ui';
import { useAuth } from '../lib/AuthContext';
import type { ReactNode } from 'react';

export function ProtectedAdminRoute({ children }: { children: ReactNode }) {
  const { configured, loading, user, profile, isAdmin } = useAuth();
  const location = useLocation();

  if (loading) return <Card role="status" aria-live="polite"><p>Checking your account permissions…</p></Card>;
  if (!configured) return <Card className="notice-card" role="alert"><PageHeading eyebrow="Administration" title="Admin setup required" description="Firebase is not configured in this build, so administrative data cannot be loaded." /><p className="muted">Set the Firebase web configuration values in the deployment environment before using this protected area.</p></Card>;
  if (!user || !user.emailVerified) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (!profile || profile.status !== 'active' || !isAdmin) return <Navigate to="/unauthorized" replace state={{ from: location.pathname }} />;

  return <>{children}</>;
}
