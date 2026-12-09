# Phase 2.5 live Supabase alignment

Audit date: 2026-12-09

Project: `stgxmbocnxpchndpdutr` (`adisoftlira's Project`, `eu-west-1`)

## Audit result

The live project is healthy, but it is not aligned with the repository’s approved Phase 2 and Phase 3 application schema. No production DDL or data-changing operation was executed during this audit.

The live migration history is:

- `20261208095341` — `phase3_schema_foundation_202612080001`
- `20261208100556` — `phase3_firestore_import_control`
- `20261209033010` — `archive_phase1_legacy_schema`

The repository instead contains:

- `20261208230000_initial_application_schema.sql`
- `20261208234000_phase3_api_security.sql`

These histories are not interchangeable. The live history shows that an earlier schema-foundation/import-control track created and retained `phase1_legacy`; it does not prove that the checked-in fresh `public` schema was applied.

## Live database state

The live database has no application relations in `public`. The application relations are in `phase1_legacy`, which contains 27 tables or views with RLS enabled on all 27 relations. The legacy graph includes profiles, organizations, institutions, internships, applications, placements, logbooks, skills, notifications, support records, content, private documents, and related foreign keys.

The legacy objects are internally dependent. Foreign keys connect the legacy application records to other `phase1_legacy` records, including profiles, organizations, institutions, internships, placements, applications, content items, notifications, support conversations, and private documents. The schema must remain in place until its data, API, jobs, and external consumers have been separately verified. This audit found no basis for dropping it.

The live database contains the public function `rls_auto_enable()` and legacy helper functions under `phase1_legacy`. The available policy catalog shows scoped authenticated reads for legacy records. The only non-internal trigger found in the inspected application schemas is the legacy `admin_accounts_set_updated_at` trigger.

Installed extensions include `pgcrypto` in the `extensions` schema, along with Supabase and PostgreSQL extensions. No application storage bucket exists. Storage was not configured by this phase, consistent with the Phase 4 boundary.

Supabase Auth remains present with five users. All five inspected identities use the `email` provider. No Auth users were deleted or modified, and no provider configuration was changed.

## Application and deployment checks

The checked-in frontend uses `supabase.auth.getSession()`, `supabase.auth.onAuthStateChange()`, and the `whoAmI` API action. The browser API sends the Supabase access token to the `app-api` Edge Function. Repository searches found no frontend or Edge Function reference to `phase1_legacy`, Firestore, Firebase Admin, `FIREBASE_PROJECT_ID`, or `FIREBASE_SERVICE_ACCOUNT_JSON`.

The live project has an active `app-api` Edge Function deployment. Because the live `public` application schema is absent, that deployment cannot be treated as compatible with the checked-in Phase 3 API. The production GitHub workflow remains gated by `SUPABASE_PHASE3_MIGRATION_APPLIED`; this repository variable must remain false until the live schema is verified.

Generated types were requested from the live `public` and `phase1_legacy` schemas for comparison. They describe the legacy schema and do not belong in the frontend application because the approved application contract is the fresh `public` schema. No generated types were committed.

## Safe alignment plan

1. Preserve Supabase Auth, Firebase Hosting, and every `phase1_legacy` object.
2. Confirm the target is a fresh application setup and obtain a database backup or restore point before any DDL.
3. Reconcile the remote migration history with the repository migration plan. Do not use `db reset`, `db push`, `--include-all`, schema drops, truncation, or manual migration-history edits.
4. Review the Phase 2 SQL against the live catalog and correct any migration defects before execution. The repository’s Phase 3 policy fix is already committed: assessment host scope follows the linked placement because `assessments.organization_id` does not exist in the approved table.
5. Apply the fresh Phase 2 migration through a controlled migration procedure only after explicit approval. Apply Phase 3 separately only after Phase 2 succeeds and the resulting public schema is inspected.
6. Generate TypeScript types from the verified `public` schema, then update imports only if the generated contract requires it.
7. Run live RLS tests for student, host, university coordinator, ordinary administrator, and main administrator boundaries. Confirm that hosts cannot publish listings or approve their own placement requests.
8. Set `SUPABASE_PHASE3_MIGRATION_APPLIED=true` only after those checks pass. Deploy `app-api` only in a later release step.
9. Retire `phase1_legacy` only after a separate dependency inventory, backup, consumer shutdown plan, and explicit approval. Retirement is outside Phase 2.5.

## Repository validation completed

Before this audit, the repository passed:

- `pnpm test:database-schema`
- `pnpm test:security-bundle`
- `pnpm typecheck`
- `pnpm build`
- `git diff --check`

The Phase 2.5 audit added documentation only. No migration, storage configuration, Auth configuration, generated application type, Edge Function deployment, or production database change was performed.

## Blocker

The next safe action requires a controlled database migration plan and explicit approval for applying the fresh Phase 2 schema to the live project. Production execution is blocked until the migration-history discrepancy is reconciled and a backup or restore point is confirmed.
