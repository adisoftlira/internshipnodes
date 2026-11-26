# InternshipNodes Supabase Auth, Edge API, and Firestore

## Architecture

Supabase Auth is the sole identity provider for all InternshipNodes users, including administrators. Public sign-ups remain disabled and accounts are provisioned by an authorized operator. Firestore remains the system of record for user profiles and application data; Firebase Auth is not used by the application.

The React frontend calls the Supabase Edge Function `app-api` with the publishable key and active Supabase access token. The function verifies the token with Supabase Auth for every protected action and performs Firestore operations through the Firestore REST API. A dedicated Google service-account credential with Firestore access must be stored only as a Supabase Edge Function secret. Firestore Rules continue to deny all browser reads/writes. Firebase Hosting remains the static frontend host; Cloud Functions are no longer configured as an API deployment target.

Profile resolution prefers an existing `supabaseUid`, then exact `email` and indexed `emailNormalized` matches, then a document-ID-ordered scan in pages of 500 up to 50,000 profiles. If the bound is exceeded, linking fails closed rather than creating a duplicate. Successful links and newly created student profiles persist lowercase `emailNormalized`. Ambiguous, mismatched, inconsistent, unconfirmed, or conflicting accounts are rejected. The existing Firestore document IDs and data references are preserved.

## Authorization and compatibility

Protected requests require a valid, email-confirmed Supabase session and active Firestore profile. Admin operations require `role: platformAdmin`; role changes are server-side, validated, and audited. The existing Firebase `admin: true` claim remains unchanged and never authorizes the migrated app. Existing Firebase Auth accounts are not deleted or disabled.

The first active `platformAdmin` profile must be provisioned or verified by a trusted operator out of band; the admin API cannot bootstrap itself. The public API actions remain limited to internship listings, published content, and enquiry submission. Public responses use allowlisted fields; the public sign-up setting remains disabled.

The API port retains all 28 callable actions plus the special `whoAmI` and `dashboard` routes. The HTTP wrapper uses `verify_jwt = false` because public and protected actions share one endpoint, then explicitly verifies protected Supabase sessions in the handler. CORS uses exact configured origins and is not treated as authentication.

## Implementation and verification status

- Firestore REST adapter implemented with typed value encoding/decoding, Firestore request masks, root-level transaction placement, collection-group queries, pagination cursors, Google service-account JWT minting/cache/401 refresh, safe retries, and structured error metadata.
- Firestore map merge/update behavior, document-ID filters, timestamps/BigInt serialization, and invalid value handling are covered by isolated Deno tests.
- HTTP behavior is dependency-injected and tested for CORS, methods, malformed JSON, public/protected dispatch, status mapping, and JSON-safe date/BigInt output.
- Legacy email lookup is extracted and tested through the production 50,000-profile limit; an overflow fails closed.
- `src/lib/api.ts` uses `${VITE_SUPABASE_URL}/functions/v1/app-api` (or an explicit local override), the publishable key, and the current Supabase session access token. No server credentials are used in browser code.
- `supabase/config.toml` keeps local public sign-ups disabled and sets `[functions.app-api] verify_jwt = false` for mixed public/protected routes.
- The old Firebase Functions source is retained for comparison/legacy tests but removed from Firebase deployment configuration. Firestore Rules and Firebase Hosting remain.
- Final local verification passed: `pnpm typecheck`, `pnpm build`, `pnpm test:auth` (7), `pnpm test:rules` (2), `pnpm check:edge`, `pnpm test:edge` (27), 28/28 callable-action parity, GitHub workflow YAML parsing, and `git diff --check`. Frontend `src`/`dist` scans found no server-only credential markers or Firebase Functions client wiring; `.env.local` was not inspected.

## Release gate and explicit constraints

The user requested live deployment and reports that `FIREBASE_SERVICE_ACCOUNT_JSON`, `FIREBASE_PROJECT_ID`, and `APP_ALLOWED_ORIGINS` have been configured directly in Supabase. Their values were not accessed by this workspace. A read-only Supabase CLI project-list check returned “Access token not provided.” The GitHub integration can read workflow definitions but cannot list Actions secret/variable names (403), so the production workflow checks for `SUPABASE_ACCESS_TOKEN` and required public build variables before deploying. No production profile data or Firebase billing setting has been changed.

The production workflow now runs on pushes to `main` or manual dispatch from `main`; it builds the frontend, deploys the Edge Function, and then publishes Firebase Hosting. Commit `019ca00` is pushed to `feature/admin-claim-access`, and PR #2 is open. The PR preview workflow failed at its public Supabase variable check, so it did not build a preview. The session cannot list GitHub Actions secret names; `SUPABASE_ACCESS_TOKEN` must be confirmed present before merging. No production deployment occurred. Do not perform production profile linking or a sign-in smoke test that writes `supabaseUid`/`emailNormalized` without separate approval. Do not change Firebase billing or read/print any production secret values.

## Deployment prerequisites

1. The operator reports that a dedicated Google service-account credential with Firestore data access was configured directly in Supabase as `FIREBASE_SERVICE_ACCOUNT_JSON` (the value was not accessed by this workspace).
2. Confirm the intended Supabase project, production runtime Auth credential, `FIREBASE_PROJECT_ID`, exact `APP_ALLOWED_ORIGINS`, and public sign-ups disabled.
3. Confirm/provision the initial active Firestore `platformAdmin` profile and Supabase account link out of band without changing the existing Firebase custom claim.
4. Use the authorized feature-branch PR path; merge only when the GitHub Actions settings gate passes, with the Edge API deployed before the frontend.
5. Run only production smoke tests that do not write protected profile data unless that data change is separately approved.
