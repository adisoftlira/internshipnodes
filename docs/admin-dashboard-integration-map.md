# Master Administration Dashboard integration map

Date: 2026-12-25

## Integration decision

The supplied `admin-dashboard-platform-spec-fixed.zip` is a frontend reference application, not a production backend. Its `src/api/client.ts` imports `src/api/seed.ts`, switches identities through local storage, synthesises records and latency, and returns placeholder document metadata. It is therefore not copied into the production bundle and no seed data, preview identity, fabricated URL, or in-memory mutation path is used by InternshipNode.

The existing InternshipNode `/admin/*` workspace remains the production page architecture. It calls the `app-api` Supabase Edge Function through `src/lib/api.ts`; the Edge Function derives the actor from the verified Supabase Auth token and trusted `profiles` row, uses service-role operations only server-side, and records audited changes. The reference archive is used for module vocabulary, interaction patterns, state handling, and completeness review only.

## Module mapping

| Reference module | InternshipNode production boundary | Current status and safety boundary |
|---|---|---|
| Overview and analytics | `dashboard`, `admin_dashboard_metrics`, `AdminPage` overview | Integrated through real aggregates. Dashboard list snapshots remain bounded and the UI directs complete retrieval to Reports. |
| Users and account lifecycle | `setUserRole`, `setUserAffiliation`, `setAccountStatus`, `setAdminAccess`, `reviewRegistration`, `adminQueryRecords` | Integrated. Role and identity are server-authoritative; verified affiliations are required. Main Administrator-only controls are not offered to ordinary platform admins. |
| Organisations and institutions | `saveNetworkRecord`, public directory projections, verification/status policies | Integrated. Only verified records receive authoritative public visibility/badges. Private contact and verification data stays admin/API scoped. |
| Placements and host requests | `saveInternship`, `reviewPlacementRequest`, `publishPlacementRequest`, `setPlacementStatus`, `assignPlacementSupervisor` | Integrated through transactional RPCs and server validation. Hosts cannot publish directly; placement cancellation/archive and supervisor clearing are exposed only through valid server transitions. |
| Applications and progress | `reviewApplication`, placement lifecycle RPCs, `adminQueryRecords` | Integrated. Acceptance and placement state changes are backend-controlled and audited. Sensitive files use short-lived server-generated signed URLs. |
| Academic services | `getAdminStudentServiceRequests` and `StudentServiceAdminQueue` | Integrated with academic-integrity safeguards; administrator actions cannot fabricate or complete assessed work. |
| Logbook oversight | `getAdminLogbookOversight`, `AdminLogbookOversight`, legacy review action | Integrated as bounded oversight. Admins may return records where permitted but cannot sign on behalf of supervisors. |
| Supervision and assessments | `adminOperationalQuery` categories `supervision` and `assessments` | Integrated as read/diagnostic oversight. Institution scope and finalized-record immutability remain server/RLS controlled. Production use is blocked until the controlled migration verifier confirms the required live schema. |
| Communications and notifications | `AdminEmailManagement`, notification/delivery operational queries, email worker ledger | Integrated for configured templates, campaigns, delivery state, and diagnostics. No fabricated delivery success, arbitrary replay, or exposed provider credentials. Retry/requeue controls are not enabled without a verified worker contract. |
| Integrations and exchange | `adminOperationalQuery`, `adminSetIntegrationEndpointStatus` | Integrated as safe inspection and endpoint state management. Secrets, payloads, replay, and job execution remain server-controlled and are not exposed by the reference UI. |
| Content, pages, legal, media, settings | Existing dedicated admin panels and allowlisted Edge Function actions | Integrated. Content and site-page fields are allowlisted, version/audit semantics are retained where supported, media uses validated private storage lifecycle operations, and public settings are validated before publishing. |
| Reports, search, exports | `adminQueryRecords`, cursor pagination, exact counts, audit export | Integrated with server-side filtering/sorting/pagination. Exports omit private document/storage fields and confirm complete matching-page retrieval. |
| Support and host workflows | `adminOperationalQuery`, support ticket RPCs, immutable internal notes, host change/report workflows | Integrated with assignment/state/audit controls. No synthetic thread messages or attachment links are returned. |
| Audit and security | `adminAuditQuery`, high-water-mark export, append-only audit policies | Integrated with actor, target, request, before/after and institution scope. Severity is not invented where the production schema does not define it. |
| Health and workspace | `AdminOperationalHealth`, URL-backed section state, browser-local presentation preferences only | Integrated with honest health/queue semantics. A queued record is not presented as proof that a worker is running. |
| Data governance and automations | Existing production operational boundaries and migration-controlled contracts | Not enabled from the reference seed contract. Imports, retention, duplicate merges, automation execution, and job reruns require a verified production worker/data contract and additional backend actions; no buttons simulate success. |

## Security and data rules retained

- Frontend checks are convenience only. The Edge Function and database policies enforce active `platformAdmin` access, `protected_admin` Main Administrator authority, role/affiliation rules, institution boundaries, valid state transitions, optimistic concurrency, and audit writes.
- Service-role credentials, storage credentials, email-provider credentials, integration secrets, private CVs, certificates, and verification files never enter browser code.
- Sensitive document access is an explicit audited action and returns a short-lived signed URL only after server authorization.
- No destructive migration, production reset, fabricated fallback data, silent seed fallback, or direct client-side privileged table write is part of this integration.

## Release prerequisites

Before claiming live completion, run the repository's controlled backup/recovery and migration workflow, verify the complete production catalog with `scripts/verify-production-schema.sh`, run authenticated negative/positive admin checks, then deploy the Edge Function and Firebase Hosting release from the merged commit. The existing audit identified missing Phase 2/Phase 4 production relations and an unverified recovery path; those are release blockers rather than reasons to weaken the application or silently hide errors.
