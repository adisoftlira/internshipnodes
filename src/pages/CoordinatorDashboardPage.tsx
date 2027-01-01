import { AuthLink } from '../components/AuthLink';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, EmptyState, PageHeading, Tag, useToast } from '../components/ui';
import { useAuth } from '../lib/AuthContext';
import { callApi } from '../lib/api';
import { canOpenCoordinatorDashboard, coordinatorCoverageSummary, coordinatorReportCoverage } from '../lib/coordinatorLogic';

type CoordinatorFilters = { status: string; course: string; overdue: 'any' | 'yes' | 'no' | 'unknown'; from: string; to: string };
type Endorsement = { id?: string; supervisorUid: string; note: string; createdAt: string | null };
type EndorsementPage = { items: Endorsement[]; cursor: string | null; hasMore: boolean };
type Skill = { id: string; name: string; category?: string; description?: string; status?: string; practicePercent: number; endorsementCount: number; endorsements: Endorsement[]; mayBeTruncated?: boolean; endorsementsMayBeTruncated?: boolean };
type StudentPlacement = {
  id: string; studentUid: string; studentName: string; course: string; studyYear: string; status: string;
  internshipTitle: string; organizationId: string; organizationName: string; supervisorUid: string;
  startDate: string | null; endDate: string | null; logbookEntries: number;
  logbookStatusCounts: Record<string, number>; uniqueWeeksByStatus: Record<string, number>;
  totalHours: number; latestEntry: { id: string; topic: string; week: number | string | null; status: string; submittedAt: string | null } | null;
  lastLogbookAt: string | null; overdue: boolean; overdueState: 'overdue' | 'current' | 'unknown'; overdueDays: number | null; logbookSummaryComplete: boolean;
  logbookSummaryLimit: number; skills: Skill[]; skillsMayBeTruncated: boolean; skillsSummaryLimit: number;
};
type Workspace = {
  institution: { id: string; name: string; town: string; region: string; contactEmail: string; status: string };
  placements: StudentPlacement[]; nextCursor: string | null; hasMore: boolean; scanned: number;
  filters: CoordinatorFilters;
  limits: { placementPageSize: number; placementScanSize: number; logbookSummaryEntries: number; skillsSummary: number; endorsementsPerSkill: number };
};
type Visit = { id: string; placementId: string; studentUid: string; studentName: string; course: string; internshipTitle: string; visitAt: string | null; purpose: string; notes: string; status: string; createdAt: string | null };
type VisitPage = { visits: Visit[]; nextCursor: string | null; hasMore: boolean; scanned: number; limit: number };
type DetailPage = {
  logbooks: { id: string; week: number | string | null; hours: number; status: string; topic: string; submittedAt: string | null }[];
  nextLogbookCursor: string | null; hasMoreLogbooks: boolean;
  skills: Skill[]; nextSkillCursor: string | null; hasMoreSkills: boolean;
  limits: { logbooksPerPage: number; skillsPerPage: number; endorsementsPerSkill: number };
};
type PlacementDetail = DetailPage & { logbookCursor: string | null; skillCursor: string | null; logbooksLoaded: number; skillsLoaded: number };
const emptyFilters: CoordinatorFilters = { status: '', course: '', overdue: 'any', from: '', to: '' };
function dateLabel(value: string | null | undefined) { if (!value) return '—'; const date = new Date(value); return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium', timeStyle: 'short' }).format(date); }
function dayLabel(value: string | null | undefined) { if (!value) return '—'; const date = new Date(value); return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium' }).format(date); }
function statusLabel(value: string) { return value.replace(/([A-Z])/g, ' $1').replace(/^./, (letter) => letter.toUpperCase()); }
function csvCell(value: unknown) { return `"${String(value ?? '').replaceAll('"', '""')}"`; }
function filterDescription(filters: CoordinatorFilters) {
  return [filters.status ? `status: ${statusLabel(filters.status)}` : 'status: all', filters.course ? `course contains: ${filters.course}` : 'course: all', `overdue: ${filters.overdue === 'any' ? 'all' : filters.overdue === 'unknown' ? 'summary incomplete' : filters.overdue}`, filters.from || filters.to ? `placement overlap: ${filters.from || 'any'} through ${filters.to || 'any'}` : 'placement dates: all'].join(' · ');
}

export function CoordinatorDashboardPage() {
  const { user, profile, loading: authLoading } = useAuth();
  const toast = useToast();
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [visitPage, setVisitPage] = useState<VisitPage | null>(null);
  const [details, setDetails] = useState<Record<string, PlacementDetail>>({});
  const [endorsementPages, setEndorsementPages] = useState<Record<string, EndorsementPage>>({});
  const [endorsementLoading, setEndorsementLoading] = useState<Record<string, boolean>>({});
  const [endorsementErrors, setEndorsementErrors] = useState<Record<string, string>>({});
  const [draftFilters, setDraftFilters] = useState<CoordinatorFilters>(emptyFilters);
  const [filters, setFilters] = useState<CoordinatorFilters>(emptyFilters);
  const [loading, setLoading] = useState(false);
  const [moreLoading, setMoreLoading] = useState(false);
  const [visitsLoading, setVisitsLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState<Record<string, boolean>>({});
  const [detailErrors, setDetailErrors] = useState<Record<string, { message: string; append: boolean } | null>>({});
  const [pending, setPending] = useState(false);
  const [workspaceFailure, setWorkspaceFailure] = useState<{ message: string; cursor?: string; append: boolean } | null>(null);
  const [visitFailure, setVisitFailure] = useState<{ message: string; cursor?: string; append: boolean } | null>(null);
  const [actionError, setActionError] = useState('');
  const workspaceRequest = useRef(0);
  const visitRequest = useRef(0);
  const detailRequests = useRef<Record<string, number>>({});
  const [purpose, setPurpose] = useState('');
  const [visitAt, setVisitAt] = useState('');
  const [visitPlacementId, setVisitPlacementId] = useState('');
  const [visitNotes, setVisitNotes] = useState('');
  const [visitStatus, setVisitStatus] = useState('planned');

  const loadWorkspacePage = useCallback(async (cursor?: string, append = false) => {
    if (!user) return;
    const requestId = ++workspaceRequest.current;
    setWorkspaceFailure(null);
    if (append) setMoreLoading(true); else setLoading(true);
    try {
      const page = await callApi<Workspace>('getMyCoordinatorWorkspace', { filters, pageSize: 20, ...(cursor ? { cursor } : {}) });
      if (requestId !== workspaceRequest.current) return;
      setWorkspace((current) => append && current ? {
        ...page,
        placements: [...current.placements, ...page.placements.filter((row) => !current.placements.some((prior) => prior.id === row.id))],
        scanned: current.scanned + page.scanned,
      } : page);
    } catch (cause) { if (requestId === workspaceRequest.current) setWorkspaceFailure({ message: cause instanceof Error ? cause.message : 'Coordinator records could not be loaded.', cursor, append }); }
    finally { if (requestId === workspaceRequest.current) { setLoading(false); setMoreLoading(false); } }
  }, [filters, user]);

  const loadVisitPage = useCallback(async (cursor?: string, append = false) => {
    if (!user) return;
    const requestId = ++visitRequest.current;
    setVisitFailure(null);
    setVisitsLoading(true);
    try {
      const page = await callApi<VisitPage>('getMyCoordinatorVisits', cursor ? { cursor } : {});
      if (requestId !== visitRequest.current) return;
      setVisitPage((current) => append && current ? { ...page, visits: [...current.visits, ...page.visits.filter((row) => !current.visits.some((prior) => prior.id === row.id))], scanned: current.scanned + page.scanned } : page);
    } catch (cause) { if (requestId === visitRequest.current) setVisitFailure({ message: cause instanceof Error ? cause.message : 'Institution visit history could not be loaded.', cursor, append }); }
    finally { if (requestId === visitRequest.current) setVisitsLoading(false); }
  }, [user]);

  useEffect(() => {
    if (!canOpenCoordinatorDashboard(Boolean(user), profile)) return;
    setWorkspace(null); setVisitPage(null); setDetails({}); setEndorsementPages({});
    void loadWorkspacePage();
    void loadVisitPage();
    return () => {
      workspaceRequest.current += 1;
      visitRequest.current += 1;
      Object.keys(detailRequests.current).forEach((key) => { detailRequests.current[key] += 1; });
    };
  }, [loadWorkspacePage, loadVisitPage, profile, user]);

  async function loadPlacementDetails(placementId: string, append = false) {
    if (!user || detailLoading[placementId]) return;
    const requestId = (detailRequests.current[placementId] || 0) + 1;
    detailRequests.current[placementId] = requestId;
    setDetailErrors((current) => ({ ...current, [placementId]: null }));
    setDetailLoading((current) => ({ ...current, [placementId]: true }));
    try {
      const current = details[placementId];
      const includeLogbooks = !append || Boolean(current?.logbookCursor);
      const includeSkills = !append || Boolean(current?.skillCursor);
      const page = await callApi<DetailPage>('getMyCoordinatorPlacementDetails', {
        placementId, includeLogbooks, includeSkills,
        ...(append && current?.logbookCursor ? { logbookCursor: current.logbookCursor } : {}),
        ...(append && current?.skillCursor ? { skillCursor: current.skillCursor } : {}),
      });
      if (requestId !== detailRequests.current[placementId]) return;
      setDetails((items) => {
        const previous = items[placementId];
        return { ...items, [placementId]: {
          ...page,
          logbooks: append && previous ? [...previous.logbooks, ...page.logbooks] : page.logbooks,
          skills: append && previous ? [...previous.skills, ...page.skills.filter((skill) => !previous.skills.some((item) => item.id === skill.id))] : page.skills,
          logbookCursor: page.nextLogbookCursor,
          skillCursor: page.nextSkillCursor,
          logbooksLoaded: (append && previous ? previous.logbooksLoaded : 0) + page.logbooks.length,
          skillsLoaded: (append && previous ? previous.skillsLoaded : 0) + page.skills.length,
        } };
      });
    } catch (cause) { if (requestId === detailRequests.current[placementId]) setDetailErrors((current) => ({ ...current, [placementId]: { message: cause instanceof Error ? cause.message : 'Placement detail could not be loaded.', append } })); }
    finally { if (requestId === detailRequests.current[placementId]) setDetailLoading((current) => ({ ...current, [placementId]: false })); }
  }

  async function loadEndorsements(placementId: string, skillId: string, initial: Endorsement[] = []) {
    const key = `${placementId}:${skillId}`; const current = endorsementPages[key];
    if (!user || endorsementLoading[key] || (current && !current.hasMore)) return;
    setEndorsementErrors((state) => ({ ...state, [key]: '' }));
    setEndorsementLoading((state) => ({ ...state, [key]: true }));
    try {
      const page = await callApi<{ endorsements: Endorsement[]; nextCursor: string | null; hasMore: boolean }>('getMyCoordinatorSkillEndorsements', { placementId, skillId, ...(current?.cursor ? { cursor: current.cursor } : {}) });
      setEndorsementPages((state) => {
        const previous = state[key]; const items = [...(previous?.items ?? [])];
        for (const endorsement of initial) if (!items.some((item) => item.id && item.id === endorsement.id)) items.push(endorsement);
        for (const endorsement of page.endorsements) if (!items.some((item) => item.id && item.id === endorsement.id)) items.push(endorsement);
        return { ...state, [key]: { items, cursor: page.nextCursor, hasMore: page.hasMore } };
      });
    } catch (cause) { setEndorsementErrors((state) => ({ ...state, [key]: cause instanceof Error ? cause.message : 'Skill endorsements could not be loaded.' })); }
    finally { setEndorsementLoading((state) => ({ ...state, [key]: false })); }
  }

  async function saveVisit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setPending(true); setActionError('');
    try {
      await callApi('saveCoordinatorVisit', { placementId: visitPlacementId, visitAt: new Date(visitAt).toISOString(), purpose, notes: visitNotes, status: visitStatus });
      setPurpose(''); setVisitAt(''); setVisitNotes(''); setVisitStatus('planned'); toast('Institution visit saved.'); await loadVisitPage();
    } catch (cause) { setActionError(cause instanceof Error ? cause.message : 'The visit record could not be saved.'); }
    finally { setPending(false); }
  }

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setWorkspace(null); setDetails({}); setFilters({ ...draftFilters, course: draftFilters.course.trim() });
  }
  function resetFilters() { setWorkspace(null); setDetails({}); setDraftFilters(emptyFilters); setFilters(emptyFilters); }

  const placements = workspace?.placements ?? [];
  const overdueCount = placements.filter((item) => item.overdue).length;
  const pendingLogs = placements.reduce((total, item) => total + (item.logbookStatusCounts.pending ?? 0), 0);
  const hours = placements.reduce((total, item) => total + item.totalHours, 0);
  const visiblePlacementIds = new Set(placements.map((item) => item.id));
  const visibleVisits = (visitPage?.visits ?? []).filter((visit) => visiblePlacementIds.has(visit.placementId));
  const hasMore = workspace?.hasMore ?? false;
  const coverage = workspace ? coordinatorCoverageSummary({ loaded: placements.length, hasMore, visitLoaded: visibleVisits.length, visitHasMore: visitPage?.hasMore ?? false }) : 'Loading placements…';
  const coverageDetail = workspace ? coordinatorReportCoverage({ institutionName: workspace.institution.name, filters, loaded: placements.length, scanned: workspace.scanned, hasMore, logbookLimit: workspace.limits.logbookSummaryEntries, skillLimit: workspace.limits.skillsSummary, endorsementLimit: workspace.limits.endorsementsPerSkill, visitLoaded: visibleVisits.length, visitHasMore: visitPage?.hasMore ?? false }) : 'Loading institution-scoped report coverage…';

  function exportCsv() {
    if (!workspace || placements.length === 0) return;
    const headers = ['Student', 'Student ID', 'Course / programme', 'Study year', 'Placement', 'Host organisation', 'Placement status', 'Placement start', 'Placement end', 'Logbook entries counted (loaded summary)', 'Logbook summary complete', 'Draft entries', 'Pending entries', 'Returned entries', 'Signed entries', 'Other statuses', 'Unique draft weeks', 'Unique pending weeks', 'Unique returned weeks', 'Unique signed weeks', 'Hours in loaded summary', 'Latest entry topic', 'Latest entry status', 'Latest entry date', 'Overdue', 'Days overdue', 'Skills shown', 'Skill endorsements shown', 'Visit records loaded for this placement', 'Visit history shown'];
    const rows = placements.map((item) => {
      const visits = visibleVisits.filter((visit) => visit.placementId === item.id);
      const endorsements = item.skills.flatMap((skill) => skill.endorsements.map((entry) => `${skill.name}: ${entry.supervisorUid}${entry.note ? ` (${entry.note})` : ''}`));
      return [item.studentName, item.studentUid, item.course, item.studyYear, item.internshipTitle, item.organizationName, item.status, item.startDate ?? '', item.endDate ?? '', item.logbookEntries, item.logbookSummaryComplete ? 'Yes' : 'No; summary capped', item.logbookStatusCounts.draft ?? 0, item.logbookStatusCounts.pending ?? 0, item.logbookStatusCounts.returned ?? 0, item.logbookStatusCounts.signed ?? 0, item.logbookStatusCounts.other ?? 0, item.uniqueWeeksByStatus.draft ?? 0, item.uniqueWeeksByStatus.pending ?? 0, item.uniqueWeeksByStatus.returned ?? 0, item.uniqueWeeksByStatus.signed ?? 0, item.totalHours, item.latestEntry?.topic ?? '', item.latestEntry?.status ?? '', item.latestEntry?.submittedAt ?? '', item.overdueState, item.overdueDays ?? '', item.skills.map((skill) => `${skill.name} (${skill.practicePercent}%)`).join('; '), endorsements.join('; '), visits.length, visits.map((visit) => `${dayLabel(visit.visitAt)} · ${statusLabel(visit.status)} · ${visit.purpose}`).join('; ')];
    });
    const coverageLines = [
      ['Institution report coverage', coverageDetail],
      ['Selected filters', filterDescription(filters)],
      ['Export scope', `${placements.length} currently loaded placement rows matching the selected filters; CSV is limited to loaded rows, not an all-institution total when more pages remain.`],
      ['Visit coverage', `${visibleVisits.length} loaded visit records associated with the displayed placement rows; visit pagination ${visitPage?.hasMore ? 'has more records' : 'has no further records in the loaded query'}.`],
      ['Generated', new Date().toISOString()], [], headers,
    ];
    const csv = [...coverageLines, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = `internshipnodes-institution-report-${new Date().toISOString().slice(0, 10)}.csv`; link.click(); URL.revokeObjectURL(url);
  }

  if (authLoading) return <Card role="status"><p>Loading your account…</p></Card>;
  if (!user) return <Card className="notice-card"><PageHeading eyebrow="University coordination" title="Sign in to open your workspace" description="Coordinator records are limited to the institution linked to your account." /><AuthLink className="button button--primary" to="/login">Sign in</AuthLink></Card>;
  if (profile?.status !== 'active') return <Card role="status"><p>Your coordinator workspace is unavailable until your account is active.</p></Card>;
  if (!canOpenCoordinatorDashboard(Boolean(user), profile)) return <Card className="notice-card"><PageHeading eyebrow="University coordination" title="Coordinator access required" description="This workspace is available to active university-coordinator accounts linked to a verified institution." /><Link className="button button--secondary" to="/dashboard">Open your dashboard</Link></Card>;

  return <div className="reference-workspace">
    <div className="reference-dashboard-heading"><div><span className="k">University workspace · {workspace?.institution.name || profile.institutionName || 'Institution scope'}</span><h1 className="mt-12">Student progress, <em>clearly seen</em>.</h1><p className="muted">Monitor institution-scoped placements, logbook progress, skills, and field visits without changing host review authority.</p></div><div className="cluster"><Button variant="secondary" onClick={exportCsv} disabled={!workspace || placements.length === 0}>Export CSV</Button><Button variant="primary" onClick={() => window.print()} disabled={!workspace || placements.length === 0}>Print report</Button></div></div>
    {loading && <p className="form-hint" role="status" aria-live="polite">Loading institution-scoped placements…</p>}
    {workspaceFailure && <p className="form-alert" role="alert">{workspaceFailure.message} <Button size="small" onClick={() => void loadWorkspacePage(workspaceFailure.cursor, workspaceFailure.append)}>Retry workspace request</Button></p>}
    {visitFailure && <p className="form-alert" role="alert">{visitFailure.message} <Button size="small" onClick={() => void loadVisitPage(visitFailure.cursor, visitFailure.append)}>Retry visit history</Button></p>}
    {actionError && <p className="form-alert" role="alert">{actionError} You can correct the form and submit it again.</p>}
    <Card className="notice-card"><div className="cluster cluster--between"><div><p className="strong">{workspace?.institution.name ?? profile.institutionName ?? 'Your institution'}</p><p className="muted small">{workspace?.institution.town ?? profile.town ?? '—'} · {workspace?.institution.region ?? profile.region ?? '—'} · {workspace?.institution.contactEmail ?? profile.officialInstitutionalEmail ?? profile.contactEmail ?? profile.email}</p><p className="muted small">Every report query is authorized and scoped on the server to this verified institution. Coordinators monitor progress and record visits; only host supervisors sign or return logbook entries.</p></div><div className="cluster"><Tag tone={workspace?.institution.status === 'verified' ? 'success' : 'warning'}>{statusLabel(workspace?.institution.status ?? 'loading')}</Tag><Link className="button button--secondary button--small" to="/profile">Edit coordinator profile</Link><Link className="button button--secondary button--small" to="/notifications">Notifications</Link></div></div></Card>

    <section className="section" aria-label="Institution report filters"><Card><form className="form-stack" onSubmit={applyFilters}><div><h2>Filter institution report</h2><p className="muted small">Filters are applied by the server before records are returned. Date range means placements overlapping the selected dates.</p></div><div className="form-row"><label>Placement status<select value={draftFilters.status} onChange={(event) => setDraftFilters({ ...draftFilters, status: event.target.value })}><option value="">All statuses</option><option value="active">Active</option><option value="completed">Completed</option></select></label><label>Course / programme contains<input maxLength={120} value={draftFilters.course} onChange={(event) => setDraftFilters({ ...draftFilters, course: event.target.value })} placeholder="e.g. Public Health" /></label></div><div className="form-row"><label>Overdue logbook<select value={draftFilters.overdue} onChange={(event) => setDraftFilters({ ...draftFilters, overdue: event.target.value as CoordinatorFilters['overdue'] })}><option value="any">Any</option><option value="yes">Overdue only</option><option value="no">Current / not overdue</option><option value="unknown">Summary incomplete</option></select></label><div className="form-row"><label>Placement overlaps from<input type="date" value={draftFilters.from} onChange={(event) => setDraftFilters({ ...draftFilters, from: event.target.value })} /></label><label>Through<input type="date" value={draftFilters.to} onChange={(event) => setDraftFilters({ ...draftFilters, to: event.target.value })} /></label></div></div><div className="cluster"><Button type="submit" variant="primary" disabled={loading}>Apply filters</Button><Button type="button" variant="secondary" onClick={resetFilters} disabled={loading}>Reset</Button></div></form></Card></section>

    <div className="next"><div><span className="k k text-ink">Your next action</span><h3 className="mt-8">{overdueCount ? `${overdueCount} student${overdueCount === 1 ? '' : 's'} may need follow-up.` : pendingLogs ? `${pendingLogs} logbook entr${pendingLogs === 1 ? 'y' : 'ies'} are pending.` : 'Review your institution’s current placements.'}</h3><p>Coordinator monitoring is institution-scoped; host supervisors retain logbook sign-off authority.</p></div><a className="button button button-ink" href="#student-progress">Jump to student monitoring →</a></div>
    <section className="ticker" aria-label="Institution workspace metrics"><div><b>{placements.length}</b><span>Loaded placements</span></div><div><b>{placements.filter((item) => item.status === 'active').length}</b><span>Active</span></div><div><b>{overdueCount}</b><span>Overdue</span></div><div><b>{hours}</b><span>Hours recorded</span></div></section>

    <section className="section print-report" id="student-progress"><div className="section-heading"><div><p className="eyebrow">Institution report · {workspace?.institution.name ?? profile.institutionName ?? 'Your institution'}</p><h2>Students and placement progress</h2><p className="muted small">Filters: {filterDescription(filters)}</p><p className="muted small">Coverage: {coverage}</p></div><Button size="small" variant="secondary" onClick={exportCsv} disabled={!workspace || placements.length === 0}>Export loaded rows</Button></div><Card>{placements.length ? <div className="table-wrap"><table><thead><tr><th>Student / programme</th><th>Placement / host</th><th>Logbook statuses</th><th>Hours / latest entry</th><th>Skills / endorsements</th><th>Progress</th></tr></thead><tbody>{placements.map((item) => {
      const detail = details[item.id];
      const visits = visibleVisits.filter((visit) => visit.placementId === item.id);
      return <tr key={item.id}><td><strong>{item.studentName || 'Student'}</strong><br /><span className="muted small">{item.course || 'Programme not listed'} · {item.studyYear || '—'}</span><br /><span className="muted small">Student ID: {item.studentUid}</span></td><td><strong>{item.internshipTitle}</strong><br /><span className="muted small">{item.organizationName || item.organizationId || 'Host not listed'}</span><br /><span className="muted small">{statusLabel(item.status)} · {dayLabel(item.startDate)} – {dayLabel(item.endDate)}</span></td><td>{item.logbookEntries} loaded · {item.logbookStatusCounts.signed ?? 0} signed · {item.logbookStatusCounts.pending ?? 0} pending · {item.logbookStatusCounts.returned ?? 0} returned<br /><span className="muted small">{item.logbookSummaryComplete ? 'Summary complete' : `Summary capped at ${item.logbookSummaryLimit}; overdue state requires checking full history` }</span></td><td>{item.totalHours} loaded hours<br /><span className="muted small">Latest in summary: {item.latestEntry ? `${item.latestEntry.topic || 'Entry'} · week ${item.latestEntry.week ?? '—'} · ${statusLabel(item.latestEntry.status)} · ${dateLabel(item.latestEntry.submittedAt)}` : 'No dated entry loaded'}</span></td><td>{item.skills.length ? item.skills.map((skill) => { const key = `${item.id}:${skill.id}`; const page = endorsementPages[key]; const canLoad = skill.mayBeTruncated || skill.endorsementsMayBeTruncated || Boolean(page?.hasMore); return <div key={skill.id}><strong>{skill.name}</strong> · {skill.practicePercent}% · {skill.endorsementCount} endorsements{skill.endorsements.length ? ` (${skill.endorsements.map((entry) => entry.supervisorUid).join(', ')})` : ''}{page?.items.map((entry, index) => <div className="muted small" key={entry.id ?? `${entry.supervisorUid}-${entry.createdAt ?? index}`}>Endorsement: {entry.supervisorUid}{entry.note ? ` · ${entry.note}` : ''} · {dateLabel(entry.createdAt)}</div>)}{canLoad && (!page || page.hasMore) && <Button size="small" variant="quiet" disabled={endorsementLoading[key]} onClick={() => void loadEndorsements(item.id, skill.id, skill.endorsements)}>{endorsementLoading[key] ? 'Loading endorsements…' : page ? 'Load more endorsements' : 'Load endorsement history'}</Button>}{endorsementErrors[key] && <p className="form-alert" role="alert">{endorsementErrors[key]} <Button size="small" variant="quiet" onClick={() => void loadEndorsements(item.id, skill.id, skill.endorsements)}>Retry endorsements</Button></p>}</div>; }) : '—'}{item.skillsMayBeTruncated && <p className="muted small">More than {item.skillsSummaryLimit} skills; load detail pages.</p>}</td><td>{item.overdueState === 'overdue' ? <Tag tone="warning">Overdue{item.overdueDays ? ` · ${item.overdueDays} days` : ''}</Tag> : item.overdueState === 'unknown' ? <Tag tone="warning">Check history</Tag> : <Tag tone="success">Current</Tag>}<br /><span className="muted small">Last entry: {dayLabel(item.lastLogbookAt)}</span><br /><span className="muted small">{visits.length} visit records loaded for this placement</span><details className="detail-block" onToggle={(event) => { if (event.currentTarget.open && !details[item.id] && !detailLoading[item.id]) void loadPlacementDetails(item.id); }}><summary>Open student drill-down</summary><div className="stack stack mt-10"><p className="muted small">Placement ID: {item.id} · Host supervisor ID: {item.supervisorUid || '—'}</p><p><strong>Logbook status totals (loaded summary):</strong> {Object.entries(item.logbookStatusCounts).map(([status, count]) => `${statusLabel(status)} ${count}`).join(' · ')}. Unique weeks — {Object.entries(item.uniqueWeeksByStatus).map(([status, count]) => `${statusLabel(status)} ${count}`).join(' · ')}. Hours {item.totalHours}. {item.logbookSummaryComplete ? 'Summary includes all records returned.' : `Summary is capped at ${item.logbookSummaryLimit} records; load all pages below to inspect more.`}</p><p><strong>Latest entry:</strong> {item.latestEntry ? `${item.latestEntry.topic || 'Entry'}, week ${item.latestEntry.week ?? '—'}, ${statusLabel(item.latestEntry.status)}, ${dateLabel(item.latestEntry.submittedAt)}` : 'No dated entries loaded.'}</p>{detailLoading[item.id] && !detail && <p className="form-hint">Loading detail…</p>}{detailErrors[item.id] && <p className="form-alert" role="alert">{detailErrors[item.id]?.message} <Button size="small" onClick={() => void loadPlacementDetails(item.id, Boolean(detailErrors[item.id]?.append))}>Retry placement detail</Button></p>}{detail && <><div><strong>Logbook entries loaded for drill-down ({detail.logbooksLoaded})</strong>{detail.logbooks.length ? detail.logbooks.map((entry) => <div className="detail-block" key={entry.id}><strong>Week {entry.week ?? '—'} · {entry.hours} hours · {statusLabel(entry.status)}</strong><p>{entry.topic || 'Untitled entry'} · {dateLabel(entry.submittedAt)}</p></div>) : <p className="muted small">No logbook entries found.</p>}</div><div><strong>Skills loaded ({detail.skillsLoaded})</strong>{detail.skills.length ? detail.skills.map((skill) => <div className="detail-block" key={skill.id}><strong>{skill.name} · {skill.practicePercent}% self-reported practice · {skill.endorsementCount} endorsements</strong><p className="muted small">{skill.category || 'Skill'} · {String(skill.status || 'selfReported').replace(/([A-Z])/g, ' $1')}</p>{skill.description && <p>{skill.description}</p>}{skill.endorsements.length ? skill.endorsements.map((endorsement) => <p key={`${skill.id}-${endorsement.supervisorUid}-${endorsement.createdAt ?? 'unknown'}`}>{endorsement.supervisorUid}{endorsement.note ? `: ${endorsement.note}` : ''} · {dateLabel(endorsement.createdAt)}</p>) : <p className="muted small">No endorsement on this placement.</p>}{skill.endorsementsMayBeTruncated && <p className="form-alert">At least 11 endorsement records exist for this skill; only 10 are shown in this view.</p>}</div>) : <p className="muted small">No skills found.</p>}</div><div className="cluster">{detail.hasMoreLogbooks && <Button size="small" variant="secondary" disabled={detailLoading[item.id]} onClick={() => void loadPlacementDetails(item.id, true)}>{detailLoading[item.id] ? 'Loading…' : 'Load more logbook and skill records'}</Button>}{detail.hasMoreSkills && !detail.hasMoreLogbooks && <Button size="small" variant="secondary" disabled={detailLoading[item.id]} onClick={() => void loadPlacementDetails(item.id, true)}>{detailLoading[item.id] ? 'Loading…' : 'Load more skills'}</Button>}</div>{(detail.hasMoreLogbooks || detail.hasMoreSkills) && <p className="form-hint">Additional pages are available. Each action loads the next bounded page for both logbooks and skills.</p>}</>}</div></details></td></tr>;
    })}</tbody></table></div> : <EmptyState title={loading ? 'Loading placement records' : hasMore ? 'No matches on this page' : 'No matching students'}>{hasMore ? 'This bounded scan found no matching rows yet. Load the next server page to continue your filtered report.' : 'No institution-scoped placements match the selected filters.'}</EmptyState>}{hasMore && <div className="cluster cluster mt-12"><Button variant="secondary" disabled={moreLoading || loading} onClick={() => workspace?.nextCursor && void loadWorkspacePage(workspace.nextCursor, true)}>{moreLoading ? 'Loading…' : 'Load more matching placements'}</Button><span className="muted small">Server paging continues within your institution; loaded records are not complete totals until all matching pages are exhausted.</span></div>}</Card></section>

    <section className="section grid grid--wide"><Card><p className="eyebrow">Field monitoring</p><h2 className="text-md">Plan or record a visit</h2>{placements.length ? <form className="form-stack form-stack mt-14" onSubmit={saveVisit}><label>Student placement<select required value={visitPlacementId} onChange={(event) => setVisitPlacementId(event.target.value)}><option value="">Choose placement</option>{placements.map((item) => <option key={item.id} value={item.id}>{item.studentName || item.studentUid} · {item.internshipTitle}</option>)}</select></label><label>Visit date and time<input required type="datetime-local" value={visitAt} onChange={(event) => setVisitAt(event.target.value)} /></label><label>Purpose / agenda<input required maxLength={500} value={purpose} onChange={(event) => setPurpose(event.target.value)} /></label><label>Visit status<select value={visitStatus} onChange={(event) => setVisitStatus(event.target.value)}><option value="planned">Planned</option><option value="completed">Completed</option></select></label><label>Visit notes<textarea rows={4} maxLength={3000} value={visitNotes} onChange={(event) => setVisitNotes(event.target.value)} /></label>{actionError && <p className="form-alert" role="alert">{actionError} Correct the form and submit again.</p>}<p className="form-hint">Completed visits require notes. This records coordinator monitoring only; it does not approve host logbook entries.</p><Button type="submit" variant="primary" disabled={pending}>{pending ? 'Saving…' : 'Save institution visit'}</Button></form> : <p className="muted small muted small mt-10">Visit planning is available after a student placement appears in your institution scope.</p>}</Card>
      <Card><p className="eyebrow">Field monitoring</p><h2 className="text-md">Institution visit history</h2>{visitFailure && <p className="form-alert" role="alert">{visitFailure.message} <Button size="small" onClick={() => void loadVisitPage(visitFailure.cursor, visitFailure.append)}>Retry visit history</Button></p>}<p className="muted small">{visibleVisits.length} visits associated with the currently loaded filtered placements; {visitPage?.hasMore ? 'additional institution visits are available on more pages.' : 'no further visits remain in the server query.'}</p>{visibleVisits.length ? <div className="stack stack mt-14">{visibleVisits.slice().sort((a, b) => String(b.visitAt ?? '').localeCompare(String(a.visitAt ?? ''))).map((visit) => <div className="detail-block" key={visit.id}><div className="cluster cluster--between"><strong>{visit.studentName || 'Student'}</strong><Tag tone={visit.status === 'completed' ? 'success' : 'warning'}>{statusLabel(visit.status)}</Tag></div><p className="muted small">{dayLabel(visit.visitAt)} · {visit.course || 'Programme not listed'} · {visit.internshipTitle}</p><p>{visit.purpose}</p>{visit.notes && <p className="muted small">{visit.notes}</p>}</div>)}</div> : <EmptyState title="No loaded visits for these placements">Load more institution visits or adjust your placement filters.</EmptyState>}{visitPage?.hasMore && <Button size="small" variant="secondary" disabled={visitsLoading} className="mt-12" onClick={() => visitPage.nextCursor && void loadVisitPage(visitPage.nextCursor, true)}>{visitsLoading ? 'Loading…' : 'Load more visit history'}</Button>}</Card></section>
    <Card className="notice-card section"><p className="strong">Logbook authority</p><p className="muted small">Coordinators can monitor institution progress and record visits. Only the assigned host supervisor may sign or return a logbook entry. These coordinator views are read-only for host review decisions.</p><Link className="button button--secondary button--small button button--secondary button--small mt-10" to="/logbook">Open scoped logbook monitor</Link></Card>
  </div>;
}
