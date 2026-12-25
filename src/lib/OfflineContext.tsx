import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAuth } from './AuthContext';
import {
  clearPrivateDataForAccount,
  discardQueuedChange,
  getLastSync,
  isOffline,
  requestPersistentStorage,
  setSavedPlacement,
  syncOfflineQueue,
} from './offline';
import {
  deleteOfflineDraft,
  getOfflineDraft,
  listOfflineQueue,
  purgeOtherAccountData,
  putOfflineDraft,
} from './offlineDb';

type DataState = { source: 'cache' | 'network'; at: number };
type OfflineContextValue = {
  online: boolean;
  pending: number;
  conflicts: number;
  syncing: boolean;
  lastSync: number | null;
  accountId: string;
  dataStates: Record<string, DataState>;
  queuedPlacements: Record<string, boolean>;
  syncNow: () => Promise<void>;
  savePlacement: (internshipId: string, saved: boolean) => Promise<'synced' | 'queued'>;
  discardChange: (entityKey: string) => Promise<void>;
  saveDraft: (kind: string, entityId: string, data: unknown) => Promise<void>;
  loadDraft: <T>(kind: string, entityId: string) => Promise<{ data: T; updatedAt: number } | null>;
  removeDraft: (kind: string, entityId: string) => Promise<void>;
};

const OfflineContext = createContext<OfflineContextValue | null>(null);

