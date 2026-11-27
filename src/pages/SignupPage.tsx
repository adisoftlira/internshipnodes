import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, Card, PageHeading, Tag } from '../components/ui';
import { callApi } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import { supabase } from '../lib/supabase';

type RegistrationRole = 'student' | 'hostSupervisor' | 'universityCoordinator';
type WhoAmI = { profile: { role: string; status: string } };

const roles: { id: RegistrationRole; label: string; description: string }[] = [
  { id: 'student', label: 'Student', description: 'Find placements, submit applications, and track your learning.' },
  { id: 'hostSupervisor', label: 'Host organisation', description: 'Register as the person supervising interns at your organisation.' },
  { id: 'universityCoordinator', label: 'University coordinator', description: 'Coordinate placements for your institution.' },
];

function friendlySignupError(error: unknown) {
  const message = error instanceof Error ? error.message : '';
  if (/already registered|already exists|duplicate/i.test(message)) return 'An account may already exist for this email. Try signing in or resetting the password.';
  if (/terms|privacy|acceptance/i.test(message)) return 'Accept the Terms of Service and Privacy Policy to continue.';
  if (/signup.*disabled|signups.*not allowed/i.test(message)) return 'Registration is temporarily unavailable. Please try again later.';
  if (/password.*(at least|short|minimum)/i.test(message)) return 'Choose a password that meets the minimum length requirement.';
  if (/invalid.*email|email.*invalid/i.test(message)) return 'Enter a valid email address.';
  if (/too many requests|rate limit/i.test(message)) return 'There have been too many attempts. Wait a little and try again.';
  return 'We could not complete registration. Check your details and try again.';
}

function passwordScore(password: string) {
  return [password.length >= 8, /[a-z]/.test(password), /[A-Z]/.test(password), /\d/.test(password), /[^A-Za-z0-9]/.test(password)].filter(Boolean).length;
}

