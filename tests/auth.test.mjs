import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertProfileCanLink,
  chooseFirestoreProfile,
  isProtectedAdminEmail,
  isProtectedAdminProfile,
  ProfileLinkError,
  requireConfirmedIdentity,
} from '../functions/lib/authLogic.js';

const identity = requireConfirmedIdentity({
  id: 'supabase-user-1',
  email: 'Student@Example.com',
  email_confirmed_at: '2026-11-20T10:00:00.000Z',
});

test('only Supabase identities with a confirmed email are eligible for profile resolution', () => {
  assert.deepEqual(identity, {
    id: 'supabase-user-1',
    email: 'Student@Example.com',
    emailNormalized: 'student@example.com',
  });
  for (const user of [
    { id: 'supabase-user-1', email: 'student@example.com', email_confirmed_at: null },
    { id: 'supabase-user-1', email: 'student@example.com' },
    { id: '', email: 'student@example.com', email_confirmed_at: 'confirmed' },
    { id: 'supabase-user-1', email: '', email_confirmed_at: 'confirmed' },
  ]) {
    assert.throws(() => requireConfirmedIdentity(user), ProfileLinkError);
  }
});

test('a unique case-insensitive email match keeps the pre-existing Firestore profile ID', () => {
  const selected = chooseFirestoreProfile(identity, [], [
    { id: 'legacy-firebase-uid', email: 'student@example.com' },
  ]);
  assert.equal(selected.id, 'legacy-firebase-uid');
});

test('a bounded fallback candidate links a legacy mixed-case email without changing its profile ID', () => {
  const selected = chooseFirestoreProfile(identity, [], [], [
    { id: 'legacy-mixed-case-id', email: 'STUDENT@Example.com' },
  ]);
  assert.equal(selected.id, 'legacy-mixed-case-id');
});

test('normalized email matches and inconsistent stored email fields fail closed', () => {
  const selected = chooseFirestoreProfile(identity, [], [
    { id: 'normalized-profile-id', emailNormalized: 'STUDENT@EXAMPLE.COM' },
  ]);
  assert.equal(selected.id, 'normalized-profile-id');
  assert.throws(
    () => chooseFirestoreProfile(identity, [], [], [
      { id: 'inconsistent-profile-id', email: 'student@example.com', emailNormalized: 'other@example.com' },
    ]),
    /email does not match/i,
  );
});

test('an existing Supabase UID link takes precedence and must match the verified email', () => {
  const selected = chooseFirestoreProfile(identity, [
    { id: 'legacy-profile-id', supabaseUid: 'supabase-user-1', email: 'STUDENT@example.com' },
  ], []);
  assert.equal(selected.id, 'legacy-profile-id');
  assert.throws(
    () => chooseFirestoreProfile(identity, [{ id: 'other', supabaseUid: 'supabase-user-1', email: 'different@example.com' }], []),
    /email does not match/i,
  );
});

test('ambiguous legacy emails and profiles linked to another Supabase user are rejected', () => {
  assert.throws(
    () => chooseFirestoreProfile(identity, [], [
      { id: 'legacy-1', email: 'student@example.com' },
      { id: 'legacy-2', email: 'Student@Example.com' },
    ]),
    /multiple application profiles/i,
  );
  assert.throws(
    () => chooseFirestoreProfile(identity, [], [
      { id: 'legacy-profile-id', supabaseUid: 'another-supabase-user', email: 'student@example.com' },
    ]),
    /already linked to another/i,
  );
});

test('email mismatches cannot be linked and a missing profile is reported without fabricating a match', () => {
  assert.throws(
    () => assertProfileCanLink({ id: 'legacy-profile-id', email: 'other@example.com' }, identity),
    /email does not match/i,
  );
  assert.equal(chooseFirestoreProfile(identity, [], []), null);
});

test('protected administrator identities match normalized email or the persistent profile flag', () => {
  assert.equal(isProtectedAdminEmail(' ThunkableCreators@gmail.com '), true);
  assert.equal(isProtectedAdminEmail('JORAMUGUR@gmail.com'), true);
  assert.equal(isProtectedAdminEmail('jorumugur@gmail.com'), false);
  assert.equal(isProtectedAdminProfile({ id: 'protected-by-flag', protectedAdmin: true }), true);
  assert.equal(isProtectedAdminProfile({ id: 'protected-by-email', email: 'Joramugur@gmail.com' }), true);
  assert.equal(isProtectedAdminProfile({ id: 'ordinary-profile', email: 'someone@example.com' }), false);
});
