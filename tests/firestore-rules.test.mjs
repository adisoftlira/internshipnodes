import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';

let testEnv;
const projectId = 'demo-internshipnodes';

before(async () => {
  const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
  testEnv = await initializeTestEnvironment({ projectId, firestore: { rules } });
});

after(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'users/student-1'), { role: 'student', status: 'active', institutionId: 'inst-1' });
    await setDoc(doc(db, 'users/student-2'), { role: 'student', status: 'active', institutionId: 'inst-2' });
    await setDoc(doc(db, 'users/suspended-student'), { role: 'student', status: 'suspended' });
    await setDoc(doc(db, 'users/supervisor-1'), { role: 'hostSupervisor', status: 'active', organizationId: 'org-1' });
    await setDoc(doc(db, 'users/coordinator-1'), { role: 'universityCoordinator', status: 'active', institutionId: 'inst-1' });
    await setDoc(doc(db, 'users/admin-1'), { role: 'platformAdmin', status: 'active' });
    await setDoc(doc(db, 'organizations/org-1'), { name: 'Verified Host', status: 'verified' });
    await setDoc(doc(db, 'organizations/org-2'), { name: 'Other Host', status: 'verified' });
    await setDoc(doc(db, 'institutions/inst-1'), { name: 'Verified Institution', status: 'verified' });
    await setDoc(doc(db, 'institutions/inst-2'), { name: 'Other Institution', status: 'verified' });
    await setDoc(doc(db, 'internships/published-1'), { title: 'Published placement', status: 'published', slots: 2 });
    await setDoc(doc(db, 'internships/draft-1'), { title: 'Draft placement', status: 'draft', slots: 1 });
    await setDoc(doc(db, 'placements/place-1'), { studentUid: 'student-1', supervisorUid: 'supervisor-1', organizationId: 'org-1', institutionId: 'inst-1', status: 'active' });
    await setDoc(doc(db, 'logbookEntries/entry-1'), { placementId: 'place-1', studentUid: 'student-1', status: 'pending', week: 1, topic: 'Learning' });
    await setDoc(doc(db, 'auditLogs/audit-1'), { actorUid: 'admin-1', action: 'seeded', targetType: 'test', targetId: '1' });
  });
});

test('internship documents are readable only by admins; public listings use the verified-host callable', async () => {
  const publicDb = testEnv.unauthenticatedContext().firestore();
  const studentDb = testEnv.authenticatedContext('student-1').firestore();
  const adminDb = testEnv.authenticatedContext('admin-1', { admin: true }).firestore();
  await assertFails(getDoc(doc(publicDb, 'internships/published-1')));
  await assertFails(getDoc(doc(studentDb, 'internships/published-1')));
  await assertFails(getDoc(doc(publicDb, 'internships/draft-1')));
  await assertSucceeds(getDoc(doc(adminDb, 'internships/published-1')));
  await assertSucceeds(getDoc(doc(adminDb, 'internships/draft-1')));
});

test('an admin can read drafts but cannot mutate content directly from the client', async () => {
  const db = testEnv.authenticatedContext('admin-1', { admin: true }).firestore();
  await assertSucceeds(getDoc(doc(db, 'internships/draft-1')));
  await assertFails(updateDoc(doc(db, 'internships/draft-1'), { status: 'published' }));
});

test('users cannot grant themselves an administrator role', async () => {
  const db = testEnv.authenticatedContext('student-1').firestore();
  await assertFails(updateDoc(doc(db, 'users/student-1'), { role: 'platformAdmin' }));
  await assertFails(setDoc(doc(db, 'users/new-user'), { role: 'platformAdmin', status: 'active' }));
});

test('a platform-admin profile without the admin claim cannot read administrator records', async () => {
  const db = testEnv.authenticatedContext('admin-1').firestore();
  await assertFails(getDocs(collection(db, 'auditLogs')));
  await assertFails(getDoc(doc(db, 'internships/draft-1')));
});

test('students can read their own profile but not another student profile', async () => {
  const db = testEnv.authenticatedContext('student-1').firestore();
  await assertSucceeds(getDoc(doc(db, 'users/student-1')));
  await assertFails(getDoc(doc(db, 'users/student-2')));
});

