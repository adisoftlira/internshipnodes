import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, type Location } from 'react-router-dom';
import { Button } from '../components/ui/button';
import { AuthAlert, AuthHeading, AuthLayout } from '../components/auth/AuthLayout';
import { useAuth } from '../lib/AuthContext';
import { workspacePathForRole } from '../lib/navigation';
import { supabase } from '../lib/supabase';

type LocationState = { from?: string; backgroundLocation?: Location; modalHistoryEntry?: boolean } | null;
const inputClass = 'h-10 w-full rounded-md border border-input bg-transparent px-3 text-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50';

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

  const isModal = new URLSearchParams(location.search).get('modal') === '1';
  const content = (
    <div className="flex flex-col gap-7">
      <AuthHeading
        eyebrow="Welcome back"
        title="Open your workspace"
        description="One sign-in for students, host organisations, institutions and Operations."
      />
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Email
          <input className={inputClass} type="email" autoComplete="username" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          <span className="flex items-center justify-between gap-3">
            Password
            <button type="button" className="text-xs font-normal text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" onClick={() => void resetPassword()} disabled={!configured || resetPending || pending}>
              {resetPending ? 'Sending reset link…' : 'Forgot password?'}
            </button>
          </span>
          <span className="relative block">
            <input className={`${inputClass} pr-16`} type={showPassword ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
            <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-2 py-1 text-xs font-medium text-muted-foreground hover:text-foreground" onClick={() => setShowPassword((value) => !value)}>
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </span>
        </label>
        {!configured && <AuthAlert>Account sign-in is temporarily unavailable. Please try again later or contact the platform team.</AuthAlert>}
        {configured && loading && <AuthAlert tone="info">Checking your existing account session…</AuthAlert>}
        {(error || authError) && <AuthAlert>{error || authError}</AuthAlert>}
        {message && <AuthAlert tone="info">{message}</AuthAlert>}
        <Button type="submit" size="lg" className="w-full" disabled={pending || loading || !configured}>
          {pending ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
      <div className="flex flex-col gap-3 border-t pt-5 text-sm text-muted-foreground">
        <p>
          New to InternshipNode?
          <Link to="/signup?modal=1" state={authState} className="ml-1 font-medium text-foreground underline underline-offset-4">
            Create an account
          </Link>
        </p>
        <p>
          <Link to="/internships" state={null} className="underline-offset-4 hover:text-foreground hover:underline">
            Browse placements first
          </Link>
        </p>
        <p className="text-xs leading-relaxed text-muted-foreground/80">
          Administrator access is assigned separately; it cannot be created through sign-up.
        </p>
      </div>
    </div>
  );

  return isModal ? content : <AuthLayout>{content}</AuthLayout>;
}
