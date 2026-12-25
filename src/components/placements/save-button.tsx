import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bookmark } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '../../components/ui';
import { callApi } from '../../lib/api';
import { useAuth } from '../../lib/AuthContext';
import { cn } from '@/lib/utils';

type SavedState = 'idle' | 'checking' | 'ready' | 'error';

/** Real saved-placement toggle (saveMyPlacement / removeMySavedPlacement). Guests are sent to sign in. */
export function SaveButton({ id, title, className, withLabel }: { id: string; title: string; className?: string; withLabel?: boolean }) {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const canSave = Boolean(user && profile?.role === 'student' && profile.status === 'active');
  const [saved, setSaved] = useState(false);
  const [state, setState] = useState<SavedState>('idle');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    if (!canSave) { setSaved(false); setState('idle'); return () => { active = false; }; }
    setState('checking');
    void callApi<{ records: { internshipId: string }[] }>('getMySavedPlacements')
      .then((result) => { if (active) { setSaved(result.records.some((item) => item.internshipId === id)); setState('ready'); } })
      .catch(() => { if (active) setState('error'); });
    return () => { active = false; };
  }, [canSave, id, user?.id]);

  async function toggle() {
    if (busy || state === 'checking') return;
    if (!canSave) { navigate('/login?modal=1'); return; }
    setBusy(true);
    try {
      if (saved) { await callApi('removeMySavedPlacement', { internshipId: id }); setSaved(false); toast('Removed from saved'); }
      else { await callApi('saveMyPlacement', { internshipId: id }); setSaved(true); toast(`Saved for later: ${title}`); }
      setState('ready');
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : 'This placement could not be saved.');
      setState('error');
    } finally { setBusy(false); }
  }

  return (
    <Button
      type="button"
      variant={withLabel ? 'outline' : 'ghost'}
      size={withLabel ? 'lg' : 'icon'}
      aria-pressed={saved}
      aria-label={saved ? `Remove ${title} from saved` : `Save ${title}`}
      disabled={busy || state === 'checking'}
      onClick={() => void toggle()}
      className={cn(className)}
    >
      <Bookmark
        data-icon={withLabel ? 'inline-start' : undefined}
        className={cn('transition-colors', saved && 'fill-highlight text-highlight-foreground')}
        aria-hidden
      />
      {withLabel ? (busy ? (saved ? 'Removing…' : 'Saving…') : saved ? 'Saved' : 'Save') : <span className="sr-only">{saved ? `Remove ${title} from saved` : `Save ${title}`}</span>}
    </Button>
  );
}