test('students cannot change account roles or affiliation IDs', async () => {
  const db = testEnv.authenticatedContext('student-1').firestore();
  await assertFails(updateDoc(doc(db, 'users/student-1'), { role: 'platformAdmin' }));
  await assertFails(updateDoc(doc(db, 'users/student-1'), { institutionId: 'inst-2' }));
  await assertFails(updateDoc(doc(db, 'users/student-1'), { organizationId: 'org-1' }));
  await assertFails(updateDoc(doc(db, 'organizations/org-1'), { status: 'verified' }));
});

test('students cannot bypass callable-only application validation', async () => {
  const db = testEnv.authenticatedContext('student-1').firestore();
  await assertFails(setDoc(doc(db, 'applications/application-1'), { studentUid: 'student-1', internshipId: 'published-1', status: 'applied' }));
  await assertFails(setDoc(doc(db, 'applications/application-2'), { studentUid: 'student-2', internshipId: 'published-1', status: 'applied' }));
  await assertFails(setDoc(doc(db, 'applications/application-3'), { studentUid: 'student-1', internshipId: 'draft-1', status: 'applied' }));
});

test('students cannot read another student application', async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'applications/application-2'), { studentUid: 'student-2', internshipId: 'published-1', status: 'applied' });
  });
  const db = testEnv.authenticatedContext('student-1').firestore();
  await assertFails(getDoc(doc(db, 'applications/application-2')));
});

test('supervisor and coordinator reads require a verified matching affiliation', async () => {
  const supervisorDb = testEnv.authenticatedContext('supervisor-1').firestore();
  const coordinatorDb = testEnv.authenticatedContext('coordinator-1').firestore();
  await assertSucceeds(getDoc(doc(supervisorDb, 'placements/place-1')));
  await assertSucceeds(getDoc(doc(coordinatorDb, 'placements/place-1')));
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), 'organizations/org-1'), { status: 'rejected' });
  });
  await assertFails(getDoc(doc(supervisorDb, 'placements/place-1')));
  await assertSucceeds(getDoc(doc(coordinatorDb, 'placements/place-1')));
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), 'institutions/inst-1'), { status: 'rejected' });
  });
  await assertFails(getDoc(doc(coordinatorDb, 'placements/place-1')));
});

test('students cannot sign logbook entries or write audit records', async () => {
  const db = testEnv.authenticatedContext('student-1').firestore();
  await assertFails(updateDoc(doc(db, 'logbookEntries/entry-1'), { status: 'signed', reviewedBy: 'student-1' }));
  await assertFails(setDoc(doc(db, 'auditLogs/fake'), { action: 'admin.role_changed' }));
});

test('supervisors cannot bypass the audited sign-off function with a direct client write', async () => {
  const db = testEnv.authenticatedContext('supervisor-1').firestore();
  await assertFails(updateDoc(doc(db, 'logbookEntries/entry-1'), { status: 'signed', reviewedBy: 'supervisor-1' }));
});

test('active students can maintain private practice records but cannot write endorsements or access another user data', async () => {
  const studentDb = testEnv.authenticatedContext('student-1').firestore();
  await assertSucceeds(setDoc(doc(studentDb, 'users/student-1/skills/communication'), {
    name: 'Communication', practicePercent: 35, updatedAt: serverTimestamp(),
  }));
  await assertFails(setDoc(doc(studentDb, 'users/student-1/skills/communication/endorsements/fake'), { note: 'Self-endorsed' }));
  await assertSucceeds(setDoc(doc(studentDb, 'users/student-1/progress/cv'), { draft: 'private draft' }));
  const otherDb = testEnv.authenticatedContext('student-2').firestore();
  await assertFails(getDoc(doc(otherDb, 'users/student-1/progress/cv')));
  const suspendedDb = testEnv.authenticatedContext('suspended-student').firestore();
  await assertFails(setDoc(doc(suspendedDb, 'users/suspended-student/skills/communication'), {
    name: 'Communication', practicePercent: 50, updatedAt: serverTimestamp(),
  }));
});

test('only administrators can read audit logs', async () => {
  const studentDb = testEnv.authenticatedContext('student-1').firestore();
  const adminDb = testEnv.authenticatedContext('admin-1', { admin: true }).firestore();
  await assertFails(getDocs(collection(studentDb, 'auditLogs')));
  await assertSucceeds(getDocs(collection(adminDb, 'auditLogs')));
});

test('unauthenticated clients cannot create or read contact enquiries', async () => {
  const db = testEnv.unauthenticatedContext().firestore();
  await assertFails(setDoc(doc(db, 'enquiries/fake'), { kind: 'contact', name: 'Visitor' }));
  await assertFails(getDoc(doc(db, 'enquiries/secret')));
});
