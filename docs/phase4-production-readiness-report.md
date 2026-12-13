# InternshipNodes Phase 4 production-readiness report

Date: 2026-12-13
Repository: `adisoftlira/internshipnodes`
Branch: `feature/phase-4-production-readiness`

## Executive summary

The Phase 1–3 implementation was audited before changes. The application already had a strong server-authorized Supabase Edge Function boundary, verified Supabase Auth identity, role and affiliation checks, institution-scoped coordinator queries, RLS protections, private R2 signed URLs, validated uploads, audit records, bounded pagination, transactional applications, and immutable finalized assessments.

Phase 4 adds production safeguards without replacing the existing Firebase Hosting + Supabase + private R2 architecture. The repository now contains an additive migration for notification delivery controls, integration and bulk-exchange contracts, operational indexes, request-limit telemetry, and database enforcement that prevents edits to approved daily and weekly logbook records. The API adds per-isolate request throttling, account-scoped notification preference actions, deduplicated in-app delivery tracking, and the UI exposes in-app/email channel controls.

This branch is **not claimed to be fully production-ready or deployed**. The implementation is ready for controlled review and migration testing. Email provider delivery, durable cross-instance rate limiting, actual integration endpoint workers, and bulk import/export worker execution still require external infrastructure and credentials.

## Initial audit findings

* Authentication and identity were server verified with `auth.getUser(token)` and the trusted `profiles` record. No service-role key was present in browser code.
* Role, organization, institution, host-placement, student ownership, coordinator scope, file access, application transitions, and assessment transitions were already enforced server-side or through RLS in the checked-in Phase 3 design.
* Private evidence uses Cloudflare R2 signed URLs and server-side metadata verification. The browser never receives R2 credentials.
* Notifications were recipient-scoped, but there was no user preference model, delivery state, or database-level deduplication index. Phase 4 addresses those gaps.
* The existing API had request-size, content-type, CORS, timeout, input-validation, and redacted error controls. It did not have an explicit request-throttling layer. Phase 4 adds a bounded best-effort edge-instance limiter.
* Existing data access had several useful indexes and bounded result sets. Phase 4 adds indexes for institution/status/date placement reports, submitted logbook workflows, and due assessments.
* Finalized assessments were protected. Approved daily and weekly logbook records did not have the same database trigger guard; Phase 4 adds it.
* Existing CI built and deployed after a Phase 3 migration gate but did not run the complete checked-in validation suite as a release step and had no Phase 4 migration gate.
* No verified third-party university or host-system credentials were available. Phase 4 therefore adds permission-controlled data contracts rather than inventing a provider integration.

## Implemented changes

### Security and integrity

* Added `20261214100000_phase4_production_readiness.sql`.
* Added an in-process API limiter: 60 requests/minute per anonymous subject/action and 120 requests/minute per authenticated account/action. It is intentionally documented as best-effort because Edge Function instances are ephemeral; production deployments should complement it with a provider or durable gateway limit.
* Added a unique notification deduplication index on `(recipient_id, dedupe_key)` when a key exists.
* Added database triggers rejecting mutation of approved daily and weekly logbook records, while allowing only the timestamp-maintenance field to change.
* Added RLS for preferences, delivery records, integration metadata, integration delivery history, and data exchange job history. Raw integration credentials are not stored; the endpoint contract stores only a hash.
* Kept existing CORS allowlisting, security headers, redacted errors, request IDs, no-store responses, body limits, role checks, institution isolation, signed R2 URLs, upload metadata verification, and assessment immutability intact.

### Notifications

* Added `notification_preferences` with in-app/email channel controls, per-event boolean overrides, and quiet-hours fields.
* Added `notification_deliveries` with queued/sent/delivered/failed/suppressed state, attempts, provider message IDs, and failure fields.
* Added `getMyNotificationPreferences` and `updateMyNotificationPreferences` API actions. Both are authenticated and account-scoped.
* Updated the server notification helper to honor in-app preferences, deduplicate when a key is supplied, and record successful in-app delivery state.
* Added an accessible notification preferences panel to the existing Notifications page.
* Email delivery is not falsely represented as implemented: provider dispatch still needs a configured email service/worker. The schema and status model are ready for it.

### Integrations and bulk exchange

* Added `integration_endpoints` and `integration_deliveries` for institution-scoped, HTTPS-only, permission-controlled webhook contracts and retry state.
* Added `data_exchange_jobs` for validated import/export job status, counts, validation reports, artifact references, and safe failure reporting.
* No external integration was invented or activated because no provider credentials or verified partner protocol was available.

