import { useCallback, useEffect, useState } from 'react';
import { Button, Card, EmptyState, Tag } from '../components/ui';
import { callApi } from '../lib/api';

type Dict = Record<string, unknown>;
type OversightRecord = Dict & {
  id: string;
  placement?: Dict;
  student?: Dict | null;
  supervisor?: Dict | null;
  institution?: Dict | null;
  organization?: Dict | null;
  internship?: Dict | null;
  summary?: Dict;
  details?: { dailyRecords: Dict[]; attendance: Dict[]; weeklyReports: Dict[] };
};
type Result = {
  records: OversightRecord[];
  nextCursor: string | null;
  pageSize: number;
  total: number;
  filteredTotal: number;
  filteredTotalComplete?: boolean;
  scanned: number;
  scanCapReached: boolean;
  scanStart?: number;
  scanEndExclusive?: number;
  generatedAt: string;
};

type Props = { verified: boolean };
const attentionOptions = [
  ['all', 'All placements'],
  ['pending', 'Pending review'],
  ['overdue', 'Overdue submissions'],
  ['missing', 'Missing activity or attendance'],
];

function text(value: unknown, fallback = '—') { return typeof value === 'string' && value ? value : fallback; }
function statusLabel(value: unknown) { return text(value, 'unknown').replace(/([A-Z])/g, ' $1').replace(/^./, (letter) => letter.toUpperCase()); }
function dateLabel(value: unknown) {
  if (!value) return '—';
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium' }).format(date);
}
function number(value: unknown) { return typeof value === 'number' ? value : Number(value ?? 0); }

