import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CloudOff, CloudUpload, RefreshCw, Wifi, X } from 'lucide-react';
import { Link } from '../shared/nav';
import { useToast } from '../ui';
import { useOffline } from '../../lib/OfflineContext';
import { usePwaUpdate } from '../../lib/pwa';
import { cn } from '../../lib/utils';

function formatSync(value: number | null) {
  if (!value) return 'Not yet synced on this device';
  return new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

export function PwaStatus() {
  const { online, pending, conflicts, syncing, lastSync, syncNow } = useOffline();
  const { updateAvailable, applyUpdate } = usePwaUpdate();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const previousOnline = useRef(online);

  useEffect(() => {
    if (previousOnline.current === online) return;
    previousOnline.current = online;
    if (online) toast(pending > 0 ? 'Back online. Syncing saved changes…' : 'Back online.');
    else toast('You are offline. Saved pages and drafts remain available.');
  }, [online, pending, toast]);

  const needsAttention = conflicts > 0;
  const conflictLabel = `${conflicts} ${conflicts === 1 ? 'needs' : 'need'} attention`;
  const label = !online ? 'Offline' : syncing ? 'Syncing…' : needsAttention ? conflictLabel : pending > 0 ? `${pending} to sync` : updateAvailable ? 'Update ready' : 'Online';
  const Icon = !online ? CloudOff : syncing ? RefreshCw : needsAttention ? AlertTriangle : pending > 0 ? CloudUpload : updateAvailable ? CloudUpload : Wifi;

  return (
    <div className="fixed bottom-4 left-4 z-[70] flex max-w-[calc(100vw-2rem)] flex-col items-start gap-2 print:hidden">
      {open && (
        <section className="w-80 max-w-[calc(100vw-2rem)] rounded-xl border bg-card p-4 text-sm text-card-foreground shadow-xl" aria-label="App and offline status">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold">{!online ? 'Working offline' : needsAttention ? 'Some changes need attention' : pending > 0 ? 'Changes waiting to sync' : 'App status'}</h2>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {!online
                  ? 'Pages you have already opened and drafts saved on this device are available. Sign-in, applications, submissions and admin actions need an internet connection.'
                  : needsAttention
                    ? 'A queued change could not be applied because the server copy is newer or the action is no longer allowed. Your device copy has not been discarded.'
                    : pending > 0
                      ? 'Your saved changes are stored securely on this device and will sync when the connection is stable.'
                      : 'You are connected. Cached pages refresh automatically when you open them.'}
              </p>
            </div>
            <button type="button" className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setOpen(false)} aria-label="Close status panel">
              <X className="size-4" aria-hidden />
            </button>
          </div>
          <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-xs">
            <dt className="text-muted-foreground">Connection</dt><dd>{online ? 'Online' : 'Offline'}</dd>
            <dt className="text-muted-foreground">Pending</dt><dd>{pending === 0 ? 'None' : `${pending} change${pending === 1 ? '' : 's'}`}</dd>
            <dt className="text-muted-foreground">Last sync</dt><dd>{formatSync(lastSync)}</dd>
          </dl>
          {needsAttention && (
            <p className="mt-3 rounded-lg border border-warning/40 bg-warning/10 p-2.5 text-xs leading-relaxed">
              Review your saved placements and CV drafts. Nothing has been overwritten silently.
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            {online && pending > 0 && (
              <button type="button" className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-2.5 text-xs font-medium text-primary-foreground disabled:opacity-60" onClick={() => void syncNow()} disabled={syncing}>
                <RefreshCw className={cn('size-3.5', syncing && 'animate-spin')} aria-hidden />
                {syncing ? 'Syncing…' : 'Sync now'}
              </button>
            )}
            {updateAvailable && (
              <button type="button" className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium hover:bg-muted" onClick={() => void applyUpdate()}>
                Reload to update
              </button>
            )}
            <Link href="/saved-placements" className="inline-flex h-8 items-center rounded-lg px-2.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground" onClick={() => setOpen(false)}>
              Saved placements
            </Link>
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">Offline data is isolated to this account and removed when you sign out.</p>
        </section>
      )}
      <button
        type="button"
        className={cn(
          'relative inline-flex size-9 items-center justify-center rounded-full border bg-card/95 shadow-lg backdrop-blur transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          !online && 'border-warning/50',
          needsAttention && 'border-destructive/40 text-destructive',
        )}
        aria-expanded={open}
        aria-label={`${label}. Open app and offline status.`}
        title={label}
        onClick={() => setOpen((current) => !current)}
      >
        <Icon className={cn('size-4', syncing && 'animate-spin', !online && 'text-warning', needsAttention && 'text-destructive')} aria-hidden />
        {pending > 0 && <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-highlight px-1 text-[10px] font-semibold text-highlight-foreground">{pending}</span>}
      </button>
    </div>
  );
}
