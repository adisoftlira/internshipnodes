# Firebase release handoff

Status checked: 2026-11-25. Repository branch: `feature/admin-dashboard-foundation`.

## Completed

- Sign-in and registration are deployed at `https://aditernship.web.app/login`.
- The default Firestore Native database exists in `africa-south1` (Johannesburg); this location is permanent and must not be changed.
- Firestore Rules were deployed and emulator tests passed: 13 passed, 0 failed.
- Firebase Hosting is on the Spark plan.

## Current blockers and constraints

- Firebase Console > Functions reports that Functions require a billing account (Blaze). No callable Functions are deployed. Do not upgrade billing or deploy Functions unless the user explicitly asks.
- Firestore Data was empty during the latest inspection. No admin profile or bootstrap marker has been created.
- The frontend calls `ensureMyProfile` before it reads the signed-in user's Firestore profile (`src/lib/AuthContext.tsx`). The admin page calls `getAdminSkillWorkspace` and uses callable Functions for privileged actions (`src/pages/AdminPage.tsx`). Therefore, manually adding a `platformAdmin` profile alone will not make the current live admin flow work while Functions remain unavailable.
- Firestore Rules deny client-side role changes and administrative writes. Do not weaken these rules broadly as a workaround.
- The guarded one-time Admin SDK bootstrap is in `functions/src/bootstrapFirstAdmin.ts`. It checks Firebase Auth `emailVerified`, refuses repeat bootstrap/existing admins, and atomically writes the profile, bootstrap marker and audit record. Never alter email-verification status manually. Running this bootstrap does not deploy Functions and, by itself, does not restore the current frontend's missing callable flow.
- The user declined the paid Cloud Functions path and requested guidance rather than having Cloud Shell authorized. No Cloud Shell authorization, billing change, role assignment, or Functions deployment has occurred.

## Safe continuation choices

1. For a fully functional admin system, explain that the current backend requires Cloud Functions and obtain explicit approval before any billing upgrade or Functions deployment.
2. If the user wants to stay on Spark, offer a deliberate code change that reads a pre-provisioned admin profile and provides a clearly limited, read-only admin view. Keep privileged mutations unavailable; do not claim it is full admin access.
3. If the user separately chooses to run the one-time bootstrap, use the guarded script with the correct Firebase Auth UID and trusted Google-managed credentials. Explain that the callable Functions limitation remains afterward.

Relevant implementation files: `src/lib/AuthContext.tsx`, `src/pages/AdminPage.tsx`, `functions/src/index.ts`, `functions/src/bootstrapFirstAdmin.ts`, and `firestore.rules`.
