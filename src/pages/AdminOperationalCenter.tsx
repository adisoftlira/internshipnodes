import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Card, EmptyState, Tag, useToast } from '../components/ui';
import { callApi } from '../lib/api';

type Row = Record<string, unknown> & { id: string };
type Category = 'supervision' | 'assessments' | 'notifications' | 'integrations';
type Page = { records: Row[]; nextCursor: string | null; total: number; filteredTotal: number; pageSize: number };
const views: Record<Category, { title: string; description: string; collections: { value: string; label: string }[] }> = {
  supervision: {
    title: 'University supervision oversight',
    description: 'Review university coordinator assignments by institution and status, supervision configurations, visit schedules and overdue follow-up. Visit records and configurations are read-only here; coordinators retain ownership of supervision workflows.',
    collections: [{ value: 'universityCoordinators', label: 'University coordinator assignments' }, { value: 'supervisionConfigurations', label: 'Supervision configurations' }, { value: 'coordinatorVisits', label: 'Coordinator visits' }],
  },
  assessments: {
    title: 'Assessment and competency oversight',
    description: 'Review framework/rubric setup, competency progress, assessor activity and submitted/finalised assessments. Assessment records remain read-only and finalised records are immutable.',
    collections: [
      { value: 'competencyFrameworks', label: 'Competency frameworks' }, { value: 'competencies', label: 'Framework competencies' },
      { value: 'placementCompetencies', label: 'Placement competencies' }, { value: 'competencyAssessments', label: 'Competency assessments' },
      { value: 'assessmentRubrics', label: 'Assessment rubrics' }, { value: 'assessmentCriteria', label: 'Rubric criteria' },
      { value: 'placementAssessments', label: 'Placement assessments' }, { value: 'placementAssessmentScores', label: 'Assessment scores' },
    ],
  },
  notifications: {
    title: 'Notification operations',
    description: 'Delivery status is read from the existing queue. There is no verified delivery consumer in this deployment, so retry/reprocessing controls are intentionally unavailable. Queued and sent are reported as stored statuses—not inferred processing or delivery.',
    collections: [{ value: 'notificationDeliveries', label: 'Notification deliveries' }],
  },
  integrations: {
    title: 'Integrations and data exchange',
    description: 'Review safe endpoint metadata, delivery statuses, exchange jobs and aggregate rate-limit events. Secrets, raw payloads and untrusted provider errors are never returned. No delivery or exchange worker is confirmed.',
    collections: [
      { value: 'integrationEndpoints', label: 'Integration endpoints' }, { value: 'integrationDeliveries', label: 'Integration deliveries' },
      { value: 'dataExchangeJobs', label: 'Data-exchange jobs' }, { value: 'rateLimitEvents', label: 'Rate-limit events' },
    ],
  },
};
const text = (value: unknown, fallback = '—') => typeof value === 'string' && value ? value : fallback;
const label = (value: unknown) => text(value, 'unknown').replace(/([A-Z])/g, ' $1').replace(/^./, (character) => character.toUpperCase());
const date = (value: unknown) => {
  if (!value) return '—';
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? '—' : new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium', timeStyle: 'short' }).format(parsed);
};
const isOverdueVisit = (row: Row) => row.status === 'planned' && typeof row.visitAt === 'string' && new Date(row.visitAt).getTime() < Date.now();
const contextText = (value: unknown) => {
  if (!value || typeof value !== 'object') return text(value);
  const item = value as Record<string, unknown>;
  return [item.title, item.type, item.studentName, item.internshipTitle, item.supervisorName, item.organizationName, item.institutionName, item.status].filter(Boolean).join(' · ') || '—';
};
function tone(status: unknown): 'success' | 'warning' | 'accent' | 'neutral' {
  if (['delivered', 'completed', 'finalised', 'active', 'achieved'].includes(String(status))) return 'success';
  if (['failed', 'revoked', 'overdue', 'needs_support'].includes(String(status))) return 'accent';
  if (['queued', 'sent', 'submitted', 'running', 'pending', 'paused'].includes(String(status))) return 'warning';
  return 'neutral';
}

