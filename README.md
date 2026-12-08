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

The production GitHub Actions job deploys the Edge Function and Firebase Hosting only after repository variable `SUPABASE_PHASE3_MIGRATION_APPLIED=true` is set. Apply and verify the Phase 3 migration on the intended Supabase project before setting that variable. The function requires `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and optional `APP_API_ALLOWED_ORIGINS` in Supabase Edge Function configuration. Never expose the service-role key to frontend code.

Uploads and downloads remain Phase 4 work. CV, profile document, and logbook attachment actions return a clear unavailable response; no storage bucket, Supabase Storage integration, or Cloudflare R2 is configured in Phase 3.
