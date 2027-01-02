import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { Bell, Check, RefreshCw, Settings2 } from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import { callApi } from '../lib/api';
import { cn } from '../lib/utils';

type Notification = { id: string; type: string; title: string; message: string; href: string; read: boolean; createdAt: string | null };
type NotificationPreferences = { inAppEnabled: boolean; emailEnabled: boolean; eventPreferences?: Record<string, boolean> };
type EmailCategory = { categoryKey: string; displayName: string; description: string; categoryType: 'optional'; preference?: { subscribed?: boolean } };

function dateLabel(value: string | null) {
  if (!value) return 'Just now';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Just now' : new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

/**
 * Notification bell: a single icon in the site header that opens a popover with
 * the signed-in user's notifications and delivery preferences. Replaces the
 * former full-page /notifications route for every role.
 */
export function NotificationBell({ className }: { className?: string }) {
  const { user, profile } = useAuth();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'inbox' | 'preferences'>('inbox');
  const [records, setRecords] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [preferences, setPreferences] = useState<NotificationPreferences>({ inAppEnabled: true, emailEnabled: true });
  const [preferencesBusy, setPreferencesBusy] = useState(false);
  const [emailCategories, setEmailCategories] = useState<EmailCategory[]>([]);
  const [emailPreferenceBusy, setEmailPreferenceBusy] = useState('');
  const [emailPreferencesError, setEmailPreferencesError] = useState('');
  const [emailPreferencesLoading, setEmailPreferencesLoading] = useState(false);
  const [emailPreferenceStatus, setEmailPreferenceStatus] = useState('');
  const panelRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [panelStyle, setPanelStyle] = useState<React.CSSProperties>({});
  const [isPhone, setIsPhone] = useState(false);

  const active = Boolean(user && profile && profile.status === 'active');

  const load = useCallback(async () => {
    if (!active) return;
    setLoading(true);
    setError('');
    setEmailPreferencesLoading(true);
    try {
      const [result, preferenceResult, emailResult] = await Promise.all([
        callApi<{ records: Notification[] }>('getMyNotifications'),
        callApi<{ preferences: NotificationPreferences }>('getMyNotificationPreferences'),
        callApi<{ categories: EmailCategory[] }>('getMyEmailPreferences'),
      ]);
      setRecords(Array.isArray(result?.records) ? result.records : []);
      if (preferenceResult?.preferences) setPreferences(preferenceResult.preferences);
      const categories = Array.isArray(emailResult?.categories) ? emailResult.categories : [];
      setEmailCategories(Array.from(new Map(categories.filter((category) => category.categoryType === 'optional').map((category) => [category.categoryKey, category])).values()));
      setEmailPreferencesError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Notifications could not be loaded.');
    } finally { setLoading(false); setEmailPreferencesLoading(false); }
  }, [active]);

  useEffect(() => { if (active) void load(); }, [active, load]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (panelRef.current?.contains(target) || rootRef.current?.contains(target)) return;
      setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) { if (event.key === 'Escape') setOpen(false); }
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => { document.removeEventListener('mousedown', onPointerDown); document.removeEventListener('keydown', onKeyDown); };
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const phone = window.innerWidth < 640;
      setIsPhone(phone);
      if (phone) { setPanelStyle({}); return; }
      const rect = buttonRef.current?.getBoundingClientRect();
      if (!rect) return;
      setPanelStyle({
        position: 'fixed',
        top: rect.bottom + 8,
        right: Math.max(8, window.innerWidth - rect.right),
        width: 'min(22rem, calc(100vw - 2rem))',
      });
    }
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [open]);

  if (!active) return null;

  const unread = records.filter((item) => !item.read).length;

  async function savePreferences(next: NotificationPreferences) {
    setPreferencesBusy(true);
    setError('');
    try {
      const result = await callApi<{ preferences: NotificationPreferences }>('updateMyNotificationPreferences', { preferences: next });
      setPreferences(result.preferences);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Notification preferences could not be saved.');
    } finally { setPreferencesBusy(false); }
  }

  async function saveEmailPreference(category: EmailCategory, subscribed: boolean) {
    const previous = category.preference?.subscribed === true;
    setEmailPreferenceBusy(category.categoryKey);
    setEmailPreferencesError('');
    setEmailPreferenceStatus('');
    setEmailCategories((current) => current.map((item) => item.categoryKey === category.categoryKey ? { ...item, preference: { ...item.preference, subscribed } } : item));
    try {
      const result = await callApi<{ preference: { subscribed: boolean } }>('updateMyEmailPreference', { categoryKey: category.categoryKey, subscribed });
      setEmailCategories((current) => current.map((item) => item.categoryKey === category.categoryKey ? { ...item, preference: result.preference } : item));
      setEmailPreferenceStatus(`${category.displayName} preference saved.`);
    } catch (cause) {
      setEmailCategories((current) => current.map((item) => item.categoryKey === category.categoryKey ? { ...item, preference: { ...item.preference, subscribed: previous } } : item));
      setEmailPreferencesError(cause instanceof Error ? cause.message : 'This email preference could not be saved.');
    } finally { setEmailPreferenceBusy(''); }
  }

  async function markRead(item: Notification) {
    if (item.read) return;
    setBusyId(item.id);
    try {
      await callApi('markNotificationRead', { notificationId: item.id });
      setRecords((current) => current.map((row) => row.id === item.id ? { ...row, read: true } : row));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'This notification could not be updated.');
    } finally { setBusyId(''); }
  }

  return (
    <div className={cn('relative', className)} ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => { setOpen((value) => !value); if (!open) void load(); }}
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="relative inline-flex size-9 items-center justify-center rounded-md border border-border bg-card text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Bell className="size-4" aria-hidden />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-highlight px-1 text-[10px] font-semibold text-highlight-foreground" aria-hidden>
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && createPortal(
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Notifications"
          style={isPhone ? undefined : panelStyle}
          className={cn(
            'z-[80] flex flex-col overflow-hidden border border-border bg-card text-card-foreground shadow-2xl',
            isPhone
              ? 'fixed inset-x-2 bottom-2 max-h-[min(70dvh,32rem)] rounded-2xl'
              : 'rounded-xl',
          )}
        >
          <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => setTab('inbox')} className={cn('rounded-md px-2 py-1 text-xs font-medium', tab === 'inbox' ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground')}>
                Inbox{unread > 0 ? ` (${unread})` : ''}
              </button>
              <button type="button" onClick={() => setTab('preferences')} className={cn('inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium', tab === 'preferences' ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground')}>
                <Settings2 className="size-3" aria-hidden /> Preferences
              </button>
            </div>
            <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Refresh notifications">
              <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} aria-hidden />
            </button>
          </div>

          {error && <p className="border-b border-border bg-destructive/10 px-3 py-2 text-xs text-destructive" role="alert">{error}</p>}

          {tab === 'inbox' && (
            <div className="flex-1 overflow-y-auto">
              {loading && records.length === 0 && <p className="px-3 py-6 text-center text-xs text-muted-foreground">Loading your notifications…</p>}
              {!loading && records.length === 0 && <p className="px-3 py-6 text-center text-xs text-muted-foreground">You’re all caught up. New account and placement updates will appear here.</p>}
              {records.length > 0 && (
                <ul className="divide-y divide-border">
                  {records.map((item) => (
                    <li key={item.id} className={cn('px-3 py-2.5', !item.read && 'bg-muted/40')}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[13px] font-medium">{item.title}</p>
                          <p className="mt-0.5 text-xs text-muted-foreground">{item.message}</p>
                          <p className="mt-1 text-[11px] text-muted-foreground">{dateLabel(item.createdAt)}</p>
                        </div>
                        {!item.read && (
                          <button type="button" onClick={() => void markRead(item)} disabled={busyId === item.id} className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border px-1.5 py-1 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Mark as read">
                            <Check className="size-3" aria-hidden />
                          </button>
                        )}
                      </div>
                      <Link to={item.href || '/dashboard'} onClick={() => { if (!item.read) void markRead(item); setOpen(false); }} className="mt-1.5 inline-block text-xs font-medium text-primary hover:underline">
                        Open related page
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {tab === 'preferences' && (
            <div className="flex-1 overflow-y-auto px-3 py-3 text-xs">
              <p className="font-medium text-foreground">Delivery controls</p>
              <div className="mt-2 flex flex-col gap-2">
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={preferences.inAppEnabled} disabled={preferencesBusy} onChange={(event) => { const next = { ...preferences, inAppEnabled: event.target.checked }; setPreferences(next); void savePreferences(next); }} />
                  In-app notifications
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={preferences.emailEnabled} disabled={preferencesBusy} onChange={(event) => { const next = { ...preferences, emailEnabled: event.target.checked }; setPreferences(next); void savePreferences(next); }} />
                  Email notifications
                </label>
              </div>
              <p className="mt-4 font-medium text-foreground">Optional email updates</p>
              <p className="mt-1 text-muted-foreground">Choose the optional updates you would like to receive. Transactional and security emails cannot be disabled.</p>
              {emailPreferencesLoading && <p className="mt-1 text-muted-foreground" role="status" aria-live="polite">Loading email preferences…</p>}
              {emailPreferenceStatus && <p className="mt-1 text-muted-foreground" role="status" aria-live="polite">{emailPreferenceStatus}</p>}
              {emailPreferencesError && <p className="mt-1 text-destructive" role="alert">{emailPreferencesError}</p>}
              {emailCategories.length === 0 && <p className="mt-1 text-muted-foreground">There are no optional email categories available for your account.</p>}
              <div className="mt-2 flex flex-col gap-2">
                {emailCategories.map((category) => (
                  <label key={category.categoryKey} className="flex items-start gap-2">
                    <input type="checkbox" className="mt-0.5" checked={category.preference?.subscribed === true} disabled={emailPreferenceBusy === category.categoryKey} onChange={(event) => void saveEmailPreference(category, event.target.checked)} />
                    <span><strong className="font-medium">{category.displayName}</strong><span className="block text-muted-foreground">{category.description}</span></span>
                  </label>
                ))}
              </div>
              <p className="mt-3 text-[11px] text-muted-foreground">Required transactional and security messages about your account, placement and safety are always sent. Email delivery also requires an institution-approved provider configuration.</p>
            </div>
          )}
        </div>,
        document.body,
      )}
    </div>
  );
}
