# InternshipNodes Uganda

React application for InternshipNodes Uganda. **Supabase Auth is the sole identity provider** for students, host supervisors, university coordinators, and administrators. The public signup flow collects role-specific fields for all three non-admin roles, requires email confirmation and Terms/Privacy consent, activates students after confirmation, and places host/coordinator registrations into an administrator review queue with pending affiliation records. Firestore remains the system of record for user profiles and internship/application data. The browser calls the Supabase Edge Function `app-api` with the public Supabase publishable key and active Supabase access token. The function verifies protected sessions with Supabase Auth, authorizes the linked Firestore profile, and accesses Firestore through its REST API using a Google service-account credential held only as an Edge Function secret. Firestore Rules continue to deny direct browser reads and writes.

The API migration preserves the existing callable actions plus the special `whoAmI` and `dashboard` routes. Existing Firestore profile IDs and application references are preserved. The first API request can link a confirmed Supabase account to a uniquely matching existing Firestore profile or create a profile only when there is no match within the 50,000-profile bounded lookup. Public metadata can never create `platformAdmin` access or overwrite an existing linked profile. Existing Firebase Auth accounts and the legacy `admin: true` claim are not changed or used for authorization.

## Local development

Requirements: Node.js 22+, pnpm 11.25.0, and Deno for Edge Function checks/tests.

```bash
pnpm install --frozen-lockfile
cp .env.example .env.local
pnpm dev
```

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env.local`. These are browser-safe values. `VITE_SUPABASE_APP_API_URL` is optional; by default the client calls `${VITE_SUPABASE_URL}/functions/v1/app-api`.

For full local API requests, run a local Supabase stack and serve `app-api` with a local-only `supabase/functions/.env.local`. The Firestore bridge makes real Google Firestore REST requests unless pointed at a dedicated development project; do not use production credentials for local testing. Adapter, HTTP, and profile-scan tests use mocked requests and need no Google credentials. See [Supabase setup](SUPABASE_SETUP.md) and [Firebase/Firestore setup](FIREBASE_SETUP.md).

## Validation

```bash
pnpm typecheck
pnpm build
pnpm build:backend
pnpm test:auth
pnpm test:rules
pnpm check:edge
pnpm test:edge
```

The Deno suites cover registration metadata validation, Firestore value encoding/decoding and validation, write masks, queries, collection groups, cursors, OAuth JWT signing/cache/401 refresh, transaction placement/retries, errors, HTTP CORS/status/dispatch, JSON serialization, and bounded legacy-profile lookup. `pnpm test:rules` uses the isolated Firestore emulator project `demo-internshipnodes` to verify blanket browser denial.

## Live hosting and release

The existing Firebase Hosting site is `aditernship` in Firebase project `aditermship`. The GitHub Actions production workflow deploys the Supabase Edge Function before Firebase Hosting. The release uses the public GitHub variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (and optionally `VITE_SUPABASE_APP_API_URL`). `firebase.json` does not configure Cloud Functions for deployment; Firestore remains on Firebase and its restrictive Rules are retained.

A production Edge deployment requires a dedicated Google service-account credential with Firestore access, configured only as the Supabase Edge Function secret `FIREBASE_SERVICE_ACCOUNT_JSON`. The function also uses the Supabase server-side Auth admin credential supplied by the Supabase runtime, the Firebase project ID, and exact `APP_ALLOWED_ORIGINS`. Do not put service credentials in Vite variables, GitHub build variables, the browser bundle, Git, or chat. The hosted Supabase Auth “Allow new users to sign up” setting was enabled and confirmed after reload on 2026-11-26; email confirmation remains enabled. Keep public student registration enabled; the GitHub workflow does not change Supabase Auth project settings. Verify that the first active `platformAdmin` Firestore profile is provisioned by a trusted operator before enabling admin access.

The migration was merged through [PR #2](https://github.com/adisoftlira/internshipnodes/pull/2); production workflow [45816213738](https://github.com/adisoftlira/internshipnodes/actions/runs/45816213738) succeeded. Student registration and organization onboarding were released through [PR #3](https://github.com/adisoftlira/internshipnodes/pull/3); production workflow [45819584756](https://github.com/adisoftlira/internshipnodes/actions/runs/45819584756) succeeded on 2026-11-26, deploying `app-api` before Firebase Hosting. Both the live origin and `/signup` route returned HTTP 200, and the rendered page showed the student registration and review-only organization request paths. No test users or production profile changes were made.

## Authorization and safety

Admin access requires an active Firestore profile with role `platformAdmin`, after the backend confirms the Supabase identity. Privileged changes remain server-side and audited; the API cannot bootstrap its own first administrator. Public listing/content responses use allowlisted fields. Public organization onboarding uses the existing `submitEnquiry` action and is reviewed by administrators; it cannot create profiles or grant roles. Enquiry submission has no App Check or reCAPTCHA enforcement, so abuse protection is limited. The old `functions/` source is retained for migration comparison and existing legacy checks, but is no longer configured as a Firebase deployment target.

## Administrator reporting scope
The administrator dashboard reports are computed by the server from Firestore, not browser fixtures. “Students placed” counts distinct student IDs with an active or completed placement; “seeking placement” is the total student-role profile count minus that placed count. Published listing slots sum the current `slots` values on published listings (accepted applications decrement that field). Admin record search supports 25-row pages (hard maximum 50), bounded to 500 records scanned per call; CSV export is only the visible page and is protected against spreadsheet-formula injection. Status, region, and date filters are applied server-side. No service/payment integration or financial transaction collection exists in this repository; a services/transactions administration section is therefore not applicable and must not be inferred from Firestore's technical transaction API.
