import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Check, CircleAlert, KeyRound, MailCheck, ShieldCheck } from 'lucide-react';
import { AuthLink } from '../components/AuthLink';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Spinner } from '../components/ui/spinner';
import { useAuth } from '../lib/AuthContext';
import { supabase } from '../lib/supabase';
import { callApi } from '../lib/api';

const passwordHint = 'Use 8 or more characters with an uppercase letter, a lowercase letter, a number, and a symbol.';

function isStrongPassword(value: string) {
  return value.length >= 8 && /[A-Z]/.test(value) && /[a-z]/.test(value) && /\d/.test(value) && /[^A-Za-z0-9]/.test(value);
}

function AuthAside({ title, items, footnote }: { title: string; items: { title: string; body: string }[]; footnote: ReactNode }) {
  return (
    <aside className="hidden flex-col gap-8 rounded-2xl border bg-sidebar p-6 text-sidebar-foreground lg:flex">
      <p className="text-xs font-medium uppercase tracking-[0.16em] text-sidebar-foreground/60">{title}</p>
      <ol className="flex flex-col gap-6">
        {items.map((item, index) => (
          <li key={item.title} className="flex flex-col gap-1.5 border-l border-sidebar-border pl-5">
            <p className="text-xs tabular-nums text-sidebar-foreground/50">{String(index + 1).padStart(2, '0')}</p>
            <p className="font-medium">{item.title}</p>
            <p className="text-sm leading-relaxed text-sidebar-foreground/70">{item.body}</p>
          </li>
        ))}
      </ol>
      <p className="mt-auto flex items-start gap-2 text-sm leading-relaxed text-sidebar-foreground/70">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-highlight" aria-hidden />
        {footnote}
      </p>
    </aside>
  );
}

function StepList({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="flex flex-col gap-3" aria-live="polite">
      {steps.map((step, index) => (
        <li key={step} className="flex items-center gap-3 rounded-xl border bg-background px-4 py-3 text-sm">
          {index < current ? (
            <Check className="size-4 shrink-0 text-success" aria-hidden />
          ) : index === current ? (
            <Spinner className="size-4 shrink-0 text-muted-foreground" />
          ) : (
            <span className="size-4 shrink-0 rounded-full border" aria-hidden />
          )}
          <span className={index > current ? 'text-muted-foreground' : undefined}>{step}</span>
          {index < current && <span className="sr-only">completed</span>}
        </li>
      ))}
    </ol>
  );
}

function Notice({ tone, children }: { tone: 'error' | 'status' | 'highlight'; children: ReactNode }) {
  if (tone === 'highlight') {
    return <div className="flex items-start gap-3 rounded-xl border border-highlight/60 bg-highlight/20 p-4 text-sm leading-relaxed">{children}</div>;
  }
  return (
    <p
      role={tone === 'error' ? 'alert' : 'status'}
      className={
        tone === 'error'
          ? 'flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive'
          : 'flex items-start gap-2 rounded-xl border border-success/30 bg-success/5 p-3 text-sm text-foreground'
      }
    >
      {tone === 'error' ? <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> : <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />}
      {children}
    </p>
  );
}

