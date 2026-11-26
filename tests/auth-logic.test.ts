import { assertEquals, assertThrows } from 'jsr:@std/assert@1';
import {
  assertProfileCanLink,
  chooseFirestoreProfile,
  isProtectedAdminEmail,
  isProtectedAdminProfile,
  ProfileLinkError,
  requireConfirmedIdentity,
} from '../supabase/functions/_shared/authLogic.ts';

const identity = requireConfirmedIdentity({
  id: 'supabase-user-1',
  email: 'Student@Example.com',
  email_confirmed_at: '2026-11-20T10:00:00.000Z',
});

Deno.test('only Supabase identities with a confirmed email are eligible for profile resolution', async () => {
  assertEquals(identity, { id: 'supabase-user-1', email: 'Student@Example.com', emailNormalized: 'student@example.com' });
  for (const user of [
    { id: 'supabase-user-1', email: 'student@example.com', email_confirmed_at: null },
    { id: 'supabase-user-1', email: 'student@example.com' },
    { id: '', email: 'student@example.com', email_confirmed_at: 'confirmed' },
    { id: 'supabase-user-1', email: '', email_confirmed_at: 'confirmed' },
  ]) {
    assertThrows(() => requireConfirmedIdentity(user), ProfileLinkError);
  }
});

Deno.test('a unique case-insensitive email match preserves the existing Firestore profile ID', () => {
  const selected = chooseFirestoreProfile(identity, [], [{ id: 'legacy-firebase-uid', email: 'student@example.com' }]);
  assertEquals(selected?.id, 'legacy-firebase-uid');
});

Deno.test('normalized and bounded fallback matches preserve profile identity', () => {
  const normalized = chooseFirestoreProfile(identity, [], [{ id: 'normalized-profile', emailNormalized: 'STUDENT@EXAMPLE.COM' }]);
  const fallback = chooseFirestoreProfile(identity, [], [], [{ id: 'legacy-mixed-case-id', email: 'STUDENT@Example.com' }]);
  assertEquals(normalized?.id, 'normalized-profile');
  assertEquals(fallback?.id, 'legacy-mixed-case-id');
});

Deno.test('existing UID links take precedence and must match the confirmed email', () => {
  const selected = chooseFirestoreProfile(identity, [{ id: 'legacy-profile', supabaseUid: 'supabase-user-1', email: 'STUDENT@example.com' }], []);
  assertEquals(selected?.id, 'legacy-profile');
  try {
    chooseFirestoreProfile(identity, [{ id: 'other', supabaseUid: 'supabase-user-1', email: 'different@example.com' }], []);
    throw new Error('Expected mismatched link to fail.');
  } catch (cause) {
    assertEquals(cause instanceof ProfileLinkError, true);
  }
});

Deno.test('ambiguous emails, inconsistent stored emails, and links to another Supabase user fail closed', () => {
  const cases = [
    () => chooseFirestoreProfile(identity, [], [
      { id: 'legacy-1', email: 'student@example.com' },
      { id: 'legacy-2', email: 'Student@Example.com' },
    ]),
    () => chooseFirestoreProfile(identity, [], [], [
      { id: 'inconsistent', email: 'student@example.com', emailNormalized: 'other@example.com' },
    ]),
    () => chooseFirestoreProfile(identity, [], [
      { id: 'linked-to-other', supabaseUid: 'another-user', email: 'student@example.com' },
    ]),
  ];
  for (const run of cases) {
    let failed = false;
    try { run(); } catch (cause) { failed = cause instanceof ProfileLinkError; }
    assertEquals(failed, true);
  }
  assertProfileCanLink({ id: 'safe', email: 'Student@example.com' }, identity);
});

Deno.test('protected administrator identities match normalized email or the persistent profile flag', () => {
  assertEquals(isProtectedAdminEmail(' ThunkableCreators@gmail.com '), true);
  assertEquals(isProtectedAdminEmail('JORAMUGUR@gmail.com'), true);
  assertEquals(isProtectedAdminEmail('jorumugur@gmail.com'), false);
  assertEquals(isProtectedAdminEmail('someone@example.com'), false);
  assertEquals(isProtectedAdminProfile({ id: 'protected-by-flag', protectedAdmin: true }), true);
  assertEquals(isProtectedAdminProfile({ id: 'protected-by-email', email: 'Joramugur@gmail.com' }), true);
  assertEquals(isProtectedAdminProfile({ id: 'ordinary-profile', email: 'someone@example.com' }), false);
});
