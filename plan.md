# Internship Node administrator authorization integration plan

## Inspected architecture

- React 19 + Vite + TypeScript frontend in `src/`, with `react-router-dom` routing in `src/App.tsx`.
- Firebase client initialization in `src/lib/firebase.ts`; production project is `aditermship`, with Auth, Firestore, callable Functions, and optional App Check.
- `src/lib/AuthContext.tsx` creates/loads `users/{uid}` profiles through the `ensureMyProfile` callable and currently models `platformAdmin` as a Firestore profile role.
- `/admin/*` renders the existing `AdminPage` directly. The page previously performed its own profile-based check and contained the existing management dashboard.
- `functions/src/index.ts` contains trusted callable operations and previously authorized administration by the `users/{uid}` profile role.
- `firestore.rules` denies direct writes for privileged collections and previously identified administrators from `users/{uid}.role == platformAdmin`.
- `functions/src/bootstrapFirstAdmin.ts` is the existing one-time operator bootstrap.

## Implementation decisions

1. Preserve existing domain profile roles (`student`, `hostSupervisor`, `universityCoordinator`, `platformAdmin`) so existing student, supervisor, coordinator, and dashboard workflows remain compatible.
2. Use one Firebase Auth custom claim only: `admin: true`. Ordinary registered users have no admin claim; there is no super-admin/admin/user role hierarchy.
3. Require both `admin: true` and an active `platformAdmin` profile in backend callables and Firestore rules. Claims are never writable from the client.
4. Add `getAdminAccounts` and `setAdminAccess` callable functions. An active administrator can identify registered Firebase accounts, grant or revoke the single admin claim for another verified active account, and cannot revoke their own access. The existing one-time trusted bootstrap appoints the first administrator.
5. Update the bootstrap to set `admin: true` after securely selecting a verified Auth UID.
6. Add a reusable `ProtectedAdminRoute` that waits for Firebase token/profile verification, redirects signed-out visitors to `/login`, and redirects ordinary users to `/unauthorized`. Keep defensive checks in `AdminPage`.
7. Refresh Auth state from `onIdTokenChanged` so claim changes, expiry, and sign-out are handled without a duplicate login system.
8. Add administrator-account visibility and grant/revoke controls inside the existing Users section, without redesigning the dashboard.
9. Update Firestore rules tests to provide the admin claim and cover ordinary-user denial, claim-protected reads, and client-side self-grant prevention.

## Scope and delivery

- No dashboard rebuild or visual redesign.
- No production data migration, deploy, or push to `main`.
- Validate with frontend typecheck/build, Functions build, and Firestore emulator rules tests. Update setup documentation with first-admin and subsequent-admin procedures.
