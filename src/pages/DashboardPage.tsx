import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, EmptyState, MetricCard, PageHeading, ProgressBar, Tag, useToast } from '../components/ui';
import { roleViews } from '../data/content';
import { useLocalStorage } from '../lib/storage';
import { useAuth } from '../lib/AuthContext';
import { callApi } from '../lib/api';
import { supabaseConfigured } from '../lib/supabase';

type ViewId = (typeof roleViews)[number]['id'];
type DashboardStats = { intro: string; metrics: { label: string; value: string; note: string }[] };
const previewStats: Record<ViewId, DashboardStats> = {
  student: { intro: 'An example overview of placement progress and practical learning.', metrics: [{ label: 'Current placement', value: '1', note: 'Example active placement' }, { label: 'Logbook entries', value: '3', note: '2 signed · 1 awaiting review' }, { label: 'Hours recorded', value: '118', note: 'Of an example 160-hour target' }, { label: 'Applications', value: '4', note: 'Example application count' }] },
  host: { intro: 'An example host overview focused on intern support and logbook review.', metrics: [{ label: 'Interns', value: '12', note: 'Example active placements' }, { label: 'Logbooks submitted', value: '9', note: 'Example review queue' }, { label: 'Awaiting sign-off', value: '3', note: 'Example entries needing review' }, { label: 'Hours recorded', value: '1,084', note: 'Example total' }] },
  university: { intro: 'An example coordinator overview across institutions and regions.', metrics: [{ label: 'Students', value: '248', note: 'Example cohort total' }, { label: 'Placement rate', value: '82%', note: 'Example cohort estimate' }, { label: 'Overdue logbooks', value: '17', note: 'Example follow-up queue' }, { label: 'Host organisations', value: '26', note: 'Example partner count' }] },
  admin: { intro: 'An example platform overview using high-level figures only.', metrics: [{ label: 'Users', value: '1,240', note: 'Example aggregate count' }, { label: 'Hosts', value: '84', note: 'Example organisations' }, { label: 'Open slots', value: '37', note: 'Example opportunity total' }, { label: 'Placement rate', value: '82%', note: 'Example aggregate estimate' }] },
};
type LiveRow = Record<string, unknown> & { id: string; status?: string; internshipTitle?: string; host?: string; createdAt?: string | null };
type DashboardData = { applications: LiveRow[]; placements: LiveRow[] };
function formatDate(value: LiveRow['createdAt']) { return value ? new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium' }).format(new Date(value)) : '—'; }

export function DashboardPage() {
  const [view, setView] = useLocalStorage<ViewId>('dashboard-view', 'student');
  const [applications, setApplications] = useState<LiveRow[]>([]);
  const [placements, setPlacements] = useState<LiveRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pendingWithdrawId, setPendingWithdrawId] = useState('');
  const { user, profile } = useAuth();
  const toast = useToast();
  const selectedView = roleViews.find((option) => option.id === view) ?? roleViews[0];
  const stats = previewStats[selectedView.id];

  useEffect(() => {
    if (!supabaseConfigured || !user || !profile || profile.status !== 'active') return;
    let active = true;
    setLoading(true);
    setError('');
    callApi<DashboardData>('getMyDashboard').then((data) => {
      if (!active) return;
      setApplications(data.applications);
      setPlacements(data.placements);
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Dashboard records could not be loaded.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [user, profile]);

  async function withdrawApplication(application: LiveRow) {
    if (application.status !== 'applied' || !window.confirm(`Withdraw your application for “${application.internshipTitle || 'this opportunity'}”? This is only allowed before review begins.`)) return;
    setPendingWithdrawId(application.id);
    setError('');
    try {
      await callApi('withdrawApplication', { applicationId: application.id });
      setApplications((current) => current.map((item) => item.id === application.id ? { ...item, status: 'withdrawn' } : item));
      toast('Application withdrawn.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The application could not be withdrawn.');
    } finally {
      setPendingWithdrawId('');
    }
  }

  if (!supabaseConfigured) return <>
    <PageHeading eyebrow="Uganda · field attachment" title="Dashboard" description="Example dashboards for students, supervisors, coordinators, and administrators." action={<label><span>Choose a role to view</span><select aria-label="Choose an example dashboard role" value={selectedView.id} onChange={(event) => setView(event.target.value as ViewId)}>{roleViews.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>} />
    <Card className="notice-card"><div className="cluster cluster--between"><div><p className="strong">Example dashboard</p><p className="muted small">These figures are examples. Choosing a role only changes the view; it does not sign you in as another person or change your access.</p></div><Tag tone="warning">Example view</Tag></div></Card>
    <section className="section"><div className="section-heading"><div><h2>{selectedView.label} overview</h2><p className="muted small">{stats.intro}</p></div><Tag>Example figures</Tag></div><div className="grid">{stats.metrics.map((metric) => <MetricCard key={metric.label} label={metric.label} value={metric.value} note={metric.note} />)}</div></section>
  </>;
  if (!user) return <Card className="notice-card"><PageHeading eyebrow="Account dashboard" title="Sign in to see your progress" description="Your applications and placement records are private to your account." /><Link className="button button--primary" to="/login">Sign in</Link></Card>;
  if (!profile || profile.status !== 'active') {
    const statusCopy = profile?.status === 'pending'
      ? 'Your registration is awaiting administrator review. You can return here after approval.'
      : profile?.status === 'rejected'
        ? 'Your registration was not approved. Contact the platform team if you need to provide more information.'
        : profile?.status === 'suspended'
          ? 'This account is suspended. Contact the platform team for assistance.'
          : 'Account features are unavailable until your profile is active.';
    return <Card className="notice-card" role="status"><Tag tone="warning">{profile?.status ? profile.status : 'Account unavailable'}</Tag><p style={{ marginTop: 10 }}>{loading ? 'Loading your account…' : statusCopy}</p><p className="muted small" style={{ marginTop: 8 }}>You can sign out or contact a platform administrator if this status looks incorrect.</p></Card>;
  }
  if (profile.role === 'platformAdmin') return <Card className="notice-card"><PageHeading eyebrow="Platform administration" title="Administrator dashboard" description="Your account has access to both platform and administrator features." /><Link className="button button--primary" to="/admin">Open administrator dashboard</Link></Card>;

  const roleLabel = profile.role === 'student' ? 'Student' : profile.role === 'hostSupervisor' ? 'Host supervisor' : 'University coordinator';
  const completionFields = profile.role === 'student'
    ? [profile.displayName, profile.email, profile.phone, profile.town, profile.region, profile.institutionName, profile.course, profile.studyYear, profile.skillsAndInterests, profile.preferredInternshipField, profile.preferredInternshipLocation]
    : [profile.displayName, profile.email, profile.phone, profile.town, profile.region, profile.position, profile.contactEmail, profile.organizationId || profile.institutionId, profile.role === 'hostSupervisor' ? profile.organizationType : profile.institutionType, profile.role === 'hostSupervisor' ? profile.organizationAddress : profile.institutionAddress, profile.role === 'universityCoordinator' ? profile.department : undefined];
  const completion = completionFields.filter(Boolean).length;
  const metrics = profile.role === 'student'
    ? [{ label: 'Applications', value: applications.length, note: 'Your submitted applications' }, { label: 'In review', value: applications.filter((item) => ['applied', 'underReview', 'shortlisted'].includes(item.status ?? '')).length, note: 'Waiting for a decision' }, { label: 'Placements', value: placements.length, note: 'Accepted applications' }]
    : [{ label: 'Assigned placements', value: placements.length, note: profile.role === 'hostSupervisor' ? 'Placements assigned to you' : 'Placements in your institution scope' }, { label: 'Active placements', value: placements.filter((item) => item.status === 'active').length, note: 'Currently in progress' }, { label: 'Completed placements', value: placements.filter((item) => item.status === 'completed').length, note: 'Marked complete' }];

  return <>
    <PageHeading eyebrow="Uganda · field attachment" title={`${roleLabel} dashboard`} description="A live view of records available to your authenticated account." />
    <Card className="stack" style={{ marginBottom: 18 }}><div className="cluster cluster--between"><div><h2>Profile completion</h2><p className="muted small">Complete your profile so placement and affiliation records stay accurate.</p></div><div className="cluster"><Tag tone={completion === completionFields.length ? 'success' : 'warning'}>{Math.round((completion / completionFields.length) * 100)}%</Tag><Link className="button button--secondary button--small" to="/profile">Edit profile</Link></div></div><ProgressBar value={completion} max={completionFields.length} label={`${completion} of ${completionFields.length} profile details complete`} /></Card>
    {profile.role === 'universityCoordinator' && !profile.institutionId && <p className="form-alert" role="status">No institution is linked to this coordinator profile yet. Contact a platform administrator.</p>}
    {loading && <p className="form-hint" role="status" aria-live="polite">Loading your records…</p>}{error && <p className="form-alert" role="alert">Your records could not be loaded: {error}</p>}
    <section className="section"><div className="grid">{metrics.map((metric) => <MetricCard key={metric.label} label={metric.label} value={metric.value} note={metric.note} />)}</div></section>
    {profile.role === 'student' && <section className="section"><div className="section-heading"><div><h2>Your applications</h2><p className="muted small">Only applications belonging to your account are shown. You may withdraw only before review begins.</p></div><Link className="button button--secondary button--small" to="/internships">Browse internships</Link></div><Card>{applications.length ? <div className="table-wrap"><table><thead><tr><th>Opportunity</th><th>Host</th><th>Submitted</th><th>Status</th><th>Action</th></tr></thead><tbody>{applications.map((item) => <tr key={item.id}><td>{item.internshipTitle || item.id}</td><td>{item.host || '—'}</td><td>{formatDate(item.createdAt)}</td><td><Tag>{(item.status ?? 'unknown').replace(/([A-Z])/g, ' $1')}</Tag></td><td>{item.status === 'applied' ? <Button size="small" variant="danger" disabled={pendingWithdrawId === item.id} onClick={() => void withdrawApplication(item)}>{pendingWithdrawId === item.id ? 'Withdrawing…' : 'Withdraw'}</Button> : '—'}</td></tr>)}</tbody></table></div> : <EmptyState title="No applications yet">Browse published internships when you are ready to apply.</EmptyState>}</Card></section>}
    <section className="section"><div className="section-heading"><div><h2>{profile.role === 'student' ? 'Your placements' : 'Placement oversight'}</h2><p className="muted small">You’ll only see placements relevant to your account.</p></div></div><Card>{placements.length ? <div className="table-wrap"><table><thead><tr><th>Placement</th><th>Status</th></tr></thead><tbody>{placements.map((item) => <tr key={item.id}><td>{item.internshipTitle || item.id}</td><td><Tag>{(item.status ?? 'unknown').replace(/([A-Z])/g, ' $1')}</Tag></td></tr>)}</tbody></table></div> : <EmptyState title="No placement records yet">Placement records appear after an application is accepted or assigned by the programme team.</EmptyState>}</Card></section>
  </>;
}