export function AdminOperationalCenter({ category }: { category: Category }) {
  const toast = useToast();
  const config = views[category];
  const [collection, setCollection] = useState(config.collections[0].value);
  const [rows, setRows] = useState<Row[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [page, setPage] = useState({ total: 0, filteredTotal: 0, pageSize: 25 });
  const [filters, setFilters] = useState({ q: '', status: '', institutionId: '', from: '', to: '', overdueOnly: false });
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const institutionSupported = useMemo(() => !['notificationDeliveries', 'rateLimitEvents', 'supportAdmins'].includes(collection), [collection]);
  const statusOptions: Record<string, string[]> = {
    universityCoordinators: ['active', 'pending', 'suspended', 'rejected'],
    coordinatorVisits: ['planned', 'completed', 'cancelled'], placementCompetencies: ['not_started', 'developing', 'achieved', 'needs_support'],
    competencyAssessments: ['draft', 'submitted', 'finalised'], placementAssessments: ['draft', 'submitted', 'finalised'],
    notificationDeliveries: ['queued', 'sent', 'delivered', 'failed', 'suppressed'], integrationEndpoints: ['active', 'paused', 'revoked'],
    integrationDeliveries: ['queued', 'sent', 'delivered', 'failed'], dataExchangeJobs: ['queued', 'running', 'completed', 'completed_with_errors', 'failed', 'cancelled'],
    supervisionConfigurations: ['true', 'false'], competencyFrameworks: ['true', 'false'], competencies: ['true', 'false'], assessmentRubrics: ['true', 'false'],
  };
  const load = useCallback(async (pageCursor?: string) => {
    setLoading(true); setError('');
    try {
      const result = await callApi<Page>('adminOperationalQuery', {
        collection, pageSize: 25, ...(pageCursor ? { cursor: pageCursor } : {}),
        ...(filters.q ? { q: filters.q } : {}), ...(filters.status ? { status: filters.status } : {}),
        ...(filters.institutionId ? { institutionId: filters.institutionId } : {}),
        ...(filters.overdueOnly ? { overdueOnly: true } : {}),
        ...(filters.from ? { from: `${filters.from}T00:00:00.000Z` } : {}),
        ...(filters.to ? { to: `${filters.to}T23:59:59.999Z` } : {}),
      });
      setRows(collection === 'coordinatorVisits' ? result.records.map((row) => ({ ...row, overdue: isOverdueVisit(row) })) : result.records); setCursor(result.nextCursor); setPage({ total: result.total, filteredTotal: result.filteredTotal, pageSize: result.pageSize });
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Operational records could not be loaded.'); }
    finally { setLoading(false); }
  }, [collection, filters]);
  useEffect(() => { setRows([]); setHistory([]); setCursor(null); void load(); }, [load]);

  async function setEndpointStatus(row: Row, status: 'active' | 'paused' | 'revoked') {
    if (status === 'revoked' && !window.confirm(`Permanently revoke endpoint “${text(row.name)}”? It cannot be reactivated.`)) return;
    setBusyId(row.id); setError('');
    try {
      await callApi('adminSetIntegrationEndpointStatus', { id: row.id, status });
      toast(`Endpoint ${status === 'revoked' ? 'revoked' : status === 'paused' ? 'paused' : 'activated'}.`);
      await load(history.at(-1));
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Endpoint status could not be updated.'); }
    finally { setBusyId(''); }
  }

  const columns = useMemo(() => {
    const defs: Record<string, string[]> = {
      universityCoordinators: ['displayName', 'email', 'institutionId', 'status', 'createdAt'],
      supervisionConfigurations: ['programmeKey', 'frequencyDays', 'requiredReports', 'approvalWorkflow', 'active', 'updatedAt'],
      coordinatorVisits: ['placementContext', 'coordinatorIdContext', 'visitAt', 'purpose', 'meetingMethod', 'status', 'overdue', 'followUpDate'],
      competencyFrameworks: ['name', 'programmeKey', 'active', 'createdAt'],
      competencies: ['code', 'name', 'expectedProficiency', 'active'],
      placementCompetencies: ['placementContext', 'targetLevel', 'status'],
      competencyAssessments: ['placementContext', 'assessorIdContext', 'assessorRole', 'rating', 'status', 'submittedAt', 'finalisedAt'],
      assessmentRubrics: ['name', 'programmeKey', 'assessmentPeriod', 'version', 'active', 'createdAt'],
      assessmentCriteria: ['name', 'weight', 'maxScore', 'sortOrder'],
      placementAssessments: ['placementContext', 'assessorIdContext', 'assessmentPeriod', 'overallScore', 'finalRecommendation', 'status', 'submittedAt', 'finalisedAt'],
      placementAssessmentScores: ['assessmentId', 'criterionId', 'score'],
      notificationDeliveries: ['notificationContext', 'recipientIdContext', 'channel', 'status', 'attemptCount', 'queuedAt', 'deliveredAt', 'failureDetailsWithheld'],
      integrationEndpoints: ['name', 'eventTypes', 'status', 'lastDeliveryAt', 'createdByContext', 'createdAt'],
      integrationDeliveries: ['eventType', 'eventId', 'status', 'attemptCount', 'responseStatus', 'nextAttemptAt', 'createdAt', 'failureDetailsWithheld'],
      dataExchangeJobs: ['direction', 'entityType', 'status', 'rowCount', 'successCount', 'errorCount', 'requestedByContext', 'startedAt', 'completedAt', 'createdAt'],
      rateLimitEvents: ['action', 'requestCount', 'windowStartedAt', 'lastRequestAt'],
    };
    return defs[collection] ?? ['status', 'createdAt'];
  }, [collection]);

  return <section className="stack" aria-label={config.title}>
    <div><h2>{config.title}</h2><p className="muted small">{config.description}</p></div>
    <Card className="stack">
      <div className="form-row">
        <label>Operational record type<select value={collection} onChange={(event) => { setCollection(event.target.value); setHistory([]); setFilters({ q: '', status: '', institutionId: '', from: '', to: '', overdueOnly: false }); }}>
          {config.collections.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select></label>
        <label>Search{collection === 'rateLimitEvents' ? ' by action' : ''}<input value={filters.q} maxLength={120} onChange={(event) => setFilters({ ...filters, q: event.target.value })} placeholder="Filter matching records" /></label>
        <label>Status filter<select value={filters.status} onChange={(event) => setFilters({ ...filters, status: event.target.value })}><option value="">Any status</option>{(statusOptions[collection] ?? []).map((status) => <option key={status} value={status}>{status === 'true' ? 'Active' : status === 'false' ? 'Inactive' : label(status)}</option>)}</select></label>
        {collection === 'coordinatorVisits' && <label>Visit follow-up<select value={filters.overdueOnly ? 'overdue' : ''} onChange={(event) => setFilters({ ...filters, overdueOnly: event.target.value === 'overdue' })}><option value="">All visits</option><option value="overdue">Overdue planned visits</option></select></label>}
        {institutionSupported && <label>Institution ID (optional)<input value={filters.institutionId} maxLength={36} onChange={(event) => setFilters({ ...filters, institutionId: event.target.value })} placeholder="UUID; server validates" /></label>}
      </div>
      <div className="form-row"><label>From date<input type="date" value={filters.from} onChange={(event) => setFilters({ ...filters, from: event.target.value })} /></label><label>Through date<input type="date" value={filters.to} onChange={(event) => setFilters({ ...filters, to: event.target.value })} /></label></div>
      <div className="cluster"><Button variant="primary" disabled={loading} onClick={() => { setHistory([]); void load(); }}>{loading ? 'Loading…' : 'Apply filters'}</Button><Button variant="secondary" disabled={loading} onClick={() => void load(history.at(-1))}>Refresh</Button><Tag tone={page.filteredTotal ? 'warning' : 'neutral'}>{page.filteredTotal} matching</Tag><span className="muted small">of {page.total} total records</span></div>
    </Card>
    {error && <Card role="alert" className="form-alert"><strong>Could not complete the operation.</strong><p>{error}</p><Button size="small" onClick={() => void load(history.at(-1))}>Try again</Button></Card>}
    <Card>
      {rows.length ? <div className="table-wrap"><table><thead><tr><th>Record</th>{columns.map((key) => <th key={key}>{label(key)}</th>)}{collection === 'integrationEndpoints' && <th>Endpoint controls</th>}</tr></thead><tbody>{rows.map((row) => <tr key={row.id}>
        <td><strong>{text(row.name, text(row.id))}</strong><br /><span className="muted small">ID {row.id}</span></td>
        {columns.map((key) => <td key={key}>{key === 'status' || key === 'active' || key === 'overdue' ? <Tag tone={key === 'active' ? (row.active ? 'success' : 'neutral') : key === 'overdue' ? (row.overdue ? 'accent' : 'success') : tone(row[key])}>{key === 'active' ? (row.active ? 'Active' : 'Inactive') : key === 'overdue' ? (row.overdue ? 'Overdue' : 'On schedule') : label(row[key])}</Tag> : key === 'placementContext' || key.endsWith('Context') ? contextText(row[key]) : key.toLowerCase().includes('at') || key.toLowerCase().includes('date') ? date(row[key]) : Array.isArray(row[key]) ? (row[key] as unknown[]).map(String).join(', ') || '—' : typeof row[key] === 'boolean' ? String(row[key]) : text(row[key])}</td>)}
        {collection === 'integrationEndpoints' && <td><div className="cluster">{row.status === 'active' && <Button size="small" variant="secondary" disabled={busyId === row.id} onClick={() => void setEndpointStatus(row, 'paused')}>Pause</Button>}{row.status === 'paused' && <Button size="small" variant="secondary" disabled={busyId === row.id} onClick={() => void setEndpointStatus(row, 'active')}>Activate</Button>}{row.status !== 'revoked' && <Button size="small" variant="danger" disabled={busyId === row.id} onClick={() => void setEndpointStatus(row, 'revoked')}>Revoke</Button>}</div></td>}
      </tr>)}</tbody></table></div> : !loading && <EmptyState title="No matching operational records">Try a different status, search term, institution ID, or date range.</EmptyState>}
      {loading && <p role="status" aria-live="polite" className="form-hint">Loading operational records…</p>}
      {(rows.length > 0 || cursor || history.length > 0) && <div className="cluster mt-12"><Button size="small" variant="secondary" disabled={!history.length || loading} onClick={() => { const prior = history.at(-1); setHistory(history.slice(0, -1)); void load(prior || undefined); }}>Previous page</Button><Button size="small" variant="secondary" disabled={!cursor || loading} onClick={() => { const next = cursor; if (next) setHistory([...history, history.at(-1) ?? '']); if (next) void load(next); }}>Next page</Button><span className="muted small">{rows.length} on this page</span></div>}
    </Card>
    {category === 'notifications' && <Card className="notice-card"><strong>Retries unavailable.</strong><p className="muted small">The schema records attempt counts and deduplication keys, but no delivery consumer or retry handler is deployed. This screen does not mutate queue rows or claim that a retry was enqueued.</p></Card>}
    {category === 'integrations' && <Card className="notice-card"><strong>Delivery and exchange workers not verified.</strong><p className="muted small">Endpoint status changes are audited and can pause or revoke an endpoint. The screen does not replay deliveries, start data-exchange jobs, or expose source payloads, secrets, or provider error text.</p></Card>}
  </section>;
}
