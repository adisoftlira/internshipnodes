import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

const args = new Map<string, string>();
for (let index = 2; index < process.argv.length; index += 2) {
  const key = process.argv[index];
  const value = process.argv[index + 1];
  if (!key?.startsWith('--') || !value || value.startsWith('--')) throw new Error('Usage: bootstrap-first-admin --project aditermship --uid <firebase-auth-uid>');
  args.set(key, value);
}

const projectId = args.get('--project');
const uid = args.get('--uid');
if (projectId !== 'aditermship') throw new Error('Refusing to run: pass the exact production project id with --project aditermship.');
if (!uid || !/^[A-Za-z0-9_-]{1,128}$/.test(uid)) throw new Error('Pass a valid Firebase Authentication UID with --uid.');
if (getApps().length === 0) initializeApp({ projectId });

const authUser = await getAuth().getUser(uid);
if (!authUser.email || !authUser.emailVerified) throw new Error('The selected Authentication account must have a verified email address.');
if (authUser.customClaims?.admin === true) throw new Error('The selected user is already an administrator.');
const db = getFirestore();
const profileRef = db.collection('users').doc(uid);
const bootstrapRef = db.collection('system').doc('adminBootstrap');
const auditRef = db.collection('auditLogs').doc();
await db.runTransaction(async (transaction) => {
  const [bootstrap, profile, existingAdmins] = await Promise.all([
    transaction.get(bootstrapRef),
    transaction.get(profileRef),
    transaction.get(db.collection('users').where('role', '==', 'platformAdmin').limit(1)),
  ]);
  if (bootstrap.exists && bootstrap.get('complete') === true) throw new Error('The one-time first-admin bootstrap has already been used.');
  if (!existingAdmins.empty) throw new Error('A platform administrator already exists. Use the secured admin workflow instead.');
  if (profile.exists && profile.get('role') === 'platformAdmin') throw new Error('The selected user is already an administrator.');
  transaction.set(profileRef, {
    uid,
    email: authUser.email,
    displayName: authUser.displayName ?? '',
    role: 'platformAdmin',
    status: 'active',
    updatedAt: FieldValue.serverTimestamp(),
    ...(profile.exists ? {} : { createdAt: FieldValue.serverTimestamp() }),
  }, { merge: true });
  transaction.set(bootstrapRef, { complete: true, targetUid: uid, projectId, completedAt: FieldValue.serverTimestamp() });
  transaction.set(auditRef, {
    actorUid: null,
    actorType: 'operatorBootstrap',
    action: 'admin.first_admin_bootstrapped',
    targetType: 'user',
    targetId: uid,
    changedFields: ['role', 'status'],
    projectId,
    createdAt: FieldValue.serverTimestamp(),
  });
});

await getAuth().setCustomUserClaims(uid, { ...(authUser.customClaims ?? {}), admin: true });

console.log(`First platform admin and admin=true claim set for verified Firebase Auth UID ${uid}. Keep the operator's Cloud Audit Log as the external identity record.`);
