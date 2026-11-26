# Firebase Firestore and Hosting setup

Firebase project `aditermship` provides Firestore and the live static site hosted at Firebase Hosting target `web` (site `aditernship`). **The application does not use Firebase Auth or Firebase Cloud Functions.** Supabase Auth is the sole identity provider. Supabase Edge Function `app-api` verifies protected sessions and accesses Firestore through the REST API; the browser never reads or writes Firestore directly.

## Browser configuration

The React client needs only these browser-safe Supabase values in `.env.local`:

```dotenv
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<publishable-key>
# Optional local API override:
# VITE_SUPABASE_APP_API_URL=http://127.0.0.1:54321/functions/v1/app-api
```

Do not add Firebase web SDK credentials or Firebase Auth to the browser. Never place Google service-account JSON, a private key, Firestore access token, or a Supabase service-role/secret key in a `VITE_` variable, browser bundle, Git, or build output.

## Firestore Rules and data operations

`firestore.rules` denies all direct browser reads and writes. Firebase Rules cannot validate Supabase JWTs, so application data access—including profiles, applications, skills, logbooks, admin operations, public content, and enquiries—must go through the Supabase Edge Function. The backend verifies the Supabase identity, resolves and authorizes the Firestore profile, then calls Firestore REST using its server-side Google identity.

Public internship responses include only published listings whose host organization is currently verified. Public events, FAQs, resources, and templates use allowlisted fields. Enquiry submission intentionally has no App Check or reCAPTCHA enforcement, as previously authorized; this reduces abuse protection.

## Emulators and tests

The Rules suite runs against the isolated Firestore emulator project `demo-internshipnodes`:

```bash
pnpm test:rules
```

This verifies that unauthenticated users, ordinary Firebase identities, and identities carrying the retained legacy `admin: true` claim cannot access Firestore directly. The Edge Function's Firestore adapter tests use mock HTTP responses; they do not require Firebase Admin SDK or production Firestore credentials.

The Firebase CLI configuration retains Firestore Rules and Hosting. Cloud Functions are no longer configured as a deployment target. The old `functions/` source is kept only for migration comparison/legacy tests; do not deploy it as the application API.

## Service account and production boundary

A dedicated Google service account with Firestore access is required by the Supabase Edge Function. Its JSON credential must be stored only as the Supabase Edge Function secret `FIREBASE_SERVICE_ACCOUNT_JSON`. Do not package service-account JSON in this repository, GitHub build variables, the browser, or chat. Firestore remains in project `aditermship`; there is no need to enable Firebase Auth or deploy Firebase Cloud Functions for this architecture.

Firebase Hosting site `aditernship` remains the static frontend host, and its existing GitHub workflow deploys on pushes to `main`. The build must receive the browser-safe Supabase project URL and publishable key from GitHub Actions variables. The Edge Function must be deployed and configured before releasing a frontend build that uses it. No production secret, Firestore profile data, Firebase billing setting, Hosting content, or live service has been changed or deployed by this migration work.

## Administrator role and legacy claim

An administrator is an email-confirmed Supabase user linked to an active Firestore profile with `role: platformAdmin`. Grants and revocations go through the trusted Edge API and are audited. The existing Firebase `admin: true` custom claim is intentionally unchanged and does not grant access to the new app. Existing Firebase Auth accounts, Firestore profiles, document IDs, and application references are not deleted or disabled. See [SUPABASE_SETUP.md](SUPABASE_SETUP.md) for bounded profile linking, secret handling, and the production deployment gate.
