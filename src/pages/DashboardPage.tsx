import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, EmptyState, MetricCard, PageHeading, ProgressBar, Tag, useToast } from '../components/ui';
import { roleViews } from '../data/content';
import { useLocalStorage } from '../lib/storage';
import { useAuth } from '../lib/AuthContext';
import { callApi } from '../lib/api';
import { supabaseConfigured } from '../lib/supabase';
import { selectPublishedOpenListings, studentPanelState, summarizeLogbook } from '../lib/studentJourney';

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
type DashboardData = { applications: LiveRow[]; placements: LiveRow[] };
type Workspace = { placements: LiveRow[]; entries: Entry[]; entriesMayBeTruncated?: boolean; placementsMayBeTruncated?: boolean };
type Listing = { id: string; status: string; title: string; role: string; host: string; town: string; region: string; slots: number; applicationDeadline?: string | null; description?: string };
function formatDate(value?: string | null) { if (!value) return 'Not recorded'; const date = new Date(value); return Number.isNaN(date.getTime()) ? 'Not recorded' : new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium' }).format(date); }

export function DashboardPage() {
  const [view, setView] = useLocalStorage<ViewId>('dashboard-view', 'student');
  const [applications, setApplications] = useState<LiveRow[]>([]);
  const [placements, setPlacements] = useState<LiveRow[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [entriesMayBeTruncated, setEntriesMayBeTruncated] = useState(false);
  const [placementsMayBeTruncated, setPlacementsMayBeTruncated] = useState(false);
  const [suggestions, setSuggestions] = useState<Listing[]>([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [suggestionError, setSuggestionError] = useState('');
  const [pendingWithdrawId, setPendingWithdrawId] = useState('');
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
      if (workspace) { setPlacements(workspace.placements); setEntries(workspace.entries); setEntriesMayBeTruncated(Boolean(workspace.entriesMayBeTruncated)); setPlacementsMayBeTruncated(Boolean(workspace.placementsMayBeTruncated)); }
    }).catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Dashboard records could not be loaded.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [user, profile]);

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

  if (!supabaseConfigured) return <>
    <PageHeading eyebrow="Uganda · field attachment" title="Dashboard" description="Example dashboards for students, supervisors, coordinators, and administrators." action={<label><span>Choose a role to view</span><select aria-label="Choose an example dashboard role" value={selectedView.id} onChange={(event) => setView(event.target.value as ViewId)}>{roleViews.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>} />
    <Card className="notice-card"><div className="cluster cluster--between"><div><p className="strong">Example dashboard</p><p className="muted small">These figures are examples. Choosing a role only changes the view; it does not sign you in as another person or change your access.</p></div><Tag tone="warning">Example view</Tag></div></Card>
    <section className="section"><div className="section-heading"><div><h2>{selectedView.label} overview</h2><p className="muted small">{stats.intro}</p></div><Tag>Example figures</Tag></div><div className="grid">{stats.metrics.map((metric) => <MetricCard key={metric.label} label={metric.label} value={metric.value} note={metric.note} />)}</div></section>
  </>;
  if (!user) return <Card className="notice-card"><PageHeading eyebrow="Account dashboard" title="Sign in to see your progress" description="Your applications and placement records are private to your account." /><Link className="button button--primary" to="/login">Sign in</Link></Card>;
  if (!profile || profile.status !== 'active') {
    const statusCopy = profile?.status === 'pending' ? 'Your registration is awaiting administrator review. You can return here after approval.' : profile?.status === 'rejected' ? 'Your registration was not approved. Contact the platform team if you need to provide more information.' : profile?.status === 'suspended' ? 'This account is suspended. Contact the platform team for assistance.' : 'Account features are unavailable until your profile is active.';
    return <Card className="notice-card" role="status"><Tag tone="warning">{profile?.status ? profile.status : 'Account unavailable'}</Tag><p style={{ marginTop: 10 }}>{loading ? 'Loading your account…' : statusCopy}</p><p className="muted small" style={{ marginTop: 8 }}>You can sign out or contact a platform administrator if this status looks incorrect.</p></Card>;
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

  return <>
    <PageHeading eyebrow="Uganda · field attachment" title={`${roleLabel} dashboard`} description={isStudent ? 'Your private placement journey, applications, and practical learning progress.' : 'A live view of records available to your authenticated account.'} action={profile.role === 'hostSupervisor' ? <Link className="button button--primary" to="/organization#host-placement-request-form">Request interns</Link> : undefined} />
    <Card className="stack" style={{ marginBottom: 18 }}><div className="cluster cluster--between"><div><h2>Profile completion</h2><p className="muted small">Complete your profile so placement and affiliation records stay accurate.</p></div><div className="cluster"><Tag tone={completion === completionFields.length ? 'success' : 'warning'}>{Math.round((completion / completionFields.length) * 100)}%</Tag><Link className="button button--secondary button--small" to="/profile">Edit profile</Link></div></div><ProgressBar value={completion} max={completionFields.length} label={`${completion} of ${completionFields.length} profile details complete`} /></Card>
    {profile.role === 'universityCoordinator' && !profile.institutionId && <p className="form-alert" role="status">No institution is linked to this coordinator profile yet. Contact a platform administrator.</p>}
    {loading && <p className="form-hint" role="status" aria-live="polite">Loading your records…</p>}{error && <p className="form-alert" role="alert">Your records could not be loaded: {error}</p>}
    <section className="section"><div className="grid">{metrics.map((metric) => <MetricCard key={metric.label} label={metric.label} value={metric.value} note={metric.note} />)}</div></section>
    {isStudent && <>
      <section className="section" aria-labelledby="journey-title"><div className="section-heading"><div><h2 id="journey-title">Your internship journey</h2><p className="muted small">A current view of your placements and learning records. Approval remains with your assigned host supervisor.</p></div><Link className="button button--secondary button--small" to="/logbook">Open logbook</Link></div>
        {currentPlacements.length ? currentPlacements.map((placement) => {
          const placementEntries = entries.filter((entry) => entry.placementId === placement.id);
          const summary = summarizeLogbook(placementEntries, placement);
          const latest = summary.latestEntry as Entry | null;
          return <Card key={placement.id} className="stack" style={{ marginBottom: 12 }}>
            <div className="cluster cluster--between"><div><p className="eyebrow">Current placement</p><h3>{placement.internshipTitle || 'Field placement'}</h3></div><Tag tone={placement.status === 'active' ? 'success' : 'neutral'}>{placement.status || 'Status unavailable'}</Tag></div>
            <p className="muted small">Host: {placement.hostName || placement.host || 'Not recorded'} · Assigned supervisor: {placement.supervisorName || 'Not yet assigned'}{placement.supervisorEmail ? ` (${placement.supervisorEmail})` : ''}</p>
            <p className="muted small">Dates: {formatDate(placement.startDate)} – {formatDate(placement.endDate)} · {summary.expectedWeeks ? `${summary.expectedWeeks} expected weeks` : 'Expected duration not recorded'}</p>
            <div className="grid"><MetricCard label="Approved weeks" value={summary.signedWeeks} note={summary.expectedWeeks ? `of ${summary.expectedWeeks} expected` : 'based on supervisor-signed entries'} /><MetricCard label="Logbook entries" value={summary.totalEntries} note={`${summary.counts.draft} draft · ${summary.counts.pending} pending · ${summary.counts.returned} returned · ${summary.counts.signed} signed`} /><MetricCard label="Hours recorded" value={summary.totalHours} note="Sum of hours in returned workspace entries" /></div>
            {latest ? <div className="detail-block"><strong>Latest entry · Week {latest.week}</strong><p>{latest.topic || 'Learning record'} · {String(latest.status || 'unknown').replace(/([A-Z])/g, ' $1')} · {formatDate(latest.submittedAt || latest.createdAt)}</p>{latest.reviewNote && <p className="muted small">Supervisor comment: {latest.reviewNote}</p>}{(latest.reviewerName || latest.reviewedAt) && <p className="muted small">Review metadata: {latest.reviewerName || 'Reviewer'} · {formatDate(latest.reviewedAt)}. This records an in-app review, not a certified signature.</p>}</div> : <p className="muted small">No logbook entries yet. Start a weekly draft when placement work begins.</p>}
            <div className="cluster"><Link className="button button--secondary button--small" to="/logbook">Open logbook</Link>{placementEntries.some((entry) => ['returned', 'changesRequested'].includes(entry.status ?? '')) && <Link className="button button--primary button--small" to="/logbook">Address returned entries</Link>}</div>
          </Card>;
        }) : <Card><EmptyState title="No placement assigned yet">Your submitted applications remain visible below. A placement journey appears after an application is accepted and a placement record is created.</EmptyState></Card>}
        {(entriesMayBeTruncated || placementsMayBeTruncated) && <p className="form-hint" role="status">The logbook workspace reached its retrieval bound (100 placements, up to 2,000 entries per placement). Affected totals and placement lists may be incomplete. Open your logbook and contact your programme team if older records are missing.</p>}
      </section>
      <section className="section"><div className="section-heading"><div><h2>Suggested open opportunities</h2><p className="muted small">Only currently published listings with available slots are shown. Suggestions are not an eligibility decision; review details and choose whether to apply.</p></div><Link className="button button--secondary button--small" to="/internships">Browse all</Link></div>
        {suggestionError && <p className="form-alert" role="alert">Open opportunities could not be loaded: {suggestionError}</p>}
        {opportunityPanelState === 'loading' && <p className="form-hint" role="status" aria-live="polite">Checking current published openings…</p>}
        {opportunityPanelState === 'ready' && <div className="grid">{recommended.map(({ listing, reason }) => <Card key={listing.id}><div className="cluster cluster--between"><Tag>{listing.region}</Tag><Tag tone="success">{listing.slots} available {listing.slots === 1 ? 'slot' : 'slots'}</Tag></div><h3 style={{ marginTop: 10 }}>{listing.title || listing.role}</h3><p className="muted small">{listing.host} · {listing.town}, {listing.region}</p><p className="muted small" style={{ marginTop: 8 }}>Why suggested: {reason}.</p><Link className="button button--secondary button--small" style={{ marginTop: 10 }} to="/internships">Review listings</Link></Card>)}</div>}
        {opportunityPanelState === 'empty' && <Card><EmptyState title="No open suggestions right now">No published listing with available slots is available to suggest. Check again later or browse all listings.</EmptyState></Card>}
      </section>
      <section className="section"><div className="section-heading"><div><h2>Your applications</h2><p className="muted small">Only applications belonging to your account are shown. You may withdraw only before review begins.</p></div><Link className="button button--secondary button--small" to="/internships">Browse internships</Link></div><Card>{applications.length ? <div className="table-wrap"><table><thead><tr><th>Opportunity</th><th>Host</th><th>Submitted</th><th>Status</th><th>Action</th></tr></thead><tbody>{applications.map((item) => <tr key={item.id}><td>{item.internshipTitle || item.id}</td><td>{item.host || '—'}</td><td>{formatDate(item.createdAt)}</td><td><Tag>{(item.status ?? 'unknown').replace(/([A-Z])/g, ' $1')}</Tag></td><td>{item.status === 'applied' ? <Button size="small" variant="danger" disabled={pendingWithdrawId === item.id} onClick={() => void withdrawApplication(item)}>{pendingWithdrawId === item.id ? 'Withdrawing…' : 'Withdraw'}</Button> : '—'}</td></tr>)}</tbody></table></div> : <EmptyState title="No applications yet">Browse published internships when you are ready to apply.</EmptyState>}</Card><p className="form-hint" style={{ marginTop: 8 }}>{openApplications ? `${openApplications} application${openApplications === 1 ? '' : 's'} still in progress.` : 'No applications are currently awaiting a decision.'} Applications are never submitted automatically.</p></section>
      <section className="section"><div className="section-heading"><div><h2>Next steps</h2><p className="muted small">Quick links for each stage of your attachment journey.</p></div></div><div className="grid">{[
        { to: '/profile', title: completion === completionFields.length ? 'Review profile' : 'Complete profile', text: 'Keep your course, skills, interests, and preferred location current.' },
        { to: '/internships', title: 'Open applications', text: 'Review listings and follow submitted applications.' },
        { to: '/logbook', title: 'Returned logbook entries', text: 'Read supervisor comments and submit corrections.' },
        { to: '/logbook', title: 'Placement & logbook', text: 'Review dates, entries, hours, and sign-off metadata.' },
        { to: '/skills', title: 'Skills', text: 'Track practical skills and supervisor endorsements.' },
        { to: '/cv', title: 'CV guidance', text: 'Prepare a clear CV for internship applications.' },
        { to: '/report', title: 'Report guidance', text: 'Use the practical internship report outline.' },
        { to: '/events', title: 'Calendar', text: 'Check upcoming events and dates.' },
        { to: '/resources', title: 'Resources', text: 'Browse student templates and practical guidance.' },
        { to: '/notifications', title: 'Notifications', text: 'Review in-app application, placement, and logbook updates.' },
      ].map((item) => <Card key={item.to + item.title}><h3>{item.title}</h3><p className="muted small" style={{ marginTop: 7 }}>{item.text}</p><Link className="button button--quiet button--small" style={{ marginTop: 10 }} to={item.to}>Open {item.title.toLocaleLowerCase()}</Link></Card>)}</div></section>
    </>}
    {!isStudent && <section className="section"><div className="section-heading"><div><h2>Placement oversight</h2><p className="muted small">You’ll only see placements relevant to your account.</p></div></div><Card>{placements.length ? <div className="table-wrap"><table><thead><tr><th>Placement</th><th>Status</th></tr></thead><tbody>{placements.map((item) => <tr key={item.id}><td>{item.internshipTitle || item.id}</td><td><Tag>{(item.status ?? 'unknown').replace(/([A-Z])/g, ' $1')}</Tag></td></tr>)}</tbody></table></div> : <EmptyState title="No placement records yet">Placement records appear after an application is accepted or assigned by the programme team.</EmptyState>}</Card></section>}
  </>;
}
