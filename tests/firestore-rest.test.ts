import { assert, assertEquals, assertRejects, assertThrows } from 'jsr:@std/assert@1';
import {
  FieldPath,
  FieldValue,
  FirestoreBytesValue,
  FirestoreGeoPointValue,
  FirestoreReferenceValue,
  FirestoreRest,
  FirestoreRestError,
} from '../supabase/functions/_shared/firestore.ts';

type CapturedRequest = { url: string; method: string; headers: Headers; body?: Record<string, unknown> };
type Route = (request: CapturedRequest) => Response | Promise<Response>;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function decodeBase64Url(value: string): Uint8Array {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
}

async function makeCredential() {
  const keyPair = await crypto.subtle.generateKey({
    name: 'RSASSA-PKCS1-v1_5',
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: 'SHA-256',
  }, true, ['sign', 'verify']);
  const der = new Uint8Array(await crypto.subtle.exportKey('pkcs8', keyPair.privateKey));
  const binary = String.fromCharCode(...der);
  const base64 = btoa(binary);
  const lines = base64.match(/.{1,64}/g)?.join('\n') ?? '';
  return {
    json: JSON.stringify({ client_email: 'firestore-bridge@example.iam.gserviceaccount.com', project_id: 'test-project', private_key: `-----BEGIN PRIVATE KEY-----\n${lines}\n-----END PRIVATE KEY-----\n` }),
    publicKey: keyPair.publicKey,
  };
}

async function fixture(route: Route, options: { maxRetries?: number; sleep?: (ms: number) => Promise<void> } = {}) {
  const credential = await makeCredential();
  const requests: CapturedRequest[] = [];
  let tokenRequests = 0;
  const assertions: string[] = [];
  const fetcher: typeof fetch = async (input, init = {}) => {
    const url = String(input);
    if (url === 'https://oauth2.googleapis.com/token') {
      tokenRequests += 1;
      const params = new URLSearchParams(String(init.body ?? ''));
      assertions.push(params.get('assertion') ?? '');
      return json({ access_token: `test-access-${tokenRequests}`, expires_in: 3600 });
    }
    const headers = new Headers(init.headers);
    const body = typeof init.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : undefined;
    const captured = { url, method: init.method ?? 'GET', headers, ...(body ? { body } : {}) };
    requests.push(captured);
    return route(captured);
  };
  const db = new FirestoreRest(credential.json, undefined, { fetcher, maxRetries: options.maxRetries ?? 2, sleep: options.sleep ?? (async () => undefined) });
  return { db, requests, get tokenRequests() { return tokenRequests; }, assertions, publicKey: credential.publicKey };
}

function firestoreDocument(fields: Record<string, unknown>, name = 'projects/test-project/databases/(default)/documents/users/u1') {
  return { name, fields };
}

