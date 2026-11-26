import { Navigate, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { Card, PageHeading } from './ui';
import { useAuth } from '../lib/AuthContext';

export function ProtectedAdminRoute({ children }: { children: ReactNode }) {
  const { configured, loading, user, profile, error } = useAuth();
  const location = useLocation();

  if (loading) return <Card role="status" aria-live="polite"><p>Checking your sign-in and account permissions…</p></Card>;
  if (!configured) return <Card className="notice-card" role="alert"><PageHeading eyebrow="Administration" title="Admin setup required" description="Administrator sign-in is temporarily unavailable." /><p className="muted">Please try again later or contact the platform team for help.</p></Card>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (!profile || profile.role !== 'platformAdmin' || profile.status !== 'active') return <Card className="notice-card" role="alert"><PageHeading eyebrow="Restricted area" title="Access denied" description="Your account does not have active administrator access." /><p className="muted">{error || 'Contact the platform team if you believe this is an error.'}</p><p><a className="button button--secondary" href="/login">Return to sign in</a></p></Card>;

  return <>{children}</>;
}
