import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';
import { createAppApiHandler, serializeForHttp } from '../supabase/functions/_shared/http.ts';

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
