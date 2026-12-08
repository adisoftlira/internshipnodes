# InternshipNodes Uganda

InternshipNodes Uganda is a React application hosted on Firebase Hosting. Supabase Auth remains the identity provider for students, host supervisors, university coordinators, and administrators.

Phase 1 removes the former Firebase database and Cloud Functions implementation. This is a clean backend reset, not a data migration. No legacy records, collections, documents, files, or compatibility adapters are being preserved.

The `app-api` Supabase Edge Function is currently a deployable placeholder. It returns an explicit `503` response while the fresh Supabase PostgreSQL, Cloudflare R2, and secure server-side operations are designed in later phases. Frontend pages and authentication interfaces remain unchanged; data-backed workflows are temporarily unavailable rather than simulated.

## Local development

Requirements: Node.js 22+ and pnpm 11.25.0.

```bash
pnpm install --frozen-lockfile
cp .env.example .env.local
pnpm dev
```

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env.local`. These are browser-safe values. `VITE_SUPABASE_APP_API_URL` is optional and defaults to `${VITE_SUPABASE_URL}/functions/v1/app-api`.

## Validation

```bash
pnpm typecheck
pnpm build
pnpm test:database-schema
pnpm test:security-bundle
```

The static database test checks migration coverage and security invariants without requiring a local PostgreSQL server. Full RLS and trigger tests require applying the migration to a Supabase project.

## Hosting and release

Firebase is retained only for the static website. The Hosting site is `aditernship` in Firebase project `aditermship`, configured through `.firebaserc` and `firebase.json`. The existing pull-request and main-branch GitHub Actions workflows remain in place.

The production workflow still verifies `SUPABASE_ACCESS_TOKEN`, builds the frontend with `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and the optional API URL, deploys the placeholder `app-api` Edge Function, and deploys the static build with `FIREBASE_SERVICE_ACCOUNT_ADITERMSHIP`. No Hosting credentials were removed.

The Supabase Auth integration remains in `src/lib/supabase.ts` and `src/lib/AuthContext.tsx`. Keep `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and the existing deployment configuration. Never place service credentials in frontend variables or the browser bundle.

## Backend phases

Phase 2 defines the fresh PostgreSQL schema, RLS policies, profile bootstrap, public projections, and private file metadata. It does not migrate Firestore data, recreate Firestore compatibility, rewrite the API, or configure Cloudflare R2. See [`supabase/DATABASE_SCHEMA.md`](supabase/DATABASE_SCHEMA.md) for the database workflow.

Phase 3 will replace the `app-api` placeholder with secure server-side operations over this schema. Phase 4 will connect private file metadata to Cloudflare R2.
