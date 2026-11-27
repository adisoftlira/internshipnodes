import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, EmptyState, MetricCard, PageHeading, Tag, useToast } from '../components/ui';
import { useAuth } from '../lib/AuthContext';
import { callApi } from '../lib/api';

type StudentPlacement = { id: string; studentUid: string; studentName: string; course: string; studyYear: string; status: string; internshipTitle: string; organizationId: string; supervisorUid: string; startDate: string | null; endDate: string | null; logbookEntries: number; signedEntries: number; pendingEntries: number; totalHours: number; lastLogbookAt: string | null; overdue: boolean; skills: { id: string; name: string; practicePercent: number }[] };
type Visit = { id: string; placementId: string; studentUid: string; visitAt: string | null; purpose: string; notes: string; status: string; createdAt: string | null };
type Workspace = { institution: { id: string; name: string; town: string; region: string; contactEmail: string; status: string }; placements: StudentPlacement[]; visits: Visit[]; limits?: { placements: number; visits: number; logbookEntriesPerPlacement: number; skillsPerStudent: number } };

function dateLabel(value: string | null) { if (!value) return '—'; const date = new Date(value); return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium', timeStyle: 'short' }).format(date); }
function statusLabel(value: string) { return value.replace(/([A-Z])/g, ' $1').replace(/^./, (letter) => letter.toUpperCase()); }
function csvCell(value: unknown) { return `"${String(value ?? '').replaceAll('"', '""')}"`; }

export function CoordinatorDashboardPage() {
  const { user, profile, loading: authLoading } = useAuth();
  const toast = useToast();
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [purpose, setPurpose] = useState('');
  const [visitAt, setVisitAt] = useState('');
  const [visitPlacementId, setVisitPlacementId] = useState('');
  const [visitNotes, setVisitNotes] = useState('');
  const [visitStatus, setVisitStatus] = useState('planned');

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true); setError('');
    try { setWorkspace(await callApi<Workspace>('getMyCoordinatorWorkspace')); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Coordinator records could not be loaded.'); }
    finally { setLoading(false); }
  }, [user]);
  useEffect(() => { void load(); }, [load]);

  async function saveVisit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setPending(true); setError('');
    try {
      await callApi('saveCoordinatorVisit', { placementId: visitPlacementId, visitAt: new Date(visitAt).toISOString(), purpose, notes: visitNotes, status: visitStatus });
      setPurpose(''); setVisitAt(''); setVisitNotes(''); setVisitStatus('planned'); toast('Institution visit saved.'); await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The visit record could not be saved.'); }
    finally { setPending(false); }
  }

  function exportCsv() {
    if (!workspace) return;
    const headers = ['Student', 'Course', 'Study year', 'Placement', 'Placement status', 'Logbook entries', 'Signed entries', 'Pending entries', 'Hours recorded', 'Last logbook entry', 'Overdue', 'Skills', 'Institution visits loaded', 'Visit history loaded'];
    const rows = workspace.placements.map((item) => {
      const visits = workspace.visits.filter((visit) => visit.placementId === item.id);
      return [item.studentName, item.course, item.studyYear, item.internshipTitle, item.status, item.logbookEntries, item.signedEntries, item.pendingEntries, item.totalHours, item.lastLogbookAt ?? '', item.overdue ? 'Yes' : 'No', item.skills.map((skill) => `${skill.name} (${skill.practicePercent}%)`).join('; '), visits.length, visits.map((visit) => `${dateLabel(visit.visitAt)} · ${statusLabel(visit.status)} · ${visit.purpose}`).join('; ')];
    });
    const limits = workspace.limits ?? { placements: 100, visits: 100, logbookEntriesPerPlacement: 100, skillsPerStudent: 100 };
    const coverage = `Dashboard data is capped at ${limits.placements} placements, ${limits.visits} visits overall, ${limits.logbookEntriesPerPlacement} logbook entries per placement, and ${limits.skillsPerStudent} skills per student. Visit columns contain only loaded records; larger records may be omitted.`;
    const csv = [[`Report coverage`, coverage], [], headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = `internshipnodes-institution-report-${new Date().toISOString().slice(0, 10)}.csv`; link.click(); URL.revokeObjectURL(url);
  }

  if (authLoading) return <Card role="status"><p>Loading your account…</p></Card>;
  if (!user) return <Card className="notice-card"><PageHeading eyebrow="University coordination" title="Sign in to open your workspace" description="Coordinator records are limited to the institution linked to your account." /><Link className="button button--primary" to="/login">Sign in</Link></Card>;
  if (!profile || profile.status !== 'active') return <Card role="status"><p>Your coordinator workspace is unavailable until your account is active.</p></Card>;
  if (profile.role !== 'universityCoordinator') return <Card className="notice-card"><PageHeading eyebrow="University coordination" title="Coordinator access required" description="This workspace is available to active university-coordinator accounts linked to a verified institution." /><Link className="button button--secondary" to="/dashboard">Open your dashboard</Link></Card>;

  const placements = workspace?.placements ?? [];
  const overdueCount = placements.filter((item) => item.overdue).length;
  const pendingLogs = placements.reduce((total, item) => total + item.pendingEntries, 0);
  const hours = placements.reduce((total, item) => total + item.totalHours, 0);

  return <>
    <PageHeading eyebrow="University coordination · field attachment" title="Coordinator dashboard" description="Monitor student placements and logbook progress within your institution, plan visits, and prepare institution reports." action={<div className="cluster"><Button variant="secondary" onClick={exportCsv} disabled={!workspace || placements.length === 0}>Download CSV report</Button><Button variant="primary" onClick={() => window.print()} disabled={!workspace}>Print / save PDF</Button></div>} />
    {loading && <p className="form-hint" role="status" aria-live="polite">Loading students and placement progress…</p>}
    {error && <p className="form-alert" role="alert">{error} <Button size="small" onClick={() => void load()}>Try again</Button></p>}
    <Card className="notice-card"><div className="cluster cluster--between"><div><p className="strong">{workspace?.institution.name ?? profile.institutionName ?? 'Your institution'}</p><p className="muted small">{workspace?.institution.town ?? profile.town ?? '—'} · {workspace?.institution.region ?? profile.region ?? '—'} · {workspace?.institution.contactEmail ?? profile.officialInstitutionalEmail ?? profile.contactEmail ?? profile.email}</p><p className="muted small">Institution records are visible only to coordinators linked to this institution. Host supervisors retain their separate approval/sign-off duties.</p></div><div className="cluster"><Tag tone={workspace?.institution.status === 'verified' ? 'success' : 'warning'}>{statusLabel(workspace?.institution.status ?? 'loading')}</Tag><Link className="button button--secondary button--small" to="/profile">Edit coordinator profile</Link><Link className="button button--secondary button--small" to="/notifications">Notifications</Link></div></div></Card>
    <section className="section grid" aria-label="Institution placement metrics"><MetricCard label="Assigned placements" value={placements.length} note="Within your institution" /><MetricCard label="Active placements" value={placements.filter((item) => item.status === 'active').length} note="Currently in progress" /><MetricCard label="Overdue logbooks" value={overdueCount} note="Active students with no entry in 7 days" /><MetricCard label="Hours recorded" value={hours} note={`${pendingLogs} entries awaiting host review`} /></section>

    <section className="section print-report"><div className="section-heading"><div><h2>Students and placement progress</h2><p className="muted small">Placement, logbook, hour, overdue, and skills summaries are loaded from your institution’s records.</p><p className="muted small">Report limits: up to {workspace?.limits?.placements ?? 100} placements and {workspace?.limits?.visits ?? 100} visits; up to {workspace?.limits?.logbookEntriesPerPlacement ?? 100} logbook entries per placement and {workspace?.limits?.skillsPerStudent ?? 100} skills per student. Larger records may be omitted.</p></div><Button size="small" variant="secondary" onClick={exportCsv} disabled={!workspace || placements.length === 0}>Export CSV</Button></div><Card>{placements.length ? <div className="table-wrap"><table><thead><tr><th>Student</th><th>Placement</th><th>Logbook completion</th><th>Hours</th><th>Skills</th><th>Monitoring</th></tr></thead><tbody>{placements.map((item) => <tr key={item.id}><td><strong>{item.studentName || 'Student'}</strong><br /><span className="muted small">{item.course || 'Programme not listed'} · {item.studyYear || '—'}</span></td><td>{item.internshipTitle}<br /><span className="muted small">{statusLabel(item.status)} · {dateLabel(item.startDate)} – {dateLabel(item.endDate)}</span></td><td>{item.logbookEntries} entries · {item.signedEntries} signed · {item.pendingEntries} pending</td><td>{item.totalHours}</td><td>{item.skills.length ? item.skills.map((skill) => <Tag key={skill.id}>{skill.name} · {skill.practicePercent}%</Tag>) : '—'}</td><td>{item.overdue ? <Tag tone="warning">Overdue</Tag> : <Tag tone="success">Current</Tag>}<br /><span className="muted small">Last entry: {dateLabel(item.lastLogbookAt)}</span><br /><Link to="/logbook" className="small">Open logbook view</Link></td></tr>)}</tbody></table></div> : <EmptyState title={loading ? 'Loading placement records' : 'No students assigned yet'}>Students assigned to your institution will appear here after an application is accepted.</EmptyState>}</Card></section>

    <section className="section grid grid--wide"><Card><p className="eyebrow">Field monitoring</p><h2 style={{ fontSize: '1.3rem' }}>Plan or record a visit</h2>{placements.length ? <form className="form-stack" style={{ marginTop: 14 }} onSubmit={saveVisit}><label>Student placement<select required value={visitPlacementId} onChange={(event) => setVisitPlacementId(event.target.value)}><option value="">Choose placement</option>{placements.map((item) => <option key={item.id} value={item.id}>{item.studentName || item.studentUid} · {item.internshipTitle}</option>)}</select></label><label>Visit date and time<input required type="datetime-local" value={visitAt} onChange={(event) => setVisitAt(event.target.value)} /></label><label>Purpose / agenda<input required maxLength={500} value={purpose} onChange={(event) => setPurpose(event.target.value)} /></label><label>Visit status<select value={visitStatus} onChange={(event) => setVisitStatus(event.target.value)}><option value="planned">Planned</option><option value="completed">Completed</option></select></label><label>Visit notes<textarea rows={4} maxLength={3000} value={visitNotes} onChange={(event) => setVisitNotes(event.target.value)} /></label><p className="form-hint">Completed visits require notes. This records coordinator monitoring only; it does not approve host logbook entries.</p><Button type="submit" variant="primary" disabled={pending}>{pending ? 'Saving…' : 'Save institution visit'}</Button></form> : <p className="muted small" style={{ marginTop: 10 }}>Visit planning is available after a student placement appears in your institution scope.</p>}</Card>
      <Card><p className="eyebrow">Visit history</p><h2 style={{ fontSize: '1.3rem' }}>Institution visits</h2>{workspace?.visits.length ? <div className="stack" style={{ marginTop: 14 }}>{workspace.visits.slice().sort((a, b) => String(b.visitAt ?? '').localeCompare(String(a.visitAt ?? ''))).map((visit) => { const placement = placements.find((item) => item.id === visit.placementId); return <div className="detail-block" key={visit.id}><div className="cluster cluster--between"><strong>{placement?.studentName || 'Student'}</strong><Tag tone={visit.status === 'completed' ? 'success' : 'warning'}>{statusLabel(visit.status)}</Tag></div><p className="muted small">{dateLabel(visit.visitAt)} · {placement?.internshipTitle ?? 'Placement'}</p><p>{visit.purpose}</p>{visit.notes && <p className="muted small">{visit.notes}</p>}</div>; })}</div> : <EmptyState title="No visit records yet">Planned and completed visits for your institution will appear here.</EmptyState>}</Card></section>
    <Card className="notice-card section"><p className="strong">Logbook authority</p><p className="muted small">Coordinators can monitor institution progress and record visits. Only the assigned host supervisor can sign or return an entry; students can edit their own drafts and download their own records.</p><Link className="button button--secondary button--small" style={{ marginTop: 10 }} to="/logbook">Open scoped logbook monitor</Link></Card>
  </>;
}
