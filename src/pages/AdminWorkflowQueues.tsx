import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Button, Card, EmptyState, Tag, useToast } from '../components/ui';
import { callApi } from '../lib/api';

type Row = Record<string, unknown> & { id: string };
function str(value: unknown, fallback = '') { return typeof value === 'string' && value ? value : fallback; }
function date(value: unknown) { const d = new Date(String(value ?? '')); return Number.isNaN(d.getTime()) ? '—' : new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium' }).format(d); }
export function AdminWorkflowQueues() {
  const toast = useToast();
  const [reports, setReports] = useState<Row[]>([]); const [supports, setSupports] = useState<Row[]>([]); const [changes, setChanges] = useState<Row[]>([]);
  const [supportAdmins, setSupportAdmins] = useState<Row[]>([]); const [supportTotal, setSupportTotal] = useState(0); const [supportFilteredTotal, setSupportFilteredTotal] = useState(0);
  const [cursors, setCursors] = useState<Record<string, string | null>>({});
  const [selected, setSelected] = useState<Row | null>(null); const [messages, setMessages] = useState<Row[]>([]); const [internalNotes, setInternalNotes] = useState<Row[]>([]); const [activityHistory, setActivityHistory] = useState<Row[]>([]); const [reply, setReply] = useState(''); const [internalNote, setInternalNote] = useState(''); const [supportFilters, setSupportFilters] = useState({ status: '', priority: '', q: '' }); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    try {
      const [r, s, c, admins] = await Promise.all([
        callApi<{ records: Row[]; nextCursor: string | null }>('adminQueryRecords', { collection: 'contentReports', pageSize: 25 }),
        callApi<{ records: Row[]; nextCursor: string | null; total: number; filteredTotal: number }>('adminOperationalQuery', { collection: 'supportConversations', pageSize: 25, ...(supportFilters.status ? { status: supportFilters.status } : {}), ...(supportFilters.priority ? { priority: supportFilters.priority } : {}), ...(supportFilters.q ? { q: supportFilters.q } : {}) }),
        callApi<{ records: Row[]; nextCursor: string | null }>('adminQueryRecords', { collection: 'hostPlacementChangeRequests', pageSize: 25 }),
        callApi<{ records: Row[] }>('adminOperationalQuery', { collection: 'supportAdmins', pageSize: 100 }),
      ]);
      setReports(r.records); setSupports(s.records); setChanges(c.records); setSupportAdmins(admins.records); setSupportTotal(s.total); setSupportFilteredTotal(s.filteredTotal); setCursors({ contentReports: r.nextCursor, supportConversations: s.nextCursor, hostPlacementChangeRequests: c.nextCursor });
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Administrator queues could not be loaded.'); }
  }, [supportFilters]);
  useEffect(() => { void refresh(); }, [refresh]);
  async function loadMore(collection: string) {
    const cursor = cursors[collection]; if (!cursor) return;
    try {
      const result = collection === 'supportConversations'
        ? await callApi<{ records: Row[]; nextCursor: string | null }>('adminOperationalQuery', { collection, pageSize: 25, cursor, ...(supportFilters.status ? { status: supportFilters.status } : {}), ...(supportFilters.priority ? { priority: supportFilters.priority } : {}), ...(supportFilters.q ? { q: supportFilters.q } : {}) })
        : await callApi<{ records: Row[]; nextCursor: string | null }>('adminQueryRecords', { collection, pageSize: 25, cursor });
      const merge = (old: Row[], fresh: Row[]) => [...old, ...fresh.filter((item) => !old.some((prior) => prior.id === item.id))];
      if (collection === 'contentReports') setReports((old) => merge(old, result.records));
      if (collection === 'supportConversations') setSupports((old) => merge(old, result.records));
      if (collection === 'hostPlacementChangeRequests') setChanges((old) => merge(old, result.records));
      setCursors((old) => ({ ...old, [collection]: result.nextCursor }));
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The next queue page could not be loaded.'); }
  }
  async function openSupport(row: Row) {
    setSelected(row); setMessages([]); setInternalNotes([]); setActivityHistory([]);
    try { const result = await callApi<{ messages: Row[]; internalNotes?: Row[]; activityHistory?: Row[] }>('getSupportConversation', { id: row.id }); setMessages(result.messages); setInternalNotes(result.internalNotes ?? []); setActivityHistory(result.activityHistory ?? []); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Support conversation could not be opened.'); }
  }
  async function sendReply(event: FormEvent) {
    event.preventDefault(); if (!selected) return; setBusy(true);
    try { await callApi('replySupportConversation', { id: selected.id, message: reply }); setReply(''); toast('Reply sent to the host.'); await openSupport(selected); await refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Reply failed.'); }
    finally { setBusy(false); }
  }
  async function updateTicket(row: Row, updates: Record<string, unknown>, success: string) {
    setBusy(true); setError('');
    try { await callApi('adminUpdateSupportTicket', { id: row.id, updates }); toast(success); await refresh(); const fresh = { ...row, ...updates }; setSelected(fresh); await openSupport(fresh); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Support ticket could not be updated.'); }
    finally { setBusy(false); }
  }
  async function addInternalNote(event: FormEvent) {
    event.preventDefault(); if (!selected) return; setBusy(true); setError('');
    try { await callApi('adminAddSupportInternalNote', { id: selected.id, note: internalNote }); setInternalNote(''); toast('Internal note saved for administrators.'); await openSupport(selected); await refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Internal note could not be saved.'); }
    finally { setBusy(false); }
  }
  async function moderate(row: Row, status: string) {
    setBusy(true); try { await callApi('reviewContentReport', { id: row.id, status }); toast(`Report marked ${status}.`); await refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Report could not be updated.'); } finally { setBusy(false); }
  }
  async function changeStatus(row: Row, decision: string) {
    setBusy(true); try { await callApi('reviewPlacementChangeRequest', { id: row.id, decision, note: '' }); toast(`Change request ${decision}.`); await refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Change request could not be updated.'); } finally { setBusy(false); }
  }
  async function publish(row: Row) {
    setBusy(true); try { await callApi('publishPlacementChangeRequest', { id: row.id }); toast('Approved changes published to the live listing.'); await refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Changes could not be published.'); } finally { setBusy(false); }
  }
  const changeDescription = (row: Row) => JSON.stringify(row.changes ?? {}, null, 2);
  return <section className="stack" aria-label="Reported content, host support and change request queues">
    {error && <p className="form-alert" role="alert">{error}</p>}
    <Card><h2>Reported content</h2><p className="muted small">Review and close reports. “Action taken” archives the reported public item; this action is audited.</p>{reports.length ? <div className="stack">{reports.map((row) => <div className="activity-row" key={row.id}><strong>{str(row.targetType)} · {str(row.targetId)}</strong><span>{str(row.reason)} — {str(row.details)}</span><span className="muted small">Received {date(row.createdAt)} · <Tag>{str(row.status)}</Tag></span><div className="cluster"><Button size="small" variant="secondary" disabled={busy} onClick={() => void moderate(row,'underReview')}>Under review</Button><Button size="small" variant="secondary" disabled={busy} onClick={() => void moderate(row,'dismissed')}>Dismiss</Button><Button size="small" disabled={busy} onClick={() => void moderate(row,'actionTaken')}>Archive reported item</Button></div></div>)}</div> : <EmptyState title="No content reports">New reports of public content will appear here.</EmptyState>}{cursors.contentReports && <Button size="small" variant="secondary" onClick={() => void loadMore('contentReports')}>Load older reports</Button>}</Card>
    <Card><h2>Host support conversations</h2><p className="muted small">Replies are visible to the host. Internal notes are private to administrators and permanently recorded. Assignment, priority, status and escalation are server-authorized and audited.</p>
      <div className="form-row"><label>Status filter<select value={supportFilters.status} onChange={(event) => setSupportFilters({ ...supportFilters, status: event.target.value })}><option value="">All statuses</option>{['open','inProgress','waitingForHost','waitingForAdmin','resolved','closed'].map((status) => <option key={status}>{status}</option>)}</select></label><label>Priority filter<select value={supportFilters.priority} onChange={(event) => setSupportFilters({ ...supportFilters, priority: event.target.value })}><option value="">All priorities</option>{['low','normal','high','urgent'].map((priority) => <option key={priority}>{priority}</option>)}</select></label><label>Search tickets<input value={supportFilters.q} maxLength={120} onChange={(event) => setSupportFilters({ ...supportFilters, q: event.target.value })} placeholder="Subject" /></label></div>
      <p className="form-hint">{supportFilteredTotal} matching of {supportTotal} total tickets.</p>{supports.length ? supports.map((row) => <div className="activity-row" key={row.id}><button type="button" className="admin-nav__link" onClick={() => void openSupport(row)}><strong>{str(row.subject)}</strong></button><span className="muted small">Host {str((row.hostIdContext as Row | undefined)?.displayName, str(row.hostUid))} · <Tag>{str(row.status)}</Tag> · <Tag>{str(row.priority, 'normal')}</Tag> · Updated {date(row.updatedAt)}</span>{row.escalated === true && <Tag tone="accent">Escalated</Tag>}</div>) : <EmptyState title="No matching support tickets">Adjust the support status, priority, or search filters.</EmptyState>}{selected && <div className="section stack"><div className="cluster cluster--between"><h3>{str(selected.subject)}</h3><Button size="small" variant="quiet" onClick={() => setSelected(null)}>Close details</Button></div>
        <div className="form-row"><label>Priority<select value={str(selected.priority, 'normal')} disabled={busy} onChange={(event) => void updateTicket(selected, { priority: event.target.value }, 'Ticket priority updated.')}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label><label>Assigned administrator<select value={str(selected.assigneeId)} disabled={busy} onChange={(event) => void updateTicket(selected, { assigneeId: event.target.value || null }, 'Ticket assignment updated.')}><option value="">Unassigned</option>{supportAdmins.map((user) => <option key={user.id} value={user.id}>{str(user.displayName, str(user.email, user.id))}</option>)}</select></label><label>Ticket status<select value={str(selected.status)} disabled={busy} onChange={(event) => void updateTicket(selected, { status: event.target.value }, 'Ticket status updated.')}><option value={str(selected.status)}>{str(selected.status)}</option>{['inProgress','waitingForHost','waitingForAdmin','resolved','closed'].filter((status) => status !== selected.status).map((status) => <option key={status}>{status}</option>)}</select></label></div>
        <div className="cluster"><Button size="small" variant={selected.escalated === true ? 'secondary' : 'danger'} disabled={busy} onClick={() => void updateTicket(selected, { escalated: selected.escalated !== true }, selected.escalated === true ? 'Ticket escalation cleared.' : 'Ticket escalated.')}>{selected.escalated === true ? 'Clear escalation' : 'Escalate ticket'}</Button>{selected.status === 'closed' && <Button size="small" variant="secondary" disabled={busy} onClick={() => void updateTicket(selected, { status: 'inProgress' }, 'Ticket reopened for work.')}>Reopen ticket</Button>}</div>
        <h4>Conversation visible to the host</h4><div className="stack">{messages.map((m) => <p className="notice-card" key={m.id}><strong>{str(m.senderRole) === 'platformAdmin' ? 'Administrator' : 'Host'} · {date(m.createdAt)}</strong><br />{str(m.message)}</p>)}</div><form className="form-stack" onSubmit={sendReply}><label>Reply visible to host<textarea required maxLength={5000} rows={3} value={reply} onChange={(e) => setReply(e.target.value)} /></label><Button type="submit" disabled={busy}>Reply to host</Button></form>
        <h4>Ticket activity history · administrators only</h4>{activityHistory.length ? <div className="stack">{activityHistory.map((item) => <p className="notice-card" key={item.id}><strong>{str(item.action)} · {str(item.actorName, 'System')} · {date(item.createdAt)}</strong><br /><span className="muted small">{JSON.stringify(item.before ?? {})} → {JSON.stringify(item.after ?? {})}</span></p>)}</div> : <p className="muted small">No ticket audit events are recorded yet.</p>}
        <h4>Internal notes · administrators only</h4>{internalNotes.map((note) => <p className="notice-card" key={note.id}><strong>{str(note.authorName, 'Administrator')} · {date(note.createdAt)}</strong><br />{str(note.note)}</p>)}<form className="form-stack" onSubmit={addInternalNote}><label>Internal note<textarea required maxLength={5000} rows={3} value={internalNote} onChange={(event) => setInternalNote(event.target.value)} /></label><Button type="submit" disabled={busy}>Add internal note</Button></form>
      </div>}{cursors.supportConversations && <Button size="small" variant="secondary" onClick={() => void loadMore('supportConversations')}>Load older tickets</Button>}</Card>
    <Card><h2>Proposed changes to published placements</h2><p className="muted small">Host proposals never change the live listing until you explicitly publish an approved proposal.</p>{changes.length ? changes.map((row) => <div className="activity-row" key={row.id}><strong>Listing {str(row.listingId)} · <Tag>{str(row.status)}</Tag></strong><pre className="small">{changeDescription(row)}</pre><span className="muted small">Organisation {str(row.organizationId)} · Submitted {date(row.createdAt)}</span><div className="cluster">{row.status === 'pending' && <><Button size="small" disabled={busy} onClick={() => void changeStatus(row,'approved')}>Approve proposal</Button><Button size="small" variant="secondary" disabled={busy} onClick={() => void changeStatus(row,'rejected')}>Reject</Button></>}{row.status === 'approved' && <Button size="small" disabled={busy} onClick={() => void publish(row)}>Publish approved changes</Button>}</div></div>) : <EmptyState title="No placement change requests">Proposed edits to published host listings will appear here.</EmptyState>}</Card>
  </section>;
}
