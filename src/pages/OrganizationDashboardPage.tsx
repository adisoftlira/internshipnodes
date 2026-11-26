import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, EmptyState, MetricCard, PageHeading, Tag } from '../components/ui';
import { useAuth } from '../lib/AuthContext';
import { callApi } from '../lib/api';

type Placement = {
  id: string;
  status: string;
  internshipTitle: string;
};

type LogbookEntry = {
  id: string;
  placementId: string;
  week: number;
  topic: string;
  hours: number;
  status: string;
  createdAt: string | null;
};

type Workspace = {
  role: string;
  placements: Placement[];
  entries: LogbookEntry[];
};

const emptyWorkspace: Workspace = { role: '', placements: [], entries: [] };

function formatDate(value: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium' }).format(date);
}

function sortableDate(value: string | null) {
  const timestamp = value ? Date.parse(value) : 0;
  return Number.isNaN(timestamp) ? 0 : timestamp;
}

function formatStatus(value: string) {
  return value.replace(/([A-Z])/g, ' $1').replace(/^./, (letter) => letter.toUpperCase());
}

function statusTone(value: string): 'neutral' | 'success' | 'warning' | 'accent' {
  if (value === 'active' || value === 'completed') return 'success';
  if (value === 'pending') return 'warning';
  if (value === 'returned') return 'accent';
  return 'neutral';
}

