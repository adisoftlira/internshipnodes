import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { LegacyProfileScanLimitError, scanLegacyProfilesForEmail } from '../supabase/functions/_shared/legacy-profile-scan.ts';

type Row = { id: string; email?: string; emailNormalized?: string; supabaseUid?: string };

function fakeDb(rows: Row[]) {
  const pageSizes: number[] = [];
  const orders: string[] = [];
  const collection = (name: string) => {
    if (name !== 'users') throw new Error(`Unexpected collection: ${name}`);
    let cursor = -1;
    let limit = Number.MAX_SAFE_INTEGER;
    const query = {
      orderBy(field: string) { orders.push(field); return query; },
      limit(value: number) { limit = value; pageSizes.push(value); return query; },
      startAfter(snapshot: { id: string }) { cursor = rows.findIndex((row) => row.id === snapshot.id); return query; },
      async get() {
        const page = rows.slice(cursor + 1, cursor + 1 + limit);
        const docs = page.map((row) => ({ id: row.id, get: (field: string) => row[field as keyof Row] }));
        return { docs, size: docs.length, empty: docs.length === 0 };
      },
    };
    return query;
  };
  return { db: { collection }, pageSizes, orders };
}

Deno.test('legacy lookup paginates in document-ID order and matches legacy email case-insensitively', async () => {
  const rows: Row[] = [
    { id: 'a', email: 'another@example.com' },
    { id: 'b', email: 'STUDENT@example.com' },
    { id: 'c', emailNormalized: 'student@example.com', supabaseUid: 'linked-user' },
  ];
  const { db, pageSizes, orders } = fakeDb(rows);
  const matches = await scanLegacyProfilesForEmail(db, 'student@example.com', { pageSize: 2, maxPages: 5 });
  assertEquals(matches.map((profile) => profile.id), ['b', 'c']);
  assertEquals(pageSizes, [2, 2]);
  assertEquals(orders.every((field) => field === '__name__'), true);
});

Deno.test('the scan stops at its configured bound and fails closed when a further profile exists', async () => {
  const rows = Array.from({ length: 5 }, (_, index) => ({ id: `user-${index}` }));
  const { db, pageSizes } = fakeDb(rows);
  await assertRejects(
    () => scanLegacyProfilesForEmail(db, 'nobody@example.com', { pageSize: 2, maxPages: 2 }),
    LegacyProfileScanLimitError,
  );
  assertEquals(pageSizes, [2, 2, 1]);
});

Deno.test('the default bound remains 100 pages of 500 profiles (50,000 total)', async () => {
  const row = (index: number): Row => ({ id: `user-${String(index).padStart(5, '0')}` });
  const allRows = Array.from({ length: 50_000 }, (_, index) => row(index));
  let next = 0;
  const collection = () => {
    let cursor = -1;
    let limit = 0;
    const query = {
      orderBy: (field: string) => { assertEquals(field, '__name__'); return query; },
      limit: (value: number) => { limit = value; return query; },
      startAfter: (snapshot: { id: string }) => { cursor = allRows.findIndex((item) => item.id === snapshot.id); return query; },
      async get() {
        const start = cursor + 1;
        const page = allRows.slice(start, start + limit);
        next = Math.max(next, start + page.length);
        const docs = page.map((item) => ({ id: item.id, get: (field: string) => item[field as keyof Row] }));
        return { docs, size: docs.length, empty: docs.length === 0 };
      },
    };
    return query;
  };
  const result = await scanLegacyProfilesForEmail({ collection }, 'nobody@example.com');
  assertEquals(result, []);
  assertEquals(next, 50_000);
});
