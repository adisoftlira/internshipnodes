# Supabase setup

Supabase Auth remains the identity provider for the React frontend. PostgreSQL stores application data, and the `app-api` Edge Function handles the existing data workflows.

## Browser configuration

```dotenv
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<publishable-key>
# Optional override; otherwise defaults to ${VITE_SUPABASE_URL}/functions/v1/app-api
# VITE_SUPABASE_APP_API_URL=http://127.0.0.1:54321/functions/v1/app-api
```

The URL and publishable key are browser-safe. Never put a service-role key, secret key, storage credential, or other server credential in React code, a `VITE_` variable, Git, or browser storage.

## Edge Function configuration

Set the following in Supabase Edge Function secrets or project environment variables:

```text
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_ANON_KEY=<publishable-or-anon-key>
SUPABASE_SERVICE_ROLE_KEY=<server-only-key>
APP_API_ALLOWED_ORIGINS=https://aditermship.web.app,https://aditermship.firebaseapp.com
```

`APP_API_ALLOWED_ORIGINS` is optional. The function defaults to those Firebase origins and local Vite origins. The service-role key must remain in Supabase secrets. It is used only after the API verifies the Supabase Auth JWT and checks trusted profile, role, ownership, and affiliation records. `verify_jwt = false` in `supabase/config.toml` because `app-api` validates the access token with Supabase Auth `getUser(token)` itself.

## Current project state and database constraint

The confirmed project is `stgxmbocnxpchndpdutr`. Its archive migration is already recorded remotely as `20261209033010` (`archive_phase1_legacy_schema`). The original 27 empty Phase 1 tables and helper functions are preserved in the private `phase1_legacy` schema. Phase 2 and Phase 3 are not applied, and the public schema currently has no application tables.

The user directed that the live database remain unchanged and that the API be adapted to the existing schema. Do not apply migrations, run `supabase db push`, restore or expose `phase1_legacy`, or enable the Phase 3 release gate without new explicit approval. The archive schema's privileges were revoked from `anon`, `authenticated`, and `service_role`; the current Edge Function cannot query it through Supabase PostgREST. Resolve API access and schema compatibility before any API deployment.

## Function and Hosting deployment

The GitHub Actions production job deploys both the Edge Function and Firebase Hosting when `SUPABASE_PHASE3_MIGRATION_APPLIED=true`. Keep that gate disabled. A push to `main` can trigger production deployment if the variable is enabled; use a non-main handoff branch while the API is being adapted. Do not deploy the Phase 3 function against this project's current schema.

The workflow expects `SUPABASE_ACCESS_TOKEN`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_PUBLISHABLE_KEY`. Firebase Hosting continues to use `FIREBASE_SERVICE_ACCOUNT_ADITERMSHIP`; Firebase remains the static hosting provider only. Do not restore `FIREBASE_SERVICE_ACCOUNT_JSON` or `FIREBASE_PROJECT_ID` in Edge Function configuration.

## Validation

Run:

```bash
/home/ubuntu/.deno/bin/deno check supabase/functions/app-api/index.ts
pnpm test:database-schema
pnpm typecheck
pnpm build
pnpm test:security-bundle
```

The static tests inspect Phase 2 and Phase 3 schema/security contracts. They do not execute PostgreSQL policies or transactions. RLS integration tests require a disposable Supabase/PostgreSQL environment and seeded Auth users.

## Phase 4 file workflows

Uploads, downloads, profile documents, CVs, and logbook attachments return a clear `FILE_STORAGE_PHASE4` error. This phase does not configure Supabase Storage or Cloudflare R2 and does not transfer files. Phase 4 must implement private object access, signed requests, ownership checks, metadata completion, validation, and storage-specific tests before those workflows are enabled.
