import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, type Location } from 'react-router-dom';
import { Button } from '../components/ui';
import { useAuth } from '../lib/AuthContext';
import { workspacePathForRole } from '../lib/navigation';
import { supabase } from '../lib/supabase';

type LocationState = { from?: string; backgroundLocation?: Location; modalHistoryEntry?: boolean } | null;

function friendlyAuthError(error: unknown) {
  const message = error instanceof Error ? error.message : '';
  if (/invalid login credentials/i.test(message)) return 'Email or password was not recognized.';
  if (/email not confirmed|email_not_confirmed/i.test(message)) return 'Confirm your email address before signing in.';
  if (/too many requests/i.test(message)) return 'Too many attempts. Wait a little and try again.';
  return 'We could not sign you in. Please check your details and try again.';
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
  const { configured, loading, user, profile, error: authError } = useAuth();
  const routeState = location.state as LocationState;
  const from = routeState?.from;
  const authState = routeState?.backgroundLocation ? { backgroundLocation: routeState.backgroundLocation, from, modalHistoryEntry: true } : undefined;

  useEffect(() => {
    if (!user || loading || !profile || profile.status !== 'active') return;
    navigate(from || workspacePathForRole(profile.role), { replace: true });
  }, [from, loading, navigate, profile, user]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setMessage('');
    if (!supabase) {
      setError('Account sign-in is temporarily unavailable. Please try again later.');
      return;
    }
    setPending(true);
    try {
      const { data, error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (signInError) throw signInError;
      if (!data.session?.access_token) throw new Error('Please confirm your email address before signing in.');
      setMessage('Signed in. Loading your account…');
    } catch (cause) {
      setError(friendlyAuthError(cause));
      await supabase.auth.signOut().catch(() => undefined);
    } finally {
      setPending(false);
    }
  }

  async function resetPassword() {
    setError('');
    setMessage('');
    if (!supabase) {
      setError('Account services are temporarily unavailable.');
      return;
    }
    if (!email.trim()) {
      setError('Enter your email address first, then choose reset password.');
      return;
    }
    setResetPending(true);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/auth/callback?mode=reset`,
      });
      if (resetError) throw resetError;
      setMessage('If an account exists for this address, a password-reset link will arrive shortly.');
    } catch {
      setError('We could not send a reset link. Check the email address and try again.');
    } finally {
      setResetPending(false);
    }
  }

  return (
    <div className="reference-auth-page">
      <div className="auth reference-auth">
        <aside>
          <span className="k k text-sun" >Account access</span>
          <h1>Welcome <em className="text-sun">back</em>.</h1>
          <p className="lead">Open the private workspace that keeps your applications, placement record, logbook, and role-specific actions together.</p>
          <div className="auth-entry-list" aria-label="Choose a route">
            <Link className="auth-entry" to="/students" state={null}><span className="auth-entry__number">01</span><span><strong>Students</strong><small>Browse placements and follow your record.</small></span><span aria-hidden="true">↗</span></Link>
            <Link className="auth-entry" to="/signup?role=hostSupervisor&modal=1" state={authState}><span className="auth-entry__number">02</span><span><strong>Host organisations</strong><small>Register for the supervised host workflow.</small></span><span aria-hidden="true">↗</span></Link>
            <Link className="auth-entry" to="/signup?role=universityCoordinator&modal=1" state={authState}><span className="auth-entry__number">03</span><span><strong>Universities</strong><small>Register for institution-scoped coordination.</small></span><span aria-hidden="true">↗</span></Link>
          </div>
          <p className="auth-footnote">New here? <Link to="/signup?modal=1" state={authState}>Create an account</Link></p>
        </aside>
        <main>
          <p className="k">Secure sign in</p>
          <h2 className="mt-14">Open your workspace</h2>
          <p className="hint hint mt-10" >Your role and account status determine which tools become available after authentication.</p>
          <form className="reference-form" onSubmit={submit} noValidate>
            <label>Email address<input type="email" autoComplete="username" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></label>
            <label>Password<div className="input-with-action"><input type={showPassword ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /><button type="button" className="input-action" onClick={() => setShowPassword((value) => !value)}>{showPassword ? 'Hide' : 'Show'}</button></div></label>
            {!configured && <p className="ban" role="alert">Account sign-in is temporarily unavailable. Please try again later or contact the platform team.</p>}
            {configured && loading && <p className="form-hint" role="status" aria-live="polite">Checking your existing account session…</p>}
            {(error || authError) && <p className="ban" role="alert">{error || authError}</p>}
            {message && <p className="ban" role="status" aria-live="polite">{message}</p>}
            <Button type="submit" variant="primary" disabled={pending || loading || !configured}>{pending ? 'Please wait…' : 'Sign in'}</Button>
          </form>
          <button type="button" className="button button--quiet" onClick={() => void resetPassword()} disabled={!configured || resetPending || pending}>{resetPending ? 'Sending reset link…' : 'Forgot password? Send a reset link'}</button>
          <p className="form-hint form-hint mt-20" >Administrator access is assigned separately and cannot be self-created.</p>
          <Link to="/internships" state={null} className="button button--secondary button button--secondary mt-14" >Browse internships first</Link>
        </main>
      </div>
    </div>
  );
}
