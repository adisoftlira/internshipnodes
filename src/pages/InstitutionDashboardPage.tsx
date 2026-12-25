import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AuthLink } from '../components/AuthLink';
import { Button, Card, EmptyState, MetricCard, PageHeading, ProgressBar, Tag } from '../components/ui';
import { WorkspaceHeader } from '../components/WorkspaceLayout';
import { useAuth } from '../lib/AuthContext';
import { callApi } from '../lib/api';

type Institution = {
  id: string;
  name: string;
  type?: string | null;
  industry?: string | null;
  town?: string | null;
  region?: string | null;
  address?: string | null;
  website?: string | null;
  description?: string | null;
  contactEmail?: string | null;
  officialEmail?: string | null;
  officialPhone?: string | null;
  accreditationDetails?: string | null;
  status?: 'pending' | 'verified' | 'rejected' | 'archived' | string | null;
  verificationNote?: string | null;
  logoUrl?: string | null;
  coverUrl?: string | null;
};

type Analytics = { metrics: Record<string, number | null>; generatedAt: string };
type Workspace = { placements: Array<{ id: string; status: string; studentName: string; internshipTitle: string; startDate: string | null; endDate: string | null }>; hasMore: boolean };
type Notification = { id: string; title: string; message: string; href?: string | null; read: boolean; createdAt: string };
type NotificationResponse = { records: Notification[] };

