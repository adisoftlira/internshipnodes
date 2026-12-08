# Supabase Auth and Edge API setup

Supabase Auth is the **only identity provider** for InternshipNodes users, including administrators. Firestore remains the system of record for user profiles, listings, applications, placements, logbooks, and other platform data. The browser talks only to Supabase Auth and the `app-api` Edge Function; it does not access Firestore directly. The Edge Function validates protected sessions with Supabase Auth and uses Firestore REST with a Google service-account identity held server-side.

## Supabase project and account policy

The application has been configured for Supabase project `stgxmbocnxpchndpdutr` (`eu-west-1`, `https://stgxmbocnxpchndpdutr.supabase.co`). Confirm this is still the intended project before deployment. The hosted Supabase Auth “Allow new users to sign up” setting was enabled and confirmed after reloading the dashboard on 2026-11-26; email confirmation remains enabled. The local `enable_signup = true` entry in `supabase/config.toml` is for local development and does not change the hosted Auth setting. Public registration supports students, host supervisors, and university coordinators. Students become active after confirmation; staff and coordinator registrations create pending affiliation records and require administrator approval. No public registration can create administrator access.

Configure the approved Site URL and local/production redirect URLs if email confirmation is used. The signup form relies on the configured Supabase Auth Site URL for confirmation links. Verify email delivery and account recovery procedures before launch.

## Browser configuration

Copy `.env.example` to `.env.local` and set only browser-safe values:

```dotenv
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<publishable-key>
# Optional override; otherwise defaults to ${VITE_SUPABASE_URL}/functions/v1/app-api
# VITE_SUPABASE_APP_API_URL=http://127.0.0.1:54321/functions/v1/app-api
```

The URL and publishable key are intentionally visible in the browser. The client attaches the current Supabase session access token as a bearer token for protected API actions. Never put a Supabase service-role/secret key, Google service-account JSON, private key, or Firestore access token in React code, a `VITE_` variable, the Git repository, a build variable, or browser storage.

## Edge Function routes and authorization

`supabase/functions/app-api/index.ts` preserves the 28 callable actions and the `whoAmI` and `dashboard` routes. The API has three public actions: `getPublicInternshipListings`, `getPublicContent`, and `submitEnquiry`. Every other action requires a confirmed Supabase session and an active Firestore profile; admin operations require `role: platformAdmin`.

Because public and protected actions share the same HTTP function, `supabase/config.toml` sets `[functions.app-api] verify_jwt = false`. This disables only the gateway's blanket JWT check; it does **not** make protected routes anonymous. The handler verifies the bearer token with Supabase Auth before dispatching any non-public action. CORS uses an exact origin allowlist (`APP_ALLOWED_ORIGINS`); CORS is not authorization.

## Firestore profile linking and roles

The first protected request for an email-confirmed Supabase session resolves a Firestore `users/{profileId}` document in this order:

1. Match an existing `supabaseUid` link to the authenticated Supabase UUID.
2. Query exact `email` and indexed `emailNormalized` values. If neither query finds a match, scan `users` in document-ID order, in pages of 500, up to 50,000 profiles.
3. If the directory exceeds 50,000 profiles, fail closed and require a trusted operator to resolve the account. The function does not create a duplicate profile beyond the scan bound.
4. Preserve the matched Firestore document ID and its references. After validating the confirmed identity, matching email, and absence of conflicting links, the server writes `supabaseUid` and lowercase `emailNormalized`.
5. If no existing profile matches within the bound, the server provisions the validated registration role under the Supabase UUID. Students become `active`; host supervisors and university coordinators become `pending` and receive a pending organization or institution record. Existing linked profiles are never overwritten by public metadata.

Ambiguous email matches, mismatched emails, duplicate UID links, unconfirmed accounts, and profiles already linked to another Supabase account are rejected. Existing Firebase Auth users are not deleted or disabled. The existing Firebase `admin: true` custom claim is unchanged and never authorizes this app. Administrator authorization comes from an active Firestore profile with `role: platformAdmin`; admin grants/revocations remain server-side and audited.

