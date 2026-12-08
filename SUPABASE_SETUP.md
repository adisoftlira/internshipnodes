# Supabase setup

Supabase Auth is the identity provider for the existing React frontend. The Phase 1 cleanup keeps the browser configuration and authentication flows in place while removing the former data backend.

## Browser configuration

```dotenv
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<publishable-key>
# Optional override; otherwise defaults to ${VITE_SUPABASE_URL}/functions/v1/app-api
# VITE_SUPABASE_APP_API_URL=http://127.0.0.1:54321/functions/v1/app-api
```

The URL and publishable key are safe for browser use. Do not put a service-role key, secret key, storage credential, or other server credential in React code, a `VITE_` variable, Git, or browser storage.

## Current Edge Function state

`supabase/functions/app-api/index.ts` is a deployable Phase 1 placeholder. It does not authenticate users, read application data, or write application data. It returns a clear `503` response until the fresh PostgreSQL API is implemented. Frontend authentication remains configured, but authenticated data-backed workflows are intentionally unavailable during this phase.

## Deployment

The existing main-branch workflow keeps `SUPABASE_ACCESS_TOKEN` for Edge Function deployment and retains Firebase Hosting deployment afterward. The workflow uses Supabase project ref `stgxmbocnxpchndpdutr` and Firebase project `aditermship`. The Hosting credential `FIREBASE_SERVICE_ACCOUNT_ADITERMSHIP` remains required by GitHub Actions.

Phase 1 removes the obsolete Edge Function credentials `FIREBASE_SERVICE_ACCOUNT_JSON` and `FIREBASE_PROJECT_ID` from the application code. Operators should remove those secrets from the Supabase project separately. This workspace does not read or change remote secret values.

## Phase 2 database foundation

Phase 2 adds the fresh PostgreSQL schema and RLS policies in [`supabase/DATABASE_SCHEMA.md`](supabase/DATABASE_SCHEMA.md). It does not migrate legacy data, recreate legacy collections, rewrite the placeholder API, or configure Cloudflare R2.

This sandbox has no Supabase CLI, Docker, or PostgreSQL server, so the migration has not been applied or executed locally. After selecting the target project, inspect its migration state, apply the migration with `supabase db push`, and generate types from the linked database with `supabase gen types typescript --linked > src/lib/database.types.ts`. Do not use `supabase db reset` against a shared or production project.

## Later backend phases

Phase 3 will replace the placeholder API with secure server-side operations. Phase 4 will introduce Cloudflare R2 and signed private-file access.
