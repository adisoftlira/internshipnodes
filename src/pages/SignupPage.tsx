import { useMemo, useState, type FormEvent, type InputHTMLAttributes } from 'react';
import { Link, useLocation, useNavigate, useSearchParams, type Location } from 'react-router-dom';
import { Button } from '../components/ui';
import { callApi } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import { workspacePathForRole } from '../lib/navigation';
import { supabase } from '../lib/supabase';

type RegistrationRole = 'student' | 'hostSupervisor' | 'universityCoordinator';
type WhoAmI = { profile: { role: 'student' | 'hostSupervisor' | 'universityCoordinator' | 'platformAdmin'; status: string } };
type LocationState = { from?: string; backgroundLocation?: Location; modalHistoryEntry?: boolean } | null;

const roles: { id: RegistrationRole; label: string; description: string }[] = [
  { id: 'student', label: 'Student', description: 'Find placements, submit applications, and track your learning.' },
  { id: 'hostSupervisor', label: 'Host organisation', description: 'Register as the person supervising interns at your organisation.' },
  { id: 'universityCoordinator', label: 'University', description: 'Coordinate placements for your institution.' },
];
const interestOptions = ['Health', 'Engineering', 'ICT', 'Education', 'Agriculture'];
const cycleOptions = ['1-2', '3-5', '6-10', '10+'];
const supervisorOptions = ['1', '2', '3 or more'];
const studentVolumeOptions = ['Under 50', '50-200', '200-500', '500+'];
const stepLabels = ['Account', 'Studies / affiliation', 'Interests / details', 'Review', 'Activate'];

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
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const routeState = location.state as LocationState;
  const authState = routeState?.backgroundLocation ? { backgroundLocation: routeState.backgroundLocation, from: routeState.from, modalHistoryEntry: true } : undefined;
  const requestedRole = searchParams.get('role');
  const initialRole: RegistrationRole = requestedRole === 'hostSupervisor' || requestedRole === 'universityCoordinator' ? requestedRole : 'student';
  const [role, setRole] = useState<RegistrationRole>(initialRole);
  const [step, setStep] = useState(0);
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
  const [interests, setInterests] = useState<string[]>([]);
  const [organizationType, setOrganizationType] = useState('company');
  const [organizationAddress, setOrganizationAddress] = useState('');
  const [organizationDescription, setOrganizationDescription] = useState('');
  const [organizationWebsite, setOrganizationWebsite] = useState('');
  const [organizationOfficialPhone, setOrganizationOfficialPhone] = useState('');
  const [organizationRegistrationNumber, setOrganizationRegistrationNumber] = useState('');
  const [internsPerCycle, setInternsPerCycle] = useState('');
  const [namedSupervisorsAvailable, setNamedSupervisorsAvailable] = useState('');
  const [placementAreas, setPlacementAreas] = useState('');
  const [institutionType, setInstitutionType] = useState('university');
  const [institutionAddress, setInstitutionAddress] = useState('');
  const [department, setDepartment] = useState('');
  const [institutionWebsite, setInstitutionWebsite] = useState('');
  const [officialInstitutionalEmail, setOfficialInstitutionalEmail] = useState('');
  const [accreditationDetails, setAccreditationDetails] = useState('');
  const [facultiesParticipating, setFacultiesParticipating] = useState('');
  const [studentsExpectedOnPlacement, setStudentsExpectedOnPlacement] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [pending, setPending] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [resendMessage, setResendMessage] = useState('');
  const { configured, loading, user, profile } = useAuth();
  const navigate = useNavigate();
  const score = useMemo(() => passwordScore(password), [password]);
  const currentRole = roles.find((item) => item.id === role)!;

  function chooseRole(nextRole: RegistrationRole) {
    setRole(nextRole);
    setStep(0);
    setError('');
    setMessage('');
    setResendMessage('');
  }

  function nextStep() {
    setError('');
    if (step === 0 && (!fullName.trim() || !email.trim() || !phone.trim() || !town.trim() || score < 4 || password !== confirmPassword)) {
      setError('Complete your contact details and choose a strong matching password before continuing.');
      return;
    }
    if (step === 1 && role === 'student' && (!institutionName.trim() || !course.trim() || !studyYear)) {
      setError('Complete your institution, programme, and year of study before continuing.');
      return;
    }
    if (step === 1 && role !== 'student' && (!affiliationName.trim() || !position.trim() || !contactEmail.trim())) {
      setError('Complete your organisation or institution details before continuing.');
      return;
    }
    if (step === 2 && role === 'student' && interests.length === 0) {
      setError('Choose at least one area of interest so we can help match you with relevant placements.');
      return;
    }
    if (step === 2 && role === 'hostSupervisor' && (!internsPerCycle || !namedSupervisorsAvailable || !placementAreas.trim())) {
      setError('Complete your placement capacity, supervisor availability, and placement areas.');
      return;
    }
    if (step === 2 && role === 'universityCoordinator' && (!facultiesParticipating.trim() || !studentsExpectedOnPlacement)) {
      setError('Tell us which faculties will participate and your expected placement cohort size.');
      return;
    }
    setStep((value) => Math.min(value + 1, 3));
  }

  async function resendConfirmation() {
    setError('');
    setResendMessage('');
    if (!email.trim()) {
      setError('Enter the email address used for registration.');
      return;
    }
    if (!supabase) {
      setError('Email confirmation is temporarily unavailable. Please try again later.');
      return;
    }
    setResending(true);
    try {
      const { error: resendError } = await supabase.auth.resend({
        type: 'signup',
        email: email.trim(),
        options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
      });
      if (resendError) throw resendError;
      setResendMessage('If an unconfirmed account exists for this address, a new confirmation link is on its way.');
    } catch {
      setError('We could not send a new confirmation email. Wait a moment and try again.');
    } finally {
      setResending(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setMessage('');
    setResendMessage('');
    if (!supabase) {
      setError('Account registration is temporarily unavailable. Please try again later.');
      return;
    }
    if (!termsAccepted || !privacyAccepted) {
      setError('Accept the Terms of Service and Privacy Policy to continue.');
      return;
    }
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
      if (role === 'student') {
        Object.assign(metadata, {
          institution_name: institutionName.trim(),
          course: course.trim(),
          study_year: studyYear,
          graduation_year: graduationYear.trim(),
          skills_and_interests: interests.join(', '),
        });
      } else {
        Object.assign(metadata, {
          position: position.trim(),
          contact_email: contactEmail.trim(),
          ...(role === 'hostSupervisor'
            ? {
                organization_name: affiliationName.trim(),
                organization_type: organizationType,
                organization_address: organizationAddress.trim(),
                organization_description: organizationDescription.trim(),
                organization_website: organizationWebsite.trim(),
                organization_official_phone: organizationOfficialPhone.trim(),
                organization_registration_number: organizationRegistrationNumber.trim(),
                interns_per_cycle: internsPerCycle,
                named_supervisors_available: namedSupervisorsAvailable,
                placement_areas: placementAreas.trim(),
              }
            : {
                institution_name: affiliationName.trim(),
                institution_type: institutionType,
                institution_address: institutionAddress.trim(),
                department: department.trim(),
                institution_website: institutionWebsite.trim(),
                official_institutional_email: officialInstitutionalEmail.trim(),
                accreditation_details: accreditationDetails.trim(),
                faculties_participating: facultiesParticipating.trim(),
                students_expected_on_placement: studentsExpectedOnPlacement,
              }),
        });
      }
      const registrationPolicies: Array<{ versionId: string; workflow: 'registration' }> = [];
      for (const slug of ['terms-of-service', 'privacy-policy']) {
        try {
          const result = await callApi<{ document: { id: string } }>('getPublishedLegalDocument', { slug });
          registrationPolicies.push({ versionId: result.document.id, workflow: 'registration' });
        } catch { /* A draft or unpublished policy is never treated as published acceptance evidence. */ }
      }
      const { data, error: signupError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: { data: metadata, emailRedirectTo: `${window.location.origin}/auth/callback` },
      });
      if (signupError) throw signupError;
      if (registrationPolicies.length) localStorage.setItem('internshipnode_pending_policy_acceptances', JSON.stringify(registrationPolicies));
      if (!data.session?.access_token) {
        setMessage(`Confirmation email sent to ${email.trim()}. After confirming, review and complete any policy acknowledgements.`);
        setStep(4);
        return;
      }
      try {
        for (const policy of registrationPolicies) await callApi('acceptLegalPolicyVersion', policy, data.session.access_token);
        localStorage.removeItem('internshipnode_pending_policy_acceptances');
      } catch {
        setMessage('Your account was created, but a policy changed while you registered. Sign in and review the latest published version before continuing.');
        setStep(4);
        return;
      }
      try {
        const result = await callApi<WhoAmI>('whoAmI', {}, data.session.access_token);
        if (result.profile.status !== 'active') {
          setMessage('Your email is confirmed. Your registration is pending administrator review.');
          setStep(4);
          return;
        }
        setMessage('Your account is ready. Opening your dashboard…');
        navigate(workspacePathForRole(result.profile.role), { replace: true });
      } catch {
        setMessage('Your account was created. Confirm your email, then sign in to continue.');
        setStep(4);
      }
    } catch (cause) {
      setError(friendlySignupError(cause));
    } finally {
      setPending(false);
    }
  }

  const input = (label: string, value: string, setValue: (value: string) => void, props: InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label>{label}<input required={props.required ?? true} value={value} onChange={(event) => setValue(event.target.value)} {...props} /></label>
  );
  const select = (label: string, value: string, setValue: (value: string) => void, options: string[], required = true) => (
    <label>{label}<select required={required} value={value} onChange={(event) => setValue(event.target.value)}>
      <option value="">Choose an option</option>
      {options.map((item) => <option key={item} value={item}>{item}</option>)}
    </select></label>
  );

  return (
    <div className="reference-auth-page">
      <div className="auth reference-auth">
        <aside>
          <span className="k k text-sun" >Join Internship Node</span>
          <h1>Your workspace in <em className="text-sun">two minutes</em>.</h1>
          <p className="lead">A verified account gives you a clear path from opportunity to completed practical learning.</p>
          <ul className="plain"><li>Your profile helps hosts match you to relevant placements.</li><li>You decide which information can be visible in the directory.</li><li>Hosts and universities are reviewed before privileged access is enabled.</li></ul>
          <p className="auth-footnote">{user ? `You are already signed in${profile?.displayName ? ` as ${profile.displayName}` : ''}.` : <>Already registered? <Link to="/login?modal=1" state={authState}>Sign in</Link></>}</p>
        </aside>
        <main>
          <div className="signup-paths signup-paths--three" role="group" aria-label="Account type">
            {roles.map((item) => <button key={item.id} type="button" className={`signup-path${role === item.id ? ' signup-path--active' : ''}`} aria-pressed={role === item.id} aria-current={role === item.id ? 'page' : undefined} onClick={() => chooseRole(item.id)}>{item.label}</button>)}
          </div>
          <p key={role} className="signup-path-status" role="status" aria-live="polite"><strong>Current registration path:</strong> {currentRole.label} · {currentRole.description}</p>
          <div className="prog" aria-label={`Registration progress, step ${Math.min(step + 1, 5)} of 5`}>
            {stepLabels.map((label, index) => <span key={label} className={index <= step ? 'on' : ''} />)}
          </div>
          <p className="k">Step {Math.min(step + 1, 5)} of 5 · {stepLabels[Math.min(step, 4)]} · {currentRole.label} account</p>
          <form className="reference-form" onSubmit={submit} noValidate>
            {step === 0 && <section className="auth-step">
              <h2>Let’s start with you</h2>
              <p className="hint">{currentRole.description} Start with the contact details used for account setup and authorization.</p>
              <div className="form-row">{input('Full name', fullName, setFullName, { autoComplete: 'name', maxLength: 120 })}{input('Email address', email, setEmail, { type: 'email', autoComplete: 'email', maxLength: 254 })}</div>
              <div className="form-row">{input('Phone number', phone, setPhone, { type: 'tel', autoComplete: 'tel', maxLength: 40 })}{input('Town or district', town, setTown, { maxLength: 100 })}</div>
              <label>Uganda region<select value={region} onChange={(event) => setRegion(event.target.value)}>{['Central', 'Eastern', 'Northern', 'Western'].map((item) => <option key={item}>{item}</option>)}</select></label>
              <div className="form-row">
                <label>Password<div className="input-with-action"><input required minLength={8} type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} /><button type="button" className="input-action" onClick={() => setShowPassword((value) => !value)}>{showPassword ? 'Hide' : 'Show'}</button></div><span className="password-strength"><span className={`password-strength__fill--${score}`} /></span><span className="hint">Use 8+ characters with uppercase, lowercase, a number, and a symbol.</span></label>
                <label>Confirm password<div className="input-with-action"><input required minLength={8} type={showConfirm ? 'text' : 'password'} autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /><button type="button" className="input-action" onClick={() => setShowConfirm((value) => !value)}>{showConfirm ? 'Hide' : 'Show'}</button></div></label>
              </div>
            </section>}

            {step === 1 && <section className="auth-step">
              <h2>{role === 'student' ? 'Your studies' : role === 'hostSupervisor' ? 'Your organisation' : 'Your institution'}</h2>
              <p className="hint">These details support matching, affiliation review, and role-based access. They are not public by default.</p>
              {role === 'student' ? <>
                <div className="form-row">{input('University or college/institution name', institutionName, setInstitutionName, { maxLength: 180 })}{input('Course or programme of study', course, setCourse, { maxLength: 180 })}</div>
                <div className="form-row"><label>Current year of study<select required value={studyYear} onChange={(event) => setStudyYear(event.target.value)}><option value="">Choose year</option>{['Year 1', 'Year 2', 'Year 3', 'Year 4', 'Year 5+', 'Other'].map((item) => <option key={item}>{item}</option>)}</select></label>{input('Expected graduation year (optional)', graduationYear, setGraduationYear, { inputMode: 'numeric', maxLength: 4, required: false })}</div>
              </> : <>
                <div className="form-row">{input(role === 'hostSupervisor' ? 'Host organisation name' : 'University or institution name', affiliationName, setAffiliationName, { maxLength: 180 })}{input('Your position', position, setPosition, { maxLength: 120 })}</div>
                {input('Organisation or institution contact email', contactEmail, setContactEmail, { type: 'email', maxLength: 254 })}
                {role === 'hostSupervisor' ? <>
                  <div className="form-row"><label>Organisation type<select value={organizationType} onChange={(event) => setOrganizationType(event.target.value)}>{['company', 'NGO', 'government agency', 'school', 'hospital', 'other'].map((item) => <option key={item}>{item}</option>)}</select></label>{input('Physical address', organizationAddress, setOrganizationAddress, { maxLength: 300 })}</div>
                  <label>Organisation description (optional)<textarea value={organizationDescription} onChange={(event) => setOrganizationDescription(event.target.value)} maxLength={2000} /></label>
                  <div className="form-row">{input('Website (optional)', organizationWebsite, setOrganizationWebsite, { type: 'url', placeholder: 'https://', required: false })}{input('Official phone (optional)', organizationOfficialPhone, setOrganizationOfficialPhone, { type: 'tel', required: false })}</div>
                </> : <>
                  <div className="form-row"><label>Institution type<select value={institutionType} onChange={(event) => setInstitutionType(event.target.value)}>{['university', 'college', 'vocational institution', 'other'].map((item) => <option key={item}>{item}</option>)}</select></label>{input('Physical address', institutionAddress, setInstitutionAddress, { maxLength: 300 })}</div>
                  {input('Department or faculty', department, setDepartment, { maxLength: 180 })}
                  <div className="form-row">{input('Official website (optional)', institutionWebsite, setInstitutionWebsite, { type: 'url', placeholder: 'https://', required: false })}{input('Official institutional email (optional)', officialInstitutionalEmail, setOfficialInstitutionalEmail, { type: 'email', required: false })}</div>
                </>}
              </>}
            </section>}

            {step === 2 && <section className="auth-step">
              {role === 'student' && <>
                <h2>What interests you?</h2>
                <p className="hint">Choose the areas you would like to explore. These help surface relevant placements and are not public by default.</p>
                <div className="cluster" role="group" aria-label="Areas of interest">
                  {interestOptions.map((item) => {
                    const selected = interests.includes(item);
                    return <button key={item} type="button" className={`button button--${selected ? 'primary' : 'secondary'} button--small`} aria-pressed={selected} onClick={() => setInterests((current) => selected ? current.filter((value) => value !== item) : [...current, item])}>{item}</button>;
                  })}
                </div>
                {interests.length > 0 && <p className="form-hint" role="status">Selected: {interests.join(', ')}</p>}
              </>}
              {role === 'hostSupervisor' && <>
                <h2>Placement capacity</h2>
                <p className="hint">Help students and reviewers understand the learning opportunities and supervision your organisation can offer.</p>
                <div className="form-row">{select('Interns per cycle', internsPerCycle, setInternsPerCycle, cycleOptions)}{select('Named supervisors available', namedSupervisorsAvailable, setNamedSupervisorsAvailable, supervisorOptions)}</div>
                <label>Placement areas <span className="muted">(e.g. laboratory, ICT, community outreach)</span><textarea required value={placementAreas} onChange={(event) => setPlacementAreas(event.target.value)} maxLength={1000} /></label>
                <label>Organisation registration number (URSB) <span className="muted">(optional / where applicable)</span><input value={organizationRegistrationNumber} onChange={(event) => setOrganizationRegistrationNumber(event.target.value)} maxLength={120} /></label>
              </>}
              {role === 'universityCoordinator' && <>
                <h2>Programmes and placement cohort</h2>
                <p className="hint">Share which faculties will participate and the approximate number of students you expect to place.</p>
                <label>Faculties taking part<textarea required value={facultiesParticipating} onChange={(event) => setFacultiesParticipating(event.target.value)} maxLength={500} placeholder="For example: Health Sciences, Engineering, ICT" /></label>
                {select('Students expected on placement', studentsExpectedOnPlacement, setStudentsExpectedOnPlacement, studentVolumeOptions)}
                <label>NCHE accreditation number <span className="muted">(optional / where applicable)</span><input value={accreditationDetails} onChange={(event) => setAccreditationDetails(event.target.value)} maxLength={1000} /></label>
              </>}
            </section>}

            {step === 3 && <section className="auth-step">
              <h2>Check and confirm</h2>
              <p className="hint">Review your account type and details before sending the registration request.</p>
              <div className="auth-review">
                <strong>{currentRole.label}</strong>
                <span>{fullName || 'Name not entered'} · {email || 'Email not entered'}</span>
                <span>{role === 'student' ? `${institutionName || 'Institution not entered'} · ${course || 'Programme not entered'} · ${studyYear || 'Year not selected'}` : `${affiliationName || 'Affiliation not entered'} · ${position || 'Position not entered'}`}</span>
                {role === 'student' && <span>Interests: {interests.join(', ') || 'None selected'}</span>}
                {role === 'hostSupervisor' && <span>Capacity: {internsPerCycle} interns per cycle · {namedSupervisorsAvailable} supervisors · Areas: {placementAreas}</span>}
                {role === 'universityCoordinator' && <span>Faculties: {facultiesParticipating} · Expected students: {studentsExpectedOnPlacement}</span>}
                <button type="button" className="button button--quiet button--small" onClick={() => setStep(0)}>Edit contact details</button>
                <button type="button" className="button button--quiet button--small" onClick={() => setStep(1)}>Edit role details</button>
                <button type="button" className="button button--quiet button--small" onClick={() => setStep(2)}>Edit interests and capacity</button>
              </div>
              <label className="check-row"><input type="checkbox" checked={termsAccepted} onChange={(event) => setTermsAccepted(event.target.checked)} required /><span>I accept the <Link to="/terms" state={null} target="_blank">Terms of Service</Link>.</span></label>
              <label className="check-row"><input type="checkbox" checked={privacyAccepted} onChange={(event) => setPrivacyAccepted(event.target.checked)} required /><span>I have read the <Link to="/privacy" state={null} target="_blank">Privacy Policy</Link>.</span></label>
            </section>}

            {step === 4 && <section className="auth-step">
              <h2>Check your inbox</h2>
              <p className="hint" role="status">{message}</p>
              <div className="card card mt-20" >
                <strong>Confirmation is the next step.</strong>
                <p className="hint">Check your inbox and spam folder. Host and university registrations remain pending until administrator review.</p>
                <Button type="button" variant="secondary" className="mt-12" disabled={resending} onClick={() => void resendConfirmation()}>{resending ? 'Sending…' : 'Resend confirmation email'}</Button>
                {resendMessage && <p className="form-hint form-hint mt-10" role="status" >{resendMessage}</p>}
              </div>
              <Link className="button button--primary button button--primary mt-20" to="/login?modal=1" state={authState} >Continue to sign in</Link>
            </section>}

            {!configured && step < 4 && <p className="ban" role="alert">Account registration is temporarily unavailable. Please try again later or contact the platform team.</p>}
            {configured && loading && step < 4 && <p className="form-hint" role="status" aria-live="polite">Checking your existing account session…</p>}
            {error && <p className="ban" role="alert">{error}</p>}
            {step < 4 && <div className="cluster cluster--between cluster cluster--between mt-24" >
              <Link className="button button--quiet" to="/" state={null}>Back</Link>
              {step < 3
                ? <Button type="button" variant="primary" onClick={nextStep}>Continue</Button>
                : <Button type="submit" variant="primary" disabled={pending || loading || !configured}>{pending ? 'Creating account…' : `Create ${role === 'student' ? 'student' : 'registration'} account`}</Button>}
            </div>}
          </form>
          <p className="form-hint form-hint mt-18" >Administrator access is never created through public registration. Staff and coordinator access is enabled only after trusted administrator review.</p>
        </main>
      </div>
    </div>
  );
}
