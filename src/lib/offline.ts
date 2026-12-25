import { callApi } from './api';
import { supabase } from './supabase';
import { accountIdFromToken, isNetworkFailure, isOffline, isQueueableFailure, OFFLINE_CACHE_ACTIONS, OFFLINE_QUEUE_ACTIONS } from './offlineConfig';
import {
  clearPrivateOfflineData,
  enqueueOfflineMutation,
  getOfflineCache,
  getOfflineMeta,
  listOfflineQueue,
  offlineCacheKey,
  putOfflineCache,
  removeOfflineQueueRecord,
  setOfflineMeta,
  updateOfflineQueueRecord,
  type OfflineQueueRecord,
} from './offlineDb';

export { accountIdFromToken, isNetworkFailure, isOffline, isQueueableFailure, OFFLINE_CACHE_ACTIONS, OFFLINE_QUEUE_ACTIONS };
export { OfflineActionError, OfflineDataUnavailableError } from './offlineConfig';

export async function readCachedApiResult<T>(accountId: string, action: string, payload: Record<string, unknown>): Promise<{ data: T; updatedAt: number } | null> {
  const record = await getOfflineCache(accountId, action, payload);
  if (!record) return null;
  dispatchWindowEvent('offline:cache-hit', { action, updatedAt: record.updatedAt, accountId });
  return { data: record.data as T, updatedAt: record.updatedAt };
}

export async function writeCachedApiResult(accountId: string, action: string, payload: Record<string, unknown>, data: unknown): Promise<void> {
  const updatedAt = Date.now();
  const serializedPayload = JSON.stringify(payload);
  await putOfflineCache({
    key: offlineCacheKey(accountId, action, payload),
    accountId,
    action,
    payload: serializedPayload,
    data,
    updatedAt,
  });
  dispatchWindowEvent('offline:cache-updated', { action, updatedAt, accountId });
}

export async function clearPrivateDataForAccount(accountId: string) {
  await clearPrivateOfflineData(accountId);
  dispatchWindowEvent('offline:queue-change', { accountId });
}

export async function setSavedPlacement(internshipId: string, saved: boolean, accountId: string): Promise<'synced' | 'queued'> {
  const action = saved ? 'saveMyPlacement' : 'removeMySavedPlacement';
  const payload = { internshipId };
  try {
    if (isOffline()) throw new TypeError('Offline');
    await callApi(action, payload);
    await removeOfflineQueueRecord(`${accountId}:saved-placement:${internshipId}`);
    try {
      await writeCachedApiResult(accountId, 'getMySavedPlacements', {}, await callApi('getMySavedPlacements'));
    } catch {
      // The toggle succeeded; a cache refresh failure must not queue it again.
    }
    return 'synced';
  } catch (cause) {
    if (!isQueueableFailure(cause)) throw cause;
    await enqueueOfflineMutation({
      accountId,
      action,
      payload,
      entityKey: `saved-placement:${internshipId}`,
    });
    dispatchWindowEvent('offline:queue-change', { accountId });
    await registerBackgroundSync();
    return 'queued';
  }
}

export async function queueSavedPlacement(internshipId: string, saved: boolean, accountId: string): Promise<OfflineQueueRecord> {
  const record = await enqueueOfflineMutation({
    accountId,
    action: saved ? 'saveMyPlacement' : 'removeMySavedPlacement',
    payload: { internshipId },
    entityKey: `saved-placement:${internshipId}`,
  });
  dispatchWindowEvent('offline:queue-change', { accountId });
  await registerBackgroundSync();
  return record;
}

export async function discardQueuedChange(accountId: string, entityKey: string): Promise<void> {
  await removeOfflineQueueRecord(`${accountId}:${entityKey}`);
  dispatchWindowEvent('offline:queue-change', { accountId });
}

let syncInFlight: Promise<{ synced: number; conflicts: number; remaining: number }> | null = null;

export async function syncOfflineQueue(accountId: string): Promise<{ synced: number; conflicts: number; remaining: number }> {
  if (syncInFlight) return syncInFlight;
  syncInFlight = (async () => {
    if (!accountId || accountId === 'public' || isOffline()) return { synced: 0, conflicts: 0, remaining: (await listOfflineQueue(accountId)).length };
    const queue = await listOfflineQueue(accountId);
    const pending = queue.filter((item) => item.status === 'pending');
    if (!pending.length) return { synced: 0, conflicts: 0, remaining: queue.length };
    const { data } = await supabase?.auth.getSession() ?? { data: { session: null } };
    const token = data.session?.access_token;
    if (!token) return { synced: 0, conflicts: 0, remaining: queue.length };
    let synced = 0;
    let conflicts = 0;
    for (const item of pending) {
      const syncing = { ...item, status: 'syncing' as const, attempts: item.attempts + 1, lastError: undefined };
      await updateOfflineQueueRecord(syncing);
      try {
        const result = await callApi<unknown>(item.action, item.payload, token);
        dispatchWindowEvent('offline:sync-result', { accountId, action: item.action, entityKey: item.entityKey, payload: item.payload, result });
        await removeOfflineQueueRecord(item.key);
        synced += 1;
        dispatchWindowEvent('offline:queue-change', { accountId });
      } catch (cause) {
        const status = cause && typeof cause === 'object' && 'status' in cause ? Number((cause as { status?: number }).status) : 0;
        if (status === 409) {
          conflicts += 1;
          await updateOfflineQueueRecord({ ...syncing, status: 'conflict', lastError: cause instanceof Error ? cause.message : 'A newer server version conflicts with this queued change.' });
          dispatchWindowEvent('offline:conflict', { accountId, action: item.action, entityKey: item.entityKey, payload: item.payload, message: cause instanceof Error ? cause.message : 'A newer server version conflicts with this queued change.' });
          continue;
        }
        if (isNetworkFailure(cause) || status === 401) {
          await updateOfflineQueueRecord({ ...syncing, status: 'pending', lastError: cause instanceof Error ? cause.message : 'The connection was interrupted.' });
          break;
        }
        await updateOfflineQueueRecord({ ...syncing, status: 'failed', lastError: cause instanceof Error ? cause.message : 'This queued change could not be applied.' });
        dispatchWindowEvent('offline:queue-failed', { accountId, action: item.action, entityKey: item.entityKey, payload: item.payload, message: cause instanceof Error ? cause.message : 'This queued change could not be applied.' });
      }
    }
    const remaining = (await listOfflineQueue(accountId)).length;
    if (synced) {
      await setOfflineMeta('lastSync', Date.now());
      dispatchWindowEvent('offline:sync-complete', { accountId, synced, conflicts, remaining });
    }
    return { synced, conflicts, remaining };
  })().finally(() => { syncInFlight = null; });
  return syncInFlight;
}

export async function registerBackgroundSync(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false;
  try {
    const registration = await navigator.serviceWorker.ready;
    const sync = (registration as ServiceWorkerRegistration & { sync?: { register: (tag: string) => Promise<void> } }).sync;
    if (!sync) return false;
    await sync.register('internshipnode-sync');
    return true;
  } catch {
    return false;
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false;
  try { return await navigator.storage.persist(); } catch { return false; }
}

export async function getLastSync(): Promise<number | null> {
  return getOfflineMeta<number>('lastSync');
}

function dispatchWindowEvent(name: string, detail: Record<string, unknown>) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(name, { detail }));
}
