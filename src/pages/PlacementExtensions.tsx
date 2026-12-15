import { AuthLink } from '../components/AuthLink';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Button, Card, EmptyState, MetricCard, PageHeading, ProgressBar, Tag, useToast } from '../components/ui';
import { callApi } from '../lib/api';
import { usePublicImageAssignments, WebsiteImage } from '../components/WebsiteImage';
import { useAuth } from '../lib/AuthContext';
import { calendarDayOfMonth, calendarMonthKey, formatCalendarDate } from '../lib/calendarDate';

type Listing = { id: string; title: string; host: string; organizationId?: string; role: string; town: string; region: string; district: string; discipline: string; institution: string; slots: number; applicationDeadline?: string | null; expectedStartDate?: string | null; expectedEndDate?: string | null; durationWeeks?: number | null; stipend?: string; support?: string; featured?: boolean; publishedAt?: string | null; description?: string; requirements?: string; applicationInstructions?: string; supervisorName?: string; coordinatorVisitWeek?: string; coordinatorVisitPurpose?: string };
type DashboardApplication = { id: string; internshipId: string; status: string; internshipTitle?: string; host?: string };
type PreviewState = 'live' | 'signedOut' | 'student' | 'applied' | 'host' | 'full';
const dateLabel = (value?: string | null) => formatCalendarDate(value, 'en-UG', 'full') || '';
const durationLabel = (record: Listing) => { if (record.durationWeeks && record.durationWeeks > 0) return `${record.durationWeeks} weeks`; if (!record.expectedStartDate || !record.expectedEndDate) return ''; const days = Math.round((new Date(record.expectedEndDate).getTime() - new Date(record.expectedStartDate).getTime()) / 86400000); return Number.isFinite(days) && days > 0 ? `${Math.max(1, Math.round(days / 7))} weeks` : ''; };
const monthKey = (value?: string | null) => calendarMonthKey(value);

