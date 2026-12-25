import { CloudOff, RefreshCw } from 'lucide-react';
import { useOffline, useOfflineDataState } from '../../lib/OfflineContext';
import { cn } from '../../lib/utils';

export function DataFreshness({ action, className }: { action: string; className?: string }) {
  const state = useOfflineDataState(action);
  const { online } = useOffline();
  if (!state || state.source !== 'cache') return null;
  const when = new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(state.at));
  return (
    <p className={cn('flex flex-wrap items-center gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs leading-relaxed text-foreground', className)} role="status">
      <CloudOff className="size-3.5 shrink-0" aria-hidden />
      <span>Showing the copy saved on this device from {when}. It may not include the latest changes.</span>
      {online && (
        <button type="button" className="inline-flex items-center gap-1 font-medium underline underline-offset-4" onClick={() => window.location.reload()}>
          <RefreshCw className="size-3" aria-hidden />
          Reload
        </button>
      )}
    </p>
  );
}
