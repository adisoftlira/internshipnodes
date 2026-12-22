import { useCallback, useEffect, useState } from 'react';
import { Button, Card, EmptyState, Tag } from '../components/ui';
import { callApi } from '../lib/api';

type AuditRow = { id: string; actorId?: string | null; actorName?: string; action: string; entityType: string; entityId?: string | null; institutionId?: string | null; createdAt: string };
type Result = { records: AuditRow[]; nextCursor: string | null; total: number; filteredTotal: number; exportPageLimit?: number; exportHighWaterMark?: string | null; truncated?: boolean; supportsSeverity: boolean };
const csvCell = (value: unknown) => {
  let text = String(value ?? '');
  if (/^[\s]*[=+@\-]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};
const dateLabel = (value: unknown) => {
  const parsed = new Date(String(value ?? ''));
  return Number.isNaN(parsed.getTime()) ? '—' : new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium', timeStyle: 'short' }).format(parsed);
};

export function AdminAuditCenter() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const [filteredTotal, setFilteredTotal] = useState(0);
  const [truncated, setTruncated] = useState(false);
  const [filters, setFilters] = useState({ q: '', actorId: '', action: '', entityType: '', entityId: '', institutionId: '', from: '', to: '' });
  const [loading, setLoading] = useState(false);
  const [exportProgress, setExportProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const args = useCallback((pageCursor?: string, exportAll = false) => ({
    ...(pageCursor ? { cursor: pageCursor } : {}), pageSize: 25,
    ...(filters.q ? { q: filters.q } : {}), ...(filters.actorId ? { actorId: filters.actorId } : {}),
    ...(filters.action ? { action: filters.action } : {}), ...(filters.entityType ? { entityType: filters.entityType } : {}),
    ...(filters.entityId ? { entityId: filters.entityId } : {}), ...(filters.institutionId ? { institutionId: filters.institutionId } : {}),
    ...(filters.from ? { from: `${filters.from}T00:00:00.000Z` } : {}), ...(filters.to ? { to: `${filters.to}T23:59:59.999Z` } : {}),
    ...(exportAll ? { export: true } : {}),
  }), [filters]);
  const load = useCallback(async (pageCursor?: string) => {
    setLoading(true); setError('');
    try {
      const result = await callApi<Result>('adminAuditQuery', args(pageCursor));
      setRows(result.records); setCursor(result.nextCursor); setTotal(result.total); setFilteredTotal(result.filteredTotal); setTruncated(false);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Audit records could not be loaded.';
      setError(message);
    } finally { setLoading(false); }
  }, [args]);
  useEffect(() => { setHistory([]); void load(); }, [load]);

  async function exportCsv() {
    setLoading(true); setError('');
    try {
      const highWaterMark = new Date().toISOString();
      const fields: (keyof AuditRow)[] = ['createdAt', 'actorName', 'actorId', 'action', 'entityType', 'entityId', 'institutionId'];
      const lines: string[] = [];
      let nextCursor: string | null = null;
      let exported = 0;
      let expected = 0;
      setExportProgress(0);
      do {
        const page: Result = await callApi<Result>('adminAuditQuery', { ...args(nextCursor ?? undefined, true), pageSize: 100, exportHighWaterMark: highWaterMark });
        expected = page.filteredTotal;
        lines.push(...page.records.map((row: AuditRow) => fields.map((key) => csvCell(row[key])).join(',')));
        exported += page.records.length;
        setExportProgress(expected ? Math.min(100, Math.round((exported / expected) * 100)) : 100);
        nextCursor = page.nextCursor;
      } while (nextCursor);
      const csv = [fields.map(csvCell).join(','), ...lines].join('\r\n');
      const blobUrl = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const anchor = document.createElement('a'); anchor.href = blobUrl; anchor.download = 'internshipnodes-audit-authorized-results.csv'; anchor.click(); URL.revokeObjectURL(blobUrl);
      setTruncated(false);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Audit export could not be generated.'); }
    finally { setLoading(false); setExportProgress(null); }
  }

  return <section className="stack" aria-label="Administrative audit log">
    <div><h2>Administrative audit log</h2><p className="muted small">Search and export administrative activity using filters, pagination, and exact record counts. The underlying records are append-only in this interface; no edit or delete operations are available. Severity is not stored by the audit schema and is therefore not fabricated.</p></div>
    <Card className="stack">
      <div className="form-row"><label>Search action or entity<input value={filters.q} maxLength={120} onChange={(event) => setFilters({ ...filters, q: event.target.value })} /></label><label>Exact action<input value={filters.action} maxLength={120} onChange={(event) => setFilters({ ...filters, action: event.target.value })} /></label><label>Entity type<input value={filters.entityType} maxLength={120} onChange={(event) => setFilters({ ...filters, entityType: event.target.value })} /></label></div>
      <div className="form-row"><label>Actor ID<input value={filters.actorId} maxLength={36} onChange={(event) => setFilters({ ...filters, actorId: event.target.value })} /></label><label>Entity ID<input value={filters.entityId} maxLength={36} onChange={(event) => setFilters({ ...filters, entityId: event.target.value })} /></label><label>Institution ID<input value={filters.institutionId} maxLength={36} onChange={(event) => setFilters({ ...filters, institutionId: event.target.value })} /></label></div>
      <div className="form-row"><label>Created from<input type="date" value={filters.from} onChange={(event) => setFilters({ ...filters, from: event.target.value })} /></label><label>Created through<input type="date" value={filters.to} onChange={(event) => setFilters({ ...filters, to: event.target.value })} /></label><p className="form-hint">Severity filters are not available for these records.</p></div>
      <div className="cluster"><Button variant="primary" disabled={loading} onClick={() => { setHistory([]); void load(); }}>{loading ? 'Loading…' : 'Apply filters'}</Button><Button variant="secondary" disabled={loading} onClick={() => void exportCsv()}>{exportProgress === null ? 'Export all filtered results' : `Exporting… ${exportProgress}%`}</Button><Tag tone={filteredTotal ? 'warning' : 'neutral'}>{filteredTotal} matching</Tag><span className="muted small">of {total} total records</span></div>
    </Card>
    {error && <Card role="alert" className="form-alert"><strong>Audit operation failed.</strong><p>{error}</p><Button size="small" onClick={() => void load(history.at(-1))}>Try again</Button></Card>}
    {truncated && <Card role="status" className="notice-card">The export stopped before all matching records were included. Narrow the filters and try again.</Card>}
    <Card>{rows.length ? <div className="table-wrap"><table><thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Entity</th><th>Institution</th><th>Record ID</th></tr></thead><tbody>{rows.map((row) => <tr key={row.id}><td>{dateLabel(row.createdAt)}</td><td><strong>{row.actorName || 'System'}</strong><br /><span className="muted small">{row.actorId || 'No actor ID'}</span></td><td><Tag>{row.action}</Tag></td><td>{row.entityType}</td><td>{row.institutionId || '—'}</td><td>{row.entityId || row.id}</td></tr>)}</tbody></table></div> : !loading && <EmptyState title="No matching audit records">Apply filters or adjust the date range to search the immutable audit history.</EmptyState>}{loading && <p role="status" aria-live="polite" className="form-hint">Loading audit records…</p>}
      {(rows.length > 0 || cursor || history.length > 0) && <div className="cluster mt-12"><Button size="small" variant="secondary" disabled={!history.length || loading} onClick={() => { const previous = history.at(-1); setHistory(history.slice(0, -1)); void load(previous || undefined); }}>Previous page</Button><Button size="small" variant="secondary" disabled={!cursor || loading} onClick={() => { const next = cursor; if (next) setHistory([...history, history.at(-1) ?? '']); if (next) void load(next); }}>Next page</Button><span className="muted small">{rows.length} on this page</span></div>}
    </Card>
  </section>;
}