const statusLabels: Record<string, string> = { pending: 'Pending review', verified: 'Verified', rejected: 'Changes required', archived: 'Archived' };
function formatStatus(status?: string | null) { return statusLabels[status || ''] || 'Status unavailable'; }
function formatDate(value?: string | null) { if (!value) return '—'; const date = new Date(value); return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium' }).format(date); }
function completion(institution: Institution) { return ['name', 'type', 'town', 'region', 'address', 'website', 'description', 'contactEmail', 'officialEmail', 'officialPhone', 'accreditationDetails'].filter((key) => Boolean(institution[key as keyof Institution])).length; }

export function InstitutionDashboardPage() {
  const { user, profile, loading: authLoading } = useAuth();
  const [institution, setInstitution] = useState<Institution | null>(null);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const allowed = profile?.role === 'institutionAdmin' || profile?.role === 'universityCoordinator' || profile?.role === 'platformAdmin';
  const load = useCallback(async () => {
    if (!user || !allowed) return;
    setLoading(true); setError('');
    try {
      const requests: [Promise<{ institution: Institution }>, Promise<Analytics>, Promise<NotificationResponse>] = [
        callApi('getMyInstitutionProfile'),
        callApi('getInstitutionAnalytics'),
        callApi('getMyNotifications'),
      ];
      const [profileResult, analyticsResult, notificationResult] = await Promise.all(requests);
      setInstitution(profileResult.institution); setAnalytics(analyticsResult); setNotifications(notificationResult.records.slice(0, 5));
      if (profile.role === 'universityCoordinator') {
        try { setWorkspace(await callApi('getMyCoordinatorWorkspace', { pageSize: 6 })); } catch { setWorkspace(null); }
      } else setWorkspace(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The institution dashboard could not be loaded.'); }
    finally { setLoading(false); }
  }, [allowed, profile?.role, user]);

  useEffect(() => { void load(); }, [load]);

  const completionCount = institution ? completion(institution) : 0;
  const completionPercent = Math.round((completionCount / 11) * 100);
  const metrics = analytics?.metrics ?? {};
  const statusTone = institution?.status === 'verified' ? 'success' : institution?.status === 'rejected' ? 'warning' : 'neutral';
  const nextStep = useMemo(() => {
    if (!institution) return 'Load your institution overview.';
    if (institution.status === 'rejected') return 'Review the administrator note and update the institution profile before contacting the platform team.';
    if (institution.status === 'pending') return 'Your institution is awaiting administrator verification. Keep the profile and supporting account information current.';
    if (completionPercent < 100) return 'Complete the missing public profile details so students and administrators see accurate information.';
    if ((metrics.pendingAssessments ?? 0) > 0) return 'Review the institution assessment queue in the configuration and analytics workspace.';
    return 'Review current placements and keep institution coordination records up to date.';
  }, [completionPercent, institution, metrics.pendingAssessments]);

  if (authLoading) return <Card role="status"><p>Loading your account…</p></Card>;
  if (!user) return <Card className="notice-card"><PageHeading eyebrow="Institution workspace" title="Sign in to continue" description="Institution information, coordination, and verification status are restricted to authorised accounts." /><AuthLink className="button button--primary" to="/login">Sign in</AuthLink></Card>;
  if (!profile || profile.status !== 'active') return <Card role="status"><p>Your institution workspace is unavailable until your account is active.</p></Card>;
  if (!allowed) return <Card className="notice-card"><PageHeading eyebrow="Institution workspace" title="Institution access required" description="This workspace is available to active institution administrators, university coordinators, and platform administrators." /><Link className="button button--secondary" to="/dashboard">Open your dashboard</Link></Card>;

  return <><WorkspaceHeader eyebrow="Institution workspace" title={institution?.name || profile.institutionName || 'Your institution'} description="Review your institution profile, verification status, placement activity, coordination records, and updates."><div className="cluster"><Button variant="secondary" onClick={() => void load()} disabled={loading}>{loading ? 'Refreshing…' : 'Refresh'}</Button><Tag tone={statusTone}>{formatStatus(institution?.status)}</Tag></div></WorkspaceHeader><div className="reference-workspace institution-dashboard">
    {loading && <p className="form-hint" role="status" aria-live="polite">Loading institution-scoped information…</p>}
    {error && <p className="form-alert" role="alert">{error} <Button size="small" onClick={() => void load()}>Try again</Button></p>}
    {institution && <section className="section grid grid--wide" aria-label="Institution overview">
      <Card><div className="cluster cluster--between"><div><p className="eyebrow">Profile readiness</p><h2 className="text-md">{completionPercent}% complete</h2></div><Tag tone={completionPercent === 100 ? 'success' : 'warning'}>{completionPercent === 100 ? 'Ready' : 'Complete profile'}</Tag></div><ProgressBar value={completionPercent} label="Public profile completion" /><p className="muted small mt-8">You can edit only the institution fields your role is allowed to manage.</p><Link className="button button--secondary button--small mt-12" to="/institution-admin">Edit institution profile</Link></Card>
      <Card><div className="cluster cluster--between"><div><p className="eyebrow">Verification</p><h2 className="text-md">{formatStatus(institution.status)}</h2></div><span className={`verification-status verification-status--${institution.status || 'unknown'}`} aria-hidden="true" /></div><p className="muted small mt-8">Verification decisions remain administrator-controlled. The green public badge appears only after approval.</p>{institution.verificationNote && <p className="form-alert mt-10">Administrator note: {institution.verificationNote}</p>}<Link className="button button--secondary button--small mt-12" to="/profile">Review account evidence</Link></Card>
      <Card><p className="eyebrow">Next action</p><h2 className="text-md">Next step for your institution.</h2><p className="muted small mt-8">{nextStep}</p><div className="cluster mt-12"><Link className="button button--secondary button--small" to={institution.status === 'verified' ? '/coordinator' : '/institution-admin'}>{institution.status === 'verified' ? 'Open coordination' : 'Review institution details'}</Link><Link className="button button--quiet button--small" to="/notifications">View notifications</Link></div></Card>
    </section>}
    <section className="section grid grid--wide" aria-label="Institution activity">
      <MetricCard label="Placements" value={metrics.placements ?? '—'} note={`${metrics.activePlacements ?? 0} active`} />
      <MetricCard label="Students" value={metrics.students ?? '—'} note="Within institution scope" />
      <MetricCard label="Pending reviews" value={(metrics.pendingDailyRecords ?? 0) + (metrics.pendingWeeklyReports ?? 0) + (metrics.pendingAssessments ?? 0)} note="Across supported workflows" />
      <MetricCard label="Supervision visits" value={metrics.supervisionVisits ?? '—'} note={`${metrics.completedVisits ?? 0} completed`} />
    </section>
    <section className="section grid grid--wide" aria-label="Institution coordination and notifications">
      <Card><div className="section-heading"><div><p className="eyebrow">Placement coordination</p><h2>Current activity</h2></div><Link className="button button--secondary button--small" to="/coordinator">Open workspace</Link></div>{workspace?.placements.length ? <div className="stack">{workspace.placements.map((placement) => <div className="detail-block" key={placement.id}><div className="cluster cluster--between"><strong>{placement.studentName || 'Student placement'}</strong><Tag tone={placement.status === 'active' ? 'success' : 'neutral'}>{placement.status}</Tag></div><p className="muted small">{placement.internshipTitle || 'Field placement'} · {formatDate(placement.startDate)} – {formatDate(placement.endDate)}</p></div>)}</div> : <EmptyState title={profile.role === 'universityCoordinator' ? 'No loaded placements' : 'Open coordination workspace'}>{profile.role === 'universityCoordinator' ? 'Only placements associated with your verified institution are shown.' : 'Institution administrators can review analytics and governance, while coordinators monitor authorised student placements.'}</EmptyState>}</Card>
      <Card><div className="section-heading"><div><p className="eyebrow">Account activity</p><h2>Recent notifications</h2></div><Link className="button button--secondary button--small" to="/notifications">View all</Link></div>{notifications.length ? <div className="stack">{notifications.map((item) => <Link className="detail-block" key={item.id} to={item.href || '/notifications'}><div className="cluster cluster--between"><strong>{item.title}</strong><Tag tone={item.read ? 'neutral' : 'accent'}>{item.read ? 'Read' : 'New'}</Tag></div><span className="muted small">{formatDate(item.createdAt)}</span><p className="muted small">{item.message}</p></Link>)}</div> : <EmptyState title="No recent notifications">Verification, placement, and coordination updates will appear here through the existing notification centre.</EmptyState>}</Card>
    </section>
    <Card className="notice-card section"><p className="strong">What your institution account can access.</p><p className="muted small">Your workspace is scoped to the institution linked to your active account. Student information appears only through authorised placement and coordination workflows. Institution representatives cannot approve verification, publish placements, or access unrelated student records.</p><div className="cluster mt-10"><Link className="button button--secondary button--small" to="/institution-admin">Configuration and analytics</Link><Link className="button button--secondary button--small" to="/account/settings">Account settings</Link></div></Card>
  </div></>;
}
