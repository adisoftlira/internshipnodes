import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useParams } from 'react-router-dom';
import { Button, Card, EmptyState, PageHeading, Tag } from '../components/ui';
import { ProfilePage } from './ProfilePage';
import { useAuth } from '../lib/AuthContext';
import { callApi } from '../lib/api';
import { supabase } from '../lib/supabase';

type Application = {
  id: string; internshipId: string; status: string; submittedAt: string | null; reviewedAt: string | null;
  decisionNote: string | null; internshipTitle: string; host: string; town?: string; region?: string;
  placement?: { title?: string; role?: string; host?: string; region?: string; town?: string } | null;
};
type Listing = { id: string; title?: string; role?: string; host?: string; town?: string; region?: string; applicationDeadline?: string | null; status?: string };
type SavedPlacement = { internshipId: string; createdAt: string; listing: Listing | null };
type Dashboard = { applications: Application[] };

function date(value?: string | null) {
  if (!value) return 'Not recorded';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? 'Not recorded' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(parsed);
}
function titleCase(value: string) { return value.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (letter) => letter.toUpperCase()); }
function statusTone(value: string): 'neutral' | 'success' | 'warning' | 'accent' {
  if (['accepted', 'shortlisted', 'active', 'completed'].includes(value)) return 'success';
  if (['rejected', 'withdrawn', 'cancelled'].includes(value)) return 'neutral';
  if (['underReview', 'pending'].includes(value)) return 'warning';
  return 'accent';
}
function useStudentApplications() {
  const { profile } = useAuth();
  const [applications, setApplications] = useState<Application[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    if (!profile || profile.role !== 'student' || profile.status !== 'active') { setApplications([]); setLoading(false); return; }
    setLoading(true); setError('');
    try { const result = await callApi<Dashboard>('getMyDashboard'); setApplications(result.applications ?? []); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Applications could not be loaded.'); }
    finally { setLoading(false); }
  }, [profile?.role, profile?.status, profile?.uid]);
  useEffect(() => { void load(); }, [load]);
  return { applications, loading, error, reload: load };
}

