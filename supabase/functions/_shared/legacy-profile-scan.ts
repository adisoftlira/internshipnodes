import { FieldPath } from './firestore.ts';
import type { ProfileCandidate } from './authLogic.ts';

type ProfileDocument = { id: string; get: (field: string) => unknown };
type ProfileSnapshot = { docs: ProfileDocument[]; empty: boolean; size: number };
type ProfileQuery = {
  orderBy(field: string): ProfileQuery;
  limit(value: number): ProfileQuery;
  startAfter(snapshot: ProfileDocument): ProfileQuery;
  get(): Promise<ProfileSnapshot>;
};
type ProfileDb = { collection(path: string): ProfileQuery };

export class LegacyProfileScanLimitError extends Error {
  constructor() {
    super('The profile directory is too large for safe automatic email resolution. Contact the platform team to link this account.');
    this.name = 'LegacyProfileScanLimitError';
  }
}

export async function scanLegacyProfilesForEmail(
  db: ProfileDb,
  emailNormalized: string,
  options: { pageSize?: number; maxPages?: number } = {},
): Promise<ProfileCandidate[]> {
  const pageSize = options.pageSize ?? 500;
  const maxPages = options.maxPages ?? 100;
  if (!Number.isInteger(pageSize) || pageSize < 1 || !Number.isInteger(maxPages) || maxPages < 1) {
    throw new Error('Legacy profile scan bounds must be positive integers.');
  }
  const profiles: ProfileCandidate[] = [];
  let cursor: ProfileDocument | undefined;
  for (let page = 0; page < maxPages; page += 1) {
    let query = db.collection('users').orderBy(FieldPath.documentId()).limit(pageSize);
    if (cursor) query = query.startAfter(cursor);
    const snapshot = await query.get();
    if (snapshot.empty) return profiles;
    profiles.push(...snapshot.docs.flatMap((item) => {
      const email = item.get('email');
      const normalized = item.get('emailNormalized');
      const emailMatches = typeof email === 'string' && email.trim().toLowerCase() === emailNormalized;
      const normalizedMatches = typeof normalized === 'string' && normalized.trim().toLowerCase() === emailNormalized;
      return emailMatches || normalizedMatches
        ? [{ id: item.id, supabaseUid: item.get('supabaseUid'), email, emailNormalized: normalized }]
        : [];
    }));
    cursor = snapshot.docs[snapshot.docs.length - 1];
    if (snapshot.size < pageSize) return profiles;
  }
  const remaining = await db.collection('users').orderBy(FieldPath.documentId()).startAfter(cursor!).limit(1).get();
  if (!remaining.empty) throw new LegacyProfileScanLimitError();
  return profiles;
}
