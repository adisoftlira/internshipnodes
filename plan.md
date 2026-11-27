# InternshipNodes Supabase Auth, registration, Edge API, and Firestore

## Architecture

Supabase Auth is the sole identity provider for all InternshipNodes users, including administrators. Students may create email/password accounts through the public registration page. Organization onboarding is a partnership request, not a selectable login role: an authorized administrator must review the request, verify the organization, and provision/link any staff account before it receives host-supervisor access. Public registration must never grant coordinator or administrator privileges. Firestore remains the system of record for user profiles and application data; Firebase Auth is not used by the application.

The React frontend calls the Supabase Edge Function `app-api` with the publishable key and active Supabase access token. The function verifies the token with Supabase Auth for every protected action and performs Firestore operations through the Firestore REST API. A dedicated Google service-account credential with Firestore access must be stored only as a Supabase Edge Function secret. Firestore Rules continue to deny all browser reads/writes. Firebase Hosting remains the static frontend host; Cloud Functions are no longer configured as an API deployment target.

Profile resolution prefers an existing `supabaseUid`, then exact `email` and indexed `emailNormalized` matches, then a document-ID-ordered scan in pages of 500 up to 50,000 profiles. If the bound is exceeded, linking fails closed rather than creating a duplicate. Successful links and newly created student profiles persist lowercase `emailNormalized`. A new confirmed Supabase identity with no existing profile receives only the standard `student` role; the browser does not submit a role. Ambiguous, mismatched, inconsistent, unconfirmed, or conflicting accounts are rejected. Existing Firestore document IDs and data references are preserved.

## Registration experience

The `/signup` page offers two distinct paths. Students create an email/password account through Supabase Auth and confirm their email when the project requires it; after authentication, `whoAmI` resolves or creates their student profile using the existing server-side linking rules. The form sends only a display name as user metadata and does not send a role, status, organization affiliation, or admin flag.

Organizations submit a partnership/onboarding request through the existing public `submitEnquiry` action. The request appears in the existing administrator enquiry queue. The confirmation explains that review and organization verification are required before staff accounts or host-supervisor permissions are provisioned. No new organization login role or public organization-record mutation is introduced.

The local Supabase Auth configuration enables email sign-ups to support development. The hosted Supabase Auth “Allow new users to sign up” toggle was enabled and confirmed after reloading the dashboard on 2026-11-26; email confirmation remains enabled. This is an independent project setting and is not changed by the Firebase Hosting/Edge Function GitHub workflow; keep public student registration enabled.

## Authorization and compatibility

Protected requests require a valid, email-confirmed Supabase session and active Firestore profile. Admin operations require `role: platformAdmin`; role changes are server-side, validated, and audited. The existing Firebase `admin: true` claim remains unchanged and never authorizes the migrated app. Existing Firebase Auth accounts are not deleted or disabled.

The first active `platformAdmin` profile must be provisioned or verified by a trusted operator out of band; the admin API cannot bootstrap itself. The admin API remains the only path for organization verification and staff-to-organization linking. Public registration does not create organization accounts or grant host-supervisor access.

The two designated protected full-admin identities are `thunkablecreators@gmail.com` and `joramugur@gmail.com`; both use the existing `platformAdmin` role, not a new tier. The confirmed-email profile resolver persists a `protectedAdmin` flag, and user-management handlers also fail closed when either that flag or the normalized protected email matches. Eligible accounts may receive their initial administrator grant through the existing verified flow, but protected accounts cannot be demoted, revoked, suspended, or affiliation-edited in-app. There is no user-deletion endpoint today; any future removal path must honor the same protection. Email confirmation remains required. This protection covers in-app workflows, not direct changes by project owners in Supabase or Firebase.

The organization dashboard is a workspace for active `hostSupervisor` accounts that are linked by an administrator to a verified organization, not a separate organization login. Its data comes from existing host-supervisor-scoped APIs and is limited to placements assigned to that supervisor and their associated logbook entries. Only the assigned supervisor may sign a logbook entry; the dashboard must not broaden data access to other organizations or unassigned placements.

The API port retains all 28 callable actions plus the special `whoAmI` and `dashboard` routes. The HTTP wrapper uses `verify_jwt = false` because public and protected actions share one endpoint, then explicitly verifies protected Supabase sessions in the handler. CORS uses exact configured origins and is not treated as authentication.

## Implementation and verification status

