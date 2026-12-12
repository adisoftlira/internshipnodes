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
APP_API_ALLOWED_ORIGINS=https://aditernship.web.app,https://aditernship.firebaseapp.com
```

`APP_API_ALLOWED_ORIGINS` is optional and adds exact origins to the built-in Firebase and local Vite origins. The service-role key must remain in Supabase secrets. It is used only after the API verifies the Supabase Auth JWT and checks trusted profile, role, ownership, and affiliation records. `verify_jwt = false` in `supabase/config.toml` because `app-api` validates the access token with Supabase Auth `getUser(token)` itself; this also lets the function answer unauthenticated CORS preflight requests before bearer-token validation.

## Schema and migration release order

Phase 2 creates the initial PostgreSQL schema. Phase 3 adds scoped public column grants, corrected RLS policies, transaction RPCs, and supporting constraints in `supabase/migrations/20261208234000_phase3_api_security.sql`.

The live project has an earlier migration track and does not record the repository’s fresh Phase 2 schema as applied. Follow [`supabase/PHASE2_6_MIGRATION_RECONCILIATION.md`](supabase/PHASE2_6_MIGRATION_RECONCILIATION.md) for the read-only preflight, backup/PITR gate, legitimate forward-history reconciliation, Phase 2-only execution, recovery procedure, and live RLS test matrix. Do not use `supabase db reset`, `supabase db push --include-all`, a blind `supabase db push`, or manual migration-history edits.

The repository’s configured remote project reference is `stgxmbocnxpchndpdutr`, but this sandbox has no Supabase CLI, project credentials, Docker, or PostgreSQL server. No migration has been applied remotely from this task. Keep `SUPABASE_PHASE3_MIGRATION_APPLIED=false` until Phase 2, the catalog checks, the generated public types, the live RLS matrix, and the separate Phase 3 migration have all been completed and reviewed.

## Function and Hosting deployment

The GitHub Actions production job deploys both the Edge Function and Firebase Hosting. It now requires repository variable `SUPABASE_PHASE3_MIGRATION_APPLIED=true`. Apply and verify the Phase 3 migration first. Then set that variable and rerun the production workflow. This prevents a source push from deploying the new function or frontend against a database that still has only Phase 2.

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

## Cloudflare R2 file workflows

Create a private R2 bucket and configure bucket CORS for `https://aditernship.web.app`, `https://aditernship.firebaseapp.com`, and the local Vite origins used for development. Allow `PUT`, allow the `Content-Type` request header, and keep public access disabled. Do not add the R2 endpoint to frontend environment variables.

Add `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, and `R2_ENDPOINT` as Supabase Edge Function secrets. The function also requires the existing Supabase secrets. Deploy `app-api` only after these values are present. The frontend receives five-minute signed URLs, while PostgreSQL stores metadata and object keys in `profile_files` and `logbook_attachments`.
