# InternshipNode database schema and security

The Phase 2 migration `migrations/20261208230000_initial_application_schema.sql` creates the PostgreSQL foundation. Phase 3 extends its RLS and grants through `migrations/20261208234000_phase3_api_security.sql`. The database schema is the source of truth for Edge Function fields.

## Tables and relationships

The schema includes `profiles` linked to `auth.users`; `organizations` and `institutions`; `internship_listings`; host `placement_requests` and `placement_change_requests`; student `applications`; assigned `placements`; `logbook_entries` and `logbook_reviews`; `student_skills` and `skill_endorsements`; `coordinator_visits`; `assessments`; `notifications`; public `events`, `resources`, `faqs`, `templates`, `news`, `testimonials`, `site_pages`, and `site_settings`; `enquiries`; `support_conversations` and `support_messages`; `content_reports`; `audit_logs`; `weekly_email_subscriptions`; private file metadata tables `profile_files` and `logbook_attachments`; and student-only support request/message records.

Foreign keys connect applications to students and listings, placements to accepted applications and students/listings/organizations/institutions, logbooks to placements, skills to students, endorsements to skills/placements, and visits and assessments to placements. Unique constraints prevent duplicate applications and duplicate student skill keys. Triggers maintain update timestamps, bootstrap a profile for a new Auth user, protect profile privilege fields, and make audit records append-only. Check constraints enforce enumerated states, regions, capacities, and required values.

CV/report drafts and saved-event bookmarks remain browser-local. Event content exists, but there is no RSVP or attendee table. There is no general user-to-user messaging table; host/admin support conversations remain separate from student academic-service request and message records.

The Phase 2 migration contains 81 literal `CREATE POLICY` declarations. The Phase 3 migration replaces selected policies to correct authorization or scope. This count is based on the checked-in migration text, rather than an inherited estimate.

## Row-level security and trusted roles

RLS is enabled across the application tables. Public visitors may read only published content and public projections. Private profiles, applications, placements, logbooks, files, support messages, enquiries, reports, and audit records are not anonymously readable.

The Auth trigger treats signup metadata as untrusted. It accepts only the public registration roles (`student`, `hostSupervisor`, `universityCoordinator`), creates profiles in a pending state, and cannot create an administrator. User identity comes from the verified JWT and `auth.uid()`. Privileged API permissions come from the trusted `profiles` row, not browser-supplied role or ownership fields.

Hosts may submit placement and change requests. Only administrators can approve and publish listings or apply approved changes. Students may apply to public listings through a transaction that locks the listing, creates the application, and decrements capacity together. Withdrawal returns a reserved slot in the same transaction. Direct application inserts and updates are revoked.

Students can access their own private records. Hosts are restricted to placements and applications at their organization, including supervisor assignment for sensitive placement records. Coordinators must belong to a verified institution and are limited to its placements, logbooks, visits, skills, and assessments. Support messages require a conversation participant. Ordinary administrators cannot grant administrator access; the protected Main Administrator-only route handles that operation.

Assessments are read-only in the current frontend. Phase 3 removes authenticated assessor update access until a field-safe, placement-scoped write workflow exists.

## Public column grants

Phase 2 grants broad table-level `SELECT` on several content and organization tables. Phase 3 revokes those grants for `anon` and `authenticated`, then grants only reviewed public columns. The public listings view remains filtered to published listings and verified organizations. Anonymous access to private fields such as contact addresses, internal notes, creator IDs, file object keys, and review data is not part of the public contract.

Privileged API operations use the Edge Function service-role key only after server-side authorization. The key is never sent to the browser. Ordinary user-scoped reads and writes continue to rely on RLS.

The SEC-001 hardening migration `migrations/20261217090000_sec001_organization_update_hardening.sql` removes authenticated table-level `UPDATE` on `organizations` and grants authenticated clients only the reviewed host profile columns. The `organization_member_update` policy repeats the active host and own-organisation predicate in both `USING` and `WITH CHECK`. A database trigger rejects changes to organisation verification, ownership, registration, and media identity fields unless the operation runs as `service_role` or an active platform administrator. Verification remains an administrator-controlled operation through the server API.


