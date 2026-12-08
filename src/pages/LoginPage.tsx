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
  return 'We could not sign you in. Please check your details and try again.';
}

function statusMessage(status: string) {
  if (status === 'pending') return 'Your registration is awaiting administrator review. You can sign in, but protected features remain unavailable until approval.';
  if (status === 'rejected') return 'Your registration was not approved. Contact the platform team if you need to provide more information.';
  if (status === 'suspended') return 'This account is suspended. Contact the platform team for assistance.';
  return '';
}

export function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [resetPending, setResetPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const navigate = useNavigate();
  const location = useLocation();
  const { configured, loading, user, profile } = useAuth();

  useEffect(() => {
    if (!user || loading || !profile) return;
    const from = (location.state as { from?: string } | null)?.from;
    if (profile.status !== 'active') return;
    navigate(from || (profile.role === 'platformAdmin' ? '/admin' : '/dashboard'), { replace: true });
  }, [user, loading, profile, location.state, navigate]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setMessage('');
    if (!supabase) { setError('Account sign-in is temporarily unavailable. Please try again later.'); return; }
    setPending(true);
    try {
      const { data, error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (signInError) throw signInError;
      if (!data.session?.access_token) throw new Error('Please confirm your email address before signing in.');
      const result = await callApi<WhoAmI>('whoAmI', {}, data.session.access_token);
      const inactiveMessage = statusMessage(result.profile.status);
      if (inactiveMessage) { setMessage(inactiveMessage); return; }
      setMessage('Signed in. Opening your account…');
      const from = (location.state as { from?: string } | null)?.from;
      navigate(from || (result.profile.role === 'platformAdmin' ? '/admin' : '/dashboard'), { replace: true });
    } catch (cause) {
      setError(friendlyAuthError(cause));
      await supabase.auth.signOut().catch(() => undefined);
    } finally { setPending(false); }
  }

  async function resetPassword() {
    setError(''); setMessage('');
    if (!supabase) { setError('Account services are temporarily unavailable.'); return; }
    if (!email.trim()) { setError('Enter your email address first, then choose reset password.'); return; }
    setResetPending(true);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/auth/callback?mode=reset` });
      if (resetError) throw resetError;
      setMessage('If an account exists for this address, a password-reset link will arrive shortly.');
    } catch (cause) { setError('We could not send a reset link. Check the email address and try again.'); }
    finally { setResetPending(false); }
  }

  return <div className="reference-auth-page" style={{ maxWidth: 680, margin: '0 auto' }}><PageHeading eyebrow="Account access" title="Sign in to InternshipNodes" description="Use the email you registered with. Your role and account status determine which tools open after sign-in." />{!configured && <Card className="notice-card" role="status"><Tag tone="warning">Setup required</Tag><p className="muted small" style={{ marginTop: 10 }}>Account sign-in is temporarily unavailable. Please try again later.</p></Card>}<Card className="stack" style={{ marginTop: 16 }}><div className="cluster cluster--between"><h2>Sign in</h2><Tag tone="accent">All accounts</Tag></div><form className="form-stack" onSubmit={submit}><label htmlFor="login-email">Email address<input id="login-email" type="email" autoComplete="username" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></label><label htmlFor="login-password">Password<div className="input-with-action"><input id="login-password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /><button type="button" className="input-action" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? 'Hide' : 'Show'}</button></div></label>{error && <p className="form-alert" role="alert">{error}</p>}{message && <p className="form-alert" role="status" aria-live="polite">{message}</p>}<Button type="submit" variant="primary" disabled={pending || loading || !configured} aria-busy={pending}>{pending ? 'Please wait…' : 'Sign in'}</Button></form><button type="button" className="button button--quiet" onClick={() => void resetPassword()} disabled={resetPending || pending}>{resetPending ? 'Sending reset link…' : 'Forgot password? Send a reset link'}</button><p className="form-hint">New account? <Link to="/signup">Choose a registration type</Link>. Administrator access is assigned separately and cannot be self-created.</p><Link to="/internships" className="button button--secondary">Browse internships</Link></Card></div>;
}