export function SignupPage() {
  const [role, setRole] = useState<RegistrationRole>('student');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [town, setTown] = useState('');
  const [region, setRegion] = useState('Central');
  const [position, setPosition] = useState('');
  const [affiliationName, setAffiliationName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [institutionName, setInstitutionName] = useState('');
  const [course, setCourse] = useState('');
  const [studyYear, setStudyYear] = useState('');
  const [graduationYear, setGraduationYear] = useState('');
  const [organizationType, setOrganizationType] = useState('company');
  const [organizationAddress, setOrganizationAddress] = useState('');
  const [organizationDescription, setOrganizationDescription] = useState('');
  const [organizationWebsite, setOrganizationWebsite] = useState('');
  const [organizationOfficialPhone, setOrganizationOfficialPhone] = useState('');
  const [institutionType, setInstitutionType] = useState('university');
  const [institutionAddress, setInstitutionAddress] = useState('');
  const [department, setDepartment] = useState('');
  const [institutionWebsite, setInstitutionWebsite] = useState('');
  const [officialInstitutionalEmail, setOfficialInstitutionalEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const { configured, loading, user, profile } = useAuth();
  const navigate = useNavigate();
  const score = useMemo(() => passwordScore(password), [password]);
  const affiliationLabel = role === 'hostSupervisor' ? 'Host organisation name' : 'University or institution name';

  function chooseRole(next: RegistrationRole) {
    if (pending) return;
    setRole(next);
    setError('');
    setMessage('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setMessage('');
    if (!supabase) { setError('Account registration is temporarily unavailable. Please try again later.'); return; }
    if (password !== confirmPassword) { setError('The passwords do not match.'); return; }
    if (score < 4) { setError('Use at least 8 characters with uppercase, lowercase, a number, and a symbol.'); return; }
    if (!termsAccepted || !privacyAccepted) { setError('Accept the Terms of Service and Privacy Policy to continue.'); return; }
    setPending(true);
    try {
      const metadata: Record<string, unknown> = {
        registration_role: role,
        display_name: fullName.trim(),
        phone: phone.trim(),
        town: town.trim(),
        region,
        terms_accepted: termsAccepted,
        privacy_accepted: privacyAccepted,
      };
      if (role === 'student') Object.assign(metadata, { institution_name: institutionName.trim(), course: course.trim(), study_year: studyYear, graduation_year: graduationYear.trim() });
      if (role !== 'student') Object.assign(metadata, {
        position: position.trim(),
        contact_email: contactEmail.trim(),
        ...(role === 'hostSupervisor' ? { organization_name: affiliationName.trim() } : { institution_name: affiliationName.trim() }),
        ...(role === 'hostSupervisor' ? { organization_type: organizationType, organization_address: organizationAddress.trim(), organization_description: organizationDescription.trim(), organization_website: organizationWebsite.trim(), organization_official_phone: organizationOfficialPhone.trim() } : { institution_type: institutionType, institution_address: institutionAddress.trim(), department: department.trim(), institution_website: institutionWebsite.trim(), official_institutional_email: officialInstitutionalEmail.trim() }),
      });
      const { data, error: signupError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: { data: metadata, emailRedirectTo: `${window.location.origin}/auth/callback` },
      });
      if (signupError) throw signupError;
      if (!data.session?.access_token) {
        setMessage(role === 'student'
          ? 'Account created. Check your inbox and confirm your email before signing in.'
          : 'Registration received. Confirm your email first; an administrator will review your affiliation before access is activated.');
        return;
      }
      try {
        const result = await callApi<WhoAmI>('whoAmI', {}, data.session.access_token);
        if (result.profile.status !== 'active') {
          setMessage('Your email is confirmed. Your registration is pending administrator review.');
          return;
        }
        setMessage('Your account is ready. Opening your dashboard…');
        navigate(result.profile.role === 'platformAdmin' ? '/admin' : '/dashboard', { replace: true });
      } catch {
        setMessage('Your account was created. Confirm your email, then sign in to continue.');
      }
    } catch (cause) {
      setError(friendlySignupError(cause));
    } finally {
      setPending(false);
    }
  }

  return <div className="signup-page">
    <PageHeading eyebrow="Join InternshipNodes" title="Create the right account for your placement journey" description="Students can activate immediately after email confirmation. Host organisations and university coordinators are reviewed before privileged access is enabled." />
    {!configured && <Card className="notice-card" role="status"><Tag tone="warning">Setup required</Tag><p className="muted small" style={{ marginTop: 10 }}>Account registration is temporarily unavailable. Please try again later.</p></Card>}
    <div className="auth-shell signup-shell">
      <Card className="stack signup-form-card">
        <div className="signup-paths signup-paths--three" role="group" aria-label="Choose account type">
          {roles.map((item) => <button key={item.id} type="button" className={role === item.id ? 'signup-path signup-path--active' : 'signup-path'} aria-pressed={role === item.id} onClick={() => chooseRole(item.id)}>{item.label}</button>)}
        </div>
        <div><h2>{roles.find((item) => item.id === role)?.label} account</h2><p className="muted small" style={{ marginTop: 6 }}>{roles.find((item) => item.id === role)?.description}</p></div>
        {user ? <div className="form-alert" role="status"><p>{profile?.status === 'active' ? 'You are already signed in.' : 'You are signed in, but this registration is not active yet.'}</p><Link to={profile?.role === 'platformAdmin' ? '/admin' : '/dashboard'} className="button button--secondary button--small" style={{ marginTop: 10 }}>Continue</Link></div> : <form className="form-stack" onSubmit={submit}>
          <div className="form-row"><label htmlFor="signup-full-name">Full name<input id="signup-full-name" type="text" autoComplete="name" maxLength={120} required value={fullName} onChange={(event) => setFullName(event.target.value)} /></label><label htmlFor="signup-email">Email address<input id="signup-email" type="email" autoComplete="email" maxLength={254} required value={email} onChange={(event) => setEmail(event.target.value)} /></label></div>
          <div className="form-row"><label htmlFor="signup-phone">Phone number<input id="signup-phone" type="tel" autoComplete="tel" maxLength={40} required value={phone} onChange={(event) => setPhone(event.target.value)} /></label><label htmlFor="signup-town">Town or district<input id="signup-town" type="text" maxLength={100} required value={town} onChange={(event) => setTown(event.target.value)} /></label></div>
          <label htmlFor="signup-region">Uganda region<select id="signup-region" value={region} onChange={(event) => setRegion(event.target.value)}>{['Central', 'Eastern', 'Northern', 'Western'].map((item) => <option key={item}>{item}</option>)}</select></label>
          {role === 'student' && <><div className="form-row"><label htmlFor="signup-institution-name">University or college/institution name<input id="signup-institution-name" type="text" maxLength={180} required value={institutionName} onChange={(event) => setInstitutionName(event.target.value)} /></label><label htmlFor="signup-course">Course or programme of study<input id="signup-course" type="text" maxLength={180} required value={course} onChange={(event) => setCourse(event.target.value)} /></label></div><div className="form-row"><label htmlFor="signup-study-year">Current year of study<select id="signup-study-year" required value={studyYear} onChange={(event) => setStudyYear(event.target.value)}><option value="">Choose year</option>{['Year 1', 'Year 2', 'Year 3', 'Year 4', 'Year 5+', 'Other'].map((item) => <option key={item}>{item}</option>)}</select></label><label htmlFor="signup-graduation-year">Expected graduation year <span className="muted">(optional)</span><input id="signup-graduation-year" type="text" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={graduationYear} onChange={(event) => setGraduationYear(event.target.value)} /></label></div></>}
          {role !== 'student' && <><div className="form-row"><label htmlFor="signup-affiliation">{affiliationLabel}<input id="signup-affiliation" type="text" maxLength={180} required value={affiliationName} onChange={(event) => setAffiliationName(event.target.value)} /></label><label htmlFor="signup-position">Your position<input id="signup-position" type="text" maxLength={120} required value={position} onChange={(event) => setPosition(event.target.value)} /></label></div><label htmlFor="signup-contact-email">Organisation or institution contact email<input id="signup-contact-email" type="email" autoComplete="email" maxLength={254} required value={contactEmail} onChange={(event) => setContactEmail(event.target.value)} /></label>{role === 'hostSupervisor' ? <><div className="form-row"><label htmlFor="signup-organization-type">Organisation type<select id="signup-organization-type" required value={organizationType} onChange={(event) => setOrganizationType(event.target.value)}>{['company', 'NGO', 'government agency', 'school', 'hospital', 'other'].map((item) => <option key={item}>{item}</option>)}</select></label><label htmlFor="signup-organization-address">Physical address<input id="signup-organization-address" type="text" maxLength={300} required value={organizationAddress} onChange={(event) => setOrganizationAddress(event.target.value)} /></label></div><label htmlFor="signup-organization-description">Organisation description <span className="muted">(optional)</span><textarea id="signup-organization-description" maxLength={2000} value={organizationDescription} onChange={(event) => setOrganizationDescription(event.target.value)} /></label><div className="form-row"><label htmlFor="signup-organization-website">Website <span className="muted">(optional)</span><input id="signup-organization-website" type="url" placeholder="https://" value={organizationWebsite} onChange={(event) => setOrganizationWebsite(event.target.value)} /></label><label htmlFor="signup-organization-phone">Official phone <span className="muted">(optional)</span><input id="signup-organization-phone" type="tel" maxLength={40} value={organizationOfficialPhone} onChange={(event) => setOrganizationOfficialPhone(event.target.value)} /></label></div></> : <><div className="form-row"><label htmlFor="signup-institution-type">Institution type<select id="signup-institution-type" required value={institutionType} onChange={(event) => setInstitutionType(event.target.value)}>{['university', 'college', 'vocational institution', 'other'].map((item) => <option key={item}>{item}</option>)}</select></label><label htmlFor="signup-institution-address">Physical address<input id="signup-institution-address" type="text" maxLength={300} required value={institutionAddress} onChange={(event) => setInstitutionAddress(event.target.value)} /></label></div><label htmlFor="signup-department">Department or faculty<input id="signup-department" type="text" maxLength={180} required value={department} onChange={(event) => setDepartment(event.target.value)} /></label><div className="form-row"><label htmlFor="signup-institution-website">Official website <span className="muted">(optional)</span><input id="signup-institution-website" type="url" placeholder="https://" value={institutionWebsite} onChange={(event) => setInstitutionWebsite(event.target.value)} /></label><label htmlFor="signup-official-email">Official institutional email <span className="muted">(optional)</span><input id="signup-official-email" type="email" value={officialInstitutionalEmail} onChange={(event) => setOfficialInstitutionalEmail(event.target.value)} /></label></div></>}</>}
          <label htmlFor="signup-password">Password<div className="input-with-action"><input id="signup-password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} /><button type="button" className="input-action" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? 'Hide' : 'Show'}</button></div><span className="password-strength" aria-live="polite"><span style={{ width: `${score * 20}%` }} /> </span><span className="form-hint">Use 8+ characters, including uppercase, lowercase, a number, and a symbol.</span></label>
          <label htmlFor="signup-confirm-password">Confirm password<div className="input-with-action"><input id="signup-confirm-password" type={showConfirm ? 'text' : 'password'} autoComplete="new-password" minLength={8} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /><button type="button" className="input-action" onClick={() => setShowConfirm((value) => !value)} aria-label={showConfirm ? 'Hide confirmation password' : 'Show confirmation password'}>{showConfirm ? 'Hide' : 'Show'}</button></div></label>
          <label className="check-row"><input type="checkbox" checked={termsAccepted} onChange={(event) => setTermsAccepted(event.target.checked)} required /><span>I accept the <Link to="/terms" target="_blank">Terms of Service</Link>.</span></label>
          <label className="check-row"><input type="checkbox" checked={privacyAccepted} onChange={(event) => setPrivacyAccepted(event.target.checked)} required /><span>I have read the <Link to="/privacy" target="_blank">Privacy Policy</Link>.</span></label>
          {error && <p className="form-alert" role="alert">{error}</p>}{message && <p className="form-alert" role="status" aria-live="polite">{message}</p>}
          <Button type="submit" variant="primary" disabled={pending || loading || !configured} aria-busy={pending}>{pending ? 'Creating account…' : `Create ${role === 'student' ? 'student' : 'registration'} account`}</Button>
          <p className="form-hint">Administrator access is never created through public registration. Staff and coordinator access is enabled only after trusted administrator review.</p>
        </form>}
        {!user && <p className="form-hint">Already registered? <Link to="/login">Sign in</Link>.</p>}
      </Card>
      <Card className="stack signup-aside"><Tag tone="warning">How access works</Tag><h2>Verified accounts, clear responsibilities</h2><div className="signup-step"><h3>Students</h3><p className="muted small">Confirm your email, complete your profile, and apply for published opportunities.</p></div><div className="signup-step"><h3>Host organisations</h3><p className="muted small">Your affiliation is created as pending and must be verified before supervising placements.</p></div><div className="signup-step"><h3>Universities</h3><p className="muted small">Your institution is reviewed before coordinator tools become available.</p></div><Link to="/internships" className="button button--secondary">Browse internships first</Link></Card>
    </div>
  </div>;
}