export function PlacementDetailPage() {
  const { id = '' } = useParams();
  const { user, profile } = useAuth();
  const toast = useToast();
  const [record, setRecord] = useState<Listing | null>(null);
  const imageAssignments = usePublicImageAssignments(record ? [`placement:${record.id}`, ...(record.organizationId ? [`organization:${record.organizationId}`] : [])] : []);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [applyError, setApplyError] = useState('');
  const [busy, setBusy] = useState(false);
  const [withdrawBusy, setWithdrawBusy] = useState(false);
  const [application, setApplication] = useState<DashboardApplication | null>(null);
  const [applicationCheck, setApplicationCheck] = useState<'idle' | 'checking' | 'ready' | 'error'>('idle');
  const [previewState, setPreviewState] = useState<PreviewState>('live');

  useEffect(() => { let active = true; setRecord(null); setError(''); void callApi<{ record: Listing }>('getPublicInternshipDetail', { id }).then((result) => { if (active) setRecord(result.record); }).catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'Placement details could not be loaded.'); }); return () => { active = false; }; }, [id, retry]);
  useEffect(() => {
    let active = true;
    if (!record || !user || profile?.role !== 'student' || profile.status !== 'active') { setApplication(null); setApplicationCheck('idle'); return () => { active = false; }; }
    setApplicationCheck('checking');
    void callApi<{ applications: DashboardApplication[] }>('getMyDashboard').then((result) => { if (!active) return; setApplication(result.applications.find((item) => item.internshipId === record.id) ?? null); setApplicationCheck('ready'); }).catch(() => { if (active) setApplicationCheck('error'); });
    return () => { active = false; };
  }, [record?.id, user?.id, profile?.role, profile?.status]);
  async function apply() {
    if (!record || !user || profile?.role !== 'student' || profile.status !== 'active' || applicationCheck === 'checking') return;
    setBusy(true); setApplyError('');
    try { const result = await callApi<{ id: string }>('submitApplication', { internshipId: record.id }); setApplication({ id: result.id, internshipId: record.id, status: 'applied', internshipTitle: record.title || record.role, host: record.host }); setApplicationCheck('ready'); toast('Application submitted. You can follow its progress from your dashboard.'); }
    catch (cause) { const message = cause instanceof Error ? cause.message : 'Application could not be submitted.'; if (/already applied/i.test(message)) { setApplication({ id: `${user.id}_${record.id}`, internshipId: record.id, status: 'applied' }); setApplicationCheck('ready'); } else setApplyError(message); }
    finally { setBusy(false); }
  }
  async function withdraw() {
    if (!application || application.status !== 'applied' || !window.confirm('Withdraw this application? This is only allowed before review begins.')) return;
    setWithdrawBusy(true); setApplyError('');
    try { await callApi('withdrawApplication', { applicationId: application.id }); setApplication({ ...application, status: 'withdrawn' }); toast('Application withdrawn.'); }
    catch (cause) { setApplyError(cause instanceof Error ? cause.message : 'The application could not be withdrawn.'); }
    finally { setWithdrawBusy(false); }
  }
  if (error) return <Card className="notice-card"><PageHeading eyebrow="Placement" title="Placement unavailable" description={error} /><div className="cluster"><Button className="button button--secondary" onClick={() => setRetry((value) => value + 1)}>Try again</Button><Link className="button button--secondary" to="/internships">Back to internships</Link></div></Card>;
  if (!record) return <p className="form-hint" role="status">Loading placement details…</p>;

  const actualStudent = Boolean(user && profile?.role === 'student' && profile.status === 'active');
  const isPreview = previewState !== 'live';
  const previewApplied = previewState === 'applied';
  const previewFull = previewState === 'full';
  const isApplied = Boolean(application && application.status !== 'withdrawn') || previewApplied;
  const appliedStatus = application?.status ? application.status.replace(/([A-Z])/g, ' $1') : 'applied';
  const canApply = actualStudent && !isPreview;
  const previewMessage = previewState === 'signedOut' ? 'Previewing the signed-out state. This does not change your account.' : previewState === 'student' ? 'Previewing the student state. Sign in is still required to submit an application.' : previewState === 'host' ? 'Previewing the host state. Only active student accounts can apply.' : previewFull ? 'Previewing a full placement. No application can be submitted.' : '';
  const actionDisabled = isPreview ? true : !canApply || record.slots < 1 || busy || applicationCheck === 'checking' || isApplied;
  const actionLabel = isPreview ? (previewFull ? 'No slots available' : previewApplied ? 'Applied' : 'Preview only') : busy ? 'Submitting…' : application?.status === 'withdrawn' ? 'Apply again' : isApplied ? 'Already applied' : applicationCheck === 'checking' ? 'Checking your application…' : !user ? 'Sign in to apply' : !actualStudent ? 'Student account required' : record.slots < 1 ? 'No slots available' : 'Apply now →';
  const duration = durationLabel(record);
  const deadline = dateLabel(record.applicationDeadline); const startDate = dateLabel(record.expectedStartDate); const endDate = dateLabel(record.expectedEndDate);
  return <div className="reference-placement placement-detail-redesign">
    <p><Link className="muted" to="/internships">← All internships</Link></p>
    <div className="placement-preview-bar"><label>Preview as<select aria-label="Preview placement state" value={previewState} onChange={(event) => setPreviewState(event.target.value as PreviewState)}><option value="live">Live state</option><option value="signedOut">Signed out</option><option value="student">Student</option><option value="applied">Applied</option><option value="host">Host</option><option value="full">Placement full</option></select></label><span className="form-hint">Design preview only. It never changes authentication or account data.</span></div>
    <div className="placement-detail__header"><div className="placement-detail__header-copy"><div className="cluster"><Tag tone="success">Published placement</Tag>{record.discipline && <Tag>{record.discipline}</Tag>}<Tag>{record.region}</Tag></div><h1>{record.title || record.role}</h1><p className="placement-host">{record.host}{record.district || record.town ? ` · ${record.district || record.town}` : ''}</p></div><WebsiteImage assignment={imageAssignments[`placement:${record.id}`] ?? (record.organizationId ? imageAssignments[`organization:${record.organizationId}`] : undefined)} className="public-content-image placement-detail__image" fallbackLabel={`Placement opportunity: ${record.title || record.role}`} loading="eager" /></div>
    <div className="placement-detail__layout"><main className="placement-detail__content"><div className="placement-detail__facts">{duration && <div><b>Duration</b><span>{duration}</span></div>}{(record.stipend || record.support) && <div><b>Support</b><span>{record.stipend || record.support}</span></div>}{deadline && <div><b>Application deadline</b><span>{deadline}</span></div>}{startDate && <div><b>Internship starts</b><span>{startDate}</span></div>}{endDate && <div><b>Internship ends</b><span>{endDate}</span></div>}<div><b>Available places</b><span>{previewFull ? 'Full' : record.slots > 0 ? record.slots : 'Full'}</span></div></div>
      {record.description && <section className="detail-block reference-copy"><h2>About this internship</h2><p>{record.description}</p></section>}{record.requirements && <section className="detail-block reference-copy"><h2>Requirements</h2><p>{record.requirements}</p></section>}{record.applicationInstructions && <section className="detail-block reference-copy"><h2>Application instructions</h2><p>{record.applicationInstructions}</p></section>}{(record.supervisorName || record.coordinatorVisitWeek || record.coordinatorVisitPurpose) && <section className="detail-block reference-copy"><h2>Placement coordination</h2>{record.supervisorName && <p><strong>Supervisor</strong><br />{record.supervisorName}</p>}{(record.coordinatorVisitWeek || record.coordinatorVisitPurpose) && <p><strong>Coordinator visit</strong><br />{[record.coordinatorVisitWeek, record.coordinatorVisitPurpose].filter(Boolean).join(' · ')}</p>}</section>}{record.institution && <section className="detail-block reference-copy"><h2>Institution</h2><p>{record.institution}</p></section>}{!record.description && !record.requirements && !record.applicationInstructions && !record.supervisorName && !record.coordinatorVisitWeek && !record.coordinatorVisitPurpose && !record.institution && <Card className="notice-card"><p className="muted">Additional placement information will appear here when provided by the host.</p></Card>}</main><aside className="card apply reference-apply placement-detail__apply"><p className="k">{isApplied ? 'Your application' : 'Application'}</p><h2>{isApplied ? 'Application submitted' : 'Apply for this placement'}</h2><p className="muted placement-intro">{previewMessage || (isApplied ? <>Your application is <Tag tone="success">{appliedStatus}</Tag>. Track updates from your dashboard.</> : !user ? 'Sign in with a student account to submit an application.' : !actualStudent ? 'Only active student accounts can apply to published placements.' : applicationCheck === 'checking' ? 'Checking whether you have already applied…' : record.slots < 1 ? 'This placement currently has no available slots.' : 'Your application will be linked to your private account and can be followed from the dashboard.')}</p>{applyError && <p className="form-alert" role="alert">{applyError}</p>}<Button variant="primary" className="full-width" disabled={actionDisabled} onClick={() => void apply()}>{actionLabel}</Button>{application?.status === 'applied' && !isPreview && <Button variant="danger" className="full-width mt-10" disabled={withdrawBusy} onClick={() => void withdraw()}>{withdrawBusy ? 'Withdrawing…' : 'Withdraw application'}</Button>}{isApplied && <Link className="button button--secondary full-width mt-10" to="/dashboard">View dashboard</Link>}{!user && !isPreview && <AuthLink className="button button--secondary full-width mt-10" to="/login">Open sign in</AuthLink>}{applicationCheck === 'error' && actualStudent && !isApplied && !isPreview && <p className="form-hint" role="status">We couldn’t check your application history; you can still try to apply. Existing applications will be detected by the server.</p>}<Link className="button button--quiet full-width mt-10" to="/internships">Browse other placements</Link></aside></div>
  </div>;
}