export function EmailConfirmationPage() {
  const { loading, user } = useAuth();
  const [searchParams] = useSearchParams();
  const isReset = searchParams.get('mode') === 'reset';
  const [email, setEmail] = useState(searchParams.get('email') ?? '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [resending, setResending] = useState(false);
  const [policyHref, setPolicyHref] = useState('');
  const [policyNotice, setPolicyNotice] = useState('');

  const hashParams = typeof window === 'undefined' ? new URLSearchParams() : new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const errorCode = searchParams.get('error_code') ?? hashParams.get('error_code') ?? searchParams.get('error') ?? hashParams.get('error') ?? '';
  const errorDescription = searchParams.get('error_description') ?? hashParams.get('error_description') ?? '';
  const linkProblem = Boolean(errorCode) && !user;

  useEffect(() => {
    if (loading || !user || isReset) return;
    let cancelled = false;
    void (async () => {
      try {
        const saved = localStorage.getItem('internshipnode_pending_policy_acceptances');
        if (saved) {
          const pending = JSON.parse(saved) as Array<{ versionId?: unknown; workflow?: unknown }>;
          for (const item of pending) {
            if (typeof item.versionId === 'string' && item.workflow === 'registration') await callApi('acceptLegalPolicyVersion', { versionId: item.versionId, workflow: 'registration' });
          }
          localStorage.removeItem('internshipnode_pending_policy_acceptances');
        }
        const result = await callApi<{ policies: Array<{ slug: string; title: string; version: number }> }>('getRequiredPolicyAcceptances');
        if (!cancelled && result.policies.length) {
          setPolicyHref(`/policies/${result.policies[0].slug}`);
          setPolicyNotice(`Review and acknowledge ${result.policies[0].title}, version ${result.policies[0].version}, before continuing.`);
        }
      } catch {
        if (!cancelled) setPolicyNotice('A saved registration acknowledgement could not be confirmed. Review the latest published policies before continuing.');
      }
    })();
    return () => { cancelled = true; };
  }, [loading, user?.id, isReset]);

  async function updatePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setMessage('');
    if (!isStrongPassword(password)) { setError(passwordHint); return; }
    if (password !== confirmPassword) { setError('The passwords do not match.'); return; }
    if (!supabase) { setError('Account services are temporarily unavailable.'); return; }
    setSaving(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      setPassword(''); setConfirmPassword(''); setMessage('Your password has been updated. You can now continue to your account.');
    } catch { setError('We could not update your password. Request a new reset link and try again.'); }
    finally { setSaving(false); }
  }

  async function resendConfirmation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setMessage('');
    if (!supabase) { setError('Account services are temporarily unavailable.'); return; }
    setResending(true);
    try {
      const { error: resendError } = await supabase.auth.resend({
        type: 'signup',
        email: email.trim(),
        options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
      });
      if (resendError) throw resendError;
      setMessage('If an unconfirmed account exists for this address, a new confirmation link is on its way.');
    } catch {
      setError('We could not send a new confirmation email. Check the address and try again in a moment.');
    } finally {
      setResending(false);
    }
  }

  if (isReset) {
    return (
      <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-12 md:px-6 lg:grid-cols-[minmax(0,1fr)_21rem] lg:gap-14 lg:py-16">
        <div className="flex min-w-0 flex-col gap-8">
          <header className="flex flex-col gap-3">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">Account recovery</p>
            <h1 className="max-w-xl text-4xl font-semibold text-balance md:text-5xl">Choose a new password</h1>
            <p className="max-w-xl leading-relaxed text-muted-foreground text-pretty">Your reset link is private to this account. Set a strong new password before continuing.</p>
          </header>
          <section aria-labelledby="reset-heading" className="flex flex-col gap-6 rounded-2xl border bg-card p-6 md:p-8">
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-xl border bg-muted"><KeyRound className="size-5" aria-hidden /></span>
              <div>
                <h2 id="reset-heading" className="text-lg font-semibold">Set your new password</h2>
                <p className="text-sm text-muted-foreground">This replaces the password on your InternshipNode account.</p>
              </div>
            </div>
            {loading ? (
              <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner /> Checking your recovery session…</p>
            ) : user ? (
              <form className="flex flex-col gap-5" onSubmit={updatePassword} noValidate>
                <div className="flex flex-col gap-2">
                  <label htmlFor="reset-password" className="text-sm font-medium">New password</label>
                  <div className="flex gap-2">
                    <Input id="reset-password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} aria-describedby="reset-password-hint" className="h-10" />
                    <Button type="button" variant="outline" className="h-10" onClick={() => setShowPassword((value) => !value)}>{showPassword ? 'Hide' : 'Show'}</Button>
                  </div>
                  <p id="reset-password-hint" className="text-xs leading-relaxed text-muted-foreground">{passwordHint}</p>
                </div>
                <div className="flex flex-col gap-2">
                  <label htmlFor="reset-confirm-password" className="text-sm font-medium">Confirm new password</label>
                  <Input id="reset-confirm-password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} className="h-10" />
                </div>
                {error && <Notice tone="error">{error}</Notice>}
                {message && <Notice tone="status">{message}</Notice>}
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" size="lg" disabled={saving}>{saving ? 'Updating password…' : 'Update password'}</Button>
                  {message && <Link to="/dashboard" className="inline-flex h-9 items-center rounded-lg border px-3 text-sm font-medium hover:bg-muted">Continue to your account</Link>}
                </div>
              </form>
            ) : (
              <div className="flex flex-col gap-4">
                <Notice tone="error">This recovery link is invalid or has expired. Request another reset link from the sign-in page.</Notice>
                <AuthLink to="/login" className="inline-flex h-9 w-fit items-center rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90">Return to sign in</AuthLink>
              </div>
            )}
          </section>
        </div>
        <AuthAside
          title="Password safety"
          items={[
            { title: 'Use a unique password', body: 'Do not reuse a password from another site or share it with anyone, including support staff.' },
            { title: 'Reset links work once', body: 'Each recovery link expires after a short window. Request a new one if this page has been open for a while.' },
            { title: 'You stay signed in', body: 'After updating your password, continue to your workspace to review applications, logbooks, and documents.' },
          ]}
          footnote="InternshipNode staff will never ask for your password. Your documents and contact details stay private."
        />
      </div>
    );
  }

  const title = loading ? 'Confirming your email' : user ? 'Email confirmed' : 'This link is no longer valid';
  const description = loading
    ? 'Please wait while we check your confirmation link.'
    : user
      ? 'Your email address is confirmed. Continue to your account to pick up where you left off.'
      : 'Confirmation links work once and expire. Request a new one below, or sign in if you have already confirmed your address.';

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-12 md:px-6 lg:grid-cols-[minmax(0,1fr)_21rem] lg:gap-14 lg:py-16">
      <div className="flex min-w-0 flex-col gap-8">
        <header className="flex flex-col gap-3">
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">Email confirmation</p>
          <h1 className="max-w-xl text-4xl font-semibold text-balance md:text-5xl">{title}</h1>
          <p className="max-w-xl leading-relaxed text-muted-foreground text-pretty">{description}</p>
        </header>

        <section aria-labelledby="confirmation-heading" className="flex flex-col gap-6 rounded-2xl border bg-card p-6 md:p-8">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl border bg-muted">
              {loading ? <Spinner className="size-5" /> : user ? <MailCheck className="size-5 text-success" aria-hidden /> : <CircleAlert className="size-5 text-destructive" aria-hidden />}
            </span>
            <div>
              <h2 id="confirmation-heading" className="text-lg font-semibold">{loading ? 'Checking your link' : user ? 'You are all set' : 'Request a new link'}</h2>
              <p className="text-sm text-muted-foreground">{loading ? 'This usually takes a few seconds.' : user ? 'Your account is ready to use.' : 'Enter the email address you registered with.'}</p>
            </div>
          </div>

          {loading && <StepList steps={['Checking your confirmation link', 'Confirming your account', 'Opening your workspace']} current={0} />}

          {!loading && user && (
            <div className="flex flex-col gap-4">
              <Notice tone="status">Your email address is confirmed. You can now sign in to your workspace.</Notice>
              {policyNotice && (
                <Notice tone="highlight">
                  <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span>{policyNotice}</span>
                </Notice>
              )}
              <div className="flex flex-wrap gap-2">
                {policyHref ? (
                  <Link to={policyHref} className="inline-flex h-9 items-center rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90">Review required policy</Link>
                ) : (
                  <Link to="/dashboard" className="inline-flex h-9 items-center rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90">Continue to your account</Link>
                )}
                <Link to="/internships" className="inline-flex h-9 items-center rounded-lg border px-3 text-sm font-medium hover:bg-muted">Browse placements</Link>
              </div>
            </div>
          )}

          {!loading && !user && (
            <div className="flex flex-col gap-4">
              {linkProblem && (
                <Notice tone="error">
                  {/expired|otp|token|session/i.test(`${errorCode} ${errorDescription}`)
                    ? 'This confirmation or recovery link has expired. Request a new confirmation email below.'
                    : 'The sign-in provider could not complete this request. Request a new confirmation email below and try again.'}
                </Notice>
              )}
              <form className="flex flex-col gap-4" onSubmit={(event) => void resendConfirmation(event)} noValidate>
                <div className="flex flex-col gap-2">
                  <label htmlFor="resend-confirmation-email" className="text-sm font-medium">Email address</label>
                  <Input id="resend-confirmation-email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} aria-invalid={Boolean(error)} className="h-10" />
                </div>
                {error && <Notice tone="error">{error}</Notice>}
                {message && <Notice tone="status">{message}</Notice>}
                <Button type="submit" size="lg" disabled={resending} className="w-fit">{resending ? 'Sending…' : 'Resend confirmation email'}</Button>
              </form>
              <p className="text-xs leading-relaxed text-muted-foreground">If an unconfirmed account exists, we will send a new link. Check your spam folder too.</p>
              <div className="flex flex-wrap gap-2">
                <AuthLink to="/login" className="inline-flex h-9 items-center rounded-lg border px-3 text-sm font-medium hover:bg-muted">Go to sign in</AuthLink>
                <AuthLink to="/signup" className="inline-flex h-9 items-center rounded-lg px-3 text-sm font-medium text-muted-foreground hover:text-foreground">Create an account</AuthLink>
              </div>
            </div>
          )}
        </section>

        <p className="text-sm text-muted-foreground">
          Still stuck? <Link to="/help" className="font-medium text-foreground underline underline-offset-4">Contact the support desk</Link>.
        </p>
      </div>

      <AuthAside
        title="What happens next"
        items={[
          { title: 'Confirm the link', body: 'We check the one-time link from your email. Links expire, so request a fresh one if needed.' },
          { title: 'Complete your profile', body: 'Students add their programme and CV. Hosts and institutions finish verification before staff approve access.' },
          { title: 'Open your workspace', body: 'Your role decides what you see: placements, applications, logbooks, supervision, or operations.' },
        ]}
        footnote="Your phone number, email, and documents are never shown publicly. Hosts only see them when you apply or agree to share."
      />
    </div>
  );
}
