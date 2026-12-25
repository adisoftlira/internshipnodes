import { supabase, supabasePublishableKey } from './supabase';
import { accountIdFromToken, isNetworkFailure, isOffline, OFFLINE_CACHE_ACTIONS, OfflineActionError, OfflineDataUnavailableError } from './offlineConfig';
import { getOfflineCache, offlineAccountGeneration, offlineCacheKey, putOfflineCache } from './offlineDb';

export type ApiError = Error & { status?: number };
export type ApiRequestOptions = {
  signal?: AbortSignal;
  retries?: number;
  cacheTtlMs?: number;
  timeoutMs?: number;
};

const projectUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/+$/, '');
const configuredApiUrl = (import.meta.env.VITE_SUPABASE_APP_API_URL as string | undefined)?.trim();
export const API_REQUEST_TIMEOUT_MS = 20_000;
export const API_PUBLIC_CACHE_TTL_MS = 15_000;
const DEFAULT_READ_RETRIES = 2;
const RETRY_BASE_DELAY_MS = 250;

const READ_ACTIONS = new Set([
  'whoAmI',
  'getPublicInternshipListings', 'getPublicInternshipDetail', 'getPublicContent', 'getPublicSitePage',
  'getPublicSiteSettings', 'getPublicInstitutions', 'getPublicInstitutionDetail', 'getPublicOrganizations', 'getPublicOrganizationDetail', 'getPublicInsights', 'getPublicStudentDirectory', 'getPublicStudentProfile',
  'getPublicSiteImages', 'getPublishedLegalDocuments', 'getPublishedLegalDocument',
  'getMyDashboard', 'getMyApplicationDetails', 'getMySavedPlacements', 'getMyOrganizationProfile', 'getMyInstitutionProfile', 'getMyLogbookWorkspace', 'getMyCoordinatorWorkspace', 'getMyCoordinatorVisits',
  'getMyCvDocuments', 'getMyCvDocument', 'listMyCvEvidence', 'getMyStudentServiceRequests', 'getStudentServiceRequest', 'getAdminStudentServiceRequests',
  'getMySkills',
  'getMyCoordinatorPlacementDetails', 'getMyCoordinatorSkillEndorsements', 'getMyNotifications',
  'getMyNotificationPreferences', 'getMySkillWorkspace', 'getMyPublishedListings', 'getMySupportConversations',
  'getMyPlacementChangeRequests', 'getMyAssessments', 'getMySupervisionWorkspace', 'getInstitutionConfiguration',
  'getInstitutionAnalytics', 'getInstitutionGovernance', 'dashboard', 'getAdminOperationalHealth', 'getAdminSitePages', 'getAdminWebsiteImageSlots', 'adminQueryRecords',
  'adminOperationalQuery', 'adminAuditQuery', 'getEmailAdminDashboard', 'listEmailAdminRecords', 'getEmailSystemConfiguration', 'listEmailActivity', 'getEmailProviderStatus', 'listAutomatedEmailTemplates',
  'getEmailAutomationHealth', 'validateEmailAutomationSetup', 'previewEmailTemplate', 'previewEmailCampaign',
  'listMediaAssets', 'listIncompleteMediaUploads', 'listOrphanedMediaObjects', 'getMediaAssetDownload',
]);
const PUBLIC_CACHE_ACTIONS = new Set([
  'getPublicInternshipListings', 'getPublicInternshipDetail', 'getPublicContent', 'getPublicSitePage',
  'getPublicSiteSettings', 'getPublicInstitutions', 'getPublicInstitutionDetail', 'getPublicOrganizations', 'getPublicOrganizationDetail', 'getPublicInsights',
  'getPublicSiteImages', 'getPublishedLegalDocuments', 'getPublishedLegalDocument',
]);
const inFlight = new Map<string, Promise<unknown>>();
const responseCache = new Map<string, { expiresAt: number; data: unknown }>();
let sessionPromise: Promise<string | undefined> | null = null;

export function appApiUrl() {
  if (configuredApiUrl) return configuredApiUrl;
  if (!projectUrl) throw new Error('Account services are temporarily unavailable. Please try again later.');
  return `${projectUrl}/functions/v1/app-api`;
}

export function isRetryableReadStatus(status: number) {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  return `{${Object.keys(value as Record<string, unknown>).sort().map((key) => `${JSON.stringify(key)}:${stableStringify((value as Record<string, unknown>)[key])}`).join(',')}}`;
}

function requestKey(action: string, payload: Record<string, unknown>, token?: string) {
  return `${action}:${stableStringify(payload)}:${token ?? 'anonymous'}`;
}

function isAbortError(cause: unknown) {
  return cause instanceof DOMException && cause.name === 'AbortError'
    || cause instanceof Error && cause.name === 'AbortError';
}

function wait(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    if (!signal) return;
    const abort = () => { clearTimeout(timer); reject(new DOMException('The request was cancelled.', 'AbortError')); };
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
  });
}

async function currentToken(accessToken?: string) {
  if (accessToken || !supabase) return accessToken;
  if (!sessionPromise) {
    sessionPromise = supabase.auth.getSession().then(({ data, error }) => {
      if (error) throw new Error('We could not verify your sign-in. Please try again.');
      return data.session?.access_token;
    }).finally(() => { sessionPromise = null; });
  }
  return sessionPromise;
}