export function DeadlineCalendarPage() {
  const [searchParams, setSearchParams] = useSearchParams(); const [records, setRecords] = useState<Listing[]>([]); const [month, setMonth] = useState(() => new Date()); const [error, setError] = useState(''); const [loading, setLoading] = useState(true); const [retry, setRetry] = useState(0); const selectedDistrict = searchParams.get('district') || '';
  useEffect(() => { let active = true; setLoading(true); setError(''); void callApi<{ records: Listing[] }>('getPublicInternshipListings').then((result) => { if (active) setRecords(result.records); }).catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'Placement deadlines could not be loaded.'); }).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, [retry]);
  const districts = useMemo(() => [...new Set(records.map((item) => item.district || item.town).filter(Boolean))].sort(), [records]); const visible = records.filter((item) => !selectedDistrict || (item.district || item.town) === selectedDistrict); const monthRecords = visible.filter((item) => monthKey(item.applicationDeadline) === `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`); const first = new Date(month.getFullYear(), month.getMonth(), 1); const start = new Date(month.getFullYear(), month.getMonth(), 1 - first.getDay()); const days = Array.from({ length: 42 }, (_, index) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + index)); const deadlineDays = new Set(monthRecords.map((item) => calendarDayOfMonth(item.applicationDeadline)).filter((day): day is number => day !== null));
  return <><PageHeading eyebrow="Placement planning" title="Deadline calendar and district map" description="Track application deadlines and select a district to narrow the live placement list." action={<Link className="button button--secondary button--small" to="/internships">Browse placements</Link>} />{error && <p className="form-alert" role="alert">{error} <Button size="small" onClick={() => setRetry((value) => value + 1)}>Try again</Button></p>}<div className="grid grid--wide"><Card className="stack"><div className="cluster cluster--between"><div><p className="eyebrow">Deadline calendar</p><h2>{new Intl.DateTimeFormat('en-UG', { month: 'long', year: 'numeric' }).format(month)}</h2></div><div className="cluster"><Button size="small" variant="secondary" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>←</Button><Button size="small" variant="secondary" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>→</Button></div></div><div className="calendar-grid"><div className="contents">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => <div className="calendar-grid__weekday" key={day}>{day}</div>)}</div>{days.map((day) => <div key={day.toISOString()}><div className={`calendar-day calendar-day--centered ${day.getMonth() === month.getMonth() ? '' : 'calendar-day--outside'} ${deadlineDays.has(day.getDate()) && day.getMonth() === month.getMonth() ? 'calendar-day--event' : ''}`}>{day.getDate()}</div></div>)}</div><p className="form-hint">Red dots mark days with live placement deadlines.</p>{loading ? <p className="form-hint" role="status">Loading published placement deadlines…</p> : monthRecords.length ? <div className="stack">{monthRecords.map((item) => <Link className="detail-block" key={item.id} to={`/internships/${item.id}`}><strong>{item.title || item.role}</strong><p className="muted small">{dateLabel(item.applicationDeadline)} · {item.district || item.town}</p></Link>)}</div> : !error && <EmptyState title="No deadlines in this month">Move to another month or choose another district.</EmptyState>}</Card><Card className="stack"><div><p className="eyebrow">Uganda opportunity map</p><h2>Select a district</h2><p className="muted small">District counts come from current published placements. Selecting a district filters the calendar.</p></div><div className="district-map" aria-label="Selectable districts">{districts.length ? districts.map((district) => <button key={district} type="button" className={`district-map__district ${selectedDistrict === district ? 'district-map__district--selected' : ''}`} onClick={() => setSearchParams(selectedDistrict === district ? {} : { district })}>{district}<span>{records.filter((item) => (item.district || item.town) === district).length}</span></button>) : <p className="muted small">No district data is available yet.</p>}</div>{selectedDistrict && <Button variant="quiet" size="small" onClick={() => setSearchParams({})}>Clear district filter</Button>}</Card></div></>;
}

