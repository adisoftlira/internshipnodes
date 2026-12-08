import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';
import { createAppApiHandler, describeUnexpectedError, serializeForHttp } from '../supabase/functions/_shared/http.ts';
import { publicActions as productionPublicActions } from '../supabase/functions/_shared/publicActions.ts';

const origin = 'https://internshipnodes.example';
const allowedOrigins = new Set([origin]);
const publicActions = new Set(['publicRead']);

function request(method: string, body?: string, extraHeaders: Record<string, string> = {}) {
  const headers = new Headers({ Origin: origin, ...extraHeaders });
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  return new Request('https://project.supabase.co/functions/v1/app-api', {
    method,
    headers,
    ...(body === undefined ? {} : { body }),
  });
}

Deno.test('CORS allows configured origins and handles preflight without invoking auth', async () => {
  let authenticated = false;
  const handler = createAppApiHandler({
    allowedOrigins,
    publicActions,
    authenticate: async () => { authenticated = true; return { id: 'user-1' }; },
    dispatch: async () => ({ ok: true }),
  });
  const response = await handler(request('OPTIONS'));
  assertEquals(response.status, 204);
  assertEquals(response.headers.get('Access-Control-Allow-Origin'), origin);
  assertStringIncludes(response.headers.get('Access-Control-Allow-Headers') ?? '', 'Apikey');
  assertEquals(response.headers.get('Cache-Control'), 'no-store');
  assertEquals(authenticated, false);
});

Deno.test('disallowed or missing origins are rejected without a permissive CORS header', async () => {
  const handler = createAppApiHandler({
    allowedOrigins,
    publicActions,
    authenticate: async () => ({ id: 'user-1' }),
    dispatch: async () => ({ ok: true }),
  });
  const response = await handler(new Request('https://project.supabase.co/functions/v1/app-api', { method: 'POST', body: '{}' }));
  assertEquals(response.status, 403);
  assertEquals(response.headers.get('Access-Control-Allow-Origin'), null);
});

Deno.test('non-POST methods and malformed/non-object JSON map to 405 and 400', async () => {
  const handler = createAppApiHandler({
    allowedOrigins,
    publicActions,
    authenticate: async () => ({ id: 'user-1' }),
    dispatch: async () => ({ ok: true }),
  });
  assertEquals((await handler(request('GET'))).status, 405);
  assertEquals((await handler(request('POST', '{'))).status, 400);
  assertEquals((await handler(request('POST', '[]'))).status, 400);
});

Deno.test('public dispatch omits auth and strips action; protected dispatch receives current bearer token', async () => {
  const calls: Array<{ action: string; payload: Record<string, unknown>; actor: unknown }> = [];
  let authHeader: string | null = null;
  const handler = createAppApiHandler({
    allowedOrigins,
    publicActions,
    authenticate: async (authorization) => { authHeader = authorization; return { id: 'verified-user' }; },
    dispatch: async (action, payload, actor) => {
      calls.push({ action, payload, actor });
      return { observed: 1n, at: new Date('2026-01-02T03:04:05.000Z') };
    },
  });
  const publicResponse = await handler(request('POST', JSON.stringify({ action: 'publicRead', filter: 'published' })));
  assertEquals(publicResponse.status, 200);
  assertEquals(calls[0], { action: 'publicRead', payload: { filter: 'published' }, actor: null });
  assertEquals(authHeader, null);
  const publicJson = await publicResponse.json();
  assertEquals(publicJson.data.observed, '1');
  assertEquals(publicJson.data.at, '2026-01-02T03:04:05.000Z');

  const protectedResponse = await handler(request('POST', JSON.stringify({ action: 'privateRead', id: 'target' }), { Authorization: 'Bearer session-token' }));
  assertEquals(protectedResponse.status, 200);
  assertEquals(authHeader, 'Bearer session-token');
  assertEquals(calls[1], { action: 'privateRead', payload: { id: 'target' }, actor: { id: 'verified-user' } });
});

Deno.test('event save actions are protected through the dispatcher path', async () => {
  let authenticateCalls = 0;
  const handler = createAppApiHandler({
    allowedOrigins,
    publicActions: productionPublicActions,
    authenticate: async (authorization) => {
      authenticateCalls += 1;
      if (!authorization || authorization === 'Bearer invalid') throw Object.assign(new Error('Sign in required'), { code: 'unauthenticated' });
      return { id: 'verified-user' };
    },
    dispatch: async (action, _payload, actor) => ({ action, actor }),
  });
  for (const action of ['saveEvent', 'removeEventSave']) {
    const missing = await handler(request('POST', JSON.stringify({ action, eventId: 'event-1' })));
    assertEquals(missing.status, 401, `${action} without authentication`);
    const invalid = await handler(request('POST', JSON.stringify({ action, eventId: 'event-1' }), { Authorization: 'Bearer invalid' }));
    assertEquals(invalid.status, 401, `${action} with invalid authentication`);
    const valid = await handler(request('POST', JSON.stringify({ action, eventId: 'event-1' }), { Authorization: 'Bearer valid' }));
    assertEquals(valid.status, 200, `${action} with valid authentication`);
    assertEquals((await valid.json()).data, { action, actor: { id: 'verified-user' } });
  }
  assertEquals(authenticateCalls, 6);
});