export function AdminLogbookOversight({ verified }: Props) {
  const [filters, setFilters] = useState({ q: '', status: '', attention: 'all', from: '', to: '', sortBy: 'start_date', sortDir: 'desc' });
  const [result, setResult] = useState<Result | null>(null);
  const [cursor, setCursor] = useState<string | undefined>();
  const [history, setHistory] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);

  const load = useCallback(async (nextCursor?: string) => {
    if (!verified) return;
    setLoading(true); setError('');
    try {
      const data = await callApi<Result>('getAdminLogbookOversight', { ...filters, ...(nextCursor ? { cursor: nextCursor } : {}), pageSize: 20 });
      setResult(data); setCursor(nextCursor); setExpanded(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The oversight records could not be loaded.');
    } finally { setLoading(false); }
  }, [filters, verified]);

  useEffect(() => { void load(); }, [load]);
  const update = (key: string, value: string) => { setFilters((current) => ({ ...current, [key]: value })); setHistory([]); setCursor(undefined); };
  const records = result?.records ?? [];

  return <section className="stack">
    <div><h2>Logbook and attendance oversight</h2><p className="muted small">Read-only monitoring of the authoritative daily records, attendance, and weekly reports. Existing student and supervisor approval workflows remain unchanged.</p></div>
    <Card className="stack">
      <div className="form-row"><label>Search student, placement, host, or institution<input type="search" maxLength={120} value={filters.q} onChange={(event) => update('q', event.target.value)} placeholder="Name, email, or ID" /></label><label>Placement status<select value={filters.status} onChange={(event) => update('status', event.target.value)}><option value="">All statuses</option>{['active', 'completed', 'cancelled', 'archived'].map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}</select></label></div>
      <div className="form-row"><label>Attention<select value={filters.attention} onChange={(event) => update('attention', event.target.value)}>{attentionOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label>Placement start from<input type="date" value={filters.from} onChange={(event) => update('from', event.target.value ? `${event.target.value}T00:00:00.000Z` : '')} /></label><label>Placement start through<input type="date" value={filters.to.slice(0, 10)} onChange={(event) => update('to', event.target.value ? `${event.target.value}T23:59:59.999Z` : '')} /></label></div>
      <div className="cluster"><Button variant="primary" disabled={loading} onClick={() => { setHistory([]); void load(); }}>{loading ? 'Loading…' : 'Refresh oversight'}</Button><span className="form-hint">Filters and counts are enforced by the server for the active platform administrator.</span></div>
    </Card>
    {error && <Card role="alert" className="form-alert"><strong>Could not load oversight records.</strong><p>{error}</p><Button size="small" className="mt-8" onClick={() => void load(cursor)}>Try again</Button></Card>}
    {result && <Card><div className="cluster cluster--between"><div><h3>{result.filteredTotal}{result.filteredTotalComplete === false ? '+' : ''} matching placements in this scan window</h3><p className="muted small">Showing {records.length} of {result.filteredTotal} matches · {result.scanned} placements scanned · {result.total} total placements</p></div><Tag tone={result.scanCapReached ? 'warning' : 'success'}>{result.scanCapReached ? 'More scan windows available' : 'Complete scan'}</Tag></div>{result.scanCapReached && <p className="form-hint">This request scanned a bounded window ({result.scanStart ?? 0}–{result.scanEndExclusive ?? result.scanned}). Use Next window to continue; counts are window summaries until the final window.</p>}{records.length ? <div className="table-wrap"><table><thead><tr><th>Placement context</th><th>Daily records</th><th>Attendance</th><th>Weekly reports</th><th>Attention</th><th>Details</th></tr></thead><tbody>{records.map((record) => { const summary = record.summary ?? {}; const flags = Array.isArray(summary.attentionFlags) ? summary.attentionFlags as unknown[] : []; const isExpanded = expanded === record.id; return <tr key={record.id}><td><strong>{text(record.student?.displayName, text(record.student?.display_name, text(record.student?.email, record.student?.id as string)))}</strong><br /><span className="muted small">{text(record.institution?.name)} · {text(record.organization?.name)}</span><br /><span className="muted small">Supervisor: {text(record.supervisor?.displayName, text(record.supervisor?.display_name, record.supervisor?.email as string))}</span><br /><span className="muted small">{text(record.internship?.title, text(record.internship?.role))} · {statusLabel(record.placement?.status)}</span><br /><span className="muted small">Start {dateLabel(record.placement?.startDate ?? record.placement?.start_date)}</span></td><td>{number(summary.dailyRecords)} total<br /><span className="muted small">{number(summary.pendingDailyRecords)} pending · {number(summary.approvedDailyRecords)} approved</span></td><td>{number(summary.attendanceDays)} days<br /><span className="muted small">{number(summary.attendanceHours)} hrs · {number(summary.unverifiedAttendance)} unverified</span></td><td>{number(summary.weeklyReports)} total<br /><span className="muted small">{number(summary.pendingWeeklyReports)} pending · {number(summary.approvedWeeklyReports)} approved</span></td><td>{flags.length ? <div className="cluster">{flags.map((flag) => <Tag key={String(flag)} tone="warning">{statusLabel(flag)}</Tag>)}</div> : <Tag tone="success">No current flag</Tag>}</td><td><Button size="small" variant="secondary" onClick={() => setExpanded(isExpanded ? null : record.id)}>{isExpanded ? 'Hide details' : 'Open details'}</Button>{isExpanded && <div className="stack stack--tight mt-12"><strong>Recent authoritative records</strong><span className="muted small">Daily: {record.details?.dailyRecords.length ?? 0} · Attendance: {record.details?.attendance.length ?? 0} · Weekly: {record.details?.weeklyReports.length ?? 0}</span>{record.details?.dailyRecords.slice(0, 5).map((item) => <span className="muted small" key={`daily-${String(item.id)}`}>Daily · {dateLabel(item.activity_date)} · {text(item.title)} · {statusLabel(item.status)}</span>)}{record.details?.attendance.slice(0, 5).map((item) => <span className="muted small" key={`attendance-${String(item.id)}`}>Attendance · {dateLabel(item.attendance_date)} · {statusLabel(item.status)} · {number(item.hours_worked)} hrs</span>)}{record.details?.weeklyReports.slice(0, 5).map((item) => <span className="muted small" key={`weekly-${String(item.id)}`}>Weekly · {dateLabel(item.week_start)} · {statusLabel(item.status)} · {number(item.total_hours)} hrs</span>)}</div>}</td></tr>; })}</tbody></table></div> : <EmptyState title="No matching placements">Adjust the filters or wait for placement activity to create logbook and attendance records.</EmptyState>}<div className="cluster mt-12"><Button size="small" variant="secondary" disabled={!history.length || loading} onClick={() => { const previous = history.at(-1); setHistory((items) => items.slice(0, -1)); void load(previous || undefined); }}>Previous window</Button><Button size="small" variant="secondary" disabled={!result.nextCursor || loading} onClick={() => { if (result.nextCursor) { setHistory((items) => [...items, cursor ?? '']); void load(result.nextCursor); } }}>Next window</Button></div></Card>}
    {!result && !loading && !error && <EmptyState title="No oversight data loaded">Use the filters to load current placement monitoring records.</EmptyState>}
  </section>;
}
