import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, Card, PageHeading, Tag } from '../components/ui';
import { callApi } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import { supabase } from '../lib/supabase';

type RegistrationPath = 'student' | 'organization';
type WhoAmI = { profile: { role: string; status: string } };

function friendlySignupError(error: unknown) {
  const message = error instanceof Error ? error.message : '';
  if (/signup.*disabled|signups.*not allowed|signups are disabled/i.test(message)) {
    return 'Student registration is not enabled for this Supabase project yet. Please contact the platform team.';
  }
  if (/password.*(at least|short|minimum)/i.test(message)) return 'Choose a password that meets the minimum length requirement.';
  if (/invalid.*email|email.*invalid/i.test(message)) return 'Enter a valid email address.';
  if (/too many requests|rate limit/i.test(message)) return 'There have been too many attempts. Wait a little and try again.';
  return 'We could not complete registration. Check your details and try again.';
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'The request could not be submitted. Please try again.';
}

export function SignupPage() {
  const [path, setPath] = useState<RegistrationPath>('student');
  const [fullName, setFullName] = useState('');
  const [studentEmail, setStudentEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [contactName, setContactName] = useState('');
  const [organizationEmail, setOrganizationEmail] = useState('');
  const [town, setTown] = useState('');
  const [interest, setInterest] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [organizationSubmitted, setOrganizationSubmitted] = useState(false);
  const { configured, loading, user, profile } = useAuth();
  const navigate = useNavigate();

  function choosePath(next: RegistrationPath) {
    if (pending) return;
    setPath(next);
    setError('');
    setMessage('');
    setOrganizationSubmitted(false);
  }

  async function submitStudent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setMessage('');
    if (!supabase) {
      setError('Supabase Auth is not configured. Add the browser-safe Supabase URL and publishable key.');
      return;
    }
    if (password !== confirmPassword) {
      setError('The passwords do not match.');
      return;
    }
    if (password.length < 8) {
      setError('Use a password with at least 8 characters.');
      return;
    }

    setPending(true);
    try {
      const { data, error: signupError } = await supabase.auth.signUp({
        email: studentEmail.trim(),
        password,
        options: { data: { display_name: fullName.trim() } },
      });
      if (signupError) throw signupError;

      if (data.session?.access_token) {
        try {
          const result = await callApi<WhoAmI>('whoAmI', {}, data.session.access_token);
          if (result.profile.status !== 'active') {
            setMessage('Your Supabase account is created, but platform access is pending review. Contact the platform team if you need help.');
            return;
          }
          setMessage('Your student account is ready. Opening your dashboard…');
          navigate(result.profile.role === 'platformAdmin' ? '/admin' : '/dashboard', { replace: true });
          return;
        } catch {
          setMessage('Your Supabase account was created. Confirm your email if prompted, then sign in so your InternshipNodes profile can be linked.');
          return;
        }
      }

      setMessage('If this address can be registered, check your email for the confirmation link. After confirming, return to sign in.');
    } catch (cause) {
      setError(friendlySignupError(cause));
    } finally {
      setPending(false);
    }
  }

  async function submitOrganization(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setMessage('');
    setPending(true);
    try {
      await callApi('submitEnquiry', {
        kind: 'partnership',
        institution: organizationName.trim(),
        town: town.trim(),
        contactName: contactName.trim(),
        email: organizationEmail.trim(),
        interest: interest.trim(),
      });
      setOrganizationSubmitted(true);
      setMessage('Your onboarding request has been sent for administrator review. This request does not create an account or grant platform access.');
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="signup-page">
      <PageHeading
        eyebrow="Join InternshipNodes"
        title="Create an account or partner with us"
        description="Students can register for a personal account. Organizations can request onboarding and will be reviewed before any staff access is provisioned."
      />
      {!configured && <Card className="notice-card" role="status"><Tag tone="warning">Setup required</Tag><p className="muted small" style={{ marginTop: 10 }}>Supabase is not configured in this build. Account creation and onboarding requests need the browser-safe Supabase URL and publishable key.</p></Card>}

      <div className="auth-shell signup-shell">
        <Card className="stack signup-form-card">
          <div className="signup-paths" role="group" aria-label="Choose how to join InternshipNodes">
            <button type="button" className={path === 'student' ? 'signup-path signup-path--active' : 'signup-path'} aria-pressed={path === 'student'} onClick={() => choosePath('student')}>I’m a student</button>
            <button type="button" className={path === 'organization' ? 'signup-path signup-path--active' : 'signup-path'} aria-pressed={path === 'organization'} onClick={() => choosePath('organization')}>We’re an organization</button>
          </div>

          {path === 'student' ? (
            <>
              <div><h2>Student account</h2><p className="muted small" style={{ marginTop: 6 }}>Use your own email address. Your student profile is created through the secure application API after your Supabase account is confirmed.</p></div>
              {user ? (
                <div className="form-alert" role="status">
                  <p>{profile?.status === 'active' ? 'You are already signed in.' : 'A Supabase session is already active, but this account does not currently have active platform access.'}</p>
                  <Link to={profile?.status === 'active' ? '/dashboard' : '/login'} className="button button--secondary button--small" style={{ marginTop: 10 }}>{profile?.status === 'active' ? 'Open dashboard' : 'Go to sign in'}</Link>
                </div>
              ) : (
                <form className="form-stack" onSubmit={submitStudent}>
                  <label htmlFor="signup-full-name">Full name<input id="signup-full-name" type="text" autoComplete="name" maxLength={120} required value={fullName} onChange={(event) => setFullName(event.target.value)} /></label>
                  <label htmlFor="signup-student-email">Email address<input id="signup-student-email" type="email" autoComplete="email" maxLength={254} required value={studentEmail} onChange={(event) => setStudentEmail(event.target.value)} /></label>
                  <label htmlFor="signup-password">Password<input id="signup-password" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} /><span className="form-hint">At least 8 characters.</span></label>
                  <label htmlFor="signup-confirm-password">Confirm password<input id="signup-confirm-password" type="password" autoComplete="new-password" minLength={8} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>
                  {error && path === 'student' && <p className="form-alert" role="alert">{error}</p>}
                  {message && path === 'student' && <p className="form-alert" role="status" aria-live="polite">{message}</p>}
                  <Button type="submit" variant="primary" disabled={pending || loading || !configured} aria-busy={pending}>{pending ? 'Creating account…' : 'Create student account'}</Button>
                  <p className="form-hint">By registering, you create a standard student account only. Administrator and staff access are assigned separately through an authorized process.</p>
                </form>
              )}
            </>
          ) : (
            <>
              <div><h2>Organization onboarding</h2><p className="muted small" style={{ marginTop: 6 }}>Tell the platform team about your organization and how you would like to support student placements.</p></div>
              {organizationSubmitted ? (
                <div className="stack" role="status" aria-live="polite"><p className="form-alert">{message}</p><Button type="button" variant="secondary" onClick={() => { setOrganizationSubmitted(false); setMessage(''); }}>Submit another request</Button></div>
              ) : (
                <form className="form-stack" onSubmit={submitOrganization}>
                  <label htmlFor="signup-organization-name">Organization name<input id="signup-organization-name" type="text" maxLength={180} required value={organizationName} onChange={(event) => setOrganizationName(event.target.value)} /></label>
                  <div className="form-row">
                    <label htmlFor="signup-contact-name">Contact person<input id="signup-contact-name" type="text" autoComplete="name" maxLength={120} required value={contactName} onChange={(event) => setContactName(event.target.value)} /></label>
                    <label htmlFor="signup-organization-town">Town or city<input id="signup-organization-town" type="text" maxLength={100} required value={town} onChange={(event) => setTown(event.target.value)} /></label>
                  </div>
                  <label htmlFor="signup-organization-email">Contact email<input id="signup-organization-email" type="email" autoComplete="email" maxLength={254} required value={organizationEmail} onChange={(event) => setOrganizationEmail(event.target.value)} /></label>
                  <label htmlFor="signup-organization-interest">How would your organization like to support student placements?<textarea id="signup-organization-interest" maxLength={5000} required value={interest} onChange={(event) => setInterest(event.target.value)} /></label>
                  {error && path === 'organization' && <p className="form-alert" role="alert">{error}</p>}
                  <Button type="submit" variant="primary" disabled={pending || !configured} aria-busy={pending}>{pending ? 'Sending request…' : 'Request organization onboarding'}</Button>
                  <p className="form-hint">Submitting this form does not create an organization login. An administrator must review and verify the organization before staff accounts can be provisioned.</p>
                </form>
              )}
            </>
          )}
          {path === 'student' && !user && <p className="form-hint">Already registered? <Link to="/login">Sign in</Link>.</p>}
          {path === 'organization' && message && !organizationSubmitted && <p className="form-alert" role="status" aria-live="polite">{message}</p>}
        </Card>

        <Card className="stack signup-aside">
          <Tag tone="warning">How access works</Tag>
          <h2>One platform, the right access for each account</h2>
          <div className="signup-step"><h3>Students</h3><p className="muted small">Create an account with Supabase Auth, confirm your email if prompted, then use student placement and learning tools.</p></div>
          <div className="signup-step"><h3>Organizations</h3><p className="muted small">Submit an onboarding request. The platform team reviews it and verifies the organization before linking any staff accounts.</p></div>
          <p className="form-hint">Roles and permissions are checked by the server against Firestore profiles. This page cannot grant admin, coordinator, or host-supervisor access.</p>
          <Link to="/internships" className="button button--secondary">Browse internships first</Link>
        </Card>
      </div>
    </div>
  );
}
