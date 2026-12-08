export type RuntimeEnv = { get(name: string): string | undefined };

export const DEFAULT_APP_ALLOWED_ORIGINS = [
  'https://aditernship.web.app',
  'https://aditernship.firebaseapp.com',
] as const;

export type AppApiRuntimeConfig = {
  projectId: string;
  serviceAccountJson: string;
  supabaseUrl: string;
  supabaseServiceRoleKey: string;
  allowedOrigins: Set<string>;
};

export class RuntimeConfigurationError extends Error {
  readonly code = 'unavailable';

  constructor() {
    super('The application service is temporarily unavailable.');
    this.name = 'RuntimeConfigurationError';
  }
}

function requiredText(value: string | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

function parseServiceAccount(value: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new RuntimeConfigurationError();
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new RuntimeConfigurationError();
  const account = parsed as Record<string, unknown>;
  if (typeof account.client_email !== 'string' || !account.client_email.trim()) throw new RuntimeConfigurationError();
  if (typeof account.private_key !== 'string' || !account.private_key.includes('BEGIN PRIVATE KEY')) throw new RuntimeConfigurationError();
  return account;
}

function parseSupabaseSecretKeys(value: string): string {
  if (!value) return '';
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new RuntimeConfigurationError();
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new RuntimeConfigurationError();
  const defaultKey = (parsed as Record<string, unknown>).default;
  return typeof defaultKey === 'string' ? defaultKey.trim() : '';
}

function validateSupabaseUrl(value: string): string {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || !url.host) throw new Error('invalid');
  } catch {
    throw new RuntimeConfigurationError();
  }
  return value;
}

export function loadAppApiRuntimeConfig(env: RuntimeEnv): AppApiRuntimeConfig {
  const serviceAccountJson = requiredText(env.get('FIREBASE_SERVICE_ACCOUNT_JSON'));
  if (!serviceAccountJson) throw new RuntimeConfigurationError();
  const account = parseServiceAccount(serviceAccountJson);
  const projectId = requiredText(env.get('FIREBASE_PROJECT_ID')) || (typeof account.project_id === 'string' ? account.project_id.trim() : 'aditermship');
  if (!projectId) throw new RuntimeConfigurationError();

  const supabaseUrl = validateSupabaseUrl(requiredText(env.get('SUPABASE_URL')));
  const supabaseServiceRoleKey = requiredText(env.get('SUPABASE_SERVICE_ROLE_KEY')) || parseSupabaseSecretKeys(requiredText(env.get('SUPABASE_SECRET_KEYS')));
  if (!supabaseServiceRoleKey) throw new RuntimeConfigurationError();

  const allowedOrigins = new Set((env.get('APP_ALLOWED_ORIGINS') || DEFAULT_APP_ALLOWED_ORIGINS.join(','))
    .split(',').map((item) => item.trim()).filter(Boolean));
  return { projectId, serviceAccountJson, supabaseUrl, supabaseServiceRoleKey, allowedOrigins };
}