async function request<T>(action: string, payload: Record<string, unknown>, token: string | undefined, options: ApiRequestOptions): Promise<T> {
  const retries = READ_ACTIONS.has(action) ? Math.max(0, Math.min(options.retries ?? DEFAULT_READ_RETRIES, 3)) : 0;
  for (let attempt = 0; ; attempt += 1) {
    if (options.signal?.aborted) throw new DOMException('The request was cancelled.', 'AbortError');
    const controller = new AbortController();
    const abortFromCaller = () => controller.abort();
    options.signal?.addEventListener('abort', abortFromCaller, { once: true });
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? API_REQUEST_TIMEOUT_MS);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json', apikey: supabasePublishableKey! };
      if (token) headers.Authorization = `Bearer ${token}`;
      const response = await fetch(appApiUrl(), { method: 'POST', headers, body: JSON.stringify({ ...payload, action }), signal: controller.signal });
      const result = await response.json().catch((cause: unknown) => { if (controller.signal.aborted) throw cause; return null; }) as { error?: string; data?: T } | null;
      if (!response.ok) {
        const error = new Error(/supabase|vite|edge function|backend|application api/i.test(result?.error || '') ? 'We could not complete your request. Please try again.' : result?.error || 'The application service could not complete the request.') as ApiError;
        error.status = response.status;
        if (READ_ACTIONS.has(action) && attempt < retries && isRetryableReadStatus(response.status)) { await wait(RETRY_BASE_DELAY_MS * 2 ** attempt, options.signal); continue; }
        throw error;
      }
      if (!result || !('data' in result)) throw new Error('We could not complete your request. Please try again.');
      return result.data as T;
    } catch (cause) {
      if (isAbortError(cause)) {
        if (options.signal?.aborted) throw cause;
        if (attempt < retries) { await wait(RETRY_BASE_DELAY_MS * 2 ** attempt, options.signal); continue; }
        throw new Error('The service took too long to respond. Please try again.');
      }
      if (cause && typeof cause === 'object' && 'status' in cause && !isRetryableReadStatus(Number((cause as ApiError).status))) throw cause;
      if (attempt < retries && READ_ACTIONS.has(action)) { await wait(RETRY_BASE_DELAY_MS * 2 ** attempt, options.signal); continue; }
      throw cause;
    } finally {
      clearTimeout(timeout);
      options.signal?.removeEventListener('abort', abortFromCaller);
    }
  }
}

export async function callApi<T = unknown>(
  action: string,
  payload: Record<string, unknown> = {},
  accessToken?: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  if (!supabasePublishableKey) throw new Error('Account services are temporarily unavailable. Please try again later.');
  const token = await currentToken(accessToken);
  const offlineCacheable = OFFLINE_CACHE_ACTIONS.has(action);
  if (isOffline() && !READ_ACTIONS.has(action)) throw new OfflineActionError();
  if (isOffline() && !offlineCacheable) throw new OfflineDataUnavailableError();
  const key = requestKey(action, payload, token);
  const canDeduplicate = READ_ACTIONS.has(action) && !options.signal;
  const cacheTtlMs = options.cacheTtlMs ?? (PUBLIC_CACHE_ACTIONS.has(action) ? API_PUBLIC_CACHE_TTL_MS : 0);
  if (cacheTtlMs > 0 && !token) {
    const cached = responseCache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.data as T;
    responseCache.delete(key);
  }
  if (canDeduplicate) {
    const existing = inFlight.get(key);
    if (existing) return existing as Promise<T>;
  }
  const accountId = accountIdFromToken(token);
  const cacheGeneration = offlineAccountGeneration();
  const promise = (async () => {
    try {
      const data = await request<T>(action, payload, token, options);
      if (cacheTtlMs > 0 && !token) responseCache.set(key, { data, expiresAt: Date.now() + cacheTtlMs });
      if (offlineCacheable && cacheGeneration === offlineAccountGeneration()) {
        const updatedAt = Date.now();
        await putOfflineCache({
          key: offlineCacheKey(accountId, action, payload),
          accountId,
          action,
          payload: JSON.stringify(payload),
          data,
          updatedAt,
        }).then(() => dispatchOfflineEvent('offline:cache-updated', { action, updatedAt, accountId })).catch(() => undefined);
      }
      return data;
    } catch (cause) {
      if (offlineCacheable && isNetworkFailure(cause)) {
        const cached = await getOfflineCache(accountId, action, payload);
        if (cached) {
          dispatchOfflineEvent('offline:cache-hit', { action, updatedAt: cached.updatedAt, accountId });
          return cached.data as T;
        }
        throw new OfflineDataUnavailableError();
      }
      throw cause;
    }
  })().finally(() => { if (canDeduplicate) inFlight.delete(key); });
  if (canDeduplicate) inFlight.set(key, promise);
  return promise;
}

export function clearApiCaches() {
  responseCache.clear();
}

function dispatchOfflineEvent(name: string, detail: Record<string, unknown>) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(name, { detail }));
}
