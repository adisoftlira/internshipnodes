# InternshipNodes backend reset plan

## Phase 1 completed here

Remove the legacy Firebase database and Cloud Functions implementation. Retain Firebase Hosting, `.firebaserc`, the Hosting GitHub Actions workflows, Supabase Auth configuration, and the existing React frontend. Do not migrate data or add compatibility adapters.

The old data API is replaced by a deployable `app-api` placeholder that returns `503` while the fresh backend is designed. This makes the temporary loss of data-backed workflows explicit instead of returning fake records.

## Phase 2: fresh Supabase backend — schema foundation complete

Define the new PostgreSQL schema and row-level security foundation from the product requirements rather than the old database shape. The migration, public projections, profile bootstrap, privilege protections, and static schema checks are complete. The application API and end-to-end database tests remain Phase 3 work.

## Phase 3: secure application API

Replace the placeholder Edge Function with secure server-side operations over the Phase 2 schema. Add database-backed integration tests for profile bootstrap, RLS, privacy, moderation, audit logging, and workflow transitions.

## Phase 4: Cloudflare R2

Define storage paths, upload authorization, signed access, file validation, retention, and cleanup using Cloudflare R2. Add the required secure server-side operations after the PostgreSQL API is in place.

Neither later phase should migrate legacy data, recreate legacy collections, or restore the removed implementation.
