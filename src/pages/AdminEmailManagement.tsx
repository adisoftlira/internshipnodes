import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Button, Card, EmptyState, MetricCard, Tag } from '../components/ui';
import { callApi } from '../lib/api';

type Template = { id: string; templateKey: string; version: number; categoryKey: string; displayName: string; subject: string; status: string };
type Activity = { id: string; recipientMask: string; subject: string; status: string; failureCode?: string | null; safeFailureMessage?: string | null; requestedAt: string; sentAt?: string | null; deliveredAt?: string | null };
type ActivityResponse = { records: Activity[]; total: number; page: number; pageSize: number };
type ProviderStatus = { status: 'connected' | 'needs_attention'; senderEmail: string | null; lastCheckedAt: string };
type Metrics = { totalSent: number; delivered: number; failed: number; pending: number; suppressed: number };
const dateLabel = (value: unknown) => value ? new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(String(value))) : '—';
const statusLabel = (status: string) => ({ sending: 'Sending', sent: 'Sent', delivered: 'Delivered', failed: 'Failed', suppressed: 'Suppressed' }[status] ?? status);
const statusTone = (status: string) => status === 'sent' || status === 'delivered' ? 'success' : status === 'failed' || status === 'suppressed' ? 'warning' : 'neutral';

export function AdminEmailManagement() {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [activity, setActivity] = useState<ActivityResponse>({ records: [], total: 0, page: 1, pageSize: 25 });
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [provider, setProvider] = useState<ProviderStatus | null>(null);
  const [recipientEmail, setRecipientEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [refreshingProvider, setRefreshingProvider] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const load = useCallback(async (page = 1, status = statusFilter) => {
    setLoading(true); setError('');
    try {
      const [templateResult, activityResult, dashboard, providerResult] = await Promise.all([
        callApi<{ templates: Template[] }>('listAutomatedEmailTemplates'),
        callApi<ActivityResponse>('listEmailActivity', { page, pageSize: 25, status }),
        callApi<Metrics>('getEmailAdminDashboard'),
        callApi<ProviderStatus>('getEmailProviderStatus'),
      ]);
      setTemplates(templateResult.templates ?? []); setActivity(activityResult); setMetrics(dashboard); setProvider(providerResult);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Email workspace could not be loaded.'); }
    finally { setLoading(false); }
  }, [statusFilter]);
  useEffect(() => { void load(); }, [load]);

  async function refreshProvider() {
    setRefreshingProvider(true); setError('');
    try { setProvider(await callApi<ProviderStatus>('getEmailProviderStatus')); setNotice('Provider status refreshed.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Provider status is temporarily unavailable.'); }
    finally { setRefreshingProvider(false); }
  }
  async function sendEmail(event: FormEvent) {
    event.preventDefault(); setSending(true); setError(''); setNotice('');
    try {
      const result = await callApi<{ accepted: boolean; activity: Activity }>('sendOneOffEmail', { recipientEmail, subject, message, templateId: templateId || undefined, idempotencyKey });
      setNotice(result.accepted ? 'Email accepted by the provider. Check Email activity for status updates.' : 'Email was recorded as failed. Review the safe explanation in Email activity.');
      setRecipientEmail(''); setSubject(''); setMessage(''); setTemplateId(''); setIdempotencyKey(crypto.randomUUID());
      await load(1);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The email could not be sent.'); }
    finally { setSending(false); }
  }
  const pageCount = Math.max(1, Math.ceil(activity.total / activity.pageSize));
  return <section className="stack email-admin" aria-labelledby="email-admin-heading">
    <div className="section-heading"><div><span className="k">Protected administrator workspace</span><h2 id="email-admin-heading">Email management</h2><p className="muted small">Choose who to email and what to say. Templates, Brevo authentication, delivery tracking, retries, and audit logging stay in the background.</p></div><Tag tone="accent">Platform admin only</Tag></div>
    {error && <Card role="alert" className="form-alert"><strong>Email management error</strong><p>{error}</p><Button size="small" onClick={() => void load(activity.page)}>Try again</Button></Card>}
    {notice && <p role="status" className="form-hint">{notice}</p>}
    {loading && <p role="status" className="form-hint">Loading email activity…</p>}

    <Card className="stack" aria-labelledby="send-email-heading"><div><span className="k">Primary task</span><h3 id="send-email-heading">Send an email</h3><p className="muted small">One recipient per message. No campaigns, bulk recipients, hidden BCC, or provider credentials are exposed here.</p></div>
      <form className="form-stack" onSubmit={sendEmail}><label>Recipient email<input required type="email" maxLength={320} value={recipientEmail} onChange={(event) => setRecipientEmail(event.target.value)} placeholder="person@example.org" autoComplete="off" /></label><div className="form-row"><label>Subject<input required maxLength={180} value={subject} onChange={(event) => setSubject(event.target.value.replace(/[\r\n]/g, ''))} /></label><label>Saved template <span className="muted small">(optional)</span><select value={templateId} onChange={(event) => setTemplateId(event.target.value)}><option value="">No template — write a one-off message</option>{templates.filter((item) => item.status === 'active').map((item) => <option key={item.id} value={item.id}>{item.displayName} · v{item.version}</option>)}</select></label></div><label>Message<textarea required rows={10} maxLength={100000} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Write the message you want the recipient to receive." /></label><p className="form-hint">Your message is validated server-side, sent through the existing Brevo HTTPS integration, and recorded with a retry-safe idempotency key.</p><Button type="submit" variant="primary" disabled={sending || !recipientEmail || !subject.trim() || !message.trim()}>{sending ? 'Sending…' : 'Send an email'}</Button></form>
    </Card>

    <Card className="stack" aria-labelledby="provider-status-heading"><div className="cluster cluster--between"><div><h3 id="provider-status-heading">Provider status</h3><p className="muted small">Compact health information only. Secrets, raw Brevo responses, stack traces, and message bodies are never shown.</p></div><Button size="small" variant="secondary" disabled={refreshingProvider} onClick={() => void refreshProvider()}>{refreshingProvider ? 'Refreshing…' : 'Refresh status'}</Button></div>{provider ? <div className="grid grid--three"><MetricCard label="Connection" value={provider.status === 'connected' ? 'Connected' : 'Needs attention'} /><MetricCard label="Sender email" value={provider.senderEmail || 'Not available'} /><MetricCard label="Last checked" value={dateLabel(provider.lastCheckedAt)} /></div> : <p className="form-hint">Provider status is loading…</p>}</Card>

    <Card className="stack" aria-labelledby="email-activity-heading"><div className="cluster cluster--between"><div><h3 id="email-activity-heading">Email activity</h3><p className="muted small">Safe, masked activity for one-off messages. Statuses distinguish Sending, Sent, Delivered, Failed, and Suppressed.</p></div><label className="small">Status<select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); void load(1, event.target.value); }}><option value="">All activity</option>{['sending', 'sent', 'delivered', 'failed', 'suppressed'].map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}</select></label></div>{activity.records.length ? <><div className="table-wrap"><table><thead><tr><th>Recipient</th><th>Subject</th><th>Status</th><th>Requested</th><th>Explanation / action</th></tr></thead><tbody>{activity.records.map((item) => <tr key={item.id}><td><strong>{item.recipientMask}</strong></td><td>{item.subject}</td><td><Tag tone={statusTone(item.status)}>{statusLabel(item.status)}</Tag></td><td>{dateLabel(item.requestedAt)}</td><td>{item.status === 'failed' ? <><span>{item.safeFailureMessage || 'The message was not sent.'}</span>{item.failureCode && <><br /><span className="muted small">Reference: {item.failureCode}</span></>}</> : item.status === 'sent' ? <span className="muted small">Accepted by provider; final delivery may update later.</span> : <span className="muted small">No action required.</span>}</td></tr>)}</tbody></table></div><div className="cluster cluster--between"><span className="muted small">{activity.total} messages · page {activity.page} of {pageCount}</span><div className="cluster"><Button size="small" variant="secondary" disabled={activity.page <= 1 || loading} onClick={() => void load(activity.page - 1)}>Previous</Button><Button size="small" variant="secondary" disabled={activity.page >= pageCount || loading} onClick={() => void load(activity.page + 1)}>Next</Button></div></div></> : !loading && <EmptyState title="No email activity">Sent one-off messages will appear here with masked recipients.</EmptyState>}</Card>

    <Card className="stack"><div className="cluster cluster--between"><div><h3>Automated emails</h3><p className="muted small">Event-driven application, placement, institution, and platform notifications use required templates and preserve version history and category eligibility.</p></div><Tag tone="accent">Template required</Tag></div><div className="table-wrap"><table><thead><tr><th>Template</th><th>Category</th><th>Version</th><th>Status</th></tr></thead><tbody>{templates.slice(0, 12).map((item) => <tr key={item.id}><td>{item.displayName}<br /><span className="muted small">{item.templateKey}</span></td><td>{item.categoryKey}</td><td>v{item.version}</td><td><Tag tone={item.status === 'active' ? 'success' : 'neutral'}>{item.status}</Tag></td></tr>)}</tbody></table></div><p className="form-hint">Missing or stale template references are surfaced as safe activity failures and are not silently rewritten. Historical records remain unchanged.</p></Card>

    <Card className="stack"><button type="button" className="button button--quiet" onClick={() => setAdvancedOpen(!advancedOpen)} aria-expanded={advancedOpen}><strong>Advanced operations</strong> <span className="muted small">{advancedOpen ? 'Hide' : 'Show'} queue processing, restricted retries, categories, subscribers, and diagnostics</span></button>{advancedOpen && <div className="stack"><p className="muted small">These controls are intentionally separate from normal sending. Administrators do not need to understand SMTP, queues, Edge Functions, provider IDs, or template keys for everyday work.</p><div className="cluster"><Button size="small" variant="secondary" onClick={() => void callApi('queueEmailTest')}>Queue administrator test</Button><Button size="small" variant="secondary" onClick={() => void callApi('processEmailDeliveries', { limit: 1 })}>Process queued email</Button><Button size="small" variant="secondary" onClick={() => void callApi('getEmailDeliveryDiagnostics')}>Refresh diagnostics</Button></div><p className="form-hint">Email Provider Diagnostics and low-level retry controls remain restricted to this advanced area.</p></div>}</Card>
    {metrics && <div className="grid grid--five"><MetricCard label="Sent" value={metrics.totalSent} /><MetricCard label="Delivered" value={metrics.delivered} /><MetricCard label="Failed" value={metrics.failed} /><MetricCard label="Pending" value={metrics.pending} /><MetricCard label="Suppressed" value={metrics.suppressed} /></div>}
  </section>;
}
