import { AuthLink } from '../components/AuthLink';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarClock, Check, X } from 'lucide-react';
import { Button, useToast } from '../components/ui';
import { Button as UiButton } from '../components/ui/button';
import { Progress } from '../components/ui/progress';
import { PageBody, Panel, Pill, SectionLabel, StatTile, StatusPill } from '../components/shared/panels';
import { EmptyState, InlineError } from '../components/shared/states';
import { OrgMark } from '../components/shared/marks';
import { WorkspaceHeader } from '../components/WorkspaceLayout';
import { PlacementTicket, type PlacementListing } from '../components/placements/placement-ticket';
import { roleViews } from '../data/content';
import { useLocalStorage } from '../lib/storage';
import { useAuth } from '../lib/AuthContext';
import { callApi } from '../lib/api';
import { useOffline } from '../lib/OfflineContext';
import { DataFreshness } from '../components/pwa/DataFreshness';
import { supabaseConfigured } from '../lib/supabase';
import { selectPublishedOpenListings, studentPanelState, summarizeLogbook } from '../lib/studentJourney';
import { applicationStatusLabel } from '../lib/applicationStatus';
import { cn } from '../lib/utils';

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
type Listing = PlacementListing & { status: string; publishedAt?: string | null };

function formatDate(value?: string | null) { if (!value) return 'Not recorded'; const date = new Date(value); return Number.isNaN(date.getTime()) ? 'Not recorded' : new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium' }).format(date); }
function greeting() { const hour = new Date().getHours(); return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'; }
const applicationStages = ['Submitted', 'Under review', 'Shortlisted', 'Accepted'];
function applicationStage(status?: string) { return ({ applied: 0, underReview: 1, shortlisted: 2, accepted: 3 } as Record<string, number>)[status ?? ''] ?? -1; }
const serviceStatus = { open: 'Awaiting review', in_progress: 'In progress', resolved: 'Response received', closed: 'Closed' } as const;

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
  const [removingSavedId, setRemovingSavedId] = useState('');
  const [inlineDraftText, setInlineDraftText] = useState('');
  const [inlineDraftBusy, setInlineDraftBusy] = useState(false);
  const [inlineDraftMessage, setInlineDraftMessage] = useState('');
  const { user, profile } = useAuth();
  const { savePlacement } = useOffline();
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

  async function removeSavedPlacement(internshipId: string, title: string) {
    setRemovingSavedId(internshipId);
    try {
      const result = await savePlacement(internshipId, false);
      setSavedPlacements((current) => current.filter((item) => item.internshipId !== internshipId));
      toast(result === 'queued' ? `Removal of ${title} saved on this device; it will sync when you reconnect.` : `Removed ${title} from saved.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The saved placement could not be removed.'); }
    finally { setRemovingSavedId(''); }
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

  if (!supabaseConfigured) return <PageBody>
    <WorkspaceHeader eyebrow="Uganda · field attachment" title="Dashboard" description="Preview the workspace for each account type. Sign in to see your own records.">
      <label className="flex items-center gap-2 text-sm"><span>Example role</span><select aria-label="Choose an example dashboard role" value={selectedView.id} onChange={(event) => setView(event.target.value as ViewId)} className="h-9 rounded-lg border bg-background px-3">{roleViews.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>
    </WorkspaceHeader>
    <Panel title="Example dashboard" description="These figures are examples. Choosing a role only changes the view; it does not sign you in as another person or change your access." action={<Pill tone="warning">Example view</Pill>}><p className="text-sm text-muted-foreground">Only live records from your own account appear in your signed-in workspace.</p></Panel>
    <section className="flex flex-col gap-4"><SectionLabel>{selectedView.label} overview</SectionLabel><p className="text-sm text-muted-foreground">{stats.intro}</p><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{stats.metrics.map((metric) => <StatTile key={metric.label} label={metric.label} value={metric.value} hint={metric.note} />)}</div></section>
  </PageBody>;
  if (!user) return <PageBody><WorkspaceHeader eyebrow="Account dashboard" title="Sign in to see your progress" description="Your applications and placement records are private to your account." /><Panel><p className="text-muted-foreground">Your private records and placement progress are available after you sign in.</p><AuthLink className="button button--primary w-fit" to="/login">Sign in</AuthLink></Panel></PageBody>;
  if (!profile || profile.status !== 'active') {
    const statusCopy = profile?.status === 'pending' ? 'Your registration is awaiting administrator review. You can return here after approval.' : profile?.status === 'rejected' ? 'Your registration was not approved. Contact the platform team if you need to provide more information.' : profile?.status === 'suspended' ? 'This account is suspended. Contact the platform team for assistance.' : 'Account features are unavailable until your profile is active.';
    return <PageBody><WorkspaceHeader eyebrow="Account dashboard" title="Account status" /><Panel title={profile?.status ?? 'Account unavailable'} action={<Pill tone="warning">{profile?.status ?? 'Unavailable'}</Pill>}><p className="leading-relaxed text-muted-foreground" role="status">{loading ? 'Loading your account…' : statusCopy}</p><p className="text-sm text-muted-foreground">You can sign out or contact a platform administrator if this status looks incorrect.</p></Panel></PageBody>;
  }
  if (profile.role === 'platformAdmin') return <PageBody><WorkspaceHeader eyebrow="Platform administration" title="Administrator dashboard" description="Your account has access to both platform and administrator features." /><Panel><p className="text-muted-foreground">Review, verification and platform operations live in the administrator workspace.</p><Link className="button button--primary w-fit" to="/admin">Open administrator dashboard</Link></Panel></PageBody>;

  const isStudent = profile.role === 'student';
  const roleLabel = isStudent ? 'Student' : profile.role === 'hostSupervisor' ? 'Host supervisor' : 'University coordinator';
  const completionFields = isStudent
    ? [profile.displayName, profile.email, profile.phone, profile.town, profile.region, profile.institutionName, profile.course, profile.studyYear, profile.skillsAndInterests, profile.preferredInternshipField, profile.preferredInternshipLocation]
    : [profile.displayName, profile.email, profile.phone, profile.town, profile.region, profile.position, profile.contactEmail, profile.organizationId || profile.institutionId, profile.role === 'hostSupervisor' ? profile.organizationType : profile.institutionType, profile.role === 'hostSupervisor' ? profile.organizationAddress : profile.institutionAddress, profile.role === 'universityCoordinator' ? profile.department : undefined];
  const completion = completionFields.filter(Boolean).length;
  const metrics = isStudent
    ? [{ label: 'Applications', value: applications.length, note: 'Your submitted applications' }, { label: 'In review', value: applications.filter((item) => ['applied', 'underReview', 'shortlisted'].includes(item.status ?? '')).length, note: 'Waiting for a decision' }, { label: 'Placements', value: placements.length, note: 'Accepted placements' }]
    : [{ label: 'Assigned placements', value: placements.length, note: profile.role === 'hostSupervisor' ? 'Placements assigned to you' : 'Placements in your institution scope' }, { label: 'Active placements', value: placements.filter((item) => item.status === 'active').length, note: 'Currently in progress' }, { label: 'Completed placements', value: placements.filter((item) => item.status === 'completed').length, note: 'Marked complete' }];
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
  const profileChecks = [
    { label: 'Name, email and phone', done: Boolean(profile.displayName && profile.email && profile.phone) },
    { label: 'Location details', done: Boolean(profile.town && profile.region) },
    { label: isStudent ? 'Programme and year' : 'Organisation details', done: isStudent ? Boolean(profile.institutionName && profile.course && profile.studyYear) : Boolean(profile.organizationId || profile.institutionId) },
    { label: isStudent ? 'Skills and interests' : 'Role and responsibilities', done: isStudent ? Boolean(profile.skillsAndInterests) : Boolean(profile.position) },
    ...(isStudent ? [{ label: 'CV generated', done: cvDocuments.length > 0 }] : []),
  ];
  const activeApplication = applications.find((item) => ['applied', 'underReview', 'shortlisted', 'accepted'].includes(item.status ?? ''));
  const nextAction = currentPlacement
    ? { title: currentEntries.some((entry) => entry.status === 'returned') ? 'Address a returned logbook entry.' : 'Keep your weekly logbook current.', detail: `${currentPlacement.internshipTitle || 'Your placement'} · ${currentEntries.length} recorded entr${currentEntries.length === 1 ? 'y' : 'ies'}.`, href: '/logbook', label: 'Open logbook' }
    : activeApplication
      ? { title: applicationStatusLabel(activeApplication.status), detail: activeApplication.internshipTitle || activeApplication.host || 'Your application is awaiting a decision.', href: `/applications/${activeApplication.id}`, label: 'View application' }
      : { title: 'Find a published placement that matches your programme.', detail: 'Published listings and application status stay connected to your account.', href: '/internships', label: 'Find placements' };

  return <div>
    <WorkspaceHeader eyebrow={isStudent ? 'Student workspace' : `${roleLabel} workspace`} title={`${greeting()}, ${profile.displayName?.split(' ')[0] || 'there'}`} description="Your private records, actions, and placement progress in one place.">
      <Link to="/internships" className="inline-flex h-9 items-center justify-center rounded-lg border bg-background px-4 text-sm font-medium transition-colors hover:bg-muted">Find placements</Link>
      {isStudent ? <Link to="/cv" className="inline-flex h-9 items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/80">Open CV Builder</Link> : <Link to={profile.role === 'hostSupervisor' ? '/organization' : '/coordinator'} className="inline-flex h-9 items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/80">Open full workspace</Link>}
    </WorkspaceHeader>
    <PageBody>
      <DataFreshness action="getMyDashboard" />
      {loading && <p className="text-sm text-muted-foreground" role="status">Loading your records…</p>}
      {retrievalNotice && <p className="text-sm text-muted-foreground" role="status">This view shows the latest records only. Contact the programme team if you need older records.</p>}
      {error && <InlineError title="Your records could not be loaded" description={error} action={<UiButton variant="outline" onClick={() => window.location.reload()}>Try again</UiButton>} />}
      {isStudent ? <div className="grid gap-8 xl:grid-cols-[1fr_20rem]">
        <div className="flex min-w-0 flex-col gap-8">
          <section aria-label="Next step" className="flex flex-col gap-4 rounded-xl bg-primary p-5 text-primary-foreground md:flex-row md:items-center">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-highlight text-highlight-foreground"><CalendarClock className="size-5" aria-hidden /></span>
            <div className="flex flex-1 flex-col gap-0.5"><p className="text-sm opacity-75">Next step</p><p className="font-medium">{nextAction.title}</p><p className="text-sm opacity-75">{nextAction.detail}</p></div>
            <Link to={nextAction.href} className="inline-flex h-9 shrink-0 items-center justify-center rounded-lg bg-secondary px-4 text-sm font-medium text-secondary-foreground hover:bg-secondary/80">{nextAction.label}</Link>
          </section>

          <section className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-semibold">Applications</h2><Link to="/applications" className="text-sm font-medium underline underline-offset-4">All applications</Link></div>
            {applications.length ? <ul className="flex flex-col divide-y rounded-xl border bg-card">{applications.map((item) => {
              const stageIndex = applicationStage(item.status);
              const closed = ['rejected', 'withdrawn'].includes(item.status ?? '');
              const title = item.internshipTitle || item.id;
              return <li key={item.id} className="grid gap-4 p-5 md:grid-cols-[1fr_17rem] md:items-center">
                <Link to={item.status ? `/applications/${item.id}` : `/internships/${item.id}`} className="flex items-center gap-3">
                  <OrgMark initials={(item.host || item.internshipTitle || 'IN').split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]?.toUpperCase()).join('')} className="size-10 text-xs" />
                  <span className="flex min-w-0 flex-col"><span className="truncate font-medium">{title}</span><span className="text-sm text-muted-foreground">{item.host || 'Host not recorded'} · updated {formatDate(item.createdAt)}</span></span>
                </Link>
                <div className="flex flex-col gap-2">
                  {closed ? <div className="flex items-center gap-3 md:justify-end"><Pill tone={item.status === 'rejected' ? 'danger' : 'neutral'}>{applicationStatusLabel(item.status)}</Pill>{item.status === 'applied' && <Button variant="danger" size="small" disabled={pendingWithdrawId === item.id} onClick={() => void withdrawApplication(item)}>{pendingWithdrawId === item.id ? 'Withdrawing…' : 'Withdraw'}</Button>}</div> : <ol className="flex items-center gap-1" aria-label={`Status: ${applicationStatusLabel(item.status)}`}>{applicationStages.map((stage, index) => <li key={stage} className="flex flex-1 flex-col gap-1.5"><span className={cn('h-1.5 rounded-full', index <= stageIndex ? 'bg-primary' : 'bg-muted', index === stageIndex && 'bg-highlight')} /><span className={cn('text-[11px]', index === stageIndex ? 'font-medium text-foreground' : 'text-muted-foreground')}>{stage}</span></li>)}</ol>}
                  {item.status === 'applied' && <div className="flex justify-end"><Button variant="quiet" size="small" disabled={pendingWithdrawId === item.id} onClick={() => void withdrawApplication(item)}>{pendingWithdrawId === item.id ? 'Withdrawing…' : 'Withdraw application'}</Button></div>}
                </div>
              </li>;
            })}</ul> : <Panel><EmptyState title="No applications yet" description="Browse published internships when you are ready to apply." action={<Link to="/internships" className="button button--primary">Browse placements</Link>} /></Panel>}
          </section>

          <section className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-3"><h2 className="text-xl font-semibold">Matches for your profile</h2><Link to="/internships" className="text-sm font-medium underline underline-offset-4">Browse all</Link></div>
            {suggestionError && <InlineError title="Open opportunities could not be loaded" description={suggestionError} />}
            {opportunityPanelState === 'loading' && <p className="text-sm text-muted-foreground" role="status">Checking current published openings…</p>}
            {opportunityPanelState === 'ready' && <div className="flex flex-col gap-3">{recommended.map(({ listing }) => <PlacementTicket key={listing.id} placement={listing} />)}</div>}
            {opportunityPanelState === 'ready' && <p className="text-sm text-muted-foreground">{recommended.map(({ listing, reason }) => `${listing.title || listing.role}: ${reason}.`).join(' ')}</p>}
            {opportunityPanelState === 'empty' && <Panel><EmptyState title="No open suggestions right now" description="Browse all published placements or check again later." /></Panel>}
          </section>

          <section aria-label="Placement record summary" className="flex flex-col gap-4">
            <h2 className="text-xl font-semibold">Placement record</h2>
            <Panel title={currentPlacement?.internshipTitle || (currentPlacement ? 'Current placement' : 'No placement assigned')} description={currentPlacement ? 'This summary reflects the placement record currently assigned to your account.' : applications.length ? 'No placement is assigned yet. Your application statuses appear above.' : 'Your application and assigned placement records will appear here when available.'} action={<Pill>{currentPlacement?.status ? currentPlacement.status.replace(/([A-Z])/g, ' $1') : 'Not assigned'}</Pill>}>
              {currentPlacement && <dl className="grid gap-6 border-t pt-4 sm:grid-cols-3"><div className="flex flex-col gap-1"><dt className="text-xs text-muted-foreground">Start date</dt><dd className="text-sm">{formatDate(currentPlacement.startDate)}</dd></div><div className="flex flex-col gap-1"><dt className="text-xs text-muted-foreground">End date</dt><dd className="text-sm">{formatDate(currentPlacement.endDate)}</dd></div><div className="flex flex-col gap-1"><dt className="text-xs text-muted-foreground">Logbook entries</dt><dd className="text-sm">{currentEntries.length}</dd></div></dl>}
            </Panel>
          </section>

          <section className="flex flex-col gap-4">
            <h2 className="text-xl font-semibold">This week’s entry</h2>
            <Panel description="Save a private draft here and add the full details in your digital logbook.">
              {currentPlacement ? <>
                <label htmlFor="dashboard-weekly-entry" className="sr-only">Weekly learning entry</label>
                <textarea id="dashboard-weekly-entry" rows={5} maxLength={2000} value={inlineDraftText} onChange={(event) => { setInlineDraftText(event.target.value); setInlineDraftMessage(''); }} placeholder="What did you work on, learn, or notice this week?" className="w-full resize-y rounded-lg border bg-background p-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                <div className="flex flex-wrap items-center justify-between gap-3"><Link to="/logbook" className="text-sm font-medium underline underline-offset-4">Open full logbook</Link><Button variant="primary" disabled={inlineDraftBusy || !inlineDraftText.trim()} onClick={() => void saveInlineDraft()}>{inlineDraftBusy ? 'Saving…' : 'Save draft'}</Button></div>
                {inlineDraftMessage && <p className="text-sm text-muted-foreground" role="status">{inlineDraftMessage}</p>}
              </> : <><p className="text-sm leading-relaxed text-muted-foreground">A logbook becomes available after a placement is assigned.</p><Link to="/internships" className="button button--secondary w-fit">Browse placements</Link></>}
            </Panel>
          </section>

          <Panel title="Logbook history" description={retrievalNotice ? 'The latest records are shown. Older entries may be available in the full logbook.' : 'Signed weeks and recorded hours from your assigned placement.'} action={<Link to="/logbook" className="text-sm font-medium underline underline-offset-4">Open full logbook</Link>}>
            {currentPlacement && currentSummary ? <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left text-muted-foreground"><th className="p-3 pl-0 font-medium">Placement</th><th className="p-3 font-medium">Entries</th><th className="p-3 font-medium">Approved weeks</th><th className="p-3 font-medium">Hours</th><th className="p-3 pr-0 font-medium">Status</th></tr></thead><tbody><tr><td className="p-3 pl-0">{currentPlacement.internshipTitle || 'Field placement'}</td><td className="p-3">{currentSummary.totalEntries}</td><td className="p-3">{approvedWeeks}{expectedWeeks ? ` / ${expectedWeeks}` : ''}</td><td className="p-3">{currentSummary.totalHours}</td><td className="p-3 pr-0"><Pill tone={currentEntries.some((entry) => entry.status === 'returned') ? 'danger' : 'success'}>{currentEntries.some((entry) => entry.status === 'returned') ? 'Action needed' : 'Live record'}</Pill></td></tr></tbody></table></div> : <EmptyState title="No placement logbook yet" description="Accepted applications and assigned placements will appear here." />}
          </Panel>
        </div>

        <aside className="flex flex-col gap-6">
          <Panel title="Profile strength">
            <div className="flex items-baseline justify-between"><p className="text-sm text-muted-foreground">{completion} of {completionFields.length} details complete</p><span className="font-display text-2xl font-semibold tabular-nums">{skillsPercent}%</span></div>
            <Progress value={skillsPercent} aria-label="Profile completeness" />
            <ul className="flex flex-col gap-2 text-sm">{profileChecks.map((check) => <li key={check.label} className={cn('flex items-center gap-2', check.done ? 'text-muted-foreground' : 'font-medium')}><span className={cn('flex size-4 shrink-0 items-center justify-center rounded-full border', check.done && 'border-success bg-success text-primary-foreground')}>{check.done && <Check className="size-3" aria-hidden />}</span>{check.label}</li>)}</ul>
            <Link to="/profile" className="button button--secondary">Update profile</Link>
          </Panel>
          <Panel title="Saved for later" description={studentSummaryLoading ? 'Loading saved placements…' : undefined}>
            {savedPlacements.length ? <ul className="flex flex-col divide-y">{savedPlacements.map((saved) => { const title = saved.listing?.title || saved.listing?.role || 'Saved placement'; return <li key={saved.internshipId} className="flex items-start gap-2 py-3 first:pt-0 last:pb-0"><Link to={`/internships/${saved.internshipId}`} className="flex min-w-0 flex-1 flex-col"><span className="truncate text-sm font-medium">{title}</span><span className="text-xs text-muted-foreground">Saved placement</span></Link><UiButton type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${title} from saved`} disabled={removingSavedId === saved.internshipId} onClick={() => void removeSavedPlacement(saved.internshipId, title)}><X className="size-4" aria-hidden /></UiButton></li>; })}</ul> : <p className="text-sm leading-relaxed text-muted-foreground">{studentSummaryLoading ? 'Loading saved placements…' : studentSummaryError ? 'Saved placements are temporarily unavailable.' : <>Nothing saved yet. <Link to="/internships" className="underline underline-offset-4">Browse placements</Link></>}</p>}
            <Link to="/saved-placements" className="text-sm font-medium underline underline-offset-4">View saved placements</Link>
          </Panel>
          <Panel title="Your documents" description="Private records and updates connected to your account.">
            <div className="flex items-center justify-between gap-3 text-sm"><Link to="/cv" className="font-medium underline underline-offset-4">CV documents</Link><span className="tabular-nums">{studentSummaryLoading ? '…' : studentSummaryError ? '—' : cvDocuments.length}</span></div>
            <div className="flex items-center justify-between gap-3 text-sm"><Link to="/documents" className="font-medium underline underline-offset-4">Manage documents</Link><span className="text-muted-foreground">Private</span></div>
            <div className="flex items-center justify-between gap-3 border-t pt-3 text-sm"><Link to="/notifications" className="font-medium underline underline-offset-4">Unread notifications</Link><span className="tabular-nums">{unreadNotifications}</span></div>
            {studentSummaryError && <p className="text-sm text-destructive" role="alert">Saved placements, CVs and support requests could not be loaded: {studentSummaryError}</p>}
          </Panel>
          <Panel title="Support requests" description={studentSummaryLoading ? 'Loading your requests…' : studentSummaryError ? 'Request summary unavailable.' : studentServiceRequests.length ? `${studentServiceRequests.length} saved request${studentServiceRequests.length === 1 ? '' : 's'} with status and conversation history.` : 'No support requests yet. Start a private conversation with an adviser.'} action={<Link to="/academic-services" className="text-sm font-medium underline underline-offset-4">Open support desk</Link>}>
            {studentServiceRequests.length > 0 && <ul className="flex flex-col divide-y">{studentServiceRequests.slice(0, 3).map((request) => <li key={request.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0"><Link to={`/academic-services/requests/${request.id}`} className="text-sm font-medium underline underline-offset-4">{request.subject}</Link><span className="text-xs text-muted-foreground">{request.serviceKey.replaceAll('-', ' ')} · updated {formatDate(request.updatedAt)}</span><StatusPill status={serviceStatus[request.status]} /></li>)}</ul>}
          </Panel>
          <section className="flex flex-col gap-2 rounded-xl border border-dashed p-5"><h2 className="font-semibold">Preparing for an interview?</h2><p className="text-sm leading-relaxed text-muted-foreground">Book a 30-minute practice session with a Career Support Desk adviser.</p><Link to="/career-support" className="text-sm font-medium underline underline-offset-4">Book a session</Link></section>
        </aside>
      </div> : <div className="flex flex-col gap-8">
        <section className="grid gap-4 sm:grid-cols-3" aria-label="Placement overview">{metrics.map((metric) => <StatTile key={metric.label} label={metric.label} value={metric.value} hint={metric.note} />)}</section>
        <Panel title="Live placement records" description="Only records assigned to your role or institution scope are shown." action={<Link to={profile.role === 'hostSupervisor' ? '/organization' : '/coordinator'} className="button button--secondary">Open full workspace</Link>}>
          {placements.length ? <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left text-muted-foreground"><th className="p-3 pl-0 font-medium">Placement</th><th className="p-3 font-medium">Status</th><th className="p-3 pr-0 font-medium">Dates</th></tr></thead><tbody>{placements.map((item) => <tr className="border-b last:border-0" key={item.id}><td className="p-3 pl-0">{item.internshipTitle || item.id}</td><td className="p-3"><StatusPill status={(item.status ?? 'unknown').replace(/([A-Z])/g, ' $1')} /></td><td className="p-3 pr-0">{formatDate(item.startDate)} – {formatDate(item.endDate)}</td></tr>)}</tbody></table></div> : <EmptyState title="No placement records yet" description="Placement records appear after an application is accepted or assigned by the programme team." />}
        </Panel>
        <Panel title="Assigned intern support" description="Review logbooks and record supervisor feedback in your workspace."><Link to="/logbook" className="button button--secondary w-fit">Open logbook workspace</Link></Panel>
      </div>}
    </PageBody>
  </div>;
}
