# InternshipNodes Uganda

InternshipNodes Uganda is a React application hosted on Firebase Hosting. Supabase Auth provides identity, PostgreSQL stores application data, and the `app-api` Supabase Edge Function serves validated application workflows. Firebase remains for Hosting only; the removed Firebase database and Cloud Functions are not restored or migrated.

## Local development

Requirements: Node.js 22+ and pnpm 11.25.0.

```bash
pnpm install --frozen-lockfile
cp .env.example .env.local
pnpm dev
```

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env.local`. These values are browser-safe. `VITE_SUPABASE_APP_API_URL` is optional and defaults to `${VITE_SUPABASE_URL}/functions/v1/app-api`.

## Validation

```bash
pnpm typecheck
pnpm build
pnpm test:database-schema
pnpm test:security-bundle
```

The database and API security tests inspect the checked-in schema and function sources. They do not execute PostgreSQL RLS or RPCs. Run integration tests against a disposable Supabase/PostgreSQL environment before production release.

## Backend and release

Phase 2 defines the PostgreSQL tables, relationships, constraints, triggers, views, and initial RLS policies. Phase 3 adds the API, runtime validation, JWT verification, role and ownership checks, transactional application and publication workflows, notification and audit operations, and tighter public column grants. See [`supabase/DATABASE_SCHEMA.md`](supabase/DATABASE_SCHEMA.md) for schema and policy details, [`supabase/functions/README.md`](supabase/functions/README.md) for the API contract, and [`SUPABASE_SETUP.md`](SUPABASE_SETUP.md) for configuration and release steps.

The production GitHub Actions job deploys the Edge Function and Firebase Hosting only after repository variable `SUPABASE_PHASE3_MIGRATION_APPLIED=true` is set. Apply and verify the Phase 3 migration on the intended Supabase project before setting that variable. The function requires `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, and `R2_ENDPOINT` in Supabase Edge Function configuration, plus optional `APP_API_ALLOWED_ORIGINS`. Never expose server credentials to frontend code.

Private CVs, verification documents, and logbook attachments use Cloudflare R2 through short-lived signed upload and download URLs issued by `app-api`. Supabase PostgreSQL stores only metadata and object keys in `profile_files` and `logbook_attachments`; R2 objects are not public. The Edge Function validates role, ownership, affiliation, file type, extension, and size before issuing URLs or completing metadata.

## Phase 4 production-readiness controls

Phase 4 adds the additive migration `supabase/migrations/20261214100000_phase4_production_readiness.sql`. It introduces account-scoped notification preferences and delivery tracking, webhook/integration endpoint metadata without raw credentials, bulk data-exchange job status, operational indexes, best-effort API throttling, and database guards that prevent mutation of approved daily and weekly logbook records.

The production workflow requires both `SUPABASE_PHASE3_MIGRATION_APPLIED=true` and `SUPABASE_PHASE4_MIGRATION_APPLIED=true`. These variables are release gates, not proof that the live migrations or RLS matrix have been verified. Review [`docs/phase4-production-readiness-report.md`](docs/phase4-production-readiness-report.md) for the audit, limitations, release sequence, backup/recovery expectations, and manual verification steps.

The notification preference screen controls in-app and email intent. Actual email delivery requires a separately configured provider/worker that consumes `notification_deliveries`; no provider credentials are committed. Integration and bulk exchange tables provide permission-controlled, auditable contracts, but no unverified third-party system is activated automatically.
