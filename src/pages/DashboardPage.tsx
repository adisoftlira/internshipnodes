import { AuthLink } from '../components/AuthLink';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, EmptyState, MetricCard, PageHeading, Tag, useToast } from '../components/ui';
import { roleViews } from '../data/content';
import { useLocalStorage } from '../lib/storage';
import { useAuth } from '../lib/AuthContext';
import { callApi } from '../lib/api';
import { supabaseConfigured } from '../lib/supabase';
import { selectPublishedOpenListings, studentPanelState, summarizeLogbook } from '../lib/studentJourney';
import { applicationStatusLabel, applicationStatusTone } from '../lib/applicationStatus';

type ViewId = (typeof roleViews)[number]['id'];
type DashboardStats = { intro: string; metrics: { label: string; value: string; note: string }[] };
const previewStats: Record<ViewId, DashboardStats> = {
  student: { intro: 'An example overview of placement progress and practical learning.', metrics: [{ label: 'Current placement', value: '1', note: 'Example active placement' }, { label: 'Logbook entries', value: '3', note: '2 signed · 1 awaiting review' }, { label: 'Hours recorded', value: '118', note: 'Of an example 160-hour target' }, { label: 'Applications', value: '4', note: 'Example application count' }] },
  host: { intro: 'An example host overview focused on intern support and logbook review.', metrics: [{ label: 'Interns', value: '12', note: 'Example active placements' }, { label: 'Logbooks submitted', value: '9', note: 'Example review queue' }, { label: 'Awaiting sign-off', value: '3', note: 'Example entries needing review' }, { label: 'Hours recorded', value: '1,084', note: 'Example total' }] },
  university: { intro: 'An example coordinator overview across institutions and regions.', metrics: [{ label: 'Students', value: '248', note: 'Example cohort total' }, { label: 'Placement rate', value: '82%', note: 'Example cohort estimate' }, { label: 'Overdue logbooks', value: '17', note: 'Example follow-up queue' }, { label: 'Host organisations', value: '26', note: 'Example partner count' }] },
  admin: { intro: 'An example platform overview using high-level figures only.', metrics: [{ label: 'Users', value: '1,240', note: 'Example aggregate count' }, { label: 'Hosts', value: '84', note: 'Example organisations' }, { label: 'Open slots', value: '37', note: 'Example opportunity total' }, { label: 'Placement rate', value: '82%', note: 'Example aggregate estimate' }] },
};
type LiveRow = Record<string, unknown> & { id: string; status?: string; internshipTitle?: string; host?: string; hostName?: string; supervisorName?: string; supervisorEmail?: string; createdAt?: string | null; startDate?: string | null; endDate?: string | null; durationWeeks?: number | null };
type Entry = LiveRow & { placementId: string; week: number; hours: number; topic?: string; submittedAt?: string | null; reviewedAt?: string | null; reviewerName?: string; reviewNote?: string };
type DashboardData = { applications: LiveRow[]; placements: LiveRow[]; notifications?: { id: string; read?: boolean }[] };
type Workspace = { placements: LiveRow[]; entries: Entry[]; entriesMayBeTruncated?: boolean; placementsMayBeTruncated?: boolean };
type SavedPlacement = { internshipId: string; listing: { title?: string; role?: string } | null };
type CvDocument = { id: string; title: string; status: string };
type StudentServiceRequest = { id: string; serviceKey: string; subject: string; status: 'open' | 'in_progress' | 'resolved' | 'closed'; updatedAt: string };
type Listing = { id: string; status: string; title: string; role: string; host: string; town: string; region: string; slots: number; applicationDeadline?: string | null; description?: string };
function formatDate(value?: string | null) { if (!value) return 'Not recorded'; const date = new Date(value); return Number.isNaN(date.getTime()) ? 'Not recorded' : new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium' }).format(date); }

export function DashboardPage() {
  const [view, setView] = useLocalStorage<ViewId>('dashboard-view', 'student');
  const [applications, setApplications] = useState<LiveRow[]>([]);
  const [placements, setPlacements] = useState<LiveRow[]>([]);
  const [savedPlacements, setSavedPlacements] = useState<SavedPlacement[]>([]);
  const [cvDocuments, setCvDocuments] = useState<CvDocument[]>([]);
  const [studentServiceRequests, setStudentServiceRequests] = useState<StudentServiceRequest[]>([]);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [studentSummaryLoading, setStudentSummaryLoading] = useState(false);
  const [studentSummaryError, setStudentSummaryError] = useState('');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [entriesMayBeTruncated, setEntriesMayBeTruncated] = useState(false);
  const [placementsMayBeTruncated, setPlacementsMayBeTruncated] = useState(false);
  const [suggestions, setSuggestions] = useState<Listing[]>([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [suggestionError, setSuggestionError] = useState('');
  const [pendingWithdrawId, setPendingWithdrawId] = useState('');
  const [inlineDraftText, setInlineDraftText] = useState('');
  const [inlineDraftBusy, setInlineDraftBusy] = useState(false);
  const [inlineDraftMessage, setInlineDraftMessage] = useState('');
  const { user, profile } = useAuth();
  const toast = useToast();
  const selectedView = roleViews.find((option) => option.id === view) ?? roleViews[0];
  const stats = previewStats[selectedView.id];

  useEffect(() => {
    if (!supabaseConfigured || !user || !profile || profile.status !== 'active') return;
    let active = true;
    setLoading(true); setError('');
    const student = profile.role === 'student';
    Promise.all([
      callApi<DashboardData>('getMyDashboard'),
      student ? callApi<Workspace>('getMyLogbookWorkspace') : Promise.resolve(null),
    ]).then(([dashboard, workspace]) => {
      if (!active) return;
      setApplications(dashboard.applications); setPlacements(dashboard.placements);
      setUnreadNotifications((dashboard.notifications ?? []).filter((item) => !item.read).length);
      if (workspace) { setPlacements(workspace.placements); setEntries(workspace.entries); setEntriesMayBeTruncated(Boolean(workspace.entriesMayBeTruncated)); setPlacementsMayBeTruncated(Boolean(workspace.placementsMayBeTruncated)); }
    }).catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Dashboard records could not be loaded.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [user, profile]);

  useEffect(() => {
    if (profile?.role !== 'student' || profile.status !== 'active' || !supabaseConfigured) return;
    let active = true;
    setStudentSummaryLoading(true);
    setStudentSummaryError('');
    Promise.all([
      callApi<{ records: SavedPlacement[] }>('getMySavedPlacements'),
      callApi<{ documents: CvDocument[] }>('getMyCvDocuments'),
      callApi<{ records: StudentServiceRequest[] }>('getMyStudentServiceRequests'),
    ]).then(([saved, cvs, requests]) => {
      if (!active) return;
      setSavedPlacements(saved.records);
      setCvDocuments(cvs.documents);
      setStudentServiceRequests(requests.records);
    }).catch((cause: unknown) => {
      if (active) setStudentSummaryError(cause instanceof Error ? cause.message : 'Some student summary records could not be loaded.');
    }).finally(() => { if (active) setStudentSummaryLoading(false); });
    return () => { active = false; };
  }, [profile?.role, profile?.status]);

  useEffect(() => {
    if (profile?.role !== 'student' || !supabaseConfigured) return;
    let active = true;
    setSuggestionsLoading(true);
    callApi<{ records: Listing[] }>('getPublicInternshipListings').then((result) => {
      if (active) setSuggestions(selectPublishedOpenListings(result.records));
    }).catch((cause: unknown) => { if (active) setSuggestionError(cause instanceof Error ? cause.message : 'Open opportunities could not be loaded.'); })
      .finally(() => { if (active) setSuggestionsLoading(false); });
    return () => { active = false; };
  }, [profile?.role]);

  useEffect(() => {
    if (profile?.role !== 'student') return;
    const placement = placements.find((item) => item.status !== 'archived');
    const draft = placement ? entries.find((entry) => entry.placementId === placement.id && entry.status === 'draft') : undefined;
    setInlineDraftText(String(draft?.tasks ?? ''));
  }, [entries, placements, profile?.role]);

  async function withdrawApplication(application: LiveRow) {
    if (application.status !== 'applied' || !window.confirm(`Withdraw your application for “${application.internshipTitle || 'this opportunity'}”? This is only allowed before review begins.`)) return;
    setPendingWithdrawId(application.id); setError('');
    try {
      await callApi('withdrawApplication', { applicationId: application.id });
      setApplications((current) => current.map((item) => item.id === application.id ? { ...item, status: 'withdrawn' } : item));
      toast('Application withdrawn.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The application could not be withdrawn.'); }
    finally { setPendingWithdrawId(''); }
  }

  async function saveInlineDraft() {
    const placement = placements.find((item) => item.status !== 'archived');
    if (!placement || !inlineDraftText.trim()) return;
    const existing = entries.find((entry) => entry.placementId === placement.id && entry.status === 'draft');
    const week = existing?.week ?? Math.max(0, ...entries.filter((entry) => entry.placementId === placement.id).map((entry) => entry.week)) + 1;
    setInlineDraftBusy(true); setInlineDraftMessage(''); setError('');
    try {
      await callApi<{ id: string }>('saveLogbookDraft', { entryId: existing?.id, placementId: placement.id, week, dateStart: '', dateEnd: '', hours: '', topic: 'Weekly reflection', theory: '', tasks: inlineDraftText.trim(), result: '', challenges: '', lessons: '', notes: '' });
      const refreshed = await callApi<Workspace>('getMyLogbookWorkspace');
      setEntries(refreshed.entries); setPlacements(refreshed.placements);
      setInlineDraftMessage('Draft saved privately. Add the full details from the logbook when you are ready.');
      toast('Weekly draft saved.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The weekly draft could not be saved.'); }
    finally { setInlineDraftBusy(false); }
  }

  if (!supabaseConfigured) return <>
    <PageHeading eyebrow="Uganda · field attachment" title="Dashboard" description="Preview the workspace for each account type. Sign in to see your own records." action={<label><span>Choose a role to view</span><select aria-label="Choose an example dashboard role" value={selectedView.id} onChange={(event) => setView(event.target.value as ViewId)}>{roleViews.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>} />
    <Card className="notice-card"><div className="cluster cluster--between"><div><p className="strong">Example dashboard</p><p className="muted small">These figures are examples. Choosing a role only changes the view; it does not sign you in as another person or change your access.</p></div><Tag tone="warning">Example view</Tag></div></Card>
    <section className="section"><div className="section-heading"><div><h2>{selectedView.label} overview</h2><p className="muted small">{stats.intro}</p></div><Tag>Example figures</Tag></div><div className="grid">{stats.metrics.map((metric) => <MetricCard key={metric.label} label={metric.label} value={metric.value} note={metric.note} />)}</div></section>
  </>;
  if (!user) return <Card className="notice-card"><PageHeading eyebrow="Account dashboard" title="Sign in to see your progress" description="Your applications and placement records are private to your account." /><AuthLink className="button button--primary" to="/login">Sign in</AuthLink></Card>;
  if (!profile || profile.status !== 'active') {
    const statusCopy = profile?.status === 'pending' ? 'Your registration is awaiting administrator review. You can return here after approval.' : profile?.status === 'rejected' ? 'Your registration was not approved. Contact the platform team if you need to provide more information.' : profile?.status === 'suspended' ? 'This account is suspended. Contact the platform team for assistance.' : 'Account features are unavailable until your profile is active.';
    return <Card className="notice-card" role="status"><Tag tone="warning">{profile?.status ? profile.status : 'Account unavailable'}</Tag><p className="mt-10">{loading ? 'Loading your account…' : statusCopy}</p><p className="muted small muted small mt-8">You can sign out or contact a platform administrator if this status looks incorrect.</p></Card>;
  }
  if (profile.role === 'platformAdmin') return <Card className="notice-card"><PageHeading eyebrow="Platform administration" title="Administrator dashboard" description="Your account has access to both platform and administrator features." /><Link className="button button--primary" to="/admin">Open administrator dashboard</Link></Card>;

  const isStudent = profile.role === 'student';
  const roleLabel = isStudent ? 'Student' : profile.role === 'hostSupervisor' ? 'Host supervisor' : 'University coordinator';
  const completionFields = isStudent
    ? [profile.displayName, profile.email, profile.phone, profile.town, profile.region, profile.institutionName, profile.course, profile.studyYear, profile.skillsAndInterests, profile.preferredInternshipField, profile.preferredInternshipLocation]
    : [profile.displayName, profile.email, profile.phone, profile.town, profile.region, profile.position, profile.contactEmail, profile.organizationId || profile.institutionId, profile.role === 'hostSupervisor' ? profile.organizationType : profile.institutionType, profile.role === 'hostSupervisor' ? profile.organizationAddress : profile.institutionAddress, profile.role === 'universityCoordinator' ? profile.department : undefined];
  const completion = completionFields.filter(Boolean).length;
  const metrics = isStudent
    ? [{ label: 'Applications', value: applications.length, note: 'Your submitted applications' }, { label: 'In review', value: applications.filter((item) => ['applied', 'underReview', 'shortlisted'].includes(item.status ?? '')).length, note: 'Waiting for a decision' }, { label: 'Placements', value: placements.length, note: 'Accepted placements' }]
    : [{ label: 'Assigned placements', value: placements.length, note: profile.role === 'hostSupervisor' ? 'Placements assigned to you' : 'Placements in your institution scope' }, { label: 'Active placements', value: placements.filter((item) => item.status === 'active').length, note: 'Currently in progress' }, { label: 'Completed placements', value: placements.filter((item) => item.status === 'completed').length, note: 'Marked complete' }];
  const openApplications = applications.filter((item) => ['applied', 'underReview', 'shortlisted'].includes(item.status ?? '')).length;
  const currentPlacements = placements.filter((item) => item.status !== 'archived');
  const recommended = suggestions.map((listing) => {
    const preferences = `${profile.preferredInternshipField ?? ''} ${profile.skillsAndInterests ?? ''} ${profile.course ?? ''}`.toLocaleLowerCase();
    const content = `${listing.title} ${listing.role} ${listing.description ?? ''}`.toLocaleLowerCase();
    const overlap = preferences && content.split(/\W+/).some((word) => word.length > 3 && preferences.includes(word));
    const location = profile.preferredInternshipLocation && `${listing.town} ${listing.region}`.toLocaleLowerCase().includes(profile.preferredInternshipLocation.toLocaleLowerCase());
    const reasons = [overlap && 'overlaps with a field, course, or skill you listed', location && 'matches your preferred location'].filter(Boolean);
    return { listing, reason: reasons.length ? reasons.join(' and ') : 'currently published with available slots; review the details to decide whether it suits you', score: Number(Boolean(overlap)) + Number(Boolean(location)) };
  }).sort((left, right) => right.score - left.score).slice(0, 3);
  const opportunityPanelState = studentPanelState(suggestionsLoading, suggestionError, recommended.length > 0);
  const currentPlacement = currentPlacements[0];
  const currentEntries = currentPlacement ? entries.filter((entry) => entry.placementId === currentPlacement.id) : [];
  const currentSummary = currentPlacement ? summarizeLogbook(currentEntries, currentPlacement) : null;
  const approvedWeeks = currentSummary?.signedWeeks ?? 0;
  const expectedWeeks = currentSummary?.expectedWeeks ?? 0;
  const skillsPercent = completionFields.length ? Math.round((completion / completionFields.length) * 100) : 0;
  const retrievalNotice = entriesMayBeTruncated || placementsMayBeTruncated;

  return <div className="reference-dashboard">
    <div className="reference-dashboard-heading"><div><span className="k">{isStudent ? 'Student workspace' : `${roleLabel} workspace`}</span><h1 className="mt-12">Good to see you, <em>{profile.displayName?.split(' ')[0] || 'there'}</em>.</h1><p className="muted">Your private records, actions, and placement progress in one place.</p></div>{profile.role === 'hostSupervisor' && <Link className="button button--primary" to="/organization">Open host workspace</Link>}</div>
    {loading && <p className="form-hint" role="status">Loading your records…</p>}{retrievalNotice && <p className="form-hint" role="status">This view shows the latest records only. Contact the programme team if you need older records.</p>}{error && <p className="form-alert" role="alert">Your records could not be loaded: {error}</p>}
    {isStudent ? <>
      <div className="next"><div><span className="k k text-ink">Your next action</span><h3 className="mt-8">{currentPlacement ? (currentEntries.some((entry) => entry.status === 'returned') ? 'Address a returned logbook entry.' : 'Keep your weekly logbook current.') : openApplications ? `${openApplications} application${openApplications === 1 ? '' : 's'} awaiting a decision.` : 'Find a published placement that matches your programme.'}</h3><p>{currentPlacement ? `${currentPlacement.internshipTitle || 'Your placement'} · ${currentEntries.length} recorded entr${currentEntries.length === 1 ? 'y' : 'ies'}.` : 'Published listings and application status stay connected to your account.'}</p></div><Link className="button button button-ink" to={currentPlacement ? '/logbook' : '/internships'}>{currentPlacement ? 'Open logbook →' : 'Find placements →'}</Link></div>
      <section className="section" aria-label="Your student records"><div className="g3">
        <Card><span className="k">Saved placements</span><h3>{studentSummaryLoading ? '…' : studentSummaryError ? '—' : savedPlacements.length}</h3><p className="muted small">Opportunities you saved for later.</p><Link className="button button--quiet button--small" to="/saved-placements">View saved placements</Link></Card>
        <Card><span className="k">CV documents</span><h3>{studentSummaryLoading ? '…' : studentSummaryError ? '—' : cvDocuments.length}</h3><p className="muted small">CVs stored in your private workspace.</p><div className="cluster"><Link className="button button--quiet button--small" to="/cv">Open CV builder</Link><Link className="button button--quiet button--small" to="/documents">Manage documents</Link></div></Card>
        <Card><span className="k">Unread notifications</span><h3>{unreadNotifications}</h3><p className="muted small">Updates associated with your account.</p><Link className="button button--quiet button--small" to="/notifications">View notifications</Link></Card>
      </div>{studentSummaryError && <p className="form-alert mt-10" role="alert">Saved placements, CVs and support requests could not be loaded: {studentSummaryError}</p>}
        <Card className="mt-12"><div className="cluster cluster--between"><div><span className="k">Academic Services</span><h3 className="mt-8">Support requests</h3><p className="muted small">{studentSummaryLoading ? 'Loading your requests…' : studentSummaryError ? 'Request summary unavailable.' : studentServiceRequests.length ? `${studentServiceRequests.length} saved request${studentServiceRequests.length === 1 ? '' : 's'} with status and conversation history.` : 'No support requests yet. Start a private conversation with an adviser.'}</p></div><Link className="button button--secondary button--small" to="/academic-services">Open support desk</Link></div>{studentServiceRequests.length > 0 && <ul className="dashboard-service-requests">{studentServiceRequests.slice(0, 3).map((request) => { const statusLabel = ({ open: 'Awaiting review', in_progress: 'In progress', resolved: 'Response received', closed: 'Closed' } as const)[request.status]; const statusTone = request.status === 'resolved' ? 'success' : request.status === 'closed' ? 'neutral' : request.status === 'in_progress' ? 'accent' : 'warning'; return <li key={request.id}><Link to={`/academic-services/requests/${request.id}`}><span><strong>{request.subject}</strong><small>{request.serviceKey.replaceAll('-', ' ')} · updated {formatDate(request.updatedAt)}</small></span><Tag tone={statusTone}>{statusLabel}</Tag></Link></li>; })}</ul>}</Card>
      </section>
      <Card className="mt-20" aria-label="Placement record summary">
        <div className="cluster cluster--between"><div><span className="k">Placement record</span><h3 className="mt-8">{currentPlacement?.internshipTitle || (currentPlacement ? 'Current placement' : 'No placement assigned')}</h3><p className="muted small mt-8">{currentPlacement ? 'This summary reflects the placement record currently assigned to your account.' : applications.length ? 'No placement is assigned yet. Your application statuses appear below.' : 'Your application and assigned placement records will appear here when available.'}</p></div><Tag>{currentPlacement?.status ? currentPlacement.status.replace(/([A-Z])/g, ' $1') : 'Not assigned'}</Tag></div>
        {currentPlacement && <dl className="placement-record-facts"><div><dt>Start date</dt><dd>{formatDate(currentPlacement.startDate)}</dd></div><div><dt>End date</dt><dd>{formatDate(currentPlacement.endDate)}</dd></div><div><dt>Logbook entries</dt><dd>{currentEntries.length}</dd></div></dl>}
      </Card>
      <div className="g3"><div className="pad inline-weekly-entry"><span className="k">This week’s entry</span>{currentPlacement ? <><label htmlFor="dashboard-weekly-entry" className="sr-only">Weekly learning entry</label><textarea id="dashboard-weekly-entry" rows={5} maxLength={2000} value={inlineDraftText} onChange={(event) => { setInlineDraftText(event.target.value); setInlineDraftMessage(''); }} placeholder="What did you work on, learn, or notice this week?" /><div className="cluster cluster--between"><Link className="button button--quiet button--small" to="/logbook">Open full logbook</Link><Button variant="primary" size="small" disabled={inlineDraftBusy || !inlineDraftText.trim()} onClick={() => void saveInlineDraft()}>{inlineDraftBusy ? 'Saving…' : 'Save draft'}</Button></div>{inlineDraftMessage && <p className="form-hint" role="status">{inlineDraftMessage}</p>}</> : <><p className="muted muted my-18">A logbook becomes available after a placement is assigned.</p><Link className="button button--secondary" to="/internships">Browse placements</Link></>}</div><div className="card card text-center"><h3>Profile completeness</h3><div className="ring"><svg width="140" height="140" viewBox="0 0 140 140"><circle cx="70" cy="70" r="60" fill="none" stroke="var(--line)" strokeWidth="12"/><circle cx="70" cy="70" r="60" fill="none" stroke="var(--g)" strokeWidth="12" strokeLinecap="round" strokeDasharray="377" strokeDashoffset={377 - (377 * skillsPercent / 100)} /></svg><b>{skillsPercent}%</b></div><p className="hint">{completion} of {completionFields.length} profile details complete</p><Link className="button button--quiet button--small" to="/profile">Update profile</Link></div></div>
      <div className="card ov card ov mt-20"><div className="cluster cluster--between"><h3>Logbook history</h3><Link className="button button--quiet button--small" to="/logbook">Open full logbook</Link></div>{currentPlacement && currentSummary ? <table><thead><tr><th>Placement</th><th>Entries</th><th>Approved weeks</th><th>Hours</th><th>Status</th></tr></thead><tbody><tr><td>{currentPlacement.internshipTitle || 'Field placement'}</td><td>{currentSummary.totalEntries}</td><td>{approvedWeeks}{expectedWeeks ? ` / ${expectedWeeks}` : ''}</td><td>{currentSummary.totalHours}</td><td><Tag tone={currentEntries.some((entry) => entry.status === 'returned') ? 'accent' : 'success'}>{currentEntries.some((entry) => entry.status === 'returned') ? 'Action needed' : 'Live record'}</Tag></td></tr></tbody></table> : <EmptyState title="No placement logbook yet">Accepted applications and assigned placements will appear here.</EmptyState>}</div>
      <section className="section"><div className="section-heading"><div><span className="k">Open now</span><h2>Suggested <em>placements</em></h2></div><Link className="button button--secondary button--small" to="/internships">Browse all</Link></div>{suggestionError && <p className="form-alert">Open opportunities could not be loaded: {suggestionError}</p>}{opportunityPanelState === 'loading' && <p className="form-hint">Checking current published openings…</p>}{opportunityPanelState === 'ready' && <div className="rows">{recommended.map(({ listing, reason }) => <Link className="row" key={listing.id} to={`/internships/${listing.id}`}><span className="mono">{(listing.title || listing.role).slice(0, 2).toUpperCase()}</span><span><h3>{listing.title || listing.role}</h3><small>{listing.host} · {listing.town}, {listing.region}</small></span><span className="muted">{reason}.</span><Tag tone="success">{listing.slots} open</Tag></Link>)}</div>}{opportunityPanelState === 'empty' && <Card><EmptyState title="No open suggestions right now">Browse all published placements or check again later.</EmptyState></Card>}</section>
      <section className="section"><div className="section-heading"><div><h2>Your applications</h2><p className="muted small">Only applications belonging to your account are shown.</p></div></div><Card>{applications.length ? <div className="ov"><table><thead><tr><th>Opportunity</th><th>Submitted</th><th>Status</th><th>Action</th></tr></thead><tbody>{applications.map((item) => <tr key={item.id}><td><strong>{item.internshipTitle || item.id}</strong><br /><span className="muted small">{item.host || 'Host not recorded'}</span></td><td>{formatDate(item.createdAt)}</td><td><Tag tone={applicationStatusTone(item.status)}>{applicationStatusLabel(item.status)}</Tag></td><td>{item.status === 'applied' ? <Button size="small" variant="danger" disabled={pendingWithdrawId === item.id} onClick={() => void withdrawApplication(item)}>{pendingWithdrawId === item.id ? 'Withdrawing…' : 'Withdraw'}</Button> : '—'}</td></tr>)}</tbody></table></div> : <EmptyState title="No applications yet">Browse published internships when you are ready to apply.</EmptyState>}</Card></section>
    </> : <><div className="ticker">{metrics.map((metric) => <div key={metric.label}><b>{metric.value}</b><span>{metric.label}</span></div>)}</div><section className="section"><div className="section-heading"><div><span className="k">Placement oversight</span><h2>Live <em>records</em></h2></div><Link className="button button--secondary" to={profile.role === 'hostSupervisor' ? '/organization' : '/coordinator'}>Open full workspace</Link></div><Card>{placements.length ? <div className="ov"><table><thead><tr><th>Placement</th><th>Status</th><th>Dates</th></tr></thead><tbody>{placements.map((item) => <tr key={item.id}><td>{item.internshipTitle || item.id}</td><td><Tag>{(item.status ?? 'unknown').replace(/([A-Z])/g, ' $1')}</Tag></td><td>{formatDate(item.startDate)} – {formatDate(item.endDate)}</td></tr>)}</tbody></table></div> : <EmptyState title="No placement records yet">Placement records appear after an application is accepted or assigned by the programme team.</EmptyState>}</Card></section></>}
  </div>;
}