export function OrganizationDashboardPage() {
  const { user, profile, loading: authLoading } = useAuth();
  const scopeKey = user && profile?.role === 'hostSupervisor' && profile.status === 'active' && profile.organizationId
    ? `${user.id}:${profile.uid}:${profile.organizationId}`
    : '';
  const [workspace, setWorkspace] = useState<Workspace>(emptyWorkspace);
  const [workspaceScope, setWorkspaceScope] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [errorScope, setErrorScope] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!scopeKey) {
      setWorkspace(emptyWorkspace);
      setWorkspaceScope('');
      setLoading(false);
      setError('');
      setErrorScope('');
      return;
    }
    let current = true;
    setWorkspace(emptyWorkspace);
    setWorkspaceScope('');
    setLoading(true);
    setError('');
    setErrorScope('');
    callApi<Workspace>('getMyLogbookWorkspace')
      .then((result) => {
        if (current) {
          setWorkspace(result);
          setWorkspaceScope(scopeKey);
        }
      })
      .catch(() => {
        if (current) {
          setError('We could not load this workspace. Confirm that your account is linked to a verified host organisation, then try again.');
          setErrorScope(scopeKey);
        }
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => { current = false; };
  }, [scopeKey, retry]);

  const hasWorkspaceForScope = Boolean(scopeKey) && workspaceScope === scopeKey;
  const currentWorkspace = hasWorkspaceForScope ? workspace : emptyWorkspace;
  const currentError = scopeKey && errorScope === scopeKey ? error : '';
  const currentLoading = Boolean(scopeKey) && !currentError && (loading || !hasWorkspaceForScope);

  if (authLoading) return <Card role="status"><p>Loading your account…</p></Card>;
  if (!user) return <Card className="notice-card"><PageHeading eyebrow="Host organisation" title="Sign in to open your workspace" description="Host-supervisor access is provided to individual accounts linked by an administrator to a verified organisation." /><Link className="button button--primary" to="/login">Sign in</Link></Card>;
  if (!profile || profile.status !== 'active') return <Card role="status"><p>Your host workspace is unavailable until your account is active.</p></Card>;
  if (profile.role !== 'hostSupervisor') return <Card className="notice-card"><PageHeading eyebrow="Host organisation" title="Host-supervisor access required" description="This workspace is available to active host-supervisor accounts linked to a verified organisation." /><Link className="button button--secondary" to="/dashboard">Open your dashboard</Link></Card>;
  if (!profile.organizationId) return <Card className="notice-card"><PageHeading eyebrow="Host organisation" title="Organisation link required" description="A platform administrator must link your account to a verified host organisation before this workspace is available." /></Card>;

  const pendingEntries = currentWorkspace.entries
    .filter((entry) => entry.status === 'pending')
    .slice()
    .sort((left, right) => sortableDate(right.createdAt) - sortableDate(left.createdAt));
  const entryCounts = new Map<string, number>();
  for (const entry of currentWorkspace.entries) entryCounts.set(entry.placementId, (entryCounts.get(entry.placementId) ?? 0) + 1);

  return <>
    <PageHeading
      eyebrow="Host organisation · internship placements"
      title="Organization dashboard"
      description="Follow the placements assigned to your supervisor account, monitor weekly learning updates, and open submitted logbooks for review."
      action={<Link className="button button--primary" to="/logbook">Review logbooks</Link>}
    />
    <Card className="notice-card">
      <p className="strong">Your assigned placement workspace</p>
      <p className="muted small">This view includes placements assigned to you at your verified host organisation. Student account details and placements assigned to other supervisors are not included.</p>
    </Card>
    {currentLoading && <p className="form-hint section" role="status" aria-live="polite">Loading assigned placements and logbook activity…</p>}
    {currentError && <p className="form-alert section" role="alert">{currentError} <button className="button button--secondary button--small" type="button" onClick={() => setRetry((value) => value + 1)}>Try again</button></p>}

    <section className="section" aria-label="Placement and logbook summary">
      <div className="grid">
        <MetricCard label="Assigned placements" value={currentWorkspace.placements.length} note="Placements assigned to your account" />
        <MetricCard label="In progress" value={currentWorkspace.placements.filter((placement) => placement.status === 'active').length} note="Currently underway" />
        <MetricCard label="Completed" value={currentWorkspace.placements.filter((placement) => placement.status === 'completed').length} note="Marked complete" />
        <MetricCard label="Awaiting review" value={pendingEntries.length} note="Weekly logbook entries" />
      </div>
    </section>

    <section className="section">
      <div className="section-heading">
        <div><h2>Placement progress</h2><p className="muted small">Only placements assigned to your supervisor account are shown.</p></div>
      </div>
      <Card>
        {currentWorkspace.placements.length ? <div className="table-wrap"><table>
          <thead><tr><th>Internship placement</th><th>Logbook entries</th><th>Status</th></tr></thead>
          <tbody>{currentWorkspace.placements.map((placement) => <tr key={placement.id}>
            <td>{placement.internshipTitle || 'Field placement'}</td>
            <td>{entryCounts.get(placement.id) ?? 0}</td>
            <td><Tag tone={statusTone(placement.status)}>{formatStatus(placement.status || 'unknown')}</Tag></td>
          </tr>)}</tbody>
        </table></div> : <EmptyState title={currentLoading ? 'Loading placements' : currentError ? 'Placement records unavailable' : 'No assigned placements yet'}>{currentLoading ? 'Your placement records will appear here.' : currentError ? 'Try loading the workspace again to check for assigned placements.' : 'Placements appear here after the programme team assigns them to your supervisor account.'}</EmptyState>}
      </Card>
    </section>

    <section className="section">
      <div className="section-heading">
        <div><h2>Logbooks awaiting review</h2><p className="muted small">Review and sign off only entries for placements assigned to you.</p></div>
        <Link className="button button--secondary button--small" to="/logbook">Open logbook</Link>
      </div>
      <Card>
        {pendingEntries.length ? <div className="table-wrap"><table>
          <thead><tr><th>Week and learning focus</th><th>Placement</th><th>Submitted</th></tr></thead>
          <tbody>{pendingEntries.slice(0, 6).map((entry) => {
            const placement = currentWorkspace.placements.find((item) => item.id === entry.placementId);
            return <tr key={entry.id}>
              <td>Week {entry.week} · {entry.topic} <span className="muted small">({entry.hours} hours)</span></td>
              <td>{placement?.internshipTitle || 'Field placement'}</td>
              <td>{formatDate(entry.createdAt)}</td>
            </tr>;
          })}</tbody>
        </table></div> : <EmptyState title={currentLoading ? 'Loading logbooks' : currentError ? 'Logbook records unavailable' : 'No entries awaiting review'}>{currentLoading ? 'Submitted weekly updates will appear here.' : currentError ? 'Try loading the workspace again to check for submitted entries.' : 'New student logbook entries for your assigned placements will appear here.'}</EmptyState>}
      </Card>
    </section>
  </>;
}
