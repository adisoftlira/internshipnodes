import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Button, Card, EmptyState, Tag, useToast } from '../components/ui';
import { callApi } from '../lib/api';

type Listing = { id: string; title?: string; status?: string; town?: string; region?: string };
type Conversation = { id: string; subject?: string; status?: string; lastMessage?: string };
type Message = { id: string; senderRole?: string; message?: string; createdAt?: string };
type ChangeRequest = { id: string; listingId?: string; status?: string; reviewNote?: string; createdAt?: string };
export function HostWorkflowPanels() {
  const toast = useToast();
  const [listings, setListings] = useState<Listing[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [requests, setRequests] = useState<ChangeRequest[]>([]);
  const [selected, setSelected] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [reply, setReply] = useState('');
  const [changes, setChanges] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    try {
      const [listingData, supportData, requestData] = await Promise.all([
        callApi<{ listings: Listing[] }>('getMyPublishedListings'),
        callApi<{ conversations: Conversation[] }>('getMySupportConversations'),
        callApi<{ records: ChangeRequest[] }>('getMyPlacementChangeRequests'),
      ]);
      setListings(listingData.listings); setConversations(supportData.conversations); setRequests(requestData.records);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Host workflow data could not be loaded.'); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  async function openConversation(id: string) {
    setSelected(id);
    try { const result = await callApi<{ messages: Message[] }>('getSupportConversation', { id }); setMessages(result.messages); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'The conversation could not be opened.'); }
  }
  async function startConversation(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try { const result = await callApi<{ id: string }>('createHostSupportConversation', { subject, message }); setSubject(''); setMessage(''); toast('Private support request sent.'); await refresh(); await openConversation(result.id); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Support request could not be sent.'); }
    finally { setBusy(false); }
  }
  async function sendReply(event: FormEvent) {
    event.preventDefault(); if (!selected) return; setBusy(true); setError('');
    try { await callApi('replySupportConversation', { id: selected, message: reply }); setReply(''); toast('Reply sent privately.'); await openConversation(selected); await refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Reply could not be sent.'); }
    finally { setBusy(false); }
  }
  async function requestChange(event: FormEvent<HTMLFormElement>, listingId: string) {
    event.preventDefault(); setBusy(true); setError('');
    const proposed = Object.fromEntries(Object.entries(changes).filter(([, value]) => value.trim()));
    try { await callApi('createPlacementChangeRequest', { listingId, changes: proposed }); toast('Change request submitted for administrator review.'); setChanges({}); await refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Change request could not be submitted.'); }
    finally { setBusy(false); }
  }
  return <section className="section grid grid--wide" aria-label="Host support and listing change requests">
    <Card><p className="eyebrow">Private administrator support</p><h2 style={{ fontSize: '1.25rem' }}>Support conversations</h2><p className="muted small">Only your supervisor account and platform administrators can read these messages.</p>
      <form className="form-stack" onSubmit={startConversation}><label>Subject<input required maxLength={140} value={subject} onChange={(e) => setSubject(e.target.value)} /></label><label>Message<textarea required rows={3} maxLength={4000} value={message} onChange={(e) => setMessage(e.target.value)} /></label><Button type="submit" disabled={busy}>Start private conversation</Button></form>
      <div className="section">{conversations.length ? conversations.map((item) => <button className="admin-nav__link" key={item.id} type="button" onClick={() => void openConversation(item.id)}><strong>{item.subject}</strong> · <Tag tone={item.status === 'waitingForHost' ? 'accent' : 'neutral'}>{item.status || 'open'}</Tag></button>) : <EmptyState title="No support messages yet">Your private host conversations will appear here.</EmptyState>}</div>
      {selected && <div className="section" aria-label="Selected support conversation"><h3>{conversations.find((item) => item.id === selected)?.subject}</h3><div className="stack">{messages.map((item) => <p className="notice-card" key={item.id}><strong>{item.senderRole === 'platformAdmin' ? 'Administrator' : 'You'}</strong><br />{item.message}</p>)}</div><form className="form-stack" onSubmit={sendReply}><label>Reply<textarea required rows={2} maxLength={4000} value={reply} onChange={(e) => setReply(e.target.value)} /></label><Button type="submit" disabled={busy}>Send reply</Button></form></div>}
    </Card>
    <Card><p className="eyebrow">Published listing updates</p><h2 style={{ fontSize: '1.25rem' }}>Request a listing change</h2><p className="muted small">This submits a proposal only. The public listing remains unchanged unless an administrator approves and separately publishes it.</p>
      {listings.length ? listings.map((listing) => <form className="form-stack section" key={listing.id} onSubmit={(event) => void requestChange(event, listing.id)}><h3>{listing.title || 'Published placement'} <span className="muted small">({listing.town || '—'}, {listing.region || '—'})</span></h3><label>Proposed title<input maxLength={180} value={changes.title ?? ''} onChange={(e) => setChanges({ ...changes, title: e.target.value })} /></label><label>Proposed description<textarea rows={3} maxLength={2000} value={changes.description ?? ''} onChange={(e) => setChanges({ ...changes, description: e.target.value })} /></label><label>Proposed requirements<textarea rows={2} maxLength={2000} value={changes.requirements ?? ''} onChange={(e) => setChanges({ ...changes, requirements: e.target.value })} /></label><Button type="submit" disabled={busy}>Submit change request</Button></form>) : <EmptyState title="No published listings">Published listings belonging to your verified organisation will appear here.</EmptyState>}
      {requests.length > 0 && <div className="section"><h3>Your request history</h3>{requests.map((item) => <p className="activity-row" key={item.id}>Listing {item.listingId} · <Tag>{item.status || 'pending'}</Tag>{item.reviewNote && <span className="muted small">{item.reviewNote}</span>}</p>)}</div>}
    </Card>
    {error && <p className="form-alert" role="alert">{error}</p>}
  </section>;
}