- Firestore REST adapter implemented with typed value encoding/decoding, Firestore request masks, root-level transaction placement, collection-group queries, pagination cursors, Google service-account JWT minting/cache/401 refresh, safe retries, and structured error metadata.
- Firestore map merge/update behavior, document-ID filters, timestamps/BigInt serialization, and invalid value handling are covered by isolated Deno tests.
- HTTP behavior is dependency-injected and tested for CORS, methods, malformed JSON, public/protected dispatch, status mapping, and JSON-safe date/BigInt output.
- Legacy email lookup is extracted and tested through the production 50,000-profile limit; an overflow fails closed.
- `src/lib/api.ts` uses `${VITE_SUPABASE_URL}/functions/v1/app-api` (or an explicit local override), the publishable key, and the current Supabase session access token. No server credentials are used in browser code.
- `supabase/config.toml` enables local email sign-ups and sets `[functions.app-api] verify_jwt = false` for mixed public/protected routes.
- The old Firebase Functions source is retained for comparison/legacy tests but removed from Firebase deployment configuration. Firestore Rules and Firebase Hosting remain.
- The migration validation previously passed: `pnpm typecheck`, `pnpm build`, `pnpm test:auth` (7), `pnpm test:rules` (2), `pnpm check:edge`, `pnpm test:edge` (27), 28/28 callable-action parity, GitHub workflow YAML parsing, and `git diff --check`. Frontend `src`/`dist` scans found no server-only credential markers or Firebase Functions client wiring; `.env.local` was not inspected.
- Student registration and organization onboarding UI are implemented and deployed through PR #3 and production workflow [45819584756](https://github.com/adisoftlira/internshipnodes/actions/runs/45819584756). The live `/signup` route returned HTTP 200 and rendered both paths. No production sign-up, profile-linking, or sign-in smoke test was performed.

## Release status and constraints

PR #2 was merged to `main` at 2026-11-26 15:04 +03. The production workflow [45816213738](https://github.com/adisoftlira/internshipnodes/actions/runs/45816213738) completed successfully; its merged commit was `8859a4411a3a9c4d6caa3e3cc4578b3de309d9e2`. The signup feature was merged through [PR #3](https://github.com/adisoftlira/internshipnodes/pull/3) on 2026-11-26, and production workflow [45819584756](https://github.com/adisoftlira/internshipnodes/actions/runs/45819584756) completed successfully, deploying the Supabase Edge Function before Firebase Hosting. The live origin and `/signup` route returned HTTP 200.

The operator reports configuring `FIREBASE_SERVICE_ACCOUNT_JSON`, `FIREBASE_PROJECT_ID`, and `APP_ALLOWED_ORIGINS` directly in Supabase; their values were not accessed. No production profile data or Firebase billing setting was changed. Do not perform production profile linking or a sign-in smoke test that writes `supabaseUid`/`emailNormalized` without separate approval. Do not read, print, or copy secret values. The separately authorized hosted signup toggle was enabled and verified on 2026-11-26; email confirmation remained enabled. No test users were created.

## Deployment prerequisites

1. The hosted Supabase email sign-up setting is enabled as of 2026-11-26; keep it enabled. This hosted setting is independent of the repository's local `supabase/config.toml` and is not changed by the GitHub deployment workflow.
2. Confirm the intended Supabase project, production runtime Auth credential, `FIREBASE_PROJECT_ID`, and exact `APP_ALLOWED_ORIGINS` before future releases.
3. Confirm/provision the initial active Firestore `platformAdmin` profile and Supabase account link out of band without changing the existing Firebase custom claim.
4. Use the authorized feature-branch PR path; require the GitHub Actions configuration gate before any future merge-to-main production release, with the Edge API deployed before the frontend.
5. Run only production smoke tests that do not write protected profile data unless that data change is separately approved.


# Dashboard, placement workflow, and digital logbook implementation plan

## Scope and architecture

Implement the attached dashboard and internship-workflow requirements in the current GitHub `main` application, starting from commit `47dcf5d`. Preserve the existing React 19, TypeScript, Vite, Supabase Auth, Supabase Edge Function `app-api`, Firestore REST adapter, and Firebase Hosting/GitHub Actions architecture. Keep registration, login, password recovery, email confirmation, identity linking, and account lifecycle behavior untouched. All new reads and writes go through authenticated Edge Function handlers; browser Firestore access remains denied.

Extend existing pages rather than rebuilding the site: the student `/dashboard` view, `/organization` host workspace, `/logbook`, `/admin`, `/profile`, and `/resources` remain the primary role destinations. Add a small authenticated notification surface in the shared shell and a coordinator dashboard component rendered from the existing dashboard route. Keep the existing visual language, Uganda-focused brand, typography, palette, responsive navigation, cards, tables, and interaction patterns.

## Data and workflow decisions