The first administrator cannot be created by the admin-only API: a trusted operator must provision or verify the active Firestore `platformAdmin` profile and link the intended confirmed Supabase account out of band. Later admin role changes remain behind the authenticated admin API. Do not run a live sign-in/bootstrap test that writes `supabaseUid` or `emailNormalized` unless production profile changes are separately approved.

## Registration and account lifecycle

The `/signup` form validates full name, phone, town, Uganda region, password strength, role-specific affiliation fields, and acceptance of the [Terms of Service](/terms) and [Privacy Policy](/privacy). It sends these fields as Supabase user metadata. `platformAdmin` is not an accepted public role. Duplicate email registration is handled by Supabase Auth and existing Firestore links are preserved.

After email confirmation, a student can use the active dashboard. A host supervisor or university coordinator remains `pending` until an active platform administrator approves or rejects the registration through the admin dashboard. Approval verifies the linked affiliation and activates the profile; rejection marks both profile and affiliation as `rejected`. Administrators can later suspend or reactivate non-protected accounts. Pending, rejected, and suspended accounts can authenticate for status messaging but cannot use protected application actions.

The login page supports password visibility and password-reset email delivery through Supabase Auth. Add the callback URL for password recovery as well as email confirmation: `https://aditernship.web.app/auth/callback` and `http://localhost:5173/auth/callback` for local development.

Firestore Rules deny all browser reads and writes because Firebase Rules cannot validate Supabase JWTs. All application data access—including public listing/content reads, enquiries, user workflows, and admin actions—goes through the Edge Function. Do not add direct Firestore browser access or Firebase callable authentication.

## Server-only Edge Function configuration

The function reads the following server-side configuration:

- `FIREBASE_PROJECT_ID`: `aditermship` for the production data project.
- `FIREBASE_SERVICE_ACCOUNT_JSON`: a **dedicated Google service-account credential with Firestore data access**. Store it only as a Supabase Edge Function secret. Use least privilege and never copy it into browser configuration, Git, or chat.
- `APP_ALLOWED_ORIGINS`: comma-separated exact UI origins, including the approved Firebase Hosting origin(s) and any approved custom domain. Include `http://localhost:5173` only for local development.
- `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`: supplied by the Supabase Edge Function runtime for server-side Auth user verification and Auth administration. Do not expose them to the frontend. Do not create custom secret names with the reserved `SUPABASE_` prefix.

For local development, copy `supabase/functions/.env.example` to the ignored `supabase/functions/.env.local` and use only local Supabase values plus a dedicated non-production Firestore test credential. The root `.gitignore` excludes these local files. Adapter and HTTP tests use mock fetch responses and do not require any Google credential.

Typical local commands (Docker required for the local Supabase stack):

```bash
npx supabase start
npx supabase functions serve app-api --env-file supabase/functions/.env.local
```

Set the browser override in `.env.local` to `http://127.0.0.1:54321/functions/v1/app-api` when testing the local function. Do not use production service credentials in a shared or untrusted environment.

## Email confirmation redirects

The student signup flow redirects confirmed emails to `/auth/callback` on the same site where registration began. In the Supabase Dashboard, open **Authentication → URL Configuration** and set the Site URL to the production site origin, `https://aditernship.web.app`. Add `https://aditernship.web.app/auth/callback` to the Redirect URLs allowlist. If the site is also served from another approved domain, add that domain's `/auth/callback` URL as well. For local development, allow `http://localhost:5173/auth/callback`.

If the confirmation email template has been customized to use `{{ .SiteURL }}` in its link, update it to use `{{ .RedirectTo }}` so the requested callback URL is respected. Keep the standard Supabase confirmation URL/token handling intact.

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

`test:rules` uses the isolated Firestore emulator project `demo-internshipnodes` and asserts that browser reads/writes remain denied, including for Firebase identities with the retained legacy admin claim. Deno tests mock the Firestore REST and HTTP boundaries. A production smoke test of protected profile linking can write profile data; do not perform it without separate authorization.

## Production deployment gate