export function StudentProfileViewPage() {
  const { profile, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Card><p role="status">Loading your profile…</p></Card>;
  if (!profile) return <Navigate to="/login?modal=1" replace state={{ backgroundLocation: { ...location, pathname: '/', search: '', hash: '', state: null }, from: `${location.pathname}${location.search}${location.hash}` }} />;
  if (profile.role !== 'student' || profile.status !== 'active') return <Card role="status"><EmptyState title="Student access required">This private profile view is for active student accounts.</EmptyState></Card>;
  const fields: [string, string][] = [
    ['Phone', profile.phone ?? ''], ['Contact email', profile.contactEmail ?? ''], ['Town', profile.town ?? ''], ['Region', profile.region ?? ''],
    ['Institution', profile.institutionName ?? ''], ['Programme', profile.course ?? ''], ['Year of study', profile.studyYear ?? ''], ['Expected graduation', profile.graduationYear ?? ''],
    ['Preferred field', profile.preferredInternshipField ?? ''], ['Preferred location', profile.preferredInternshipLocation ?? ''],
  ];
  const filled = fields.filter(([, value]) => value.trim()).length + (profile.displayName ? 1 : 0) + (profile.skillsAndInterests ? 1 : 0);
  const completion = Math.round(filled / (fields.length + 2) * 100);
  return <>
    <PageHeading eyebrow="Student account" title={profile.displayName || 'My profile'} description="Your private student profile and career information. Edit only the fields supported for your account." action={<Link className="button button--primary" to="/profile/edit">Edit profile</Link>} />
    <Card className="stack">
      <div className="cluster cluster--between"><h2>Profile completion</h2><Tag tone={completion >= 80 ? 'success' : 'warning'}>{completion}%</Tag></div>
      <progress max="100" value={completion} aria-label={`Profile ${completion}% complete`} />
      <div className="grid grid--three">{fields.map(([label, value]) => <div key={label} className="profile-summary-field"><strong>{label}</strong><p>{value || <span className="muted">Not added</span>}</p></div>)}</div>
      <section><h2>About me</h2><p>{profile.biography || <span className="muted">Add a short biography to introduce your goals and strengths.</span>}</p></section>
      <section><h2>Education</h2><p className="pre-wrap">{profile.education || <span className="muted">No additional education details recorded.</span>}</p></section>
      <section><h2>Experience</h2><p className="pre-wrap">{profile.experience || <span className="muted">No experience details recorded.</span>}</p></section>
      <section><h2>Skills and interests</h2><p>{profile.skillsAndInterests || <span className="muted">Add your skills and interests.</span>}</p></section>
      <div className="cluster"><Link className="button button--secondary" to="/cv">Manage my CVs</Link></div>
    </Card>
  </>;
}

export function ProfileRoutePage() {
  const { profile, loading } = useAuth();
  if (loading) return <Card><p role="status">Loading your profile…</p></Card>;
  return profile?.role === 'student' ? <StudentProfileViewPage /> : <ProfilePage />;
}

export function MyApplicationsPage() {
  const { applications, loading, error, reload } = useStudentApplications();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const statuses = useMemo(() => [...new Set(applications.map((item) => item.status))].sort(), [applications]);
  const filtered = applications.filter((item) => (status === 'all' || item.status === status) && `${item.internshipTitle} ${item.host}`.toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <PageHeading eyebrow="Student workspace" title="My applications" description="Track the status and decision updates for applications submitted from your account." action={<Button variant="secondary" onClick={() => void reload()} disabled={loading}>{loading ? 'Refreshing…' : 'Refresh'}</Button>} />
    {error && <p className="form-alert" role="alert">{error} <button className="button button--quiet button--small" onClick={() => void reload()}>Try again</button></p>}
    <Card className="stack">
      <div className="form-row"><label>Search applications<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Placement or host" /></label><label>Filter by status<select value={status} onChange={(event) => setStatus(event.target.value)}><option value="all">All statuses</option>{statuses.map((item) => <option value={item} key={item}>{titleCase(item)}</option>)}</select></label></div>
      {loading && <p role="status" className="form-hint">Loading your applications…</p>}
      {!loading && !error && filtered.length === 0 && <EmptyState title={applications.length ? 'No applications match these filters' : 'No applications yet'}>{applications.length ? 'Try another search or status.' : 'When you apply to a placement, its status will appear here.'}</EmptyState>}
      {!loading && filtered.length > 0 && <div className="table-scroll"><table><thead><tr><th>Placement</th><th>Host</th><th>Submitted</th><th>Status</th><th></th></tr></thead><tbody>{filtered.map((item) => <tr key={item.id}><td>{item.internshipTitle || 'Placement'}</td><td>{item.host || 'Not recorded'}</td><td>{date(item.submittedAt)}</td><td><Tag tone={statusTone(item.status)}>{titleCase(item.status)}</Tag></td><td><Link className="button button--secondary button--small" to={`/applications/${item.id}`}>View details</Link></td></tr>)}</tbody></table></div>}
    </Card>
  </>;
}

export function ApplicationDetailsPage() {
  const { applicationId = '' } = useParams();
  const { profile } = useAuth();
  const [application, setApplication] = useState<Application | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    if (!profile || profile.role !== 'student' || profile.status !== 'active') { setApplication(null); setLoading(false); return; }
    setLoading(true); setError('');
    void callApi<{ application: Application }>('getMyApplicationDetails', { applicationId })
      .then((result) => { if (current) setApplication(result.application); })
      .catch((cause) => { if (current) { setApplication(null); setError(cause instanceof Error ? cause.message : 'Application details could not be loaded.'); } })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [applicationId, profile?.role, profile?.status, profile?.uid]);
  if (loading) return <Card><p role="status">Loading application details…</p></Card>;
  if (error) return <Card><p role="alert" className="form-alert">{error}</p><Link to="/applications">Back to applications</Link></Card>;
  if (!application) return <Card><EmptyState title="Application not found">This application is unavailable to your account. It may not exist or belong to another student.</EmptyState><Link className="button button--secondary" to="/applications">Back to applications</Link></Card>;
  return <>
    <PageHeading eyebrow="My applications" title={application.placement?.title || application.placement?.role || application.internshipTitle || 'Application details'} description={application.placement?.host || application.host ? `Submitted to ${application.placement?.host || application.host}` : 'Review the details recorded for your application.'} action={<Link className="button button--secondary" to="/applications">All applications</Link>} />
    <Card className="stack"><div className="cluster cluster--between"><h2>Current status</h2><Tag tone={statusTone(application.status)}>{titleCase(application.status)}</Tag></div>
      <dl className="detail-list"><div><dt>Submitted</dt><dd>{date(application.submittedAt)}</dd></div><div><dt>Last reviewed</dt><dd>{date(application.reviewedAt)}</dd></div><div><dt>Host</dt><dd>{application.placement?.host || application.host || 'Not recorded'}</dd></div><div><dt>Location</dt><dd>{[application.placement?.town, application.placement?.region].filter(Boolean).join(', ') || 'Not recorded'}</dd></div></dl>
      {application.decisionNote && <section><h2>Update from the host</h2><p className="pre-wrap">{application.decisionNote}</p></section>}
      {application.internshipId && <Link className="button button--secondary" to={`/internships/${application.internshipId}`}>View placement information</Link>}
      {application.status === 'applied' && <p className="form-hint">Applications cannot be edited here. Use the placement page or contact the programme team if you need help.</p>}
    </Card>
  </>;
}

export function SavedPlacementsPage() {
  const { profile } = useAuth();
  const [records, setRecords] = useState<SavedPlacement[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    if (!profile || profile.role !== 'student' || profile.status !== 'active') { setRecords([]); setLoading(false); return; }
    setLoading(true); setError('');
    try { const result = await callApi<{ records: SavedPlacement[] }>('getMySavedPlacements'); setRecords(result.records ?? []); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Saved placements could not be loaded.'); }
    finally { setLoading(false); }
  }, [profile?.role, profile?.status, profile?.uid]);
  useEffect(() => { void load(); }, [load]);
  async function remove(id: string) {
    setBusy(id); setError('');
    try { await callApi('removeMySavedPlacement', { internshipId: id }); setRecords((current) => current.filter((item) => item.internshipId !== id)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'This placement could not be removed.'); }
    finally { setBusy(''); }
  }
  return <>
    <PageHeading eyebrow="Student workspace" title="Saved placements" description="Keep opportunities you want to revisit. Saved records are linked to your signed-in student account." action={<Button variant="secondary" onClick={() => void load()} disabled={loading}>{loading ? 'Refreshing…' : 'Refresh'}</Button>} />
    {error && <p className="form-alert" role="alert">{error}</p>}
    {loading && <Card><p role="status">Loading your saved placements…</p></Card>}
    {!loading && !error && records.length === 0 && <Card><EmptyState title="No saved placements yet">Browse current openings and save opportunities you want to review later.</EmptyState><Link className="button button--primary" to="/internships">Find placements</Link></Card>}
    {!loading && records.length > 0 && <div className="grid">{records.map((item) => <Card className="stack" key={item.internshipId}><div className="cluster cluster--between"><h2>{item.listing?.title || item.listing?.role || 'Placement'}</h2><Tag>{item.listing?.status === 'published' ? 'Open listing' : 'No longer open'}</Tag></div><p>{[item.listing?.host, item.listing?.town, item.listing?.region].filter(Boolean).join(' · ') || 'Placement details may have changed.'}</p><p className="muted small">Saved {date(item.createdAt)}</p><div className="cluster"><Link className="button button--primary button--small" to={`/internships/${item.internshipId}`}>View placement</Link><Button variant="secondary" size="small" disabled={busy === item.internshipId} onClick={() => void remove(item.internshipId)}>{busy === item.internshipId ? 'Removing…' : 'Remove saved placement'}</Button></div></Card>)}</div>}
  </>;
}

export function MyAcademicServicesPage() {
  const { profile, loading } = useAuth();
  if (loading) return <Card><p role="status">Checking your account…</p></Card>;
  if (!profile || profile.role !== 'student' || profile.status !== 'active') return <Card><EmptyState title="Student access required">Sign in with an active student account to view your private workspace.</EmptyState><Link to="/login?modal=1">Sign in</Link></Card>;
  return <>
    <PageHeading eyebrow="Student workspace" title="My Academic Services" description="Information about Academic Support Desk guidance and the applicable policies." />
    <Card className="stack" role="status"><Tag tone="warning">No private request records are available in this platform version</Tag><h2>Service request tracking is not connected yet</h2><p>This repository currently provides public Academic Support Desk information, but it does not contain a student request, quotation, agreed-charge, revision, communication, or deliverable record workflow. We therefore cannot show a request history or claim that an enquiry is an order.</p><p>Do not share sensitive academic files or payment information through general enquiries. Any future service workflow must follow the current Academic Integrity Policy and Academic Services Terms.</p><div className="cluster"><Link className="button button--secondary" to="/policies/academic-integrity-policy">Academic Integrity Policy</Link><Link className="button button--secondary" to="/policies/academic-services-terms">Academic Services Terms</Link><Link className="button button--primary" to="/support/coursework">Public support information</Link></div></Card>
  </>;
}

export function ServiceRequestDetailsPage() {
  const { requestId } = useParams();
  return <><PageHeading eyebrow="Academic Services" title="Service request details" description="Private request records are only displayed when backed by an authorised customer-service workflow." /><Card role="status"><EmptyState title="Request details are unavailable">There is no Academic Services customer-request record system in this repository yet. No request, quotation, charge, message, revision, or deliverable can be loaded here.</EmptyState><p className="muted small">Reference in URL: {requestId || 'none'} · the reference is not used to retrieve another customer's data.</p><Link className="button button--secondary" to="/academic-services">Back to My Academic Services</Link></Card></>;
}

export function AccountSettingsPage() {
  const { user, profile, loading } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => { setEmail(user?.email ?? ''); }, [user?.email]);
  async function updateEmail(event: FormEvent) {
    event.preventDefault(); if (!supabase || !user) return;
    const next = email.trim(); if (!next || next.toLowerCase() === (user.email ?? '').toLowerCase()) return;
    setBusy('email'); setMessage(''); setError('');
    const { error: cause } = await supabase.auth.updateUser({ email: next });
    if (cause) setError(cause.message); else setMessage('A confirmation message has been sent if email changes are enabled for this account. Your sign-in email may remain unchanged until confirmation.');
    setBusy('');
  }
  async function updatePassword(event: FormEvent) {
    event.preventDefault(); if (!supabase || !user) return;
    if (password.length < 10) { setError('Choose a password with at least 10 characters.'); return; }
    setBusy('password'); setMessage(''); setError('');
    const { error: cause } = await supabase.auth.updateUser({ password });
    if (cause) setError(cause.message); else { setPassword(''); setMessage('Your password was updated.'); }
    setBusy('');
  }
  if (loading) return <Card><p role="status">Checking your account…</p></Card>;
  if (!user || !profile || !['student', 'hostSupervisor'].includes(profile.role)) return <Card><EmptyState title="Account sign-in required">Sign in with a supported account to manage authentication settings.</EmptyState><Link to="/login?modal=1">Sign in</Link></Card>;
  return <>
    <PageHeading eyebrow={profile.role === 'hostSupervisor' ? 'Host account' : 'Student account'} title="Account settings" description="Authentication settings are managed by the sign-in service; editable organisation, career, and contact details remain on your profile." />
    {message && <p className="form-success" role="status">{message}</p>}{error && <p className="form-alert" role="alert">{error}</p>}
    <Card className="stack"><h2>Sign-in email</h2><p className="muted">Current authentication email: <strong>{user.email || 'Unavailable'}</strong>. This is distinct from the contact email on your profile.</p><form className="form-stack" onSubmit={(event) => void updateEmail(event)}><label htmlFor="account-email">Change sign-in email</label><input id="account-email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required /><Button type="submit" variant="primary" disabled={busy !== '' || !email.trim() || email.trim().toLowerCase() === (user.email ?? '').toLowerCase()}>{busy === 'email' ? 'Requesting…' : 'Request email change'}</Button></form></Card>
    <Card className="stack section"><h2>Password</h2><p className="muted">Choose a unique password of at least 10 characters.</p><form className="form-stack" onSubmit={(event) => void updatePassword(event)}><label htmlFor="account-password">New password</label><input id="account-password" type="password" autoComplete="new-password" minLength={10} value={password} onChange={(event) => setPassword(event.target.value)} required /><Button type="submit" variant="primary" disabled={busy !== '' || password.length < 10}>{busy === 'password' ? 'Updating…' : 'Update password'}</Button></form></Card>
    <Card className="stack section"><h2>Notification preferences</h2><p>Manage in-app, email, and optional email-category preferences in the existing notification centre.</p><Link className="button button--secondary" to="/notifications">Open notification preferences</Link></Card>
    <Card className="stack section"><h2>Profile details</h2><p>{profile.role === 'hostSupervisor' ? 'Your name, supervisor contact details, organisation information, and verification evidence are profile fields—not authentication credentials.' : 'Names, phone, education, skills and career preferences are profile fields—not authentication credentials.'}</p><div className="cluster"><Link className="button button--secondary" to="/profile/edit">Edit profile details</Link>{profile.role === 'hostSupervisor' && <Link className="button button--secondary" to="/organization">Open organisation workspace</Link>}</div></Card>
  </>;
}