### Operations and scalability

* Added targeted indexes for institution-scoped placement reports, logbook status/submission queries, assessment deadlines, delivery retries, integration scope, and exchange-job history.
* Added `SUPABASE_PHASE4_MIGRATION_APPLIED=true` as a second protected production deployment gate.
* The production workflow now runs the complete repository validation script plus the explicit Phase 4 suite before deployment.
* The migration workflow includes the Phase 4 migration in its reviewed release set.

## Verification performed

The following checks passed locally in the sandbox:

* `pnpm typecheck`
* `pnpm build`
* `pnpm lint`
* `pnpm test:database-schema`
* `pnpm test:phase2-supervision`
* `pnpm test:phase3-institution`
* `pnpm test:phase4`
* `pnpm test:security-bundle`

The existing tests are primarily static schema/source regression tests. No live Supabase database, RLS matrix, Edge Function deployment, R2 upload/download, email provider, webhook receiver, production Firebase deployment, backup restore, or Playwright browser run was available in this execution environment. Those are explicitly not claimed as verified.

## Required release configuration

Before controlled onboarding, an operator must:

1. Review the additive migration and apply it only after confirming the remote migration history and backup/PITR evidence. Do not use `supabase db reset`, blind `db push --include-all`, or manual migration-history edits.
2. Run live RLS tests using at least two institutions, two students, two hosts, two coordinators, an institution admin, and platform admins. Confirm cross-institution reads, writes, downloads, exports, webhook metadata, and job history fail closed.
3. Configure the existing Supabase function secrets listed in `supabase/functions/README.md`, including private R2 settings. Never add them to `VITE_*` variables.
4. Configure `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and optional `VITE_SUPABASE_APP_API_URL` as GitHub Actions variables.
5. Apply the Phase 4 migration and set repository variable `SUPABASE_PHASE4_MIGRATION_APPLIED=true` only after the live migration and RLS checks pass. Keep the existing Phase 3 gate enabled too.
6. Configure a real email provider and worker that consumes `notification_deliveries`, honors `email_enabled`, per-event overrides, quiet hours, retries with backoff, and provider response redaction.
7. If durable rate limiting is required across multiple Edge Function instances, add an approved gateway/provider limit or a transactional database/Redis limiter; the current limiter is deliberately best-effort per instance.
8. Configure backup retention, PITR, R2 versioning/retention, restore drills, monitoring alerts, and an incident contact before institutional onboarding.

## Manual verification steps

1. Sign in as a student from Institution A and a coordinator from Institution B. Confirm the coordinator cannot see the student or placement from A.
2. As a student, create and submit a daily or weekly record, then have the assigned host approve it. Attempt to edit it as the student and with a direct SQL/RLS client; both must fail after the migration.
3. Open Notifications, disable in-app notifications, save, trigger an eligible server event, and confirm no new in-app record is created. Re-enable the channel and confirm later events appear once.
4. Submit the same event with the same dedupe key twice and confirm one notification and one in-app delivery row.
5. Send more than the configured anonymous or authenticated action limit within one minute and confirm a 429 response without sensitive data in the response or logs.
6. Configure an HTTPS integration endpoint with a test hash only. Confirm an institution manager can view only its own endpoint history and another institution cannot.
7. Create an import/export job with deliberately invalid rows. Confirm counts and validation errors are persisted and no partial mutation is silently reported as complete.
8. Inspect API logs and audit records to confirm access tokens, R2 credentials, private evidence contents, student CV contents, and raw provider secrets are absent.
9. Perform a staging backup restore and R2 object recovery exercise, then record recovery time and data-loss objectives before enabling the Phase 4 deployment gate.

## Remaining risks and status

Implemented and locally verified: source-level security controls, notification preference APIs/UI, deduplication/delivery schema, approved-logbook guards, indexes, integration/bulk-job contracts, release gates, and regression tests.

Not verified or not implemented due to missing infrastructure/credentials: real email dispatch, durable cross-instance throttling, background worker execution, signed webhook delivery and retry worker, production bulk import/export processing, live PostgreSQL/RLS tests, live R2 scans/recovery, production monitoring, backup restore, and deployment.

The branch should therefore be treated as **Phase 4 implementation ready for review and controlled staging validation**, not as proof that the live platform is secure, deployed, or fully production-ready.
