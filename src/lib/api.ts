import { supabase, supabasePublishableKey } from './supabase';

export type ApiError = Error & { status?: number };

const projectUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/+$/, '');
const configuredApiUrl = (import.meta.env.VITE_SUPABASE_APP_API_URL as string | undefined)?.trim();

export function appApiUrl() {
  if (configuredApiUrl) return configuredApiUrl;
  if (!projectUrl) throw new Error('The Supabase project URL is not configured.');
  return `${projectUrl}/functions/v1/app-api`;
}

export async function callApi<T = unknown>(
  action: string,
  payload: Record<string, unknown> = {},
  accessToken?: string,
): Promise<T> {
  if (!supabasePublishableKey) throw new Error('The Supabase publishable key is not configured.');

  let token = accessToken;
  if (!token && supabase) {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    token = data.session?.access_token;
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    apikey: supabasePublishableKey,
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(appApiUrl(), {
    method: 'POST',
    headers,
    body: JSON.stringify({ ...payload, action }),
  });
  const result = await response.json().catch(() => null) as { error?: string; data?: T } | null;
  if (!response.ok) {
    const error = new Error(result?.error || 'The application service could not complete the request.') as ApiError;
    error.status = response.status;
    throw error;
  }
  if (!result || !('data' in result)) throw new Error('The application service returned an invalid response.');
  return result.data as T;
}