type Institution = { id: string; name: string; town: string; region: string; website?: string; description?: string; placementCount: number };
export function InstitutionsPage() {
  const [records, setRecords] = useState<Institution[]>([]);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [retry, setRetry] = useState(0);
  const imageAssignments = usePublicImageAssignments(records.map((item) => `institution:${item.id}`));
  useEffect(() => {
    let active = true;
    setState('loading'); setError('');
    void callApi<{ records: Institution[] }>('getPublicInstitutions')
      .then((result) => { if (active) { setRecords(result.records); setState('ready'); } })
      .catch((cause) => { if (active) { setError(cause instanceof Error ? cause.message : 'Institutions could not be loaded.'); setState('error'); } });
    return () => { active = false; };
  }, [retry]);
  const filtered = records.filter((item) => `${item.name} ${item.town} ${item.region}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  return <><PageHeading eyebrow="Verified network" title="Institution directory" description="Search verified institutions and see the number of live placements connected to each profile." />{state === 'loading' && <p className="form-hint" role="status">Loading verified institutions…</p>}{state === 'error' && <p className="form-alert" role="alert">{error} <Button size="small" onClick={() => setRetry((value) => value + 1)}>Try again</Button></p>}<Card><label>Search institutions<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Institution, town, or region" /></label></Card><section className="section"><div className="grid">{state === 'ready' && filtered.map((item) => <Card key={item.id} className="stack"><WebsiteImage assignment={imageAssignments[`institution:${item.id}`]} className="public-content-image" fallbackLabel={`Verified institution: ${item.name}`} /><div className="cluster cluster--between"><Tag tone="success">Verified</Tag><Tag>{item.placementCount} placements</Tag></div><h3>{item.name}</h3><p className="muted small">{item.town} · {item.region}</p>{item.description && <p className="muted small">{item.description}</p>}{item.website && <a className="button button--secondary button--small" href={item.website} target="_blank" rel="noreferrer">Institution website</a>}</Card>)}{state === 'ready' && !filtered.length && <Card><EmptyState title="No institutions match your search">Try a different institution, town, or region.</EmptyState></Card>}</div></section></>;
}
type Student = { name: string; course: string; town: string; region: string; skills: string[] };
export function StudentDirectoryPage() {
  const [records, setRecords] = useState<Student[]>([]);
  const [query, setQuery] = useState('');
  const [region, setRegion] = useState('');
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setState('loading');
    void callApi<{ records: Student[] }>('getPublicStudentDirectory', { q: query, region })
      .then((result) => { if (active) { setRecords(result.records); setState('ready'); } })
      .catch(() => { if (active) setState('error'); });
    return () => { active = false; };
  }, [query, region, retry]);
  return <><PageHeading eyebrow="Student network" title="Searchable student directory" description="Only students who have explicitly enabled directory visibility appear here. Contact details and private placement records are never public." /><Card><div className="form-row"><label>Search students<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name, programme, town, or skill" /></label><label>Region<select value={region} onChange={(event) => setRegion(event.target.value)}><option value="">All regions</option>{['Central', 'Eastern', 'Northern', 'Western'].map((item) => <option key={item}>{item}</option>)}</select></label></div></Card><section className="section">{state === 'loading' && <p className="form-hint" role="status">Loading visible student profiles…</p>}{state === 'error' && <p className="form-alert" role="alert">The student directory could not be loaded. <Button size="small" onClick={() => setRetry((value) => value + 1)}>Try again</Button></p>}{state === 'ready' && <div className="grid">{records.map((item) => <Card key={`${item.name}-${item.course}-${item.town}`} className="stack"><div className="cluster cluster--between"><Tag>{item.region}</Tag><span className="muted small">Directory profile</span></div><h3>{item.name}</h3><p className="muted small">{item.course || 'Programme not listed'} · {item.town || 'Location not listed'}</p>{item.skills.length > 0 && <div>{item.skills.map((skill) => <Tag key={skill}>{skill}</Tag>)}</div>}</Card>)}{records.length === 0 && <Card><EmptyState title="No visible students match your search">Students control whether their profile appears in this directory.</EmptyState></Card>}</div>}</section></>;
}

export function InsightsPage() {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setState('loading'); setError('');
    void callApi<any>('getPublicInsights')
      .then((result) => { if (active) { setData(result); setState('ready'); } })
      .catch((cause) => { if (active) { setError(cause instanceof Error ? cause.message : 'Insights could not be loaded.'); setState('error'); } });
    return () => { active = false; };
  }, [retry]);
  const breakdown = (title: string, rows: { label: string; count: number }[]) => <Card className="stack"><div><p className="eyebrow">Live distribution</p><h2>{title}</h2></div>{rows?.length ? rows.slice(0, 8).map((row) => <div className="insight-row" key={row.label}><div className="cluster cluster--between"><strong>{row.label}</strong><span className="muted small">{row.count}</span></div><ProgressBar value={row.count} max={Math.max(...rows.map((item) => item.count), 1)} label={`${row.count} published placements`} /></div>) : <EmptyState title="No live data yet">Published placements will appear here.</EmptyState>}</Card>;
  return <><PageHeading eyebrow="Placement intelligence" title="Insights" description="A live view of published placement coverage, available slots, locations, disciplines, institutions, and upcoming deadlines." />{state === 'loading' && <p className="form-hint" role="status">Loading placement insights…</p>}{state === 'error' && <p className="form-alert" role="alert">{error} <Button size="small" onClick={() => setRetry((value) => value + 1)}>Try again</Button></p>}{state === 'ready' && data && <><section className="grid section"><MetricCard label="Published placements" value={data.totals.placements} note="Current public listings" /><MetricCard label="Available slots" value={data.totals.slots} note="Across live listings" /><MetricCard label="Regions represented" value={data.totals.regions} note="Central, Eastern, Northern, and Western" /></section><section className="grid grid--two section">{breakdown('By region', data.byRegion)}{breakdown('By district', data.byDistrict)}{breakdown('By discipline', data.byDiscipline)}{breakdown('By institution', data.byInstitution)}{breakdown('Published by month', data.trends)}</section></>}</>;
}

export function AssessmentsPage() {
  const { user, profile, loading: authLoading } = useAuth();
  const [records, setRecords] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    if (!user) { setRecords([]); setState('idle'); return () => { active = false; }; }
    setState('loading'); setError('');
    void callApi<{ records: any[] }>('getMyAssessments')
      .then((result) => { if (active) { setRecords(result.records); setState('ready'); } })
      .catch((cause) => { if (active) { setError(cause instanceof Error ? cause.message : 'Assessments could not be loaded.'); setState('error'); } });
    return () => { active = false; };
  }, [user?.id, retry]);
  if (authLoading) return <Card role="status"><p>Checking your account…</p></Card>;
  if (!user) return <Card className="notice-card"><PageHeading eyebrow="Assessment progress" title="Sign in to view assessments" description="Assessment records are private to the student, assigned supervisor, institution coordinator, and authorized administrators." /><AuthLink className="button button--primary" to="/login">Sign in</AuthLink></Card>;
  const pending = records.filter((item) => !['completed', 'submitted', 'signed'].includes(item.status));
  const overdue = records.filter((item) => item.overdue);
  return <><PageHeading eyebrow="Assessment progress" title="Assessments" description={`Track ${profile?.role === 'student' ? 'your student and supervisor assessments' : 'assessment progress in your authorized workspace'}, including pending and overdue items.`} />{state === 'loading' && <p className="form-hint" role="status">Loading authorized assessment records…</p>}{state === 'error' && <p className="form-alert" role="alert">{error} <Button size="small" onClick={() => setRetry((value) => value + 1)}>Try again</Button></p>}{state === 'ready' && <><section className="grid"><MetricCard label="Total assessments" value={records.length} note="Authorized records only" /><MetricCard label="Pending" value={pending.length} note="Still requiring action" /><MetricCard label="Overdue" value={overdue.length} note="Past due and incomplete" /></section><section className="section"><Card>{records.length ? <div className="table-wrap"><table><thead><tr><th>Assessment</th><th>Role</th><th>Due</th><th>Status</th></tr></thead><tbody>{records.map((item) => <tr key={item.id}><td><strong>{item.title || item.assessmentType || 'Placement assessment'}</strong><br /><span className="muted small">{item.placementTitle || item.studentName || 'Placement record'}</span></td><td>{item.assessorRole || item.role || 'Supervisor'}</td><td>{item.dueDate ? dateLabel(item.dueDate) : 'Not listed'}</td><td><Tag tone={item.overdue ? 'accent' : item.status === 'completed' ? 'success' : 'warning'}>{item.overdue ? 'Overdue' : item.status || 'Pending'}</Tag></td></tr>)}</tbody></table></div> : <EmptyState title="No assessments assigned">Assessment records will appear after a placement workflow creates them.</EmptyState>}</Card></section></>}</>;
}
