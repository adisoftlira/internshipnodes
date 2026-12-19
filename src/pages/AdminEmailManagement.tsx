import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Button, Card, EmptyState, MetricCard, Tag } from '../components/ui';
import { callApi } from '../lib/api';

type Area = 'send' | 'automated' | 'campaigns' | 'activity';
type Template = { id: string; templateKey: string; version: number; categoryKey: string; displayName: string; subject: string; status: 'draft' | 'active' | 'archived'; metadata?: Record<string, unknown> };
type Category = { categoryKey: string; displayName: string; categoryType: 'optional' | 'transactional' | 'security'; eligibleRoles: string[]; enabled: boolean };
type Campaign = { id: string; campaignKey: string; displayName: string; categoryKey: string; templateId: string | null; targetRoles: string[]; includeNewsletterSubscribers: boolean; status: string; scheduledAt?: string | null; metadata?: Record<string, unknown>; approvedBy?: string | null; approvedAt?: string | null; createdAt?: string };
type AutomationEvent = { eventKey: string; categoryKey: string; source: string; templateKey: string; templateExists: boolean; activeVersion: number | null; requiredVariables: string[]; enabled: boolean; status: string; lastAttemptAt?: string | null; lastSuccessAt?: string | null; lastFailureAt?: string | null };
type Activity = { id: string; recipientMask: string; subject?: string; label: string; source: string; status: string; failureCode?: string | null; safeFailureMessage?: string | null; timestamp: string; lastAttemptAt?: string | null; processingStartedAt?: string | null; staleProcessing?: boolean; deliveredAt?: string | null };
type ActivityResponse = { records: Activity[]; total: number; totalAvailable?: number; page: number; pageSize: number; hasMore?: boolean; windowLimited?: boolean };
type ProviderStatus = { status: 'connected' | 'needs_attention'; senderEmail: string | null; lastCheckedAt: string };
type Metrics = { totalSent: number; delivered: number; failed: number; pending: number; suppressed: number };
type CampaignPreview = { previewOnly: true; emailsSent: 0; campaignId: string; recipientCount: number; audience: { accountRecipients: number; confirmedNewsletterRecipients: number }; subject: string; bodyText: string; campaign: { name: string; status: string; category: string } };

const roles = [
  ['student', 'Students'], ['hostSupervisor', 'Host supervisors'], ['universityCoordinator', 'University coordinators'],
  ['institutionAdmin', 'Institution administrators'], ['platformAdmin', 'Platform administrators'],
] as const;
const dateLabel = (value: unknown) => value ? new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(String(value))) : '—';
const statusLabel = (status: string) => ({ sending: 'Sending', processing: 'In progress', queued: 'Scheduled', sent: 'Accepted by provider', delivered: 'Delivered', failed: 'Failed', suppressed: 'Suppressed', cancelled: 'Cancelled', not_tested: 'Not tested', needs_template: 'Needs template', missing_variables: 'Missing variables', failed_recently: 'Failed recently', disabled: 'Disabled', healthy: 'Healthy', externally_managed: 'Externally managed' }[status] ?? status);
const statusTone = (status: string) => ['sent', 'delivered', 'healthy', 'connected'].includes(status) ? 'success' : ['failed', 'failed_recently', 'suppressed', 'needs_template', 'missing_variables', 'needs_attention'].includes(status) ? 'warning' : 'neutral';
const slugify = (value: string) => value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);

