import { supabase } from './supabase';

const firebaseProjectId = 'aditermship';
const firebaseFunctionsRegion = import.meta.env.VITE_FIREBASE_FUNCTIONS_REGION || 'africa-south1';

export type ApiError = Error & { status?: number };

export function appApiUrl() {
  if (import.meta.env.VITE_USE_FIREBASE_EMULATORS === 'true') {
    return `http://127.0.0.1:5001/${firebaseProjectId}/${firebaseFunctionsRegion}/appApi`;
  }
  return `https://${firebaseFunctionsRegion}-${firebaseProjectId}.cloudfunctions.net/appApi`;
}

export async function callApi<T = unknown>(
  action: string,
  payload: Record<string, unknown> = {},
  accessToken?: string,
): Promise<T> {
  let token = accessToken;
  if (!token && supabase) {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    token = data.session?.access_token;
  }
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(appApiUrl(), {
    method: 'POST',
    headers,
    body: JSON.stringify({ action, ...payload }),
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
