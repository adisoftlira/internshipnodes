export type SupabaseIdentityInput = {
  id?: unknown;
  email?: unknown;
  email_confirmed_at?: unknown;
};

export type ConfirmedIdentity = {
  id: string;
  email: string;
  emailNormalized: string;
};

export type ProfileCandidate = {
  id: string;
  supabaseUid?: unknown;
  email?: unknown;
  emailNormalized?: unknown;
  protectedAdmin?: unknown;
}

export const PROTECTED_ADMIN_EMAILS = ['thunkablecreators@gmail.com', 'joramugur@gmail.com'] as const;
const protectedAdminEmailSet: ReadonlySet<string> = new Set(PROTECTED_ADMIN_EMAILS);

export function isProtectedAdminEmail(email: unknown): boolean {
  return typeof email === 'string' && protectedAdminEmailSet.has(email.trim().toLowerCase());
}

export function isProtectedAdminProfile(profile: ProfileCandidate): boolean {
  return profile.protectedAdmin === true || isProtectedAdminEmail(profile.emailNormalized) || isProtectedAdminEmail(profile.email);
}

export class ProfileLinkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProfileLinkError';
  }
}

export function requireConfirmedIdentity(user: SupabaseIdentityInput): ConfirmedIdentity {
  if (typeof user.id !== 'string' || !user.id || typeof user.email !== 'string' || !user.email.trim() || typeof user.email_confirmed_at !== 'string' || !user.email_confirmed_at) {
    throw new ProfileLinkError('A valid, email-confirmed Supabase account is required.');
  }
  const email = user.email.trim();
  return { id: user.id, email, emailNormalized: email.toLowerCase() };
}

export function assertProfileCanLink(profile: ProfileCandidate, identity: ConfirmedIdentity): void {
  if (profile.supabaseUid && profile.supabaseUid !== identity.id) {
    throw new ProfileLinkError('This application profile is already linked to another Supabase account.');
  }
  const storedNormalized = typeof profile.emailNormalized === 'string' ? profile.emailNormalized.trim().toLowerCase() : '';
  const profileEmail = typeof profile.email === 'string' ? profile.email.trim().toLowerCase() : '';
  if ((storedNormalized && storedNormalized !== identity.emailNormalized) || (profileEmail && profileEmail !== identity.emailNormalized)) {
    throw new ProfileLinkError('The Supabase email does not match the linked application profile.');
  }
}

export function chooseFirestoreProfile(
  identity: ConfirmedIdentity,
  linkedProfiles: ProfileCandidate[],
  emailProfiles: ProfileCandidate[],
  fallbackEmailProfiles: ProfileCandidate[] = [],
): ProfileCandidate | null {
  if (linkedProfiles.length > 1) {
    throw new ProfileLinkError('This Supabase account is linked to more than one application profile.');
  }
  if (linkedProfiles.length === 1) {
    assertProfileCanLink(linkedProfiles[0], identity);
    return linkedProfiles[0];
  }
  const uniqueProfiles = new Map([...emailProfiles, ...fallbackEmailProfiles].map((profile) => [profile.id, profile]));
  const matches = Array.from(uniqueProfiles.values()).filter((profile) => {
    const storedNormalized = typeof profile.emailNormalized === 'string' ? profile.emailNormalized.trim().toLowerCase() : '';
    const storedEmail = typeof profile.email === 'string' ? profile.email.trim().toLowerCase() : '';
    return storedNormalized === identity.emailNormalized || storedEmail === identity.emailNormalized;
  });
  if (matches.length > 1) {
    throw new ProfileLinkError('This email matches multiple application profiles.');
  }
  if (!matches.length) return null;
  assertProfileCanLink(matches[0], identity);
  return matches[0];
}
