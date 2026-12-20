import { AuthLink } from '../components/AuthLink';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, Card, PageHeading } from '../components/ui';
import { useAuth } from '../lib/AuthContext';
import { supabase } from '../lib/supabase';
import { callApi } from '../lib/api';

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
    if (password.length < 8 || !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password)) { setError('Use 8+ characters with uppercase, lowercase, a number, and a symbol.'); return; }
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

  if (isReset) return <div className="content-narrow"><PageHeading eyebrow="Account recovery" title="Choose a new password" description="Your reset link is private to this account. Set a strong new password before continuing." /><Card className="stack stack mt-16">{loading ? <p role="status">Checking your recovery session…</p> : user ? <form className="form-stack" onSubmit={updatePassword}><label htmlFor="reset-password">New password<div className="input-with-action"><input id="reset-password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} /><button type="button" className="input-action" onClick={() => setShowPassword((value) => !value)}>{showPassword ? 'Hide' : 'Show'}</button></div><span className="form-hint">Use 8+ characters with uppercase, lowercase, a number, and a symbol.</span></label><label htmlFor="reset-confirm-password">Confirm new password<input id="reset-confirm-password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>{error && <p className="form-alert" role="alert">{error}</p>}{message && <p className="form-alert" role="status">{message}</p>}<Button type="submit" variant="primary" disabled={saving}>{saving ? 'Updating password…' : 'Update password'}</Button>{message && <Link className="button button--secondary" to="/dashboard">Continue to your account</Link>}</form> : <><p className="form-alert" role="alert">This recovery link is invalid or has expired. Request another reset link from the sign-in page.</p><AuthLink className="button button--primary" to="/login">Return to sign in</AuthLink></>}</Card></div>;

  const title = loading ? 'Confirming your email' : user ? 'Email confirmed' : 'Confirmation link expired or invalid';
  return <div className="content-narrow">
    <PageHeading eyebrow="Email confirmation" title={title} description={loading ? 'Please wait while we check your confirmation.' : user ? 'Your email address has been confirmed. You can continue to your account.' : 'If your confirmation link has expired, request a new one below. You can also return to sign in if you have already confirmed.'} />
    {!loading && <Card className="stack stack mt-16">
      {user ? <>{policyNotice && <p className="form-hint" role="status">{policyNotice}</p>}{policyHref ? <Link to={policyHref} className="button button--primary">Review required policy</Link> : <Link to="/dashboard" className="button button--primary">Continue to your account</Link>}</> : <>
        <form className="form-stack" onSubmit={(event) => void resendConfirmation(event)}>
          <label htmlFor="resend-confirmation-email">Email address<input id="resend-confirmation-email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          {error && <p className="form-alert" role="alert">{error}</p>}
          {message && <p className="form-alert" role="status">{message}</p>}
          <Button type="submit" variant="primary" disabled={resending}>{resending ? 'Sending…' : 'Resend confirmation email'}</Button>
        </form>
        <p className="form-hint">If an unconfirmed account exists, we’ll send a new link. Check your spam folder too.</p>
        <div className="cluster"><AuthLink className="button button--secondary" to="/login">Go to sign in</AuthLink><AuthLink className="button button--quiet" to="/signup">Create an account</AuthLink></div>
      </>}
    </Card>}
  </div>;
}