Deno.test('public listings stay public while the personal dashboard stays protected', async () => {
  const authenticated: string[] = [];
  const dispatched: string[] = [];
  const handler = createAppApiHandler({
    allowedOrigins,
    publicActions: productionPublicActions,
    authenticate: async (authorization) => {
      authenticated.push(authorization ?? 'missing');
      if (!authorization) throw Object.assign(new Error('Sign in required'), { code: 'unauthenticated' });
      return { id: 'verified-user' };
    },
    dispatch: async (action) => {
      dispatched.push(action);
      return { action };
    },
  });

  const publicResponse = await handler(request('POST', JSON.stringify({ action: 'getPublicInternshipListings' })));
  assertEquals(publicResponse.status, 200);
  assertEquals(authenticated, []);
  assertEquals(dispatched, ['getPublicInternshipListings']);

  const missingAuthResponse = await handler(request('POST', JSON.stringify({ action: 'getMyDashboard' })));
  assertEquals(missingAuthResponse.status, 401);
  assertEquals(authenticated, ['missing']);
  assertEquals(dispatched, ['getPublicInternshipListings']);

  const authenticatedResponse = await handler(request('POST', JSON.stringify({ action: 'getMyDashboard' }), { Authorization: 'Bearer valid' }));
  assertEquals(authenticatedResponse.status, 200);
  assertEquals(authenticated, ['missing', 'Bearer valid']);
  assertEquals(dispatched, ['getPublicInternshipListings', 'getMyDashboard']);
});

Deno.test('invalid initialization returns a controlled sanitized response before authentication or dispatch', async () => {
  let authenticated = false;
  let dispatched = false;
  const handler = createAppApiHandler({
    allowedOrigins,
    publicActions,
    initializationError: { code: 'unavailable', message: 'The application service is temporarily unavailable.' },
    authenticate: async () => { authenticated = true; return { id: 'user-1' }; },
    dispatch: async () => { dispatched = true; return { ok: true }; },
  });
  const response = await handler(request('POST', JSON.stringify({ action: 'privateRead' }), { Authorization: 'Bearer valid' }));
  assertEquals(response.status, 503);
  assertEquals(await response.json(), { error: 'The application service is temporarily unavailable.' });
  assertEquals(authenticated, false);
  assertEquals(dispatched, false);
});

Deno.test('coded identity, permission, validation, and service errors retain status mapping', async () => {
  for (const [code, status] of [
    ['unauthenticated', 401], ['permission-denied', 403], ['invalid-argument', 400],
    ['not-found', 404], ['already-exists', 409], ['failed-precondition', 409], ['unavailable', 503],
  ] as const) {
    const handler = createAppApiHandler({
      allowedOrigins,
      publicActions,
      authenticate: async () => { throw Object.assign(new Error(code), { code }); },
      dispatch: async () => ({ ok: true }),
    });
    const response = await handler(request('POST', JSON.stringify({ action: 'privateRead' })));
    assertEquals(response.status, status, code);
    assertEquals((await response.json()).error, code);
  }
});

Deno.test('unknown errors fail closed as a generic 500 without leaking internal details', async () => {
  const handler = createAppApiHandler({
    allowedOrigins,
    publicActions,
    authenticate: async () => ({ id: 'user-1' }),
    dispatch: async () => { throw new Error('private service account detail'); },
    logUnexpectedError: () => undefined,
  });
  const response = await handler(request('POST', JSON.stringify({ action: 'privateRead' })));
  assertEquals(response.status, 500);
  const body = await response.json();
  assertEquals(body.error, 'The application request could not be completed.');
  assert(!JSON.stringify(body).includes('private service account detail'));
});

Deno.test('unexpected error diagnostics redact identifiers and tokens while retaining safe backend classification', () => {
  const described = describeUnexpectedError(Object.assign(new Error('Firestore denied user@example.com at 12345678-1234-1234-1234-123456789abc with Bearer secret-token'), {
    name: 'FirestoreRestError', code: 'PERMISSION_DENIED', status: 403, statusText: 'Forbidden',
  }));
  assertEquals(described.name, 'FirestoreRestError');
  assertEquals(described.code, 'PERMISSION_DENIED');
  assertEquals(described.status, '403');
  assertEquals(described.statusText, 'Forbidden');
  assertEquals(described.message, 'Firestore denied <redacted-email> at <redacted-id> with <redacted-token>');
});

Deno.test('standalone serializer safely normalizes Firestore timestamp-like values and BigInt', () => {
  const value = serializeForHttp({
    count: 90071992547409931234n,
    date: new Date('2026-11-26T10:00:00.000Z'),
    legacyTimestamp: { toDate: () => new Date('2026-11-26T10:00:00.000Z') },
    invalidDate: new Date(Number.NaN),
  });
  assertEquals(value, {
    count: '90071992547409931234',
    date: '2026-11-26T10:00:00.000Z',
    legacyTimestamp: '2026-11-26T10:00:00.000Z',
    invalidDate: null,
  });
});