export function AdminEmailManagement() {
  const [area, setArea] = useState<Area>('send');
  const [templates, setTemplates] = useState<Template[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [events, setEvents] = useState<AutomationEvent[]>([]);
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
  const [oneOffPending, setOneOffPending] = useState(false);
  const [refreshingProvider, setRefreshingProvider] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [sendPreviewOpen, setSendPreviewOpen] = useState(false);
  const [validation, setValidation] = useState<{ dryRun: boolean; emailsSent: number; summary: { totalEvents: number; passed: number; needsAttention: number; externallyManaged: number }; provider: { status: string; senderEmail: string | null }; checks: AutomationEvent[] } | null>(null);
  const [templatePreview, setTemplatePreview] = useState<{ templateKey: string; version: number; subject: string; bodyText: string } | null>(null);
  const [campaignName, setCampaignName] = useState('');
  const [campaignKey, setCampaignKey] = useState('');
  const [campaignCategory, setCampaignCategory] = useState('weekly_placement_updates');
  const [campaignTemplateId, setCampaignTemplateId] = useState('');
  const [campaignRoles, setCampaignRoles] = useState<string[]>([]);
  const [includeNewsletter, setIncludeNewsletter] = useState(false);
  const [campaignSubject, setCampaignSubject] = useState('');
  const [campaignBody, setCampaignBody] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [editingCampaignId, setEditingCampaignId] = useState('');
  const [campaignPreview, setCampaignPreview] = useState<CampaignPreview | null>(null);
  const [campaignBusy, setCampaignBusy] = useState(false);
  const [templateKey, setTemplateKey] = useState('');
  const [templateCategory, setTemplateCategory] = useState('account_transactional');
  const [templateName, setTemplateName] = useState('');
  const [templateSubject, setTemplateSubject] = useState('');
  const [templateBody, setTemplateBody] = useState('');
  const [advancedMessage, setAdvancedMessage] = useState('');
  const [selfTestConfirm, setSelfTestConfirm] = useState(false);
  const [staleDeliveryToReview, setStaleDeliveryToReview] = useState<Activity | null>(null);
  const [staleOneOffToReview, setStaleOneOffToReview] = useState<Activity | null>(null);
  const [providerNonAcceptanceConfirmed, setProviderNonAcceptanceConfirmed] = useState(false);
  const [oneOffNonAcceptanceConfirmed, setOneOffNonAcceptanceConfirmed] = useState(false);

  const load = useCallback(async (page = 1, status = statusFilter) => {
    setLoading(true); setError('');
    try {
      const [configuration, activityResult, dashboard, providerResult, health] = await Promise.all([
        callApi<{ categories: Category[]; templates: Template[]; campaigns: Campaign[] }>('getEmailSystemConfiguration'),
        callApi<ActivityResponse>('listEmailActivity', { page, pageSize: 25, status }),
        callApi<Metrics>('getEmailAdminDashboard'),
        callApi<ProviderStatus>('getEmailProviderStatus'),
        callApi<{ events: AutomationEvent[] }>('getEmailAutomationHealth'),
      ]);
      setCategories(configuration.categories ?? []); setTemplates(configuration.templates ?? []); setCampaigns(configuration.campaigns ?? []);
      setActivity(activityResult); setMetrics(dashboard); setProvider(providerResult); setEvents(health.events ?? []);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Email workspace could not be loaded.'); }
    finally { setLoading(false); }
  }, [statusFilter]);
  useEffect(() => { void load(); }, [load]);

  const activeTemplates = useMemo(() => templates.filter((item) => item.status === 'active'), [templates]);
  const optionalCategories = useMemo(() => categories.filter((category) => category.categoryType === 'optional' && category.enabled), [categories]);
  const templatesById = useMemo(() => new Map(templates.map((item) => [item.id, item])), [templates]);

  async function refreshProvider() {
    setRefreshingProvider(true); setError('');
    try { setProvider(await callApi<ProviderStatus>('getEmailProviderStatus')); setNotice('Provider status refreshed.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Provider status is temporarily unavailable.'); }
    finally { setRefreshingProvider(false); }
  }
  async function sendOneOff(event: FormEvent) {
    event.preventDefault();
    if (!sendPreviewOpen) { setSendPreviewOpen(true); setNotice('Review the recipient and final message before confirming delivery.'); return; }
    setSending(true); setError(''); setNotice('');
    try {
      const result = await callApi<{ accepted: boolean; pendingReconciliation?: boolean; activity: Activity }>('sendOneOffEmail', { recipientEmail, subject, message, templateId: templateId || undefined, idempotencyKey });
      if (result.pendingReconciliation) {
        setOneOffPending(true);
        setNotice(result.accepted ? 'The provider accepted this request, but its activity is still reconciling. The original request key is retained; use Check existing request status and do not start a new send.' : 'The provider outcome is uncertain. The original request key is retained; use Check existing request status and do not start a new send.');
        await load(1, statusFilter);
        return;
      }
      setOneOffPending(false);
      setNotice(result.accepted ? 'Email accepted by the provider. Follow its masked status in Email activity and health.' : 'The message was recorded as failed. Review the safe explanation in Email activity.');
      setRecipientEmail(''); setSubject(''); setMessage(''); setTemplateId(''); setIdempotencyKey(crypto.randomUUID()); setSendPreviewOpen(false);
      await load(1, statusFilter);
    } catch (cause) {
      if (cause instanceof Error && !('status' in cause)) {
        setOneOffPending(true);
        setNotice('The request outcome is unknown. Its original details and idempotency key are locked; check the existing request before starting any new send.');
      }
      setError(cause instanceof Error ? cause.message : 'The email could not be sent.');
    }
    finally { setSending(false); }
  }
  async function validateAutomation() {
    setError(''); setNotice('');
    try { const result = await callApi<typeof validation>('validateEmailAutomationSetup'); if (result) { setValidation(result); setEvents(result.checks); setNotice(`Dry-run complete. ${result.emailsSent} emails sent.`); } }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Automation validation could not be completed.'); }
  }
  async function previewTemplate(item: Template) {
    setError('');
    try { setTemplatePreview(await callApi('previewEmailTemplate', { id: item.id, sampleTitle: 'Sample notification', sampleMessage: 'This is sample content. No email will be sent.' })); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Template preview could not be loaded.'); }
  }
  async function changeTemplateStatus(item: Template, status: Template['status']) {
    setError(''); setNotice('');
    try { await callApi('setEmailTemplateStatus', { id: item.id, status }); setNotice(`Template ${item.templateKey} is now ${status}.`); await load(activity.page, statusFilter); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Template status could not be changed.'); }
  }
  async function createTemplate(event: FormEvent) {
    event.preventDefault(); setError(''); setNotice('');
    try {
      const version = Math.max(0, ...templates.filter((item) => item.templateKey === templateKey).map((item) => item.version)) + 1;
      await callApi('upsertEmailTemplate', { templateKey, version, categoryKey: templateCategory, displayName: templateName, subject: templateSubject, status: 'draft', metadata: { renderer: 'notification-v1', textBody: templateBody } });
      setTemplateName(''); setTemplateSubject(''); setTemplateBody(''); setNotice(`Draft template version ${version} saved. Activate it only after review.`); await load(activity.page, statusFilter);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Template draft could not be saved.'); }
  }
  function startCampaignEdit(campaign: Campaign) {
    setEditingCampaignId(campaign.id); setCampaignName(campaign.displayName); setCampaignKey(campaign.campaignKey); setCampaignCategory(campaign.categoryKey);
    setCampaignTemplateId(campaign.templateId ?? ''); setCampaignRoles(campaign.targetRoles ?? []); setIncludeNewsletter(campaign.includeNewsletterSubscribers);
    const metadata = campaign.metadata ?? {}; setCampaignSubject(String(metadata.subject ?? '')); setCampaignBody(String(metadata.textBody ?? metadata.body ?? ''));
    setScheduledAt(campaign.scheduledAt ? new Date(campaign.scheduledAt).toISOString().slice(0, 16) : ''); setCampaignPreview(null);
    setArea('campaigns');
  }
  async function saveCampaign(event: FormEvent) {
    event.preventDefault(); setCampaignBusy(true); setError(''); setNotice(''); setCampaignPreview(null);
    try {
      const scheduledIso = scheduledAt ? new Date(scheduledAt).toISOString() : undefined;
      const result = await callApi<{ campaign: Campaign }>('upsertEmailCampaign', {
        ...(editingCampaignId ? { id: editingCampaignId } : {}), campaignKey: campaignKey || slugify(campaignName), displayName: campaignName,
        categoryKey: campaignCategory, templateId: campaignTemplateId || null, targetRoles: campaignRoles,
        includeNewsletterSubscribers: includeNewsletter, scheduledAt: scheduledIso, status: scheduledIso ? 'scheduled' : 'draft',
        metadata: { subject: campaignSubject || campaignName, textBody: campaignBody },
      });
      setEditingCampaignId(result.campaign.id); setNotice('Campaign draft saved. It cannot be delivered until the approval step and explicit launch confirmation are complete.'); await load(activity.page, statusFilter);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Campaign draft could not be saved.'); }
    finally { setCampaignBusy(false); }
  }
  async function reviewCampaign(campaign: Campaign, decision: 'submit' | 'approve' | 'cancel') {
    setCampaignBusy(true); setError(''); setNotice(''); setCampaignPreview(null);
    try { await callApi('reviewEmailCampaign', { id: campaign.id, decision }); setNotice(decision === 'submit' ? 'Campaign submitted for approval.' : decision === 'approve' ? 'Campaign approval recorded. It is still not delivered until launch is separately confirmed.' : 'Campaign cancelled.'); await load(activity.page, statusFilter); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Campaign review action could not be completed.'); }
    finally { setCampaignBusy(false); }
  }
  async function previewCampaign(campaign: Campaign) {
    setCampaignBusy(true); setError(''); setCampaignPreview(null);
    try { setCampaignPreview(await callApi<CampaignPreview>('previewEmailCampaign', { id: campaign.id })); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Campaign audience preview could not be loaded.'); }
    finally { setCampaignBusy(false); }
  }
  async function launchCampaign() {
    if (!campaignPreview) return;
    setCampaignBusy(true); setError(''); setNotice('');
    try {
      const result = await callApi<{ recipientCount: number }>('launchEmailCampaign', { id: campaignPreview.campaignId, expectedRecipientCount: campaignPreview.recipientCount });
      setNotice(`Campaign approved and queued for ${result.recipientCount} eligible recipients. Delivery will be tracked in Email activity and health.`); setCampaignPreview(null); await load(1, statusFilter);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Campaign was not queued. Review its current audience and approval state.'); }
    finally { setCampaignBusy(false); }
  }
  async function retryDelivery(item: Activity) {
    if (!item.id.startsWith('delivery:')) return;
    setError(''); setNotice('');
    try { await callApi('requestEmailDeliveryRetry', { deliveryId: item.id.slice('delivery:'.length) }); setNotice('The failed delivery was returned to the managed queue.'); await load(activity.page, statusFilter); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'This delivery could not be retried.'); }
  }
  async function resolveStaleDelivery() {
    if (!staleDeliveryToReview || !providerNonAcceptanceConfirmed || !staleDeliveryToReview.id.startsWith('delivery:')) return;
    setError(''); setNotice('');
    try {
      await callApi('resolveStaleEmailDelivery', { deliveryId: staleDeliveryToReview.id.slice('delivery:'.length), confirmProviderDidNotAccept: true });
      setNotice('Stale delivery marked failed after your provider-status confirmation. A retry remains a separate explicit action.');
      setStaleDeliveryToReview(null); setProviderNonAcceptanceConfirmed(false); await load(activity.page, statusFilter);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The stale delivery could not be reconciled.'); }
  }
  async function resolveStaleOneOff() {
    if (!staleOneOffToReview || !oneOffNonAcceptanceConfirmed) return;
    setError(''); setNotice('');
    try {
      await callApi('resolveStaleOneOffEmail', { id: staleOneOffToReview.id, confirmProviderDidNotAccept: true });
      setNotice('One-off request marked failed after your provider-status confirmation. Create any new message as a separate reviewed action.');
      setStaleOneOffToReview(null); setOneOffNonAcceptanceConfirmed(false); await load(activity.page, statusFilter);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The one-off request could not be reconciled.'); }
  }
  async function inspectAdvanced() {
    setAdvancedMessage('');
    try { const result = await callApi<{ deliveryCounts?: Record<string, number>; provider?: { configured?: boolean; apiReachability?: string } }>('getEmailDeliveryDiagnostics'); setAdvancedMessage(`Diagnostics refreshed. ${result.deliveryCounts?.queued ?? 0} queued, ${result.deliveryCounts?.processing ?? 0} processing, ${result.deliveryCounts?.failed ?? 0} failed. Raw provider diagnostics are not displayed here.`); }
    catch (cause) { setAdvancedMessage(cause instanceof Error ? cause.message : 'Diagnostics are unavailable.'); }
  }
  async function processOneDelivery() {
    setAdvancedMessage('');
    try { const result = await callApi<{ selected?: number; sent?: number; failed?: number; suppressed?: number; uncertain?: number }>('processEmailDeliveries', { limit: 1 }); setAdvancedMessage(`One bounded worker pass completed: ${result.selected ?? 0} selected, ${result.sent ?? 0} accepted, ${result.failed ?? 0} failed, ${result.suppressed ?? 0} suppressed, ${result.uncertain ?? 0} outcome(s) requiring provider review.`); await load(activity.page, statusFilter); }
    catch (cause) { setAdvancedMessage(cause instanceof Error ? cause.message : 'The worker could not process a delivery.'); }
  }
  async function runSelfTest() {
    if (!selfTestConfirm) { setSelfTestConfirm(true); return; }
    setSelfTestConfirm(false); setAdvancedMessage('Sending one controlled test only to the signed-in administrator’s verified profile address…');
    try {
      const result = await callApi<{ accepted: boolean; status: string; recipientMask: string; providerMessageId?: string | null; failureSource?: string | null; safeFailureMessage?: string | null }>('verifyOwnEmailDelivery');
      setAdvancedMessage(result.accepted ? `Provider accepted one self-addressed test to ${result.recipientMask}. Provider reference: ${result.providerMessageId ?? 'not returned'}.` : `${result.failureSource === 'provider' ? 'Provider-side' : 'Application-side'} failure for ${result.recipientMask}: ${result.safeFailureMessage ?? result.status}`);
      await load(1, statusFilter);
    } catch (cause) { setAdvancedMessage(cause instanceof Error ? cause.message : 'The controlled self-test could not be completed.'); }
  }

  const pageCount = Math.max(1, Math.ceil(activity.total / activity.pageSize));
  const currentCampaignCategory = categories.find((category) => category.categoryKey === campaignCategory);
  const navItems: { key: Area; label: string; description: string }[] = [
    { key: 'send', label: 'Send an email', description: 'One recipient, reviewed before delivery' },
    { key: 'automated', label: 'Automated emails', description: 'Event and template health' },
    { key: 'campaigns', label: 'Newsletters and campaigns', description: 'Consent, review, schedules' },
    { key: 'activity', label: 'Email activity and health', description: 'Masked delivery tracking' },
  ];

  return <section className="stack email-admin" aria-labelledby="email-admin-heading">
    <div className="section-heading"><div><span className="k">Protected administrator workspace</span><h2 id="email-admin-heading">Email management</h2><p className="muted small">Choose the audience and message. The system applies authorization, consent, templates, provider authentication, delivery tracking, and audit controls.</p></div><Tag tone="accent">Platform admin only</Tag></div>
    {error && <Card role="alert" className="form-alert"><strong>Email management needs attention</strong><p>{error}</p><Button size="small" onClick={() => void load(activity.page, statusFilter)}>Refresh workspace</Button></Card>}
    {notice && <p role="status" className="form-hint">{notice}</p>}
    {loading && <p role="status" className="form-hint">Loading email workspace…</p>}

    <nav className="cluster" aria-label="Email management areas">{navItems.map((item) => <Button key={item.key} type="button" variant={area === item.key ? 'primary' : 'secondary'} onClick={() => { setArea(item.key); setError(''); setNotice(''); }}>{item.label}</Button>)}</nav>
    <p className="muted small">{navItems.find((item) => item.key === area)?.description}</p>

    {area === 'send' && <div className="stack">
      <Card className="stack" aria-labelledby="send-email-heading"><div><span className="k">Primary task</span><h3 id="send-email-heading">Send an email</h3><p className="muted small">One recipient per message. No comma-separated recipients, CC/BCC, or campaign behavior.</p></div>
        <form className="form-stack" onSubmit={sendOneOff}>
          <label>Recipient email<input required type="email" maxLength={320} disabled={oneOffPending} value={recipientEmail} onChange={(event) => setRecipientEmail(event.target.value)} placeholder="person@example.org" autoComplete="off" /></label>
          <div className="form-row"><label>Subject<input required maxLength={180} disabled={oneOffPending} value={subject} onChange={(event) => setSubject(event.target.value.replace(/[\r\n]/g, ''))} /></label><label>Saved template <span className="muted small">(optional)</span><select disabled={oneOffPending} value={templateId} onChange={(event) => setTemplateId(event.target.value)}><option value="">No template — write a one-off message</option>{activeTemplates.map((item) => <option key={item.id} value={item.id}>{item.displayName} · v{item.version}</option>)}</select></label></div>
          <label>Message<textarea required rows={9} maxLength={100000} disabled={oneOffPending} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Write the message you want the recipient to receive." /></label>
          <p className="form-hint">The message is validated and delivered through the server-side Brevo HTTPS integration. Active suppressions are enforced. Review is required before the send request.</p>
          {!sendPreviewOpen ? <Button type="submit" variant="primary" disabled={sending || oneOffPending || !recipientEmail || !subject.trim() || !message.trim()}>Review message</Button> : <Card className="stack" aria-label="Final one-off email preview"><div><h4>Confirm one-off email</h4><p><strong>To:</strong> {recipientEmail}</p><p><strong>Subject:</strong> {templateId ? (templatesById.get(templateId)?.subject ?? subject).replaceAll('{{title}}', subject).replaceAll('{{message}}', message) : subject}</p><p><strong>Template:</strong> {templateId ? `${templatesById.get(templateId)?.displayName ?? 'Saved template'} · v${templatesById.get(templateId)?.version ?? ''}` : 'None — direct one-off message'}</p></div><pre className="email-preview-text">{templateId ? String(templatesById.get(templateId)?.metadata?.textBody ?? message).replaceAll('{{title}}', subject).replaceAll('{{message}}', message) : message}</pre><p className="form-hint">This preview is rendered as plain text. It does not execute HTML or send until you confirm.</p>{oneOffPending && <p className="form-hint" role="status">This reuses the original idempotency key and only checks the existing request; it cannot create a second send.</p>}<div className="cluster"><Button type="button" variant="secondary" disabled={sending || oneOffPending} onClick={() => setSendPreviewOpen(false)}>Back to edit</Button><Button type="submit" variant="primary" disabled={sending}>{sending ? 'Checking…' : oneOffPending ? 'Check existing request status' : 'Confirm and send one email'}</Button></div></Card>}
        </form>
      </Card>
    </div>}

    {area === 'automated' && <div className="stack">
      <Card className="stack"><div className="cluster cluster--between"><div><h3>Automated email health</h3><p className="muted small">Every known application event is listed with its category, template, required data, and recent outcomes. Validation is a dry run and sends no mail.</p></div><Button type="button" variant="primary" onClick={() => void validateAutomation()}>Validate automation setup</Button></div>
        {validation && <Card className="stack" role="status"><strong>Dry-run completed · {validation.emailsSent} emails sent</strong><div className="grid grid--three"><MetricCard label="Events checked" value={validation.summary.totalEvents} /><MetricCard label="Needs attention" value={validation.summary.needsAttention} /><MetricCard label="Externally managed" value={validation.summary.externallyManaged} /></div><p>Provider: {statusLabel(validation.provider.status)}{validation.provider.senderEmail ? ` · ${validation.provider.senderEmail}` : ''}. Queue and recipient-rule checks are non-sending configuration checks.</p></Card>}
        <div className="table-wrap"><table><thead><tr><th>Event</th><th>Category</th><th>Template / active version</th><th>Required variables</th><th>Status</th><th>Last attempt / success / failure</th></tr></thead><tbody>{events.map((item) => <tr key={`${item.eventKey}:${item.categoryKey}`}><td><strong>{item.eventKey}</strong><br /><span className="muted small">{item.source}</span></td><td>{item.categoryKey}</td><td>{item.templateKey}{item.activeVersion ? ` · v${item.activeVersion}` : ' · no active version'}</td><td>{item.requiredVariables.join(', ') || 'None'}</td><td><Tag tone={statusTone(item.status)}>{statusLabel(item.status)}</Tag></td><td><span className="small">Attempt: {dateLabel(item.lastAttemptAt)}<br />Success: {dateLabel(item.lastSuccessAt)}<br />Failure: {dateLabel(item.lastFailureAt)}</span></td></tr>)}</tbody></table></div>
        {!events.length && !loading && <EmptyState title="No automation health data">Refresh the workspace to load the event matrix.</EmptyState>}
      </Card>
      <Card className="stack"><h3>Template versions</h3><p className="muted small">Content versions are immutable. Create a new version to change content; activation and archive changes are audited.</p>{templates.length ? <div className="table-wrap"><table><thead><tr><th>Template</th><th>Category</th><th>Version</th><th>Status</th><th>Actions</th></tr></thead><tbody>{templates.map((item) => <tr key={item.id}><td>{item.displayName}<br /><span className="muted small">{item.templateKey}</span></td><td>{item.categoryKey}</td><td>v{item.version}</td><td><Tag tone={item.status === 'active' ? 'success' : 'neutral'}>{item.status}</Tag></td><td><div className="cluster"><Button size="small" variant="secondary" onClick={() => void previewTemplate(item)}>Preview</Button>{item.status !== 'active' && <Button size="small" variant="secondary" onClick={() => void changeTemplateStatus(item, 'active')}>Activate</Button>}{item.status === 'active' && <Button size="small" variant="secondary" onClick={() => void changeTemplateStatus(item, 'archived')}>Archive</Button>}</div></td></tr>)}</tbody></table></div> : <EmptyState title="No templates found">Automated delivery requires active templates. Use the draft editor below after checking the category.</EmptyState>}
        {templatePreview && <Card className="stack"><div className="cluster cluster--between"><h4>Safe sample preview · {templatePreview.templateKey} v{templatePreview.version}</h4><Button size="small" variant="secondary" onClick={() => setTemplatePreview(null)}>Close</Button></div><strong>{templatePreview.subject}</strong><pre className="email-preview-text">{templatePreview.bodyText}</pre><p className="form-hint">Plain text only; sample data is not sent and HTML is not executed.</p></Card>}
      </Card>
      <Card className="stack"><h3>Create a new template version</h3><form className="form-stack" onSubmit={createTemplate}><div className="form-row"><label>Template key<input required maxLength={64} pattern="[a-z][a-z0-9_.-]{1,63}" value={templateKey} onChange={(event) => setTemplateKey(event.target.value)} placeholder="application_submitted" /></label><label>Category<select required value={templateCategory} onChange={(event) => setTemplateCategory(event.target.value)}>{categories.map((item) => <option key={item.categoryKey} value={item.categoryKey}>{item.displayName} · {item.categoryType}</option>)}</select></label></div><label>Display name<input required maxLength={160} value={templateName} onChange={(event) => setTemplateName(event.target.value)} /></label><label>Subject<input required maxLength={180} value={templateSubject} onChange={(event) => setTemplateSubject(event.target.value)} /></label><label>Text body<textarea rows={5} maxLength={8000} value={templateBody} onChange={(event) => setTemplateBody(event.target.value)} placeholder="Use {{title}} and {{message}} where required." /></label><Button type="submit" variant="primary" disabled={!templateKey || !templateName || !templateSubject}>Save draft version</Button></form></Card>
    </div>}

    {area === 'campaigns' && <div className="stack">
      <Card className="stack"><div><h3>Newsletters and campaigns</h3><p className="muted small">Drafts use approved roles and confirmed weekly-placement subscribers only. Consent and suppressions are rechecked before audience preview and again before queueing. Every launch requires approval and a separate explicit confirmation.</p></div>
        <form className="form-stack" onSubmit={saveCampaign}><h4>{editingCampaignId ? 'Edit draft' : 'Create campaign draft'}</h4><div className="form-row"><label>Campaign name<input required maxLength={160} value={campaignName} onChange={(event) => { setCampaignName(event.target.value); if (!editingCampaignId) setCampaignKey(slugify(event.target.value)); }} /></label><label>Campaign key<input required maxLength={64} pattern="[a-z][a-z0-9_.-]{1,63}" value={campaignKey} onChange={(event) => setCampaignKey(event.target.value)} /></label></div><div className="form-row"><label>Optional category<select required value={campaignCategory} onChange={(event) => setCampaignCategory(event.target.value)}>{optionalCategories.map((item) => <option key={item.categoryKey} value={item.categoryKey}>{item.displayName}</option>)}</select></label><label>Active template<select value={campaignTemplateId} onChange={(event) => setCampaignTemplateId(event.target.value)}><option value="">Choose an active template</option>{activeTemplates.filter((item) => item.categoryKey === campaignCategory).map((item) => <option key={item.id} value={item.id}>{item.displayName} · v{item.version}</option>)}</select></label></div><fieldset className="form-stack"><legend>Target audience</legend><p className="muted small">Account recipients must have opted in to this email category, have email enabled, and not be suppressed.</p>{(currentCampaignCategory?.eligibleRoles ?? []).map((role) => <label key={role}><input type="checkbox" checked={campaignRoles.includes(role)} onChange={(event) => setCampaignRoles((current) => event.target.checked ? [...new Set([...current, role])] : current.filter((item) => item !== role))} /> {roles.find(([key]) => key === role)?.[1] ?? role}</label>)}{campaignCategory === 'weekly_placement_updates' && <label><input type="checkbox" checked={includeNewsletter} onChange={(event) => setIncludeNewsletter(event.target.checked)} /> Include confirmed weekly-placement newsletter subscribers</label>}</fieldset><div className="form-row"><label>Message subject<input required maxLength={180} value={campaignSubject} onChange={(event) => setCampaignSubject(event.target.value)} /></label><label>Schedule (optional)<input type="datetime-local" value={scheduledAt} onChange={(event) => setScheduledAt(event.target.value)} /></label></div><label>Message body<textarea required rows={6} maxLength={8000} value={campaignBody} onChange={(event) => setCampaignBody(event.target.value)} /></label><div className="cluster"><Button type="submit" variant="primary" disabled={campaignBusy || !campaignName || !campaignKey || (!campaignRoles.length && !includeNewsletter)}>{campaignBusy ? 'Saving…' : 'Save campaign draft'}</Button>{editingCampaignId && <Button type="button" variant="secondary" onClick={() => { setEditingCampaignId(''); setCampaignName(''); setCampaignKey(''); setCampaignRoles([]); setIncludeNewsletter(false); setCampaignSubject(''); setCampaignBody(''); setScheduledAt(''); }}>New draft</Button>}</div></form>
      </Card>
      {campaignPreview && <Card className="stack" aria-label="Final campaign preview"><div className="cluster cluster--between"><div><h3>Final campaign preview</h3><p><strong>{campaignPreview.campaign.name}</strong> · {campaignPreview.campaign.category}</p></div><Tag tone="accent">{campaignPreview.recipientCount} eligible recipients</Tag></div><p><strong>Audience:</strong> {campaignPreview.audience.accountRecipients} consented accounts and {campaignPreview.audience.confirmedNewsletterRecipients} confirmed newsletter addresses, with suppressions and duplicates excluded.</p><p><strong>Subject:</strong> {campaignPreview.subject}</p><pre className="email-preview-text">{campaignPreview.bodyText}</pre><p className="form-hint">This is a no-send preview. No recipient addresses are returned. The launch request rechecks the exact eligible recipient count and is rejected if the audience changed.</p><div className="cluster"><Button type="button" variant="secondary" onClick={() => setCampaignPreview(null)}>Close preview</Button><Button type="button" variant="primary" disabled={campaignBusy || campaignPreview.recipientCount === 0} onClick={() => void launchCampaign()}>Confirm queue for {campaignPreview.recipientCount} recipients</Button></div></Card>}
      <Card className="stack"><h3>Drafts, approvals, schedules and delivery state</h3>{campaigns.length ? <div className="stack">{campaigns.map((campaign) => { const reviewState = String(campaign.metadata?.reviewState ?? 'draft'); const previewReady = ['approved', 'scheduled'].includes(campaign.status) && Boolean(campaign.approvedBy); return <Card key={campaign.id} className="stack"><div className="cluster cluster--between"><div><strong>{campaign.displayName}</strong><p className="muted small">{campaign.categoryKey} · {campaign.targetRoles?.length ? campaign.targetRoles.join(', ') : 'No account roles'}{campaign.includeNewsletterSubscribers ? ' · confirmed newsletter audience' : ''}</p><p className="muted small">Review: {statusLabel(reviewState)} · Delivery: {statusLabel(campaign.status)} · Scheduled: {dateLabel(campaign.scheduledAt)}</p></div><Tag tone={campaign.status === 'completed' ? 'success' : 'neutral'}>{statusLabel(campaign.status)}</Tag></div><div className="cluster">{reviewState === 'draft' && <Button size="small" variant="secondary" onClick={() => startCampaignEdit(campaign)}>Edit draft</Button>}{reviewState === 'draft' && <Button size="small" variant="secondary" disabled={campaignBusy} onClick={() => void reviewCampaign(campaign, 'submit')}>Submit for approval</Button>}{reviewState === 'pending_approval' && <Button size="small" variant="secondary" disabled={campaignBusy} onClick={() => void reviewCampaign(campaign, 'approve')}>Approve</Button>}{previewReady && <Button size="small" variant="secondary" disabled={campaignBusy} onClick={() => void previewCampaign(campaign)}>Preview eligible audience</Button>}{['draft', 'pending_approval', 'approved'].includes(reviewState) && campaign.status !== 'sending' && <Button size="small" variant="secondary" disabled={campaignBusy} onClick={() => void reviewCampaign(campaign, 'cancel')}>Cancel</Button>}</div></Card>; })}</div> : <EmptyState title="No campaigns yet">Create a campaign draft to start its review and approval lifecycle.</EmptyState>}</Card>
    </div>}

    {area === 'activity' && <div className="stack">
      <Card className="stack" aria-labelledby="provider-status-heading"><div className="cluster cluster--between"><div><h3 id="provider-status-heading">Email service health</h3><p className="muted small">Secrets, raw Brevo responses, recipient addresses, and message bodies are never displayed.</p></div><Button size="small" variant="secondary" disabled={refreshingProvider} onClick={() => void refreshProvider()}>{refreshingProvider ? 'Refreshing…' : 'Refresh status'}</Button></div>{provider ? <div className="grid grid--three"><MetricCard label="Connection" value={provider.status === 'connected' ? 'Connected' : 'Needs attention'} /><MetricCard label="Normalized sender" value={provider.senderEmail || 'Not available'} /><MetricCard label="Last checked" value={dateLabel(provider.lastCheckedAt)} /></div> : <p className="form-hint">Provider status is loading…</p>}</Card>
      {metrics && <div className="grid grid--five"><MetricCard label="Sent" value={metrics.totalSent} /><MetricCard label="Delivered" value={metrics.delivered} /><MetricCard label="Failed" value={metrics.failed} /><MetricCard label="Pending" value={metrics.pending} /><MetricCard label="Suppressed" value={metrics.suppressed} /></div>}
      <Card className="stack" aria-labelledby="email-activity-heading">
        <div className="cluster cluster--between"><div><h3 id="email-activity-heading">Email activity</h3><p className="muted small">Masked one-off, automated and campaign delivery records with safe failure explanations.</p></div><label className="small">Status<select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); void load(1, event.target.value); }}><option value="">All activity</option>{['sending', 'processing', 'sent', 'delivered', 'failed', 'suppressed'].map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}</select></label></div>
        {activity.records.length ? <><div className="table-wrap"><table><thead><tr><th>Recipient</th><th>Campaign / event</th><th>Type</th><th>Status</th><th>Requested / delivered</th><th>Explanation / action</th></tr></thead><tbody>{activity.records.map((item) => <tr key={item.id}><td><strong>{item.recipientMask}</strong></td><td>{item.label}</td><td>{item.source.replace('_', ' ')}</td><td><Tag tone={statusTone(item.status)}>{statusLabel(item.status)}</Tag></td><td>{dateLabel(item.timestamp)}<br /><span className="muted small">{item.status === 'processing' ? `Started: ${dateLabel(item.processingStartedAt ?? item.lastAttemptAt)}` : `Delivered: ${dateLabel(item.deliveredAt)}`}</span></td><td>{item.status === 'processing' ? item.staleProcessing ? 'Stale for 15+ minutes. Delivery outcome is uncertain; no automatic retry will occur.' : 'In progress. Delivery status may update later.' : item.safeFailureMessage ?? (item.status === 'sent' ? 'Accepted by provider; delivery status may update later.' : 'No action required.')}{item.status === 'processing' && item.staleProcessing && item.id.startsWith('delivery:') && <div><Button size="small" variant="secondary" onClick={() => { setStaleDeliveryToReview(item); setProviderNonAcceptanceConfirmed(false); }}>Review stale delivery</Button></div>}{item.status === 'sending' && item.staleProcessing && item.source === 'one_off' && <div><Button size="small" variant="secondary" onClick={() => { setStaleOneOffToReview(item); setOneOffNonAcceptanceConfirmed(false); }}>Review uncertain request</Button></div>}{item.status === 'failed' && item.id.startsWith('delivery:') && <div><Button size="small" variant="secondary" onClick={() => void retryDelivery(item)}>Request restricted retry</Button></div>}</td></tr>)}</tbody></table></div><div className="cluster cluster--between"><span className="muted small">{activity.windowLimited ? `Showing ${activity.total} recent records of ${activity.totalAvailable ?? activity.total} total` : `${activity.total} records`} · page {activity.page} of {pageCount}{activity.windowLimited ? ' · latest bounded window' : ''}</span><div className="cluster"><Button size="small" variant="secondary" disabled={activity.page <= 1 || loading} onClick={() => void load(activity.page - 1, statusFilter)}>Previous</Button><Button size="small" variant="secondary" disabled={activity.hasMore === false || activity.page >= pageCount || loading} onClick={() => void load(activity.page + 1, statusFilter)}>Next</Button></div></div></> : !loading && <EmptyState title="No email activity">One-off, automated, and campaign delivery history will appear here with masked recipients.</EmptyState>}
      </Card>
      {staleDeliveryToReview && <Card className="stack" role="alert"><h3>Reconcile an uncertain delivery</h3><p>The provider may have accepted this message before the worker stopped. Check provider delivery records for masked recipient <strong>{staleDeliveryToReview.recipientMask}</strong> first. Confirming incorrectly can create a duplicate if you later retry.</p><label><input type="checkbox" checked={providerNonAcceptanceConfirmed} onChange={(event) => setProviderNonAcceptanceConfirmed(event.target.checked)} /> I checked provider records and confirmed this delivery was not accepted.</label><div className="cluster"><Button size="small" variant="secondary" onClick={() => { setStaleDeliveryToReview(null); setProviderNonAcceptanceConfirmed(false); }}>Cancel</Button><Button size="small" variant="primary" disabled={!providerNonAcceptanceConfirmed} onClick={() => void resolveStaleDelivery()}>Mark reviewed as failed</Button></div></Card>}
      {staleOneOffToReview && <Card className="stack" role="alert"><h3>Reconcile an uncertain one-off request</h3><p>The provider may have accepted this message before the activity update was stored. Search provider records for masked recipient <strong>{staleOneOffToReview.recipientMask}</strong> and the request time before confirming; a wrong decision can cause a duplicate on a later send.</p><label><input type="checkbox" checked={oneOffNonAcceptanceConfirmed} onChange={(event) => setOneOffNonAcceptanceConfirmed(event.target.checked)} /> I checked provider records and confirmed this request was not accepted.</label><div className="cluster"><Button size="small" variant="secondary" onClick={() => { setStaleOneOffToReview(null); setOneOffNonAcceptanceConfirmed(false); }}>Cancel</Button><Button size="small" variant="primary" disabled={!oneOffNonAcceptanceConfirmed} onClick={() => void resolveStaleOneOff()}>Mark reviewed as failed</Button></div></Card>}
      <Card className="stack"><button type="button" className="button button--quiet" onClick={() => setAdvancedOpen(!advancedOpen)} aria-expanded={advancedOpen}><strong>Advanced delivery operations</strong> <span className="muted small">{advancedOpen ? 'Hide' : 'Show'} diagnostics, restricted processing and controlled test</span></button>{advancedOpen && <div className="stack"><p className="muted small">Ordinary administrators do not need to use these controls. A worker pass may process the next queued message; do not run it during a migration or dry-run review.</p><div className="cluster"><Button size="small" variant="secondary" onClick={() => void inspectAdvanced()}>Refresh redacted diagnostics</Button><Button size="small" variant="secondary" onClick={() => void processOneDelivery()}>Process one queued delivery</Button><Button size="small" variant="secondary" onClick={() => setSelfTestConfirm(true)}>Start self-addressed delivery test</Button></div>{selfTestConfirm && <Card className="stack" role="alert"><strong>One real email will be sent</strong><p>This sends exactly one test email to the signed-in platform administrator’s own verified profile address. It will not process or drain the general queue.</p><div className="cluster"><Button size="small" variant="secondary" onClick={() => setSelfTestConfirm(false)}>Cancel</Button><Button size="small" variant="primary" onClick={() => void runSelfTest()}>Confirm one self-addressed test</Button></div></Card>}{advancedMessage && <p className="form-hint" role="status">{advancedMessage}</p>}</div>}</Card>
    </div>}
  </section>;
}
