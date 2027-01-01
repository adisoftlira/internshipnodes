import { supabase, supabasePublishableKey } from './supabase';

const projectUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/+$/, '');
const configuredCmsUrl = (import.meta.env.VITE_SUPABASE_CMS_API_URL as string | undefined)?.trim();

export function cmsApiUrl() {
  if (configuredCmsUrl) return configuredCmsUrl;
  if (!projectUrl) throw new Error('Content services are temporarily unavailable. Please try again later.');
  return `${projectUrl}/functions/v1/cms-api`;
}

/** Calls the website content edge function. Public reads work without a session. */
export async function callCmsApi<T = unknown>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  if (!supabasePublishableKey) throw new Error('Content services are temporarily unavailable. Please try again later.');
  const token = supabase ? (await supabase.auth.getSession()).data.session?.access_token : undefined;
  const headers: Record<string, string> = { 'Content-Type': 'application/json', apikey: supabasePublishableKey };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(cmsApiUrl(), { method: 'POST', headers, body: JSON.stringify({ ...payload, action }) });
  const result = await response.json().catch(() => null) as { error?: string; data?: T } | null;
  if (!response.ok) {
    const error = new Error(result?.error || 'The content service could not complete the request.') as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  if (!result || !('data' in result)) throw new Error('The content service returned an unexpected response.');
  return result.data as T;
}
