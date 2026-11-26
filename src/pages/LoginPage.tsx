import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Button, Card, PageHeading, Tag } from '../components/ui';
import { useAuth } from '../lib/AuthContext';
import { supabase } from '../lib/supabase';
import { callApi } from '../lib/api';

type WhoAmI = { profile: { role: string; status: string } };

function friendlyAuthError(error: unknown) {
  const message = error instanceof Error ? error.message : '';
  if (/invalid login credentials/i.test(message)) return 'Email or password was not recognized.';
  if (/email not confirmed|email_not_confirmed/i.test(message)) return 'Confirm your email address before signing in.';
  if (/too many requests/i.test(message)) return 'Too many attempts. Wait a little and try again.';
  if (/signup is disabled|signups not allowed/i.test(message)) return 'Student registration is temporarily unavailable. Please try again later.';
  return 'We could not sign you in. Please check your details and try again.';
}

export function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const navigate = useNavigate();
  const location = useLocation();
  const { configured, loading, user } = useAuth();

  useEffect(() => {
    if (!user || loading) return;
    const from = (location.state as { from?: string } | null)?.from;
    navigate(from || '/dashboard', { replace: true });
  }, [user, loading, location.state, navigate]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setMessage('');
    if (!supabase) { setError('Account sign-in is temporarily unavailable. Please try again later.'); return; }
    setPending(true);
    try {
      const { data, error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (signInError) throw signInError;
      if (!data.session?.access_token) throw new Error('Please confirm your email address before signing in.');
      const result = await callApi<WhoAmI>('whoAmI', {}, data.session.access_token);
      setMessage('Signed in. Opening your account…');
      const from = (location.state as { from?: string } | null)?.from;
      navigate(from || (result.profile.role === 'platformAdmin' ? '/admin' : '/dashboard'), { replace: true });
    } catch (cause) {
      setError(friendlyAuthError(cause));
      await supabase.auth.signOut().catch(() => undefined);
    } finally {
      setPending(false);
    }
  }

  return (
    <div style={{ maxWidth: 680, margin: '0 auto' }}>
      <PageHeading
        eyebrow="Account access"
        title="Sign in to InternshipNodes"
        description="Sign in to access InternshipNodes features available to your account."
      />
      {!configured && <Card className="notice-card" role="status"><Tag tone="warning">Setup required</Tag><p className="muted small" style={{ marginTop: 10 }}>Account sign-in is temporarily unavailable. Please try again later.</p></Card>}
      <Card className="stack" style={{ marginTop: 16 }}>
        <div className="cluster cluster--between"><h2>Sign in</h2><Tag tone="accent">All accounts</Tag></div>
        <p className="muted small">Students can create their own account. Organizations are reviewed separately, and staff or administrator access is assigned by the platform team.</p>
        <form className="form-stack" onSubmit={submit}>
          <label htmlFor="login-email">Email address<input id="login-email" type="email" autoComplete="username" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          <label htmlFor="login-password">Password<input id="login-password" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          {error && <p className="form-alert" role="alert">{error}</p>}
          {message && <p className="form-alert" role="status">{message}</p>}
          <Button type="submit" variant="primary" disabled={pending || loading || !configured} aria-busy={pending}>{pending ? 'Please wait…' : 'Sign in'}</Button>
        </form>
        <p className="form-hint">Forgot your password? Contact the platform team for help. Administrator access is assigned separately.</p>
        <p className="form-hint">New student? <Link to="/signup">Create an account</Link>. Organization? <Link to="/signup">Request onboarding</Link>.</p>
        <Link to="/internships" className="button button--secondary">Browse internships</Link>
      </Card>
    </div>
  );
}