The live website consists of Firebase Hosting site `aditernship` in project `aditermship`, plus the Supabase Edge Function and the existing Firestore database/Rules. The main-branch GitHub Actions workflow builds the frontend, deploys `app-api` to Supabase, and only then deploys Firebase Hosting. It also supports manual dispatch from `main`. The workflow fails before deployment if the Supabase CI token or required public browser settings are missing.

Configure these repository-level GitHub Actions values at **Settings → Secrets and variables → Actions**:

- Secret `SUPABASE_ACCESS_TOKEN`: a scoped Supabase Personal Access Token with Edge Functions read/write access limited to the intended project. Create it from [Supabase Access Tokens](https://supabase.com/dashboard/account/tokens); keep it in GitHub Actions secrets and never commit or paste it into chat.
- Variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`; optional variable `VITE_SUPABASE_APP_API_URL` if the default `${VITE_SUPABASE_URL}/functions/v1/app-api` is not used.

The project ref `stgxmbocnxpchndpdutr` and Firebase project `aditermship` are currently configured in the release workflow. Confirm the Supabase project and production Auth settings before running it. The Google `FIREBASE_SERVICE_ACCOUNT_JSON`, `FIREBASE_PROJECT_ID`, and `APP_ALLOWED_ORIGINS` are **Supabase Edge Function secrets**, not GitHub secrets. The separate Firebase Hosting secret `FIREBASE_SERVICE_ACCOUNT_ADITERMSHIP` remains in GitHub for Hosting deployment.

Before production deployment, a trusted operator must confirm all of the following:

- The Supabase project/ref and production Auth configuration are correct; public student sign-ups remain enabled, while organization access is still admin-reviewed and provisioned.
- The operator reports that `FIREBASE_SERVICE_ACCOUNT_JSON` is a dedicated service-account credential with Firestore access and is configured only as an Edge Function secret; its value has not been accessed by this workspace.
- The Supabase runtime Auth credential is available to the function; `FIREBASE_PROJECT_ID` and exact `APP_ALLOWED_ORIGINS` are configured.
- The active first `platformAdmin` Firestore profile and its intended confirmed Supabase account link are verified out of band.
- Migration PR #2 and signup PR #3 have been merged; production workflows [45816213738](https://github.com/adisoftlira/internshipnodes/actions/runs/45816213738) and [45819584756](https://github.com/adisoftlira/internshipnodes/actions/runs/45819584756) succeeded. The live `/signup` route returned HTTP 200. No test users or production profile changes were made from this workspace.

The earlier Firebase Cloud Functions Spark-to-Blaze blocker no longer applies to this API, because the application endpoint is now a Supabase Edge Function. Firebase Hosting and Firestore remain in use. The operator reports configuring the required Edge Function runtime secrets directly in Supabase; this workspace has not read or modified their values. Firebase billing and production profile edits remain out of scope.

## Private profile documents

Create a **private** Supabase Storage bucket named `private-profile-documents` (or set the Edge Function secret `PRIVATE_PROFILE_BUCKET` to another private bucket name). Do not expose this bucket publicly or add unrestricted browser listing/download policies. Configure a 10 MB bucket-wide upload limit and allow only `application/pdf`, `application/msword`, `application/vnd.openxmlformats-officedocument.wordprocessingml.document`, `image/jpeg`, and `image/png`; the Edge Function further limits CV/logbook uploads to 8 MB and verification documents to 10 MB. Treat the browser-supplied size and MIME values as claims, not proof of file contents: enforce size and allowed types in Storage and use content inspection if stronger file-signature validation is required. The Edge Function issues short-lived signed upload/download URLs only after checking the authenticated profile role and document ownership; administrators may access a stored document through the protected admin action.

Student CV uploads accept PDF or Word files up to 8 MB. Host verification uploads accept PDF, JPG, or PNG files up to 10 MB. Only the safe storage path is persisted in Firestore (`cvStoragePath` or `verificationDocumentStoragePath`); files are stored under the authenticated user ID. Configure the bucket before enabling uploads in a deployed environment.

The `/profile` page supports persistent role-specific editing, profile completion guidance, and optional CV/verification uploads. Existing accounts are not forced to re-register; missing fields can be completed later and incomplete optional fields do not block normal platform access.
