import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { Card, EmptyState, MetricCard, PageHeading, Tag } from '../components/ui';
import { roleViews } from '../data/content';
import { useLocalStorage } from '../lib/storage';
import { useAuth } from '../lib/AuthContext';
import { db, firebaseConfigured } from '../lib/firebase';

type ViewId = (typeof roleViews)[number]['id'];
type DashboardStats = { intro: string; metrics: { label: string; value: string; note: string }[] };
const previewStats: Record<ViewId, DashboardStats> = {
  student: { intro: 'A sample overview of placement progress and practical learning.', metrics: [{ label: 'Current placement', value: '1', note: 'Sample active placement' }, { label: 'Logbook entries', value: '3', note: '2 signed · 1 awaiting review' }, { label: 'Hours recorded', value: '118', note: 'Of a sample 160-hour target' }, { label: 'Applications', value: '4', note: 'Sample application count' }] },
  host: { intro: 'A sample host overview focused on intern support and logbook review.', metrics: [{ label: 'Interns', value: '12', note: 'Sample active placements' }, { label: 'Logbooks submitted', value: '9', note: 'Sample review queue' }, { label: 'Awaiting sign-off', value: '3', note: 'Sample entries needing review' }, { label: 'Hours recorded', value: '1,084', note: 'Aggregate sample total' }] },
  university: { intro: 'A sample coordinator overview across institutions and regions.', metrics: [{ label: 'Students', value: '248', note: 'Sample cohort total' }, { label: 'Placement rate', value: '82%', note: 'Sample cohort estimate' }, { label: 'Overdue logbooks', value: '17', note: 'Sample follow-up queue' }, { label: 'Host organisations', value: '26', note: 'Sample partner count' }] },
  admin: { intro: 'A sample platform overview using high-level aggregate figures only.', metrics: [{ label: 'Users', value: '1,240', note: 'Sample aggregate count' }, { label: 'Hosts', value: '84', note: 'Sample organisations' }, { label: 'Open slots', value: '37', note: 'Sample opportunity total' }, { label: 'Placement rate', value: '82%', note: 'Sample aggregate estimate' }] },
};

