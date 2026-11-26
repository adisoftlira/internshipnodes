export const PROTECTED_ADMIN_EMAILS = ['thunkablecreators@gmail.com', 'joramugur@gmail.com'] as const;
const protectedAdminEmailSet: ReadonlySet<string> = new Set(PROTECTED_ADMIN_EMAILS);

type ProtectedAdminIdentity = {
  email?: unknown;
  emailNormalized?: unknown;
  protectedAdmin?: unknown;
};

export function isProtectedAdminEmail(email: unknown): boolean {
  return typeof email === 'string' && protectedAdminEmailSet.has(email.trim().toLowerCase());
}

export function isProtectedAdminIdentity(value: ProtectedAdminIdentity): boolean {
  return value.protectedAdmin === true || isProtectedAdminEmail(value.emailNormalized) || isProtectedAdminEmail(value.email);
}
