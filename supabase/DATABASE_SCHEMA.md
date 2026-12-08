# Phase 2 database foundation

The migration in `migrations/20261208230000_initial_application_schema.sql` creates the fresh InternshipNodes PostgreSQL foundation. It is designed from the current frontend entities and workflows, not from the removed backend's storage shape. It does not migrate records or create compatibility adapters.

## Schema areas

The schema contains authenticated profiles linked to `auth.users`, verified organisations and institutions, administrator-owned internship listings, host placement requests and change requests, student applications, assigned placements, logbook entries and review history, skills and endorsements, coordinator visits, notifications, assessments, public content, site pages and settings, enquiries, support conversations and messages, content reports, append-only audit logs, weekly email subscriptions, and private file metadata for the later R2 integration.

The frontend currently keeps CV/report drafts and saved event bookmarks in browser storage. Those are not database tables. Event content is stored, but there is no RSVP or attendee table because the current UI does not implement registration.

## Security model

Every application table has Row Level Security enabled. Public access is limited to verified organisations and institutions, published listings, published content, published site pages, and the published site settings projection. Private profiles, applications, placements, logbooks, files, support messages, enquiries, reports, and audit records are not publicly readable.

Profiles are created by an `auth.users` trigger. Signup metadata is treated as untrusted input. The trigger allows only the three public registration roles and always creates a pending profile. It cannot create a platform administrator or set protected administrator state.

Hosts may submit placement requests and change requests. They cannot insert or publish public listings. Listing creation, publication, application review, placement creation, role changes, affiliation verification, and protected administrative operations are reserved for trusted operations. The Phase 3 Edge API must implement those transitions with audit records and transaction boundaries.

The profile privilege trigger blocks ordinary users from changing roles, statuses, protected administrator state, or affiliations. It permits trusted `service_role` operations and active platform administrators. Public projections omit contact details, private notes, internal review fields, and file object keys.

## Applying the migration

The repository does not contain a remote database migration history, and this sandbox has no Supabase CLI, Docker, or PostgreSQL server. The migration has therefore not been applied to any remote project.

When a target Supabase project is selected, inspect its migration state and database objects first. Then apply the migration through the normal Supabase migration workflow, for example:

```bash
supabase link --project-ref <project-ref>
supabase db push
```

Do not run destructive reset commands against a shared or production project. After applying the migration, generate database types from the actual target database:

```bash
supabase gen types typescript --linked > src/lib/database.types.ts
```

The generated file should be committed only after it has been produced from the applied schema. Phase 3 should use those generated types at the API boundary.

## Phase 3 handoff

The existing `supabase/functions/app-api/index.ts` remains a 503 placeholder. Phase 3 must replace it with secure operations that use the tables and RLS boundaries above. It must not add direct browser writes for privileged workflows. The API should implement profile activation and affiliation review, listing publication, atomic application/slot handling, placement creation, logbook transitions, private file authorization, notifications, content management, support moderation, and audit logging.

Phase 4 will connect the private file metadata tables to Cloudflare R2. No R2 bucket or credential is configured by this migration.
