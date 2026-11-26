# InternshipNodes Supabase Auth and Firestore API

## Architecture

Supabase Auth is the sole identity provider for all InternshipNodes users, including administrators. Public sign-ups remain disabled and accounts are provisioned by an authorized operator. Firestore remains the system of record for user profiles and application data; Firebase Auth is not used by the app.

The React frontend sends Supabase access tokens to the Firebase Cloud Functions HTTP API `appApi`. The API validates each confirmed Supabase identity and performs all Firestore operations with the Firebase Admin SDK. Firestore Rules deny every browser read/write because the Rules engine cannot validate Supabase JWTs. Public listings/content and enquiry submission are limited API actions.

Existing Firestore profile IDs and application-data references are preserved. Resolution uses an existing `supabaseUid` link first, then exact `email` and indexed `emailNormalized` queries. If those find no match, a bounded, paginated scan compares legacy email values case-insensitively (up to 50,000 profiles); if the bound is exceeded, linking fails closed rather than risking a duplicate. Successful links and newly created student profiles persist the lowercase `emailNormalized` field. Ambiguous, mismatched, inconsistent, or conflicting accounts are rejected. A student profile is created under a Supabase UUID only when a confirmed, operator-provisioned account has no existing profile match within the scan bound.

## Authorization and compatibility

Protected requests require a valid, email-confirmed Supabase session and an active Firestore profile. Admin operations require the Firestore profile role `platformAdmin`. Role changes are server-side and audited, self-revocation is blocked, and the existing Firebase `admin: true` custom claim is unchanged and never authorizes the new app. Existing Firebase Auth accounts are not deleted or disabled.

The first active `platformAdmin` Firestore profile must already exist and be provisioned or verified by a trusted operator out of band, with its confirmed Supabase account linked or uniquely matchable by email. The app's admin-only API cannot bootstrap its own first administrator; subsequent admin-role changes are protected by the active admin API.

The public enquiry endpoint intentionally has no App Check/reCAPTCHA enforcement, as previously authorized; this means abuse protection is weaker. Supabase secret/service-role credentials and Firebase Admin credentials are server-only.

## Implementation and verification status

The unified frontend auth context, sign-in screen, routes, navigation, admin guard, and app data pages use Supabase sessions and the shared API client. `functions/src/index.ts` exports only `appApi`; callable handlers are internal dispatch units. Public content responses use allowlisted fields. `firestore.rules` and its emulator tests enforce blanket browser denial. Pure identity/profile-link logic has unit tests.

Final local checks passed after the legacy-email fallback update: `pnpm build`; `pnpm test:auth` (7/7); `pnpm test:rules` (2/2); `git diff --check`; and a generated-bundle scan for server-only credential markers. The frontend build reports a non-blocking large-chunk warning.

## Production gate

Firebase project `aditermship` remains on the Spark plan. Second-generation Cloud Functions deployment requires billing to be enabled, and the user has not separately approved linking billing. Do not change billing, production secrets, or production profile data; do not deploy Functions, Rules, or Hosting; do not commit or push to `main` until the billing blocker is resolved and exact rollout approval is obtained.

Production rollout prerequisites also include the Supabase public-sign-up-disabled setting, Auth email verification/recovery readiness, Functions secret/parameters and exact CORS origins, plus trusted-operator provisioning/verification of the first active `platformAdmin` Firestore profile and its Supabase account link.
