import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { createUserWithEmailAndPassword, sendEmailVerification, signInWithEmailAndPassword, signOut, type User } from 'firebase/auth';
import { Button, Card, PageHeading, Tag } from '../components/ui';
import { auth, firebaseConfigured, firebaseConfigHelp } from '../lib/firebase';
import { useAuth } from '../lib/AuthContext';

type Mode = 'signIn' | 'createAccount';

function friendlyAuthError(error: unknown) {
  const code = typeof error === 'object' && error && 'code' in error ? String(error.code) : '';
  if (code.includes('invalid-credential') || code.includes('user-not-found') || code.includes('wrong-password')) return 'Email or password was not recognized.';
  if (code.includes('email-already-in-use')) return 'An account already exists for this email. Try signing in instead.';
  if (code.includes('weak-password')) return 'Choose a password with at least 6 characters.';
  if (code.includes('too-many-requests')) return 'Too many attempts. Wait a little and try again.';
  return error instanceof Error ? error.message : 'Account access failed. Please try again.';
}

export function LoginPage() {
  const [mode, setMode] = useState<Mode>('signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [verificationUser, setVerificationUser] = useState<User | null>(null);
  const navigate = useNavigate();
  const authState = useAuth();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setMessage('');
    setVerificationUser(null);
    if (!auth) { setError(firebaseConfigHelp); return; }
    setPending(true);
    try {
      if (mode === 'createAccount') {
        const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await sendEmailVerification(credential.user);
        await signOut(auth);
        setMode('signIn');
        setMessage('Account created. Check your email for a verification link, then sign in. New registrations receive student access only.');
        setPassword('');
      } else {
        const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
        await credential.user.reload();
        if (!credential.user.emailVerified) {
          setVerificationUser(credential.user);
          setMessage('Your email address is not verified yet. Send a verification email below, then follow its link.');
          return;
        }
        navigate('/dashboard');
      }
    } catch (cause) {
      setError(friendlyAuthError(cause));
    } finally {
      setPending(false);
    }
  }

  async function resendVerification() {
    if (!verificationUser) return;
    setError('');
    setMessage('');
    setPending(true);
    try {
      await sendEmailVerification(verificationUser);
      setMessage(`Verification email sent to ${verificationUser.email ?? 'your account email'}. Check your inbox and spam folder.`);
    } catch (cause) {
      setError(friendlyAuthError(cause));
    } finally {
      setPending(false);
    }
  }

  async function continueAfterVerification() {
    if (!verificationUser) return;
    setError('');
    setPending(true);
    try {
      await verificationUser.reload();
      if (verificationUser.emailVerified) {
        navigate('/dashboard');
      } else {
        setError('Firebase still reports this email as unverified. Open the latest verification email link, then try again.');
      }
    } catch (cause) {
      setError(friendlyAuthError(cause));
    } finally {
      setPending(false);
    }
  }

  return (
    <div style={{ maxWidth: 680, margin: '0 auto' }}>
      <PageHeading
        eyebrow="Account access"
        title={mode === 'signIn' ? 'Sign in to InternshipNodes' : 'Create a student account'}
        description="Sign-in unlocks account features. Browsing internships and public guidance remains available without an account."
      />
      {!firebaseConfigured && (
        <Card className="notice-card" role="status">
          <Tag tone="warning">Setup required</Tag>
          <p className="muted small" style={{ marginTop: 10 }}>{firebaseConfigHelp}</p>
        </Card>
      )}
      {authState.error && authState.user && <Card className="notice-card" role="alert"><p>{authState.error}</p></Card>}
      <Card className="stack" style={{ marginTop: 16 }}>
        <div className="cluster cluster--between">
          <h2>{mode === 'signIn' ? 'Welcome back' : 'Student registration'}</h2>
          <Tag tone={mode === 'createAccount' ? 'warning' : 'neutral'}>{mode === 'createAccount' ? 'Student access only' : 'Secure sign-in'}</Tag>
        </div>
        <p className="muted small">Account roles and status are assigned by trusted platform processes; registration cannot create staff or administrator access.</p>
        <form className="form-stack" onSubmit={submit}>
          <label htmlFor="login-email">Email address
            <input id="login-email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <label htmlFor="login-password">Password
            <input id="login-password" type="password" autoComplete={mode === 'signIn' ? 'current-password' : 'new-password'} minLength={6} required value={password} onChange={(event) => setPassword(event.target.value)} />
          </label>
          {error && <p className="form-alert" role="alert">{error}</p>}
          {message && <p className="form-alert" role="status">{message}</p>}
          <Button type="submit" variant="primary" disabled={pending || authState.loading || !firebaseConfigured} aria-busy={pending}>
            {pending ? 'Please wait…' : mode === 'signIn' ? 'Sign in' : 'Create student account'}
          </Button>
          {verificationUser && <div className="cluster">
            <Button type="button" variant="secondary" size="small" onClick={resendVerification} disabled={pending || !firebaseConfigured}>
              Resend verification email
            </Button>
            <Button type="button" variant="quiet" size="small" onClick={continueAfterVerification} disabled={pending}>
              I’ve verified my email
            </Button>
          </div>}
        </form>
        <div className="cluster">
          <span className="muted small">{mode === 'signIn' ? 'New to InternshipNodes?' : 'Already have an account?'}</span>
          <Button type="button" variant="quiet" size="small" onClick={() => { setMode(mode === 'signIn' ? 'createAccount' : 'signIn'); setError(''); setMessage(''); }}>
            {mode === 'signIn' ? 'Create a student account' : 'Sign in instead'}
          </Button>
        </div>
        <p className="form-hint">Administrators are provisioned by an authorized project operator. This page has no admin signup or role selector.</p>
        <Link to="/internships" className="button button--secondary">Browse internships</Link>
      </Card>
    </div>
  );
}
