# Firebase setup and administration

This repository defaults to the Firebase project `aditermship` and Hosting site `aditernship`. Configure the project before enabling production account features. The browser app uses Firebase Authentication, Firestore, Cloud Functions, and App Check. Production permissions are enforced by `firestore.rules` and callable Cloud Functions, not by the visibility of UI controls.

## Local browser configuration

1. Copy `.env.example` to `.env.local` and set `VITE_FIREBASE_API_KEY` and `VITE_FIREBASE_APP_ID` from the Firebase Console's web-app configuration for `aditermship`. `VITE_FIREBASE_AUTH_DOMAIN` and `VITE_FIREBASE_FUNCTIONS_REGION` are optional defaults shown in the example. These web configuration values are browser-visible; do not place service-account credentials or private keys in any `VITE_` variable.
2. In Firebase Authentication, enable the Email/Password provider. Registration creates student accounts only and requires verified email before account features are enabled.
3. Register the web app with Firebase App Check and add the real production domains to its allowlist. Set `VITE_FIREBASE_APPCHECK_SITE_KEY` to its reCAPTCHA v3 site key. The public enquiry callable enforces App Check, and the UI intentionally disables enquiry submission when App Check is not configured.
4. Install dependencies with the repository lockfile and run `pnpm typecheck`, `pnpm build`, and `pnpm build:backend`.

Public internship listings are returned by a callable that includes only published records linked to a currently verified host organisation. Direct client reads of the `internships` collection are denied by Firestore Rules. Existing published listings without an `organizationId`, or linked to an unverified organisation, remain visible to administrators only; they are omitted from the public catalogue and cannot accept or be accepted into placements. An administrator must link the verified host organisation and publish the listing again. No existing Firestore records were migrated or modified as part of this work.

Do not commit `.env.local`. `.gitignore` excludes `.env` and `.env.*`, while deliberately allowing `.env.example`.

## Emulators and tests

`pnpm test:rules` starts the Firestore emulator with an isolated `demo-internshipnodes` project and runs `tests/firestore-rules.test.mjs`. It does not access production data. The test suite checks administrator-role self-grant prevention, private user data, verified affiliation scope, callable-only writes, student skills self-service, and audit/logbook protections.

To run the app against all emulators locally, build Functions first, set `VITE_USE_FIREBASE_EMULATORS=true` in `.env.local`, then run `pnpm exec firebase emulators:start --project aditermship --only auth,firestore,functions`. Keep these endpoints local. Do not disable the emulator connections while experimenting with test data. The Hosting site and project default in `.firebaserc` remain production identifiers; no deployment is required for emulator use.

## First platform administrator

There are no demo credentials, client-side role selectors, or admin self-registration. Administrative access is one Firebase Authentication custom claim, `admin: true`, paired with the existing active `platformAdmin` profile role. The one-time bootstrap requires an operator-selected Firebase Authentication UID and Google Application Default Credentials with narrowly scoped access to the production Firebase project.

1. Create the intended administrator account through the normal student registration flow and verify its email. Confirm the UID directly in Firebase Authentication with the account owner.
2. Build the Functions package: `pnpm build:backend`.
3. On a trusted operator workstation, authenticate using a protected service-account file outside the repository or another approved Application Default Credentials method. Never copy a service-account JSON file into this repository or `.env`.
4. Independently verify the target UID and project. Then run the one-time bootstrap exactly once: `pnpm --filter internshipnodes-functions bootstrap:first-admin --project aditermship --uid <VERIFIED_UID>`.
5. Confirm the new account can access `/admin`; record the operator identity in the cloud provider's IAM/Cloud Audit Log. The script refuses a second bootstrap and writes an audit event. The administrator must sign out and back in, or refresh its Firebase ID token, after the claim is set.

The bootstrap script has **not** been run: no target UID was supplied. Do not run it against production without the verified UID and operator credential setup.

## Managed account roles

New users receive only the `student` profile role and no admin claim. An active administrator may identify a verified Firebase account in the existing Users section and grant or revoke the single `admin: true` claim through the trusted `setAdminAccess` callable; self-revocation is blocked. Claim changes take effect after the target account signs in again or refreshes its Firebase ID token. The first account uses the operator bootstrap. Administrators may also link accounts to verified institutions or host organisations, then grant the existing `universityCoordinator` or `hostSupervisor` profile role. Cloud Functions verify the relationship; Firestore Rules re-check that the linked affiliation remains verified for scoped access. Changing a supervisor's host affiliation is blocked while that supervisor has active placements. Supervisors may sign only entries for their assigned placements; admins may return entries but cannot sign on a supervisor's behalf.

## Production deployment caution

No rules, Functions, Hosting preview, pull request, or production deployment was run as part of this work. This repository's GitHub Actions deploy Hosting previews for same-repository pull requests and deploy the live Hosting site on pushes to `main`. Do not open a pull request or push to `main` without explicit deployment approval. Rules and Functions require separately approved deployment after project configuration, App Check setup, and production review.
