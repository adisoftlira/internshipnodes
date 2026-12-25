import { OFFLINE_QUEUE_ACTIONS } from './offlineConfig';

export type OfflineCacheRecord = {
  key: string;
  accountId: string;
  action: string;
  payload: string;
  data: unknown;
  updatedAt: number;
};

export type OfflineDraftRecord = {
  key: string;
  accountId: string;
  kind: string;
  entityId: string;
  data: unknown;
  updatedAt: number;
};

export type OfflineQueueStatus = 'pending' | 'syncing' | 'conflict' | 'failed';

export type OfflineQueueRecord = {
  key: string;
  accountId: string;
  action: string;
  payload: Record<string, unknown>;
  entityKey: string;
  baseUpdatedAt?: string;
  createdAt: number;
  attempts: number;
  status: OfflineQueueStatus;
  lastError?: string;
};

const DB_NAME = 'internshipnode-offline';
const DB_VERSION = 1;
const CACHE_STORE = 'cache';
const DRAFT_STORE = 'drafts';
const QUEUE_STORE = 'queue';
const META_STORE = 'meta';

let databasePromise: Promise<IDBDatabase | null> | null = null;
let accountGeneration = 0;

export function offlineAccountGeneration() {
  return accountGeneration;
}

function openDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (databasePromise) return databasePromise;
  databasePromise = new Promise((resolve) => {
    let settled = false;
    const finish = (database: IDBDatabase | null) => {
      if (settled) return;
      settled = true;
      resolve(database);
    };
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(CACHE_STORE)) {
          const store = database.createObjectStore(CACHE_STORE, { keyPath: 'key' });
          store.createIndex('account', 'accountId');
        }
        if (!database.objectStoreNames.contains(DRAFT_STORE)) {
          const store = database.createObjectStore(DRAFT_STORE, { keyPath: 'key' });
          store.createIndex('account', 'accountId');
        }
        if (!database.objectStoreNames.contains(QUEUE_STORE)) {
          const store = database.createObjectStore(QUEUE_STORE, { keyPath: 'key' });
          store.createIndex('account', 'accountId');
          store.createIndex('status', 'status');
        }
        if (!database.objectStoreNames.contains(META_STORE)) database.createObjectStore(META_STORE, { keyPath: 'key' });
      };
      request.onsuccess = () => finish(request.result);
      request.onerror = () => finish(null);
      request.onblocked = () => finish(null);
    } catch {
      finish(null);
    }
  });
  return databasePromise;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Offline storage request failed.'));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('Offline storage transaction failed.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('Offline storage transaction was aborted.'));
  });
}