type LiveRow = Record<string, unknown> & { id: string; status?: string; internshipTitle?: string; host?: string; createdAt?: { toDate?: () => Date } };
function formatDate(value: LiveRow['createdAt']) { const date = value?.toDate?.(); return date ? new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium' }).format(date) : '—'; }

export function DashboardPage() {
  const [view, setView] = useLocalStorage<ViewId>('dashboard-view', 'student');
  const [applications, setApplications] = useState<LiveRow[]>([]);
  const [placements, setPlacements] = useState<LiveRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const { user, profile } = useAuth();
  const selectedView = roleViews.find((option) => option.id === view) ?? roleViews[0];
  const stats = previewStats[selectedView.id];

  useEffect(() => {
    if (!firebaseConfigured || !user || !profile || !db) return;
    const currentUser = user;
    const currentProfile = profile;
    const firestore = db;
    let active = true;
    setLoading(true);
    setError('');
    async function load() {
      try {
        let appQuery: ReturnType<typeof query> | null = null;
        let placementQuery: ReturnType<typeof query> | null = null;
        if (currentProfile.role === 'student') {
          appQuery = query(collection(firestore, 'applications'), where('studentUid', '==', currentUser.uid));
          placementQuery = query(collection(firestore, 'placements'), where('studentUid', '==', currentUser.uid));
        } else if (currentProfile.role === 'hostSupervisor') {
          placementQuery = query(collection(firestore, 'placements'), where('supervisorUid', '==', currentUser.uid));
        } else if (currentProfile.role === 'universityCoordinator' && currentProfile.institutionId) {
          placementQuery = query(collection(firestore, 'placements'), where('institutionId', '==', currentProfile.institutionId));
        }
        const [applicationSnapshot, placementSnapshot] = await Promise.all([
          appQuery ? getDocs(appQuery) : Promise.resolve(null),
          placementQuery ? getDocs(placementQuery) : Promise.resolve(null),
        ]);
        if (!active) return;
        setApplications(applicationSnapshot?.docs.map((item) => ({ id: item.id, ...(item.data() as Record<string, unknown>) })) as LiveRow[] ?? []);
        setPlacements(placementSnapshot?.docs.map((item) => ({ id: item.id, ...(item.data() as Record<string, unknown>) })) as LiveRow[] ?? []);
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Dashboard records could not be loaded.');
      } finally { if (active) setLoading(false); }
    }
    void load();
    return () => { active = false; };
  }, [user, profile]);

  if (!firebaseConfigured) return <>
    <PageHeading eyebrow="Uganda · field attachment" title="Dashboard" description="A frontend layout preview for student, supervisor, coordinator, and platform views." action={<label><span>Preview dashboard as</span><select aria-label="Choose a sample dashboard view" value={selectedView.id} onChange={(event) => setView(event.target.value as ViewId)}>{roleViews.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>} />
    <Card className="notice-card"><div className="cluster cluster--between"><div><p className="strong">Frontend layout preview</p><p className="muted small">Figures are illustrative only. Changing the role preview does not sign in as another user or grant access.</p></div><Tag tone="warning">Preview only</Tag></div></Card>
    <section className="section"><div className="section-heading"><div><h2>{selectedView.label} overview</h2><p className="muted small">{stats.intro}</p></div><Tag>Sample totals</Tag></div><div className="grid">{stats.metrics.map((metric) => <MetricCard key={metric.label} label={metric.label} value={metric.value} note={metric.note} />)}</div></section>
  </>;

  if (!user) return <Card className="notice-card"><PageHeading eyebrow="Account dashboard" title="Sign in to see your progress" description="Your applications and placement records are private to your account." /><Link className="button button--primary" to="/login">Sign in</Link></Card>;
  if (!profile || profile.status !== 'active') return <Card role="status"><p>{loading ? 'Loading your account…' : 'Account features are unavailable until your profile is active.'}</p></Card>;
  if (profile.role === 'platformAdmin') return <Card className="notice-card"><PageHeading eyebrow="Platform administration" title="Administrator workspace" description="Use the protected admin dashboard to manage listings, content, users, and review queues." /><Link className="button button--primary" to="/admin">Open admin dashboard</Link></Card>;

  const roleLabel = profile.role === 'student' ? 'Student' : profile.role === 'hostSupervisor' ? 'Host supervisor' : 'University coordinator';
  const metrics = profile.role === 'student'
    ? [{ label: 'Applications', value: applications.length, note: 'Your submitted applications' }, { label: 'In review', value: applications.filter((item) => ['applied', 'underReview', 'shortlisted'].includes(item.status ?? '')).length, note: 'Waiting for a decision' }, { label: 'Placements', value: placements.length, note: 'Accepted applications' }]
    : [{ label: 'Assigned placements', value: placements.length, note: profile.role === 'hostSupervisor' ? 'Placements assigned to you' : 'Placements in your institution scope' }, { label: 'Active placements', value: placements.filter((item) => item.status === 'active').length, note: 'Currently in progress' }, { label: 'Completed placements', value: placements.filter((item) => item.status === 'completed').length, note: 'Marked complete' }];

  return <>
    <PageHeading eyebrow="Uganda · field attachment" title={`${roleLabel} dashboard`} description="A live view of records available to your authenticated account." />
    {profile.role === 'universityCoordinator' && !profile.institutionId && <p className="form-alert" role="status">No institution is linked to this coordinator profile yet. Contact a platform administrator.</p>}
    {loading && <p className="form-hint" role="status" aria-live="polite">Loading your records…</p>}{error && <p className="form-alert" role="alert">Your records could not be loaded: {error}</p>}
    <section className="section"><div className="grid">{metrics.map((metric) => <MetricCard key={metric.label} label={metric.label} value={metric.value} note={metric.note} />)}</div></section>
    {profile.role === 'student' && <section className="section"><div className="section-heading"><div><h2>Your applications</h2><p className="muted small">Only applications belonging to your account are shown.</p></div><Link className="button button--secondary button--small" to="/internships">Browse internships</Link></div><Card>{applications.length ? <div className="table-wrap"><table><thead><tr><th>Opportunity</th><th>Host</th><th>Submitted</th><th>Status</th></tr></thead><tbody>{applications.map((item) => <tr key={item.id}><td>{item.internshipTitle || item.id}</td><td>{item.host || '—'}</td><td>{formatDate(item.createdAt)}</td><td><Tag>{(item.status ?? 'unknown').replace(/([A-Z])/g, ' $1')}</Tag></td></tr>)}</tbody></table></div> : <EmptyState title="No applications yet">Browse published internships when you are ready to apply.</EmptyState>}</Card></section>}
    <section className="section"><div className="section-heading"><div><h2>{profile.role === 'student' ? 'Your placements' : 'Placement oversight'}</h2><p className="muted small">Placement records are scoped to the signed-in account.</p></div></div><Card>{placements.length ? <div className="table-wrap"><table><thead><tr><th>Placement</th><th>Status</th></tr></thead><tbody>{placements.map((item) => <tr key={item.id}><td>{item.internshipTitle || item.id}</td><td><Tag>{(item.status ?? 'unknown').replace(/([A-Z])/g, ' $1')}</Tag></td></tr>)}</tbody></table></div> : <EmptyState title="No placement records yet">Placement records appear after an application is accepted or assigned by the programme team.</EmptyState>}</Card></section>
  </>;
}
