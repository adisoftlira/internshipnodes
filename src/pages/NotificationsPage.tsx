import { AuthLink } from '../components/AuthLink';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, EmptyState, PageHeading, Tag, useToast } from '../components/ui';
import { useAuth } from '../lib/AuthContext';
import { callApi } from '../lib/api';

type Notification = { id: string; type: string; title: string; message: string; href: string; read: boolean; createdAt: string | null };
type NotificationPreferences = { inAppEnabled: boolean; emailEnabled: boolean; eventPreferences?: Record<string, boolean> };

function dateLabel(value: string | null) {
  if (!value) return 'Just now';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Just now' : new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

export function NotificationsPage() {
  const { user, profile } = useAuth();
  const toast = useToast();
  const [records, setRecords] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [preferences, setPreferences] = useState<NotificationPreferences>({ inAppEnabled: true, emailEnabled: true });
  const [preferencesBusy, setPreferencesBusy] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError('');
    try {
      const [result, preferenceResult] = await Promise.all([
        callApi<{ records: Notification[] }>('getMyNotifications'),
        callApi<{ preferences: NotificationPreferences }>('getMyNotificationPreferences'),
      ]);
      setRecords(result.records);
      setPreferences(preferenceResult.preferences);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Notifications could not be loaded.');
    } finally { setLoading(false); }
  }, [user]);

  useEffect(() => { void load(); }, [load]);

  async function savePreferences(next: NotificationPreferences) {
    setPreferencesBusy(true);
    setError('');
    try {
      const result = await callApi<{ preferences: NotificationPreferences }>('updateMyNotificationPreferences', { preferences: next });
      setPreferences(result.preferences);
      toast('Notification preferences saved.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Notification preferences could not be saved.');
    } finally { setPreferencesBusy(false); }
  }

  async function markRead(item: Notification) {
    if (item.read) return;
    setBusyId(item.id);
    try {
      await callApi('markNotificationRead', { notificationId: item.id });
      setRecords((current) => current.map((row) => row.id === item.id ? { ...row, read: true } : row));
      toast('Notification marked as read.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'This notification could not be updated.');
    } finally { setBusyId(''); }
  }

  if (!user) return <Card className="notice-card"><PageHeading eyebrow="Updates" title="Sign in to view notifications" description="Account updates and reminders are private to your role and account." /><AuthLink className="button button--primary" to="/login">Sign in</AuthLink></Card>;
  if (!profile || profile.status !== 'active') return <Card role="status"><p>Notifications are available after your account is active.</p></Card>;

  return <>
    <PageHeading eyebrow="Account updates" title="Notifications" description="Important placement, application, logbook, and account updates for your role." action={<Button variant="secondary" onClick={() => void load()} disabled={loading}>{loading ? 'Refreshing…' : 'Refresh'}</Button>} />
    {error && <p className="form-alert section" role="alert">{error} <Button size="small" onClick={() => void load()}>Try again</Button></p>}
    {loading && <p className="form-hint" role="status" aria-live="polite">Loading your notifications…</p>}
    <section className="section" aria-label="Notification preferences">
      <Card><div className="cluster cluster--between"><div><p className="eyebrow">Delivery controls</p><h2>Choose how we contact you</h2><p className="muted small">Changes apply to future notifications. Email delivery also requires an institution-approved provider configuration.</p></div><Tag tone={preferencesBusy ? 'warning' : 'success'}>{preferencesBusy ? 'Saving…' : 'Server saved'}</Tag></div><div className="form-row mt-12"><label><input type="checkbox" checked={preferences.inAppEnabled} disabled={preferencesBusy} onChange={(event) => { const next = { ...preferences, inAppEnabled: event.target.checked }; setPreferences(next); void savePreferences(next); }} /> In-app notifications</label><label><input type="checkbox" checked={preferences.emailEnabled} disabled={preferencesBusy} onChange={(event) => { const next = { ...preferences, emailEnabled: event.target.checked }; setPreferences(next); void savePreferences(next); }} /> Email notifications</label></div></Card>
    </section>
    <section className="section stack" aria-label="Notifications">
      {records.length ? records.map((item) => <Card key={item.id} className={item.read ? '' : 'notification-card notification-card--unread'}>
        <div className="cluster cluster--between"><div><Tag tone={item.read ? 'neutral' : 'warning'}>{item.read ? 'Read' : 'New'}</Tag> <span className="muted small">{dateLabel(item.createdAt)}</span></div>
          {!item.read && <Button size="small" variant="secondary" disabled={busyId === item.id} onClick={() => void markRead(item)}>{busyId === item.id ? 'Saving…' : 'Mark read'}</Button>}
        </div>
        <h2 className="notification-title">{item.title}</h2><p className="muted small muted small mt-6">{item.message}</p>
        <div className="cluster cluster mt-12"><Link className="button button--secondary button--small" to={item.href || '/dashboard'} onClick={() => { if (!item.read) void markRead(item); }}>Open related page</Link></div>
      </Card>) : !loading && <Card><EmptyState title="You’re all caught up">New account and placement updates will appear here.</EmptyState></Card>}
    </section>
  </>;
}
