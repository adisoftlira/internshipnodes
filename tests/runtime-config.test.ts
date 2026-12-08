import { assertEquals, assertThrows } from 'jsr:@std/assert@1';
import { loadAppApiRuntimeConfig, RuntimeConfigurationError, type RuntimeEnv } from '../supabase/functions/_shared/runtimeConfig.ts';

const serviceAccount = JSON.stringify({
  project_id: 'test-project',
  client_email: 'edge@test-project.iam.gserviceaccount.com',
  private_key: '-----BEGIN PRIVATE KEY-----\\nTEST\\n-----END PRIVATE KEY-----\\n',
});

function env(overrides: Record<string, string | undefined> = {}): RuntimeEnv {
  const values: Record<string, string | undefined> = {
    FIREBASE_PROJECT_ID: 'test-project',
    FIREBASE_SERVICE_ACCOUNT_JSON: serviceAccount,
    SUPABASE_URL: 'https://test.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key',
    APP_ALLOWED_ORIGINS: 'https://app.example, http://localhost:5173',
    ...overrides,
  };
  return { get: (name) => values[name] };
}

Deno.test('valid runtime configuration preserves required values without contacting services', () => {
  const config = loadAppApiRuntimeConfig(env());
  assertEquals(config.projectId, 'test-project');
  assertEquals(config.supabaseUrl, 'https://test.supabase.co');
  assertEquals(config.supabaseServiceRoleKey, 'test-service-role-key');
  assertEquals([...config.allowedOrigins], ['https://app.example', 'http://localhost:5173']);
});

Deno.test('default production CORS origins exclude local development origins', () => {
  const config = loadAppApiRuntimeConfig(env({ APP_ALLOWED_ORIGINS: '' }));
  assertEquals([...config.allowedOrigins], ['https://aditernship.web.app', 'https://aditernship.firebaseapp.com']);
});

Deno.test('missing required runtime values fail with a sanitized configuration error', () => {
  for (const name of ['FIREBASE_SERVICE_ACCOUNT_JSON', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'] as const) {
    assertThrows(() => loadAppApiRuntimeConfig(env({ [name]: '' })), RuntimeConfigurationError);
  }
});

Deno.test('malformed or incomplete service-account configuration fails closed', () => {
  for (const value of ['not-json', '{}', JSON.stringify({ client_email: 'edge@example.com' }), JSON.stringify({ private_key: 'not-a-pem', client_email: 'edge@example.com' })]) {
    assertThrows(() => loadAppApiRuntimeConfig(env({ FIREBASE_SERVICE_ACCOUNT_JSON: value })), RuntimeConfigurationError);
  }
});

Deno.test('invalid Supabase URL and secret-key configuration fail closed without exposing values', () => {
  assertThrows(() => loadAppApiRuntimeConfig(env({ SUPABASE_URL: 'not-a-url' })), RuntimeConfigurationError);
  assertThrows(() => loadAppApiRuntimeConfig(env({ SUPABASE_SERVICE_ROLE_KEY: '', SUPABASE_SECRET_KEYS: '{not-json}' })), RuntimeConfigurationError);
  try {
    loadAppApiRuntimeConfig(env({ SUPABASE_URL: 'not-a-url' }));
  } catch (cause) {
    assertEquals((cause as Error).message, 'The application service is temporarily unavailable.');
  }
});
