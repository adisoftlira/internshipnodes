import { supabase, supabasePublishableKey } from './supabase';

export type ApiError = Error & { status?: number };

const projectUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/+$/, '');
const configuredApiUrl = (import.meta.env.VITE_SUPABASE_APP_API_URL as string | undefined)?.trim();
export const API_REQUEST_TIMEOUT_MS = 20_000;

export function appApiUrl() {
  if (configuredApiUrl) return configuredApiUrl;
  if (!projectUrl) throw new Error('Account services are temporarily unavailable. Please try again later.');
  return `${projectUrl}/functions/v1/app-api`;
}

export async function callApi<T = unknown>(
  action: string,
  payload: Record<string, unknown> = {},
  accessToken?: string,
): Promise<T> {
  if (!supabasePublishableKey) throw new Error('Account services are temporarily unavailable. Please try again later.');

  let token = accessToken;
  if (!token && supabase) {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw new Error('We could not verify your sign-in. Please try again.');
    token = data.session?.access_token;
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    apikey: supabasePublishableKey,
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), API_REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(appApiUrl(), {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...payload, action }),
      signal: controller.signal,
    });
    const result = await response.json().catch((cause: unknown) => {
      if (controller.signal.aborted) throw cause;
      return null;
    }) as { error?: string; data?: T } | null;
    if (!response.ok) {
      const responseMessage = result?.error || '';
      const publicMessage = /supabase|vite|edge function|backend|application api/i.test(responseMessage)
        ? 'We could not complete your request. Please try again.'
        : responseMessage || 'The application service could not complete the request.';
      const error = new Error(publicMessage) as ApiError;
      error.status = response.status;
      throw error;
    }
    if (!result || !('data' in result)) throw new Error('We could not complete your request. Please try again.');
    return result.data as T;
  } catch (cause) {
    if (controller.signal.aborted) throw new Error('The service took too long to respond. Please try again.');
    throw cause;
  } finally {
    clearTimeout(timeout);
  }
}