Deno.test('service-account JWT is RS256-signed with the Firestore datastore scope and cached', async () => {
  const fx = await fixture(() => json(firestoreDocument({ name: { stringValue: 'Ada' } })));
  await fx.db.collection('users').doc('u1').get();
  await fx.db.collection('users').doc('u1').get();
  assertEquals(fx.tokenRequests, 1);
  assertEquals(fx.assertions.length, 1);
  const parts = fx.assertions[0].split('.');
  assertEquals(parts.length, 3);
  const header = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[0])));
  const claims = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[1])));
  assertEquals(header, { alg: 'RS256', typ: 'JWT' });
  assertEquals(claims.iss, 'firestore-bridge@example.iam.gserviceaccount.com');
  assertEquals(claims.scope, 'https://www.googleapis.com/auth/datastore');
  assertEquals(claims.aud, 'https://oauth2.googleapis.com/token');
  assertEquals(claims.exp - claims.iat, 3600);
  const signatureValid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5', fx.publicKey,
    decodeBase64Url(parts[2]).buffer as ArrayBuffer,
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`).buffer as ArrayBuffer,
  );
  assertEquals(signatureValid, true);
});

Deno.test('Firestore typed values encode and decode without losing large integers or timestamps', async () => {
  const fx = await fixture((request) => request.method === 'GET'
    ? json(firestoreDocument({
      integer: { integerValue: '12' },
      large: { integerValue: '90071992547409931234' },
      createdAt: { timestampValue: '2026-11-26T10:00:00.000Z' },
      nested: { mapValue: { fields: { ok: { booleanValue: true } } } },
    }))
    : json({}));
  await fx.db.collection('things').doc('one').set({
    nullish: null,
    enabled: true,
    text: 'hello',
    safeInteger: 12,
    largeInteger: 90071992547409931234n,
    fraction: 1.25,
    timestamp: new Date('2026-11-26T10:00:00.000Z'),
    array: [1, 'two', false],
    nested: { value: 'ok' },
    reference: new FirestoreReferenceValue('projects/test-project/databases/(default)/documents/users/u1'),
    bytes: new FirestoreBytesValue('AQID'),
    point: new FirestoreGeoPointValue(-0.1, 32.6),
  });
  const write = (fx.requests[0].body?.writes as Record<string, unknown>[])[0];
  const fields = (write.update as Record<string, unknown>).fields as Record<string, Record<string, unknown>>;
  assertEquals(fields.nullish, { nullValue: null });
  assertEquals(fields.safeInteger, { integerValue: '12' });
  assertEquals(fields.largeInteger, { integerValue: '90071992547409931234' });
  assertEquals(fields.fraction, { doubleValue: 1.25 });
  assertEquals(fields.timestamp, { timestampValue: '2026-11-26T10:00:00.000Z' });
  assertEquals(fields.reference.referenceValue, 'projects/test-project/databases/(default)/documents/users/u1');
  assertEquals(fields.bytes, { bytesValue: 'AQID' });
  assertEquals(fields.point, { geoPointValue: { latitude: -0.1, longitude: 32.6 } });

  const decoded = await fx.db.collection('users').doc('u1').get();
  assertEquals(decoded.get('integer'), 12);
  assertEquals(decoded.get('large'), 90071992547409931234n);
  assertEquals((decoded.get('createdAt') as Date).toISOString(), '2026-11-26T10:00:00.000Z');
  assertEquals((decoded.get('nested') as Record<string, unknown>).ok, true);
});

Deno.test('invalid Firestore values are rejected before sending a write', async () => {
  const fx = await fixture(() => json({}));
  const ref = fx.db.collection('items').doc('one');
  await assertRejects(() => ref.set({ missing: undefined }), Error, 'Undefined');
  await assertRejects(() => ref.set({ invalid: Number.NaN }), Error, 'Non-finite');
  await assertRejects(() => ref.set({ invalid: Number.POSITIVE_INFINITY }), Error, 'Non-finite');
  await assertRejects(() => ref.set({ invalid: [FieldValue.serverTimestamp()] }), Error, 'inside arrays');
  assertEquals(fx.requests.length, 0);
  assertThrows(() => new FirestoreGeoPointValue(91, 0), Error, 'geopoints');
  assertThrows(() => new FirestoreBytesValue('not-base64!'), Error, 'base64');
  assertThrows(() => new FirestoreReferenceValue('users/u1'), Error, 'fully qualified');
});

Deno.test('merge masks recurse through maps; update masks replace supplied top-level maps without overlap', async () => {
  const fx = await fixture(() => json({}));
  const ref = fx.db.collection('users').doc('u1');
  await ref.set({ profile: { name: 'Ada', preferences: { theme: 'dark' }, empty: {} }, remove: FieldValue.delete() }, { merge: true });
  await ref.update({ profile: { name: 'Grace' }, status: 'active' });
  const mergeWrite = (fx.requests[0].body?.writes as Record<string, unknown>[])[0];
  const updateWrite = (fx.requests[1].body?.writes as Record<string, unknown>[])[0];
  const mergeMask = (mergeWrite.updateMask as { fieldPaths: string[] }).fieldPaths;
  const updateMask = (updateWrite.updateMask as { fieldPaths: string[] }).fieldPaths;
  assertEquals(mergeMask.sort(), ['profile.name', 'profile.preferences.theme', 'profile.empty', 'remove'].sort());
  assertEquals(updateMask.sort(), ['profile', 'status'].sort());
  assertEquals((updateWrite.currentDocument as Record<string, unknown>).exists, true);
  await assertRejects(() => ref.update({ nested: { remove: FieldValue.delete() } }), Error, 'Nested delete');
});

Deno.test('document-ID filters encode full document references and collection-group queries use all descendants', async () => {
  const fx = await fixture(() => json([]));
  await fx.db.collection('users').where(FieldPath.documentId(), '==', 'u1').get();
  await fx.db.collectionGroup('skills').where(FieldPath.documentId(), '==', 'users/u1/skills/s1').get();
  const first = fx.requests[0];
  const firstBody = first.body as Record<string, unknown>;
  const firstQuery = firstBody.structuredQuery as Record<string, unknown>;
  const firstWhere = firstQuery.where as Record<string, unknown>;
  const firstFilter = firstWhere.fieldFilter as Record<string, unknown>;
  assertEquals((firstFilter.value as Record<string, unknown>).referenceValue, 'projects/test-project/databases/(default)/documents/users/u1');
  const groupQuery = (fx.requests[1].body as Record<string, unknown>).structuredQuery as Record<string, unknown>;
  assertEquals(groupQuery.from, [{ collectionId: 'skills', allDescendants: true }]);
  const groupWhere = groupQuery.where as Record<string, unknown>;
  const groupFilter = groupWhere.fieldFilter as Record<string, unknown>;
  assertEquals((groupFilter.value as Record<string, unknown>).referenceValue, 'projects/test-project/databases/(default)/documents/users/u1/skills/s1');
});

Deno.test('query transaction is at the request root; cursors include ordered fields plus document ID', async () => {
  let queryCount = 0;
  const fx = await fixture(() => {
    queryCount += 1;
    if (queryCount === 1) {
      return json([{ document: firestoreDocument({ createdAt: { timestampValue: '2026-11-26T10:00:00.000Z' } }) }]);
    }
    return json([]);
  });
  const first = await fx.db.collection('users').get('transaction-1');
  assertEquals(first.size, 1);
  const firstBody = fx.requests[0].body as Record<string, unknown>;
  assertEquals(firstBody.transaction, 'transaction-1');
  assertEquals('transaction' in (firstBody.structuredQuery as Record<string, unknown>), false);

  await fx.db.collection('users').orderBy('createdAt', 'desc').startAfter(first.docs[0]).limit(10).get();
  const query = fx.requests[1].body?.structuredQuery as Record<string, unknown>;
  assertEquals(query.limit, 10);
  assertEquals(query.orderBy, [
    { field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' },
    { field: { fieldPath: '__name__' }, direction: 'DESCENDING' },
  ]);
  assertEquals(query.startAt, {
    values: [
      { timestampValue: '2026-11-26T10:00:00.000Z' },
      { referenceValue: 'projects/test-project/databases/(default)/documents/users/u1' },
    ],
    before: false,
  });
});

Deno.test('runQuery parses newline-delimited JSON sequence rows and ignores rows without a document', async () => {
  const fx = await fixture(() => new Response(
    `${JSON.stringify({ document: firestoreDocument({ name: { stringValue: 'Ada' } }) })}\n${JSON.stringify({ readTime: '2026-11-26T10:00:00Z' })}\n`,
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  ));
  const snapshot = await fx.db.collection('users').limit(3).get();
  assertEquals(snapshot.size, 1);
  assertEquals(snapshot.docs[0].get('name'), 'Ada');
});

Deno.test('runQuery endpoint errors retain Firestore error metadata instead of becoming JSON-sequence parse errors', async () => {
  const fx = await fixture(() => json({ error: { status: 'PERMISSION_DENIED', message: 'Query denied.', details: [{ reason: 'RULES' }] } }, 403));
  await assertRejects(() => fx.db.collection('users').get(), FirestoreRestError, 'Query denied.');
  assertEquals(fx.requests.length, 1);
});

Deno.test('Firestore transactions place transaction IDs at the request root and retry the whole callback on ABORTED', async () => {
  let beginCount = 0;
  let commitCount = 0;
  let callbackCount = 0;
  const fx = await fixture((request) => {
    if (request.url.endsWith(':beginTransaction')) {
      beginCount += 1;
      return json({ transaction: `tx-${beginCount}` });
    }
    if (request.url.endsWith(':commit')) {
      commitCount += 1;
      const body = request.body as Record<string, unknown>;
      assertEquals(body.transaction, `tx-${commitCount === 1 ? '1' : '2'}`);
      if (commitCount === 1) return json({ error: { status: 'ABORTED', message: 'retry transaction' } }, 409);
      return json({ writeResults: [], commitTime: '2026-11-26T10:00:00Z' });
    }
    if (request.url.endsWith(':rollback')) return json({});
    if (request.url.includes('?transaction=')) return json(firestoreDocument({ status: { stringValue: 'active' } }));
    return json({});
  });
  const result = await fx.db.runTransaction(async (transaction) => {
    callbackCount += 1;
    const ref = fx.db.collection('users').doc('u1');
    const snapshot = await transaction.get(ref);
    assertEquals(snapshot.get('status'), 'active');
    transaction.update(ref, { status: 'active' });
    return 'committed';
  });
  assertEquals(result, 'committed');
  assertEquals(callbackCount, 2);
  assertEquals(beginCount, 2);
  assertEquals(commitCount, 2);
  const commitRequests = fx.requests.filter((request) => request.url.endsWith(':commit'));
  for (const request of commitRequests) assertEquals((request.body?.writes as unknown[]).length, 1);
});

Deno.test('Firestore 401 refreshes OAuth credentials once; transient read failures retry safely', async () => {
  let firstRead = true;
  let transientRead = true;
  const fx = await fixture((request) => {
    if (request.url.endsWith('/users/u1') && firstRead) {
      firstRead = false;
      return new Response('', { status: 401 });
    }
    if (request.url.endsWith('/users/u2') && transientRead) {
      transientRead = false;
      return json({ error: { status: 'UNAVAILABLE', message: 'temporary' } }, 503);
    }
    return json(firestoreDocument({ ok: { booleanValue: true } }, `projects/test-project/databases/(default)/documents/${request.url.endsWith('/users/u2') ? 'users/u2' : 'users/u1'}`));
  });
  assertEquals((await fx.db.collection('users').doc('u1').get()).get('ok'), true);
  assertEquals((await fx.db.collection('users').doc('u2').get()).get('ok'), true);
  assertEquals(fx.tokenRequests, 2);
  assertEquals(fx.requests.length, 4);
});

Deno.test('Firestore errors preserve status, status code, message, and details without retrying permanent failures', async () => {
  const fx = await fixture(() => json({ error: { status: 'PERMISSION_DENIED', message: 'Denied by policy.', details: [{ reason: 'IAM' }] } }, 403));
  let caught: unknown;
  try {
    await fx.db.collection('users').doc('u1').get();
  } catch (cause) {
    caught = cause;
  }
  assert(caught instanceof FirestoreRestError);
  assertEquals(caught.status, 403);
  assertEquals(caught.code, 'PERMISSION_DENIED');
  assertEquals(caught.message, 'Denied by policy.');
  assertEquals(caught.details, [{ reason: 'IAM' }]);
  assertEquals(fx.requests.length, 1);
});

Deno.test('invalid document IDs and invalid cursor/limit inputs are rejected before requests', async () => {
  const fx = await fixture(() => json([]));
  await assertRejects(() => fx.db.collection('users').where(FieldPath.documentId(), '==', '').get(), Error, 'Document ID');
  await assertRejects(() => fx.db.collectionGroup('skills').where(FieldPath.documentId(), '==', 'skill-id').get(), Error, 'full document path');
  assertThrows(() => fx.db.collection('users').limit(-1), Error, 'non-negative');
  assertEquals(fx.requests.length, 0);
});
