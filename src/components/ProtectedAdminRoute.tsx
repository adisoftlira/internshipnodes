import { Navigate, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { AuthLink } from './AuthLink';
import { Card, PageHeading } from './ui';
import { useAuth } from '../lib/AuthContext';

export function ProtectedAdminRoute({ children }: { children: ReactNode }) {
  const { configured, loading, user, profile, error } = useAuth();
  const location = useLocation();

  if (loading) return <Card role="status" aria-live="polite"><p>Checking your sign-in and account permissions…</p></Card>;
  if (!configured) return <Card className="notice-card" role="alert"><PageHeading eyebrow="Administration" title="Admin setup required" description="Administrator sign-in is temporarily unavailable." /><p className="muted">Please try again later or contact the platform team for help.</p></Card>;
  if (!user) return <Navigate to="/login?modal=1" replace state={{ backgroundLocation: { ...location, pathname: '/', search: '', hash: '', state: null }, from: `${location.pathname}${location.search}${location.hash}` }} />;
  if (!profile || profile.role !== 'platformAdmin' || profile.status !== 'active') return <Card className="notice-card" role="alert"><PageHeading eyebrow="Restricted area" title="Access denied" description="Your account does not have active administrator access." /><p className="muted">{error || 'Contact the platform team if you believe this is an error.'}</p><p><AuthLink className="button button--secondary" to="/login">Return to sign in</AuthLink></p></Card>;

  return <>{children}</>;
}
