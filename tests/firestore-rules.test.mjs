import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment, assertFails } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';

let testEnv;
const projectId = 'demo-internshipnodes';
const seededPaths = [
  'users/student-1',
  'users/admin-1',
  'users/student-1/skills/communication',
  'users/student-1/skills/communication/endorsements/endorsement-1',
  'users/student-1/progress/cv',
  'organizations/org-1',
  'institutions/inst-1',
  'internships/listing-1',
  'applications/application-1',
  'placements/placement-1',
  'logbookEntries/entry-1',
  'events/event-1',
  'resources/resource-1',
  'faqs/faq-1',
  'templates/template-1',
  'enquiries/enquiry-1',
  'auditLogs/audit-1',
];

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
    await Promise.all(seededPaths.map((path) => setDoc(doc(db, path), { seeded: true })));
  });
});

test('all browser reads are denied regardless of Firebase identity or legacy admin claim', async () => {
  const clients = [
    testEnv.unauthenticatedContext().firestore(),
    testEnv.authenticatedContext('student-1').firestore(),
    testEnv.authenticatedContext('admin-1', { admin: true }).firestore(),
  ];
  for (const db of clients) {
    for (const path of seededPaths) await assertFails(getDoc(doc(db, path)), `read denied: ${path}`);
    for (const name of ['users', 'internships', 'applications', 'placements', 'events', 'enquiries', 'auditLogs']) {
      await assertFails(getDocs(collection(db, name)), `list denied: ${name}`);
    }
  }
});

test('all browser writes are denied, including profile, skills, and admin mutations', async () => {
  const clients = [
    testEnv.unauthenticatedContext().firestore(),
    testEnv.authenticatedContext('student-1').firestore(),
    testEnv.authenticatedContext('admin-1', { admin: true }).firestore(),
  ];
  for (const db of clients) {
    await assertFails(setDoc(doc(db, 'users/new-user'), { role: 'platformAdmin' }));
    await assertFails(updateDoc(doc(db, 'users/student-1'), { displayName: 'Changed in browser' }));
    await assertFails(deleteDoc(doc(db, 'users/student-1')));
    await assertFails(setDoc(doc(db, 'applications/fake'), { studentUid: 'student-1' }));
    await assertFails(updateDoc(doc(db, 'internships/listing-1'), { status: 'published' }));
    await assertFails(setDoc(doc(db, 'users/student-1/skills/new-skill'), { name: 'Unsafe' }));
    await assertFails(setDoc(doc(db, 'enquiries/fake'), { kind: 'contact' }));
    await assertFails(setDoc(doc(db, 'auditLogs/fake'), { action: 'forged' }));
  }
});