export function stableSerialize(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableSerialize).join(',')}]`;
  return `{${Object.keys(value as Record<string, unknown>).sort().map((key) => `${JSON.stringify(key)}:${stableSerialize((value as Record<string, unknown>)[key])}`).join(',')}}`;
}

export function offlineCacheKey(accountId: string, action: string, payload: Record<string, unknown>) {
  return `${accountId}:${action}:${stableSerialize(payload)}`;
}

export function offlineDraftKey(accountId: string, kind: string, entityId: string) {
  return `${accountId}:${kind}:${entityId}`;
}

export async function putOfflineCache(record: OfflineCacheRecord): Promise<void> {
  const database = await openDatabase();
  if (!database) return;
  const transaction = database.transaction(CACHE_STORE, 'readwrite');
  transaction.objectStore(CACHE_STORE).put(record);
  await transactionDone(transaction);
}

export async function getOfflineCache(accountId: string, action: string, payload: Record<string, unknown>): Promise<OfflineCacheRecord | null> {
  const database = await openDatabase();
  if (!database) return null;
  const transaction = database.transaction(CACHE_STORE, 'readonly');
  const result = await requestResult(transaction.objectStore(CACHE_STORE).get(offlineCacheKey(accountId, action, payload)) as IDBRequest<OfflineCacheRecord | undefined>);
  return result ?? null;
}

export async function putOfflineDraft(record: OfflineDraftRecord): Promise<void> {
  const database = await openDatabase();
  if (!database) return;
  const transaction = database.transaction(DRAFT_STORE, 'readwrite');
  transaction.objectStore(DRAFT_STORE).put(record);
  await transactionDone(transaction);
}

export async function getOfflineDraft(accountId: string, kind: string, entityId: string): Promise<OfflineDraftRecord | null> {
  const database = await openDatabase();
  if (!database) return null;
  const transaction = database.transaction(DRAFT_STORE, 'readonly');
  const result = await requestResult(transaction.objectStore(DRAFT_STORE).get(offlineDraftKey(accountId, kind, entityId)) as IDBRequest<OfflineDraftRecord | undefined>);
  return result ?? null;
}

export async function deleteOfflineDraft(accountId: string, kind: string, entityId: string): Promise<void> {
  const database = await openDatabase();
  if (!database) return;
  const transaction = database.transaction(DRAFT_STORE, 'readwrite');
  transaction.objectStore(DRAFT_STORE).delete(offlineDraftKey(accountId, kind, entityId));
  await transactionDone(transaction);
}

export async function enqueueOfflineMutation(record: Omit<OfflineQueueRecord, 'key' | 'createdAt' | 'attempts' | 'status'>): Promise<OfflineQueueRecord> {
  if (!OFFLINE_QUEUE_ACTIONS.has(record.action)) throw new Error('This action cannot be queued for offline sync.');
  const key = `${record.accountId}:${record.entityKey}`;
  const database = await openDatabase();
  const existing = database ? await getQueueRecord(key) : null;
  const next: OfflineQueueRecord = {
    ...record,
    key,
    createdAt: existing?.createdAt ?? Date.now(),
    attempts: 0,
    status: 'pending',
    lastError: undefined,
  };
  if (!database) return next;
  const transaction = database.transaction(QUEUE_STORE, 'readwrite');
  transaction.objectStore(QUEUE_STORE).put(next);
  await transactionDone(transaction);
  return next;
}

async function getQueueRecord(key: string): Promise<OfflineQueueRecord | null> {
  const database = await openDatabase();
  if (!database) return null;
  const transaction = database.transaction(QUEUE_STORE, 'readonly');
  const result = await requestResult(transaction.objectStore(QUEUE_STORE).get(key) as IDBRequest<OfflineQueueRecord | undefined>);
  return result ?? null;
}

export async function listOfflineQueue(accountId: string): Promise<OfflineQueueRecord[]> {
  const database = await openDatabase();
  if (!database) return [];
  const transaction = database.transaction(QUEUE_STORE, 'readonly');
  const result = await requestResult(transaction.objectStore(QUEUE_STORE).index('account').getAll(IDBKeyRange.only(accountId)) as IDBRequest<OfflineQueueRecord[]>);
  return result.sort((a, b) => a.createdAt - b.createdAt);
}

export async function updateOfflineQueueRecord(record: OfflineQueueRecord): Promise<void> {
  const database = await openDatabase();
  if (!database) return;
  const transaction = database.transaction(QUEUE_STORE, 'readwrite');
  transaction.objectStore(QUEUE_STORE).put(record);
  await transactionDone(transaction);
}

export async function removeOfflineQueueRecord(key: string): Promise<void> {
  const database = await openDatabase();
  if (!database) return;
  const transaction = database.transaction(QUEUE_STORE, 'readwrite');
  transaction.objectStore(QUEUE_STORE).delete(key);
  await transactionDone(transaction);
}

export async function getOfflineMeta<T>(key: string): Promise<T | null> {
  const database = await openDatabase();
  if (!database) return null;
  const transaction = database.transaction(META_STORE, 'readonly');
  const result = await requestResult(transaction.objectStore(META_STORE).get(key) as IDBRequest<{ key: string; value: T } | undefined>);
  return result?.value ?? null;
}

export async function setOfflineMeta<T>(key: string, value: T): Promise<void> {
  const database = await openDatabase();
  if (!database) return;
  const transaction = database.transaction(META_STORE, 'readwrite');
  transaction.objectStore(META_STORE).put({ key, value });
  await transactionDone(transaction);
}

export async function clearPrivateOfflineData(accountId: string): Promise<void> {
  if (!accountId || accountId === 'public') return;
  accountGeneration += 1;
  const database = await openDatabase();
  if (!database) return;
  const transaction = database.transaction([CACHE_STORE, DRAFT_STORE, QUEUE_STORE], 'readwrite');
  for (const storeName of [CACHE_STORE, DRAFT_STORE, QUEUE_STORE]) {
    const store = transaction.objectStore(storeName);
    const cursorRequest = store.index('account').openCursor(IDBKeyRange.only(accountId));
    cursorRequest.onsuccess = () => {
      const cursor = cursorRequest.result;
      if (!cursor) return;
      cursor.delete();
      cursor.continue();
    };
  }
  await transactionDone(transaction);
}

export async function purgeOtherAccountData(activeAccountId: string): Promise<void> {
  accountGeneration += 1;
  const database = await openDatabase();
  if (!database) return;
  const transaction = database.transaction([CACHE_STORE, DRAFT_STORE, QUEUE_STORE], 'readwrite');
  for (const storeName of [CACHE_STORE, DRAFT_STORE, QUEUE_STORE]) {
    const store = transaction.objectStore(storeName);
    const cursorRequest = store.openCursor();
    cursorRequest.onsuccess = () => {
      const cursor = cursorRequest.result;
      if (!cursor) return;
      const accountId = String((cursor.value as { accountId?: string }).accountId ?? '');
      if (accountId && accountId !== 'public' && accountId !== activeAccountId) cursor.delete();
      cursor.continue();
    };
  }
  await transactionDone(transaction);
}

export async function clearPublicOfflineCache(): Promise<void> {
  const database = await openDatabase();
  if (!database) return;
  const transaction = database.transaction(CACHE_STORE, 'readwrite');
  const store = transaction.objectStore(CACHE_STORE);
  const cursorRequest = store.index('account').openCursor(IDBKeyRange.only('public'));
  cursorRequest.onsuccess = () => {
    const cursor = cursorRequest.result;
    if (!cursor) return;
    cursor.delete();
    cursor.continue();
  };
  await transactionDone(transaction);
}