Use additive, backwards-compatible Firestore records/fields without destructive migrations or touching production data during tests. Add `placementRequests` records distinct from public `internships`, with `kind` (`new` or `change`), host organization and submitter IDs, request fields, status history, administrator notes, and final listing reference. Hosts may submit requests only for their verified linked organisation; they cannot write or publish internship listings. Administrators review, request clarification, approve/reject, and create/publish the final listing through trusted API transactions.

Extend `logbookEntries` additively for draft/edit/resubmit, date ranges, theory, activities, results, challenges/lessons, hours, private attachment metadata, review comments, reviewer UID/time, and explicit status mapping (`draft`, `pending`, `approved`/signed, `changesRequested`). Student ownership and active-placement checks, immutable approved entries, and assigned-host-only sign-off are enforced in server handlers. Use the existing private Supabase Storage configuration with per-user/per-entry paths for optional attachments. Generate individual and complete logbook PDFs from the authorized workspace response, include a print-friendly view and a manual signature area, and never represent typed text as a verified signature.

Create per-user and role-broadcast `notifications` records through the Edge Function for consequential workflow transitions. Use per-user read markers for broadcasts so one account cannot mark a shared notice read for another. Derive weekly logbook reminders from the signed-in student's active placements and recent entries. Add a coordinator-only `coordinatorVisits` collection and institution-scoped workspace/export operations. Use authenticated support enquiries with submitter-owned status/history and administrator responses; retain the existing general and partnership enquiry paths.

Add a coordinator dashboard with institution-scoped student, placement, progress, logbook-hour and visit summaries and CSV export. Add student application withdrawal only while status is still `applied`; decision, slot, assignment, request, logbook, notification, and review transitions remain server-validated and audited. Admin dashboard counts must come from persisted data rather than demonstration figures; return exact server-computed totals separately from bounded management result pages.

## Authorization and compatibility

The Edge Function derives the actor UID and role from the verified Supabase identity and linked active Firestore profile; client role/UID/organization/institution values never grant scope. Every new action checks role, profile status, verified affiliation, record ownership, allowed transition, and relevant placement/application relationship. Sensitive mutations use Firestore transactions and server audit records. Coordinator access is read-only for student/logbook review data except coordinator visit records and exports within the verified institution. Hosts see only their verified organization and assigned placements/students. Students see only their own data. Admins alone publish or modify public listings. Firestore Rules remain deny-all for direct client reads/writes.

## Project structure

- `src/pages/DashboardPage.tsx`, new coordinator dashboard component, `OrganizationDashboardPage.tsx`, `ConnectedLogbook.tsx`, `AdminPage.tsx`, `ProfilePage.tsx`, and `ResourcesPage.tsx`: role-based pages, forms, status/history surfaces, safe exports, loading/empty/error/success states.
- `src/components/AppShell.tsx` and a new notification component: shared authenticated notification count/inbox and responsive shell navigation.
- `src/lib/api.ts` and new focused client helpers (including PDF/CSV generation): typed calls, authorized export presentation, and minimal reusable formatting.
- `supabase/functions/app-api/index.ts`: trusted actions, role scopes, transaction boundaries, safe projections, notification writes, server-side dashboard totals, and audits.
- `supabase/functions/_shared/firestore.ts`: only narrowly needed query projection/pagination improvements, with adapter tests.
- `supabase/functions/_shared/workflowLogic.ts` and focused tests: pure validators, state transitions, status labels, and export-safe mapping where useful.
- `tests/`: unit and handler-boundary regressions; no production account, Firestore, or storage writes during validation.
- `TODO.md` and this plan: explicit request outcomes, progress and known limits.

## Validation and delivery

Run the available TypeScript diagnostics, `pnpm typecheck`, `pnpm build`, `pnpm check:edge`, `pnpm test:edge`, `pnpm test:auth`, and Firestore Rules tests where the emulator is available; add focused tests for request validation/transition rules, application withdrawal ownership/status, logbook draft/review transitions, role and affiliation scoping, notification read isolation, coordinator institution scope, and exact admin totals/query projection. Do not claim end-to-end production journeys were exercised when they were not. Review mobile-responsive styles, route manifest synchronization, secret exposure, and `git diff --check`. Use the existing feature-branch/PR and GitHub Actions deployment workflow; do not push directly to `main` or make unapproved production database changes. The production deployment is separate from the code change and must be confirmed by its workflow result.

## Design direction

Reuse the existing InternshipNodes Uganda visual system rather than redesigning: clear operational cards and status badges, compact but legible tables, high-contrast primary actions, and restrained green/yellow accents. Keep interactions direct and role-specific, with explicit confirmation for irreversible administrative decisions, plain-language status explanations, readable mobile layouts, and accessible loading/empty/error feedback. No decorative imagery is needed for these internal dashboards.