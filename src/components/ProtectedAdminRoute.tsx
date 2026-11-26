import { Navigate, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { Card, PageHeading } from './ui';
import { useAuth } from '../lib/AuthContext';

export function ProtectedAdminRoute({ children }: { children: ReactNode }) {
  const { configured, loading, user, profile, error } = useAuth();
  const location = useLocation();

  if (loading) return <Card role="status" aria-live="polite"><p>Checking your Supabase session and account permissions…</p></Card>;
  if (!configured) return <Card className="notice-card" role="alert"><PageHeading eyebrow="Administration" title="Admin setup required" description="Supabase Auth is not configured in this build." /><p className="muted">Set the browser-safe VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY. Server secrets must remain server-side.</p></Card>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (!profile || profile.role !== 'platformAdmin' || profile.status !== 'active') return <Card className="notice-card" role="alert"><PageHeading eyebrow="Restricted area" title="Access denied" description="This Supabase account does not have active platform-administrator access." /><p className="muted">{error || 'Contact an authorized platform operator if you believe this is an error.'}</p><p><a className="button button--secondary" href="/login">Return to sign in</a></p></Card>;

  return <>{children}</>;
}
