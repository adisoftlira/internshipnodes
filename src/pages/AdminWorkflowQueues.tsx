import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Button, Card, EmptyState, Tag, useToast } from '../components/ui';
import { callApi } from '../lib/api';

type Row = Record<string, unknown> & { id: string };
function str(value: unknown) { return typeof value === 'string' ? value : ''; }
function date(value: unknown) { const d = new Date(String(value ?? '')); return Number.isNaN(d.getTime()) ? '—' : new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium' }).format(d); }
export function AdminWorkflowQueues() {
  const toast = useToast();
  const [reports, setReports] = useState<Row[]>([]); const [supports, setSupports] = useState<Row[]>([]); const [changes, setChanges] = useState<Row[]>([]);
  const [cursors, setCursors] = useState<Record<string, string | null>>({});
  const [selected, setSelected] = useState<Row | null>(null); const [messages, setMessages] = useState<Row[]>([]); const [reply, setReply] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    try {
      const [r, s, c] = await Promise.all([
        callApi<{ records: Row[]; nextCursor: string | null }>('adminQueryRecords', { collection: 'contentReports', pageSize: 25 }),
        callApi<{ records: Row[]; nextCursor: string | null }>('adminQueryRecords', { collection: 'supportConversations', pageSize: 25 }),
        callApi<{ records: Row[]; nextCursor: string | null }>('adminQueryRecords', { collection: 'hostPlacementChangeRequests', pageSize: 25 }),
      ]);
      setReports(r.records); setSupports(s.records); setChanges(c.records); setCursors({ contentReports: r.nextCursor, supportConversations: s.nextCursor, hostPlacementChangeRequests: c.nextCursor });
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Administrator queues could not be loaded.'); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  async function loadMore(collection: string) {
    const cursor = cursors[collection]; if (!cursor) return;
    try {
      const result = await callApi<{ records: Row[]; nextCursor: string | null }>('adminQueryRecords', { collection, pageSize: 25, cursor });
      const merge = (old: Row[], fresh: Row[]) => [...old, ...fresh.filter((item) => !old.some((prior) => prior.id === item.id))];
      if (collection === 'contentReports') setReports((old) => merge(old, result.records));
      if (collection === 'supportConversations') setSupports((old) => merge(old, result.records));
      if (collection === 'hostPlacementChangeRequests') setChanges((old) => merge(old, result.records));
      setCursors((old) => ({ ...old, [collection]: result.nextCursor }));
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The next queue page could not be loaded.'); }
  }
  async function openSupport(row: Row) {
    setSelected(row); setMessages([]);
    try { const result = await callApi<{ messages: Row[] }>('getSupportConversation', { id: row.id }); setMessages(result.messages); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Support conversation could not be opened.'); }
  }
  async function sendReply(event: FormEvent) {
    event.preventDefault(); if (!selected) return; setBusy(true);
    try { await callApi('replySupportConversation', { id: selected.id, message: reply }); setReply(''); toast('Private reply sent to the host.'); await openSupport(selected); await refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Reply failed.'); }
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
    <Card><h2>Private host support</h2><p className="muted small">Only administrators and the host supervisor who opened each conversation can read it.</p>{supports.length ? supports.map((row) => <div className="activity-row" key={row.id}><button type="button" className="admin-nav__link" onClick={() => void openSupport(row)}><strong>{str(row.subject)}</strong></button><span className="muted small">Host {str(row.hostUid)} · {str(row.status)} · Updated {date(row.updatedAt)}</span></div>) : <EmptyState title="No support conversations">Private host requests will appear here.</EmptyState>}{selected && <div className="section"><h3>{str(selected.subject)}</h3><div className="stack">{messages.map((m) => <p className="notice-card" key={m.id}><strong>{str(m.senderRole) === 'platformAdmin' ? 'Administrator' : 'Host'}</strong><br />{str(m.message)}</p>)}</div><form className="form-stack" onSubmit={sendReply}><label>Private reply<textarea required maxLength={4000} rows={3} value={reply} onChange={(e) => setReply(e.target.value)} /></label><Button type="submit" disabled={busy}>Reply to host</Button></form></div>}{cursors.supportConversations && <Button size="small" variant="secondary" onClick={() => void loadMore('supportConversations')}>Load older conversations</Button>}</Card>
    <Card><h2>Host placement change requests</h2><p className="muted small">Host proposals never change the live listing until you explicitly publish an approved proposal.</p>{changes.length ? changes.map((row) => <div className="activity-row" key={row.id}><strong>Listing {str(row.listingId)} · <Tag>{str(row.status)}</Tag></strong><pre className="small">{changeDescription(row)}</pre><span className="muted small">Organisation {str(row.organizationId)} · Submitted {date(row.createdAt)}</span><div className="cluster">{row.status === 'pending' && <><Button size="small" disabled={busy} onClick={() => void changeStatus(row,'approved')}>Approve proposal</Button><Button size="small" variant="secondary" disabled={busy} onClick={() => void changeStatus(row,'rejected')}>Reject</Button></>}{row.status === 'approved' && <Button size="small" disabled={busy} onClick={() => void publish(row)}>Publish approved changes</Button>}</div></div>) : <EmptyState title="No placement change requests">Proposed edits to published host listings will appear here.</EmptyState>}</Card>
  </section>;
}
