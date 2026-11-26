# Supabase Auth setup

Supabase Auth is the **only identity provider** for all InternshipNodes users, including administrators. Firestore remains the system of record for user profiles and application data; there is no Supabase profile table or administrator mapping table in this architecture. The React client receives only the Supabase project URL and a publishable/anon key. A Firebase Cloud Function verifies each confirmed Supabase access token and then authorizes and accesses Firestore using the Admin SDK.

## Supabase project and account policy

Use the project `stgxmbocnxpchndpdutr` (`eu-west-1`, `https://stgxmbocnxpchndpdutr.supabase.co`) configured for this application. Enable the needed Auth provider(s), including email/password if using the current login screen. **Keep public sign-ups disabled** as previously directed. Do not add a registration form, public account creation, role selector, or client-side administrator toggle. An authorized operator provisions accounts through the Supabase Auth administration interface and verifies their email before sharing credentials or recovery instructions.

Configure the Supabase Auth site URL and redirect URLs for the approved local and production origins if email confirmation or recovery links are used. Review SMTP and password recovery delivery before rollout. The current login screen signs in with email/password; account recovery is handled by the platform operator rather than an in-app recovery form.

## Browser configuration

Copy `.env.example` to `.env.local` and set the browser-safe values:

```dotenv
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<publishable-or-anon-key>
VITE_FIREBASE_FUNCTIONS_REGION=africa-south1
VITE_USE_FIREBASE_EMULATORS=false
```

The publishable/anon key is intentionally visible in the browser and must not be treated as a secret. Do not expose the Supabase secret/service-role key through React, a `VITE_` variable, Git, build logs, or chat. No Firebase web API key or Firebase Auth client config is required by this app.

## Firestore profile linking and roles

The first API request for an email-confirmed Supabase session resolves a Firestore `users/{profileId}` document in this order:

1. Match an existing `supabaseUid` link to the authenticated Supabase UUID.
2. Otherwise query exact `email` and indexed `emailNormalized` values. If neither query finds a match, scan `users` in document-ID order, in pages of 500, up to 50,000 profiles, comparing legacy email values case-insensitively.
3. If the scan exceeds 50,000 profiles, fail closed and require a trusted operator to resolve the account; do not create a profile that could duplicate a legacy profile outside the scan bound.
4. Preserve the matched document ID and all existing references. After validating the confirmed account, email fields, and absence of conflicting mappings, the backend stores the Supabase UUID in `supabaseUid` and the lowercase address in `emailNormalized`. Newly created student profiles also store `emailNormalized`.
5. If no profile matches within the bound, create a student profile under the Supabase UUID. This does not enable public registration; Supabase accounts must already have been provisioned by an authorized operator.

Ambiguous email matches, mismatched emails, duplicate UID links, unconfirmed accounts, and profiles already linked to another Supabase account are rejected. Existing Firebase Auth users are not deleted or disabled. The existing Firebase `admin: true` custom claim is not changed and is never used by the new app. Administrator authorization comes from an active Firestore profile with `role: platformAdmin`; role grants/revocations are server-side and audited. The existing administrator's Supabase UUID is `90d14aaf-6f47-4260-addb-d03c62f779a9`; the related legacy Firebase profile ID is `OMEfWNGeAXVX8LlGKhxMpmLVa7y1`. Existing active profile data and role must be confirmed before any production rollout.

The first administrator cannot be created by the app's admin-only API: there must already be an active Firestore `users/{profileId}` document with `role: platformAdmin`, linked to the intended confirmed Supabase account (or uniquely matchable by email). A trusted operator must provision or verify that initial profile and link out of band before the first admin sign-in. Later admin-role changes remain behind the authenticated admin API; public sign-ups and client-side role grants stay disabled.

Firestore Rules deny all browser reads and writes because they cannot validate Supabase JWTs. All app data operations, including public listing/content reads and enquiries, go through the Functions HTTP API. Do not add direct Firestore browser access or Firebase callable authentication.

## Server-only API configuration

The API endpoint is `appApi` in Firebase Functions region `africa-south1`. Its server-only configuration is:

- `SUPABASE_URL`: Supabase project URL, configured as a Functions parameter.
- `SUPABASE_SERVICE_ROLE_KEY`: Supabase secret/service-role credential stored only as a Firebase Functions secret and bound only to `appApi`. It is needed by the server to validate access tokens and inspect Auth users; it must never be placed in frontend code or a committed file.
- `ADMIN_ALLOWED_ORIGINS`: comma-separated exact browser origins allowed by CORS. CORS is not authentication; every protected request still requires a valid Supabase session and an authorized Firestore profile.

For local emulation only, place non-secret values in ignored `functions/.env.local` and the local Supabase service-role key in ignored `functions/.secret.local`. Use a local Supabase project and never copy production secrets into these files. Example non-secret local parameters:

```dotenv
# functions/.env.local
SUPABASE_URL=http://127.0.0.1:54321
ADMIN_ALLOWED_ORIGINS=http://localhost:5173
```

```dotenv
# functions/.secret.local (local Supabase only)
SUPABASE_SERVICE_ROLE_KEY=<local-supabase-service-role-key>
```

The Functions emulator should be run with the Firestore emulator and the local Supabase Auth endpoint accessible to it. Enable `VITE_USE_FIREBASE_EMULATORS=true` only while the local Functions/Firestore emulators are running. Never commit `.env.local`, `functions/.env.local`, or `functions/.secret.local`.

## Production deployment blocker

Firebase project `aditermship` is currently on the Spark plan. Second-generation Cloud Functions deployment requires a billing-enabled project. **Production deployment remains blocked until the user separately approves and resolves the Firebase billing change.** Do not link billing, set production secrets, deploy, or perform production profile linking without that separate approval. No database migration or Supabase Auth mapping bootstrap is needed for this architecture.

Before a future approved rollout, confirm Supabase public sign-ups are still disabled, Auth email verification and recovery are operational, the Functions URL/region and CORS origins are correct, the server-only secret is securely configured, and a trusted operator has provisioned/verified the active first-administrator Firestore profile and its Supabase link. Deploy the Functions API, restrictive Firestore Rules, and frontend as one coordinated release only after resolving the billing blocker and approving the exact rollout.