## Student academic-service requests

`student_service_requests` and `student_service_request_messages` persist student guidance requests and their conversation. Active students can read only requests they own; active platform administrators can review and respond. Creation and replies use transactional, role-checking database functions reached through the Edge Function API. The tables are not anonymously readable, status changes are server-authorized, and no public file URLs or local-only message state are used.

## Applying migrations

The live project has a different migration history from this repository, and its fresh application schema is not present in `public`. Follow [`PHASE2_6_MIGRATION_RECONCILIATION.md`](PHASE2_6_MIGRATION_RECONCILIATION.md) before any production execution. The plan preserves the existing remote history and requires a project-specific backup or restore point, a reviewed forward migration identity, catalog assertions, and explicit approval.

Do not run `supabase db reset`, `supabase db push --include-all`, a blind `supabase db push`, manual migration-history edits, schema drops, truncation, or legacy-schema retirement. The checked-in local `supabase/config.toml` names a local development project; it does not prove the remote schema state. This task’s environment has no Supabase CLI, Docker, PostgreSQL server, or project credentials, so no remote migration or RLS integration test was executed.

Generate database types only after the approved public schema is applied and independently inspected. Do not generate application types from `phase1_legacy`:

```bash
supabase gen types typescript --linked > src/lib/database.types.ts
```

## Phase 3 API and tests

The Edge Function contract, action permissions, request/response format, required secrets, and migration-first deployment instructions are documented in [`functions/README.md`](functions/README.md). Runtime validation, JWT verification, role checks, bounded JSON requests, CORS, pagination, fixed filters, safe error responses, and explicit service-role checks are implemented in `functions/app-api/index.ts`.

Static tests run with `pnpm test:database-schema` and `pnpm test:security-bundle`. The security tests inspect auth, role and ownership boundaries, application slot RPCs, logbook review compare-and-set, assessment mutation removal, support participants, notification scoping, public column grants, request limits, and the R2 file authorization contract. These are source/schema regression tests. They do not substitute for running policies and transactions against PostgreSQL.

## Cloudflare R2 file storage

`profile_files` and `logbook_attachments` store metadata and private R2 object keys. The Edge Function issues five-minute signed upload and download URLs after authenticated ownership, role, affiliation, file-type, and size checks. Completion performs an R2 `HeadObject` verification before inserting metadata. R2 credentials remain Supabase Edge Function secrets, and no public bucket or frontend credential is used.


## Phase 3 institution configuration, analytics, and reporting

The Phase 3 migration `migrations/20261214090000_phase3_institution_configuration_analytics.sql` adds institution and programme-scoped configuration versions, logbook template versions, report template versions, report export metadata, programme keys on placements, and institution scope on new audit events. Configuration snapshots are published as new versions. Existing logbook records, visits, and completed assessments retain their stored values and are not rewritten when a later configuration becomes active.

Configuration writes and report generation use the Edge Function actions `previewInstitutionConfiguration`, `saveInstitutionConfiguration`, `getInstitutionConfiguration`, `getInstitutionAnalytics`, `generateInstitutionReport`, and `getInstitutionGovernance`. Active university coordinators and institution administrators are restricted to their verified institution. Platform administrators must provide the institution ID they are managing. The database grants remain read-only for authenticated clients; writes use the server-authorized Edge Function path.

Analytics are computed from institution-scoped placements, daily records, attendance, weekly reports, visits, assessments, and competency assignments. Report exports are bounded, record their filters and actor, include active report template and branding metadata when configured, and support JSON, CSV, and print workflows. Versioned configuration, logbook templates, and report templates are immutable after retirement; the only permitted change to an active version is its controlled retirement when a replacement is published.

Before applying Phase 3 to a live Supabase project, follow the existing migration reconciliation, backup, catalog assertion, and explicit approval process. No remote migration, live RLS test, or Edge Function deployment is implied by the checked-in migration.