export function OfflineProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const accountId = user?.id ?? 'public';
  const previousAccount = useRef(accountId);
  const [online, setOnline] = useState(() => !isOffline());
  const [pending, setPending] = useState(0);
  const [conflicts, setConflicts] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [lastSync, setLastSync] = useState<number | null>(null);
  const [dataStates, setDataStates] = useState<Record<string, DataState>>({});
  const [queuedPlacements, setQueuedPlacements] = useState<Record<string, boolean>>({});

  const refreshQueue = useCallback(async () => {
    if (accountId === 'public') { setPending(0); setConflicts(0); setQueuedPlacements({}); return; }
    const queue = await listOfflineQueue(accountId);
    setPending(queue.filter((item) => item.status === 'pending' || item.status === 'syncing').length);
    setConflicts(queue.filter((item) => item.status === 'conflict' || item.status === 'failed').length);
    const placements: Record<string, boolean> = {};
    for (const item of queue) {
      if (!item.entityKey.startsWith('saved-placement:')) continue;
      placements[item.entityKey.slice('saved-placement:'.length)] = item.action === 'saveMyPlacement';
    }
    setQueuedPlacements(placements);
  }, [accountId]);

  const syncNow = useCallback(async () => {
    if (!online || accountId === 'public') return;
    setSyncing(true);
    try {
      await syncOfflineQueue(accountId);
      setLastSync(await getLastSync());
      await refreshQueue();
    } finally {
      setSyncing(false);
    }
  }, [accountId, online, refreshQueue]);

  useEffect(() => {
    void refreshQueue();
    void getLastSync().then(setLastSync);
    void requestPersistentStorage();
  }, [refreshQueue]);

  useEffect(() => {
    if (previousAccount.current !== accountId) {
      const oldAccount = previousAccount.current;
      previousAccount.current = accountId;
      setDataStates({});
      setLastSync(null);
      if (oldAccount !== 'public' && accountId !== 'public') void clearPrivateDataForAccount(oldAccount);
      // A signed-out state can be transient while a session is restored. The
      // auth provider clears the departing account explicitly on sign-out.
      if (accountId !== 'public') void purgeOtherAccountData(accountId).then(() => refreshQueue());
    }
  }, [accountId, refreshQueue]);

  useEffect(() => {
    const goOnline = () => { setOnline(true); void syncNow(); };
    const goOffline = () => setOnline(false);
    const queueChanged = () => { void refreshQueue(); };
    const cacheHit = (event: Event) => {
      const detail = event instanceof CustomEvent ? event.detail as { action?: string; updatedAt?: number } : {};
      if (!detail.action) return;
      setDataStates((current) => ({ ...current, [detail.action!]: { source: 'cache', at: detail.updatedAt ?? Date.now() } }));
    };
    const cacheUpdated = (event: Event) => {
      const detail = event instanceof CustomEvent ? event.detail as { action?: string; updatedAt?: number } : {};
      if (!detail.action) return;
      setDataStates((current) => ({ ...current, [detail.action!]: { source: 'network', at: detail.updatedAt ?? Date.now() } }));
    };
    const syncComplete = () => { setLastSync(Date.now()); void refreshQueue(); };
    const onVisibility = () => { if (document.visibilityState === 'visible' && online) void syncNow(); };
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    window.addEventListener('offline:queue-change', queueChanged);
    window.addEventListener('offline:queue-failed', queueChanged);
    window.addEventListener('offline:conflict', queueChanged);
    window.addEventListener('offline:cache-hit', cacheHit);
    window.addEventListener('offline:cache-updated', cacheUpdated);
    window.addEventListener('offline:sync-complete', syncComplete);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('offline:queue-change', queueChanged);
      window.removeEventListener('offline:queue-failed', queueChanged);
      window.removeEventListener('offline:conflict', queueChanged);
      window.removeEventListener('offline:cache-hit', cacheHit);
      window.removeEventListener('offline:cache-updated', cacheUpdated);
      window.removeEventListener('offline:sync-complete', syncComplete);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [online, refreshQueue, syncNow]);

  useEffect(() => {
    if (!online || pending === 0) return;
    const timer = window.setInterval(() => { void syncNow(); }, 60_000);
    return () => window.clearInterval(timer);
  }, [online, pending, syncNow]);

  const savePlacement = useCallback(async (internshipId: string, saved: boolean) => {
    const result = await setSavedPlacement(internshipId, saved, accountId);
    await refreshQueue();
    return result;
  }, [accountId, refreshQueue]);

  const discardChange = useCallback(async (entityKey: string) => {
    if (accountId === 'public') return;
    await discardQueuedChange(accountId, entityKey);
    await refreshQueue();
  }, [accountId, refreshQueue]);

  const saveDraft = useCallback(async (kind: string, entityId: string, data: unknown) => {
    if (accountId === 'public') return;
    await putOfflineDraft({
      key: `${accountId}:${kind}:${entityId}`,
      accountId,
      kind,
      entityId,
      data,
      updatedAt: Date.now(),
    });
    window.dispatchEvent(new CustomEvent('offline:draft-saved', { detail: { kind, entityId } }));
  }, [accountId]);

  const loadDraft = useCallback(async <T,>(kind: string, entityId: string) => {
    if (accountId === 'public') return null;
    const record = await getOfflineDraft(accountId, kind, entityId);
    return record ? { data: record.data as T, updatedAt: record.updatedAt } : null;
  }, [accountId]);

  const removeDraft = useCallback(async (kind: string, entityId: string) => {
    if (accountId === 'public') return;
    await deleteOfflineDraft(accountId, kind, entityId);
  }, [accountId]);

  const value = useMemo<OfflineContextValue>(() => ({
    online,
    pending,
    conflicts,
    syncing,
    lastSync,
    accountId,
    dataStates,
    queuedPlacements,
    syncNow,
    savePlacement,
    discardChange,
    saveDraft,
    loadDraft,
    removeDraft,
  }), [online, pending, conflicts, syncing, lastSync, accountId, dataStates, queuedPlacements, syncNow, savePlacement, discardChange, saveDraft, loadDraft, removeDraft]);

  return <OfflineContext.Provider value={value}>{children}</OfflineContext.Provider>;
}

export function useOffline() {
  const value = useContext(OfflineContext);
  if (!value) throw new Error('useOffline must be used within OfflineProvider');
  return value;
}

export function useOfflineDataState(action: string): DataState | null {
  const { dataStates } = useOffline();
  return dataStates[action] ?? null;
}
