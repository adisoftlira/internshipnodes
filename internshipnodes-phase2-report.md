# InternshipNode Phase 2 — Authentication and Authorization Integrity

Date: 2026-12-08  
Repository: `adisoftlira/internshipnodes`  
Phase 1 baseline commit: `9db6f8ac4dd234f81e6d88641fe60d25c14280b`

## 1. Initial state and deployment boundary

The starting branch was `main`, at `9db6f8ac4dd234f81e6d88641fe60d25c14280b`, with a clean worktree. The Phase 1 commit was reviewed before modification and remains the parent of the Phase 2 change. Phase 1 was previously deployed by GitHub Actions run `48009721834`; its frontend and Supabase Edge Function deployment stages completed successfully.

Production hosting was reachable at [aditernship.web.app](https://aditernship.web.app/). The live HTML served the reported frontend artifact `index-C1i4kGlN.js`. A safe unauthenticated POST to the production `app-api` endpoint with origin `https://aditernship.web.app` and action `whoAmI` returned HTTP 401 with the expected CORS headers. No credentials or private configuration were used.

The Supabase dashboard was opened, but the available browser session was not authenticated and showed the Supabase sign-in page. No Edge Function invocation logs, boot logs, secrets, or production account data could therefore be inspected. Deployment was not repeated in Phase 2 because deployment was not separately authorized.

## 2. Production sign-in incident

### Trace

The sign-in path is:

1. `LoginPage` calls `supabase.auth.signInWithPassword`.
2. Supabase returns a session and access token.
3. Supabase emits the auth-state event.
4. `AuthContext` stores the session and calls `callApi('whoAmI', {}, session.access_token)`.
5. The Edge Function validates the bearer token with Supabase Auth, requires confirmed identity, and resolves or creates the Firestore profile.
6. `whoAmI` returns the profile role and status.
7. `AuthContext` stores the profile; `LoginPage` redirects active accounts to `/dashboard` or `/admin`.

### Confirmed repository defect and fix

Before Phase 2, `LoginPage` also called `whoAmI` immediately after `signInWithPassword`, while `AuthContext` independently called `whoAmI` from the auth-state/session effect. This produced two authenticated POSTs for one successful sign-in attempt and matches the two failing POST lines reported in the browser console. The duplicate request was confirmed from source; the exact backend cause of the 500 remains unconfirmed.

The minimal fix removes the page-level `whoAmI` call and leaves profile loading, role/status handling, and redirect ownership in `AuthContext`. The login page now displays the centralized authentication/profile error if profile loading fails. No authentication check, role check, CORS rule, Firestore rule, or runtime configuration was weakened.

The remaining possible 500 boundary is after bearer validation, most plausibly Firestore service-account/token/IAM access, profile lookup/linking, data inconsistency, or another unhandled exception. The available 401 unauthenticated probe does not exercise that path. A real controlled sign-in was **not** completed, so production sign-in is not marked resolved or passed.

### Operator steps required to conclusively resolve the production incident

An authorized operator should open Supabase Dashboard for project `stgxmbocnxpchndpdutr`, select Edge Functions → `app-api` → Logs, and filter the reported time window and action `whoAmI`. Correlate the request IDs with the two POSTs and record only the sanitized error class/message. Check whether the error is runtime configuration, Supabase token validation, Google OAuth token generation, Firestore permission/IAM, profile-linking validation, or an unexpected exception. Do not copy secrets or tokens into tickets or logs.

Then test with an existing non-privileged account using the deployed frontend: confirm password authentication, confirm the browser session, confirm one authenticated `whoAmI` request, confirm the returned profile ID/role/status, and confirm the expected redirect. Repeat invalid credentials and an unauthenticated protected request to verify fail-closed behavior. If the logs identify a missing or incorrect secret, the operator must verify that the Supabase project is the intended project before changing the exact secret/configuration value; no value should be invented from this report.

## 3. Authentication and lifecycle audit

| Area | Result |
|---|---|
| Email/password registration | Implemented in `SignupPage` through Supabase Auth with role-specific metadata, consent, Uganda region validation, and confirmation redirect. Public metadata rejects `platformAdmin`. |
| Email/password sign-in | Implemented. The duplicate post-login backend request was removed. Live authenticated success remains unverified. |
| Sign-out | Implemented through `supabase.auth.signOut`; local session/profile state is cleared. |
| Session persistence/restoration | Supabase client uses persistent sessions and auto-refresh. `AuthContext` restores the session with `getSession` and reloads `whoAmI`. |
| Expired/rejected session | Backend rejects missing/invalid bearer tokens with 401; frontend clears profile and reports that the account profile could not be loaded. |
| Password reset | Implemented with `resetPasswordForEmail` and `/auth/callback?mode=reset`. |
| Email confirmation | Backend requires `email_confirmed_at`; confirmation page handles the callback and password update flow. |
| Auth callback | Route is present and used by confirmation/reset redirects. |
| Google OAuth | Not implemented in the frontend: no `signInWithOAuth` call or provider button was found. `detectSessionInUrl` alone is not OAuth support. |
| GitHub OAuth | Not implemented in the frontend for the same reason. |
| Supabase/Firebase identity consistency | Server uses verified Supabase UID and normalized confirmed email; profile linking rejects conflicting UID/email matches. |
| New profile creation | Server-side, transaction-based, with role metadata validation and role/status defaults. |
| Existing profile linking | Preserves existing Firestore document ID and rejects ambiguous, mismatched, or cross-account links. |
| Concurrent linking | Uses Firestore transactions and rechecks link invariants. The now-removed duplicate frontend request also reduced unnecessary concurrent linking pressure. |
| Pending/rejected/suspended | Server role operations require active status; `whoAmI` returns the stored status and frontend displays status messaging. |
| Account deletion | No user-facing deletion operation was found in the frontend or Edge Function. The repository contains protection logic for designated administrator accounts, but does not implement a general deletion lifecycle. This is reported, not invented or changed. |

## 4. Complete API authorization matrix

`apiCallableHandlers` contains 75 registered actions. `whoAmI` and the special `dashboard` dispatch route are included below separately. “Own/scope” means the server derives the actor UID, institution, organization, placement, or recipient scope from the authenticated Firestore profile and records; browser-supplied IDs are only selectors and are checked against that scope.

| Action | Public/authenticated | Required role | Ownership/scope and privacy | Verdict |
|---|---|---|---|---|
| `getPublicInternshipListings` | Public | None | Published public listings only | Pass |
| `getPublicInternshipDetail` | Public | None | Published listing projection | Pass |
| `getPublicContent` | Public | None | Published public content | Pass |
| `getPublicSitePage` | Public | None | Fixed public page keys and published projection | Pass |
| `getPublicSiteSettings` | Public | None | Public settings projection | Pass |
| `getPublicInstitutions` | Public | None | Public institution projection | Pass |
| `getPublicInstitutionDetail` | Public | None | Public verified/information projection | Pass |
| `getPublicStudentDirectory` | Public | None | Only active students who opted into directory visibility; redacted fields | Pass |
| `getPublicInsights` | Public | None | Aggregates public published listings | Pass |
| `subscribeWeeklyPlacementEmail` | Public | None | Validated email only; newsletter record | Pass |
| `submitEnquiry` | Public | None | Validated contact/partnership enquiry; optional actor attribution | Pass |
| `submitContentReport` | Public | None | Validated report for an existing public item; optional reporter attribution | Pass |
| `getAdminSitePages` | Authenticated | Active platform administrator | Admin content management data | Pass |
| `saveSitePage` | Authenticated | Active platform administrator | Admin-owned site content mutation | Pass |
| `getMyAssessments` | Authenticated | Active profile; role-specific branch | Student own, host assigned, coordinator institution, or admin all; no arbitrary scope | Pass |
| `saveEvent` | Authenticated | Active profile | Event save key is actor UID plus event ID | Pass |
| `removeEventSave` | Authenticated | Active profile | Deletes only actor UID plus event ID | Pass |
| `submitApplication` | Authenticated | Active student | Application writes actor UID and validates listing/status/ownership | Pass |
| `saveInternship` | Authenticated | Active platform administrator | Admin listing mutation; verified organization required for publishing | Pass |
| `deleteInternship` | Authenticated | Active platform administrator | Admin deletion; blocks applied/request-derived listings | Pass |
| `savePublicContent` | Authenticated | Active platform administrator | Validated managed content mutation | Pass |
| `saveSiteSettings` | Authenticated | Active platform administrator | Validated global settings mutation | Pass |
| `deletePublicContent` | Authenticated | Active platform administrator | Managed content deletion | Pass |
| `setUserRole` | Authenticated | Active platform administrator | Admin-only role change; protected/admin invariants and verified affiliation checks | Pass |
| `setAdminAccess` | Authenticated | Active platform administrator | Cannot self-change; verifies target Auth account/email/status; auditable | Pass |
| `setUserAffiliation` | Authenticated | Active platform administrator | Verified organization/institution; protected-admin and active-placement checks | Pass |
| `saveNetworkRecord` | Authenticated | Active platform administrator | Organization/institution mutation with validation and audit | Pass |
| `reviewRegistration` | Authenticated | Active platform administrator | Pending role-specific registration and affiliation transition | Pass |
| `setAccountStatus` | Authenticated | Active platform administrator | Cannot self-change; protected/admin safeguards | Pass |
| `reviewApplication` | Authenticated | Active platform administrator | Admin application decision; server creates placement on acceptance | Pass |
| `withdrawApplication` | Authenticated | Active student | Own still-applied application only | Pass |
| `submitPlacementRequest` | Authenticated | Active host supervisor | Own verified organization; request fields validated | Pass |
| `getMyPlacementRequests` | Authenticated | Active host supervisor | Own host/organization records | Pass |
| `reviewPlacementRequest` | Authenticated | Active platform administrator | Admin request decision | Pass |
| `publishPlacementRequest` | Authenticated | Active platform administrator | Only approved request; preserves organization/listing linkage | Pass |
| `assignPlacementSupervisor` | Authenticated | Active platform administrator | Verified active supervisor and exact organization match | Pass |
| `setPlacementStatus` | Authenticated | Active platform administrator | Active placement completion only | Pass |
| `getMyDashboard` | Authenticated | Active profile; role-specific | Student own applications/placements; host assigned verified organization; coordinator verified institution | Pass |
| `updateMyProfile` | Authenticated | Active profile | Actor UID only; role-specific fields validated | Pass |
| `createProfileUpload` | Authenticated | Active profile | Own profile upload scope | Pass |
| `completeProfileUpload` | Authenticated | Active profile | Own upload/profile scope | Pass |
| `createProfileDownload` | Authenticated | Active profile | Own profile/private attachment scope | Pass |
| `getMyLogbookWorkspace` | Authenticated | Active student | Own placements and logbook records | Pass |
| `createLogbookAttachmentUpload` | Authenticated | Active student | Own active placement/entry scope | Pass |
| `completeLogbookAttachmentUpload` | Authenticated | Active student | Own upload/entry scope | Pass |
| `getLogbookAttachmentDownload` | Authenticated | Student owner, assigned verified host, or active admin | Exact placement/attachment scope | Pass |
| `getMyCoordinatorWorkspace` | Authenticated | Active coordinator | Verified institution; placement rows filtered to institution | Pass |
| `getMyCoordinatorVisits` | Authenticated | Active coordinator | Verified institution; visits and placements institution-scoped | Pass |
| `getMyCoordinatorPlacementDetails` | Authenticated | Active coordinator | Exact placement institution match; nested logbook/skill cursors constrained | Pass |
| `getMyCoordinatorSkillEndorsements` | Authenticated | Active coordinator | Exact institution placement and student skill scope | Pass |
| `saveCoordinatorVisit` | Authenticated | Active coordinator | Creates visit for an institution-scoped placement; actor UID recorded | Pass |
| `createLogbookEntry` | Authenticated | Active student | Own active placement; student UID derived from auth | Pass |
| `saveLogbookDraft` | Authenticated | Active student | Own active placement and own draft/returned entry | Pass |
| `submitLogbookEntry` | Authenticated | Active student | Own active placement and editable entry | Pass |
| `getMySkills` | Authenticated | Active student | Own skills and endorsements | Pass |
| `saveMySkill` | Authenticated | Active student | Own skill document | Pass |
| `addStarterSkills` | Authenticated | Active student | Own skill subcollection | Pass |
| `getMySkillWorkspace` | Authenticated | Active verified host supervisor | Assigned placements and student skills filtered to supervisor organization | Pass |
| `getAdminSkillWorkspace` | Authenticated | Active platform administrator | Admin collection-group view | Pass |
| `createSkillEndorsement` | Authenticated | Active verified host supervisor | Assigned supervisor, exact placement/student/organization/skill | Pass |
| `reviewLogbookEntry` | Authenticated | Assigned verified host supervisor; active admin may return only | Exact assigned placement; admin cannot sign on behalf of supervisor | Pass |
| `getMyNotifications` | Authenticated | Active profile | Recipient UID or explicitly targeted role | Pass |
| `markNotificationRead` | Authenticated | Active profile | Recipient ownership enforced | Pass |
| `resolveEnquiry` | Authenticated | Active platform administrator | Admin enquiry mutation | Pass |
| `getAdminAccounts` | Authenticated | Active platform administrator | Admin account view | Pass |
| `getMySupportConversations` | Authenticated | Active verified host supervisor | Own host UID and organization | Pass |
| `createHostSupportConversation` | Authenticated | Active verified host supervisor | Conversation/message actor set from auth UID | Pass |
| `getSupportConversation` | Authenticated | Active admin or owning verified host | Exact host/org conversation scope | Pass |
| `replySupportConversation` | Authenticated | Active admin or owning verified host | Exact conversation scope; status transition constrained | Pass |
| `getMyPublishedListings` | Authenticated | Active verified host supervisor | Own verified organization listings | Pass |
| `createPlacementChangeRequest` | Authenticated | Active verified host supervisor | Own organization’s published listing only | Pass |
| `getMyPlacementChangeRequests` | Authenticated | Active verified host supervisor | Own host/org requests | Pass |
| `reviewPlacementChangeRequest` | Authenticated | Active platform administrator | Admin decision transition | Pass |
| `publishPlacementChangeRequest` | Authenticated | Active platform administrator | Only approved request and unchanged live listing | Pass |
| `reviewContentReport` | Authenticated | Active platform administrator | Moderation transition and target archive are admin-only | Pass |
| `whoAmI` | Authenticated | Confirmed Supabase identity plus resolved profile | Stable UID/email linking; returns own profile and role/status | Pass, live authenticated test blocked |
| `dashboard` special route | Authenticated | Active platform administrator | Admin collection counts and dashboard data | Pass |

The Phase 1 public allowlist correctly excludes `saveEvent` and `removeEventSave`; the dispatcher therefore requires authentication for both. No public action in the allowlist was found to expose private account, application, placement, logbook, support, or administrative data.

## 5. Role security findings

**Student.** Server checks require active `student` status for profile-owned skills, applications, logbooks, attachments, and student workspaces. Placement and logbook queries use the authenticated UID. Students cannot invoke admin actions, sign their own logbooks, review applications, modify organization/institution records, or self-promote.

**Host supervisor.** Server checks require active `hostSupervisor` status and a verified organization for host workflows. Placement, support, skill endorsement, attachment, and listing-change access is assigned-host/organization scoped. Hosts submit placement requests and cannot create placements directly; placement creation remains in administrator application review.

**University coordinator.** Server checks require active `universityCoordinator` status and a verified institution. Workspace, visit, placement detail, skill, and endorsement reads are institution-scoped, with cursor and nested-record checks. Coordinators cannot invoke admin operations or cross institution boundaries.

**Platform administrator.** Administrative operations require both `role === 'platformAdmin'` and `status === 'active'` on the server. Promotion is admin-only, cannot be self-applied, verifies the Supabase account and matching confirmed email, and is audited. Protected administrators cannot be revoked or suspended through the app; the existing `protectedAdmin` assignment capability and main administrator boundary were preserved.

## 6. Security findings and remediation

| Finding | Severity | Remediation/status |
|---|---|---|
| Login page duplicated `whoAmI` after Supabase sign-in, creating two concurrent authenticated backend calls and potentially concurrent profile resolution/linking | Medium | Fixed in `src/pages/LoginPage.tsx` by centralizing profile loading in `AuthContext`. |
| Production authenticated 500 root cause is not evidenced because Edge logs and a controlled account were unavailable | High operational blocker | Not guessed or masked. Requires authorized dashboard log inspection and controlled sign-in. |
| Google OAuth UI/invocation is absent | Informational/product coverage | Reported only; no provider behavior was invented or changed. |
| GitHub OAuth UI/invocation is absent | Informational/product coverage | Reported only; no provider behavior was invented or changed. |
| General user account deletion flow is absent | Informational/lifecycle gap | Reported only; protected administrator safeguards were preserved. |

No confirmed server-side authorization bypass was found in the inspected registered actions. No Firestore browser-rule weakening, public allowlist expansion, admin-boundary relaxation, or legacy-code removal was performed.

## 7. Files changed

`src/pages/LoginPage.tsx` was changed only to remove the duplicate page-level `whoAmI` call, rely on centralized `AuthContext` profile loading for role/status routing, and surface the centralized profile-loading error. No configuration, secrets, database migration, styling, Edge Function authorization, or Firestore rules were changed.

## 8. Validation

| Validation | Result | Details |
|---|---|---|
| Frontend typecheck | PASS | `pnpm typecheck` |
| Frontend build | PASS | `pnpm build`; Vite build completed. The local hash differs from production because build-time environment values affect the bundle; the live production artifact was separately observed. |
| Edge Function typecheck | PASS | `pnpm check:edge` |
| Backend build | PASS | `pnpm build:backend` |
| Authentication tests | PASS | `pnpm test:auth`; 8 passed, 0 failed, matching Phase 1 baseline |
| Existing Edge/security tests | PASS | `pnpm test:edge`; 83 passed, 0 failed. The Phase 1 baseline of 82 passed, 0 failed was preserved and expanded by one focused regression test. |
| New authorization tests | PASS | Added a dispatcher regression test that keeps public listings unauthenticated while requiring bearer authentication for `getMyDashboard`; the existing protected event-action coverage remains in place. |
| Production sign-in | NOT VERIFIED | No authorized account/session or Edge logs were available. Do not treat the 401 unauthenticated probe as a sign-in test. |

## 9. Git status and commit

The final focused change was committed with message:

`fix: strengthen authentication and role authorization`

Commit hash: `657e11c477a27e3eb86dfefb3a6d7d0b96cacc4b`. The final repository worktree was clean before pushing. The commit was pushed to `origin/main`, and GitHub Actions run `48011276416` completed successfully. The workflow’s `build_and_deploy` job passed frontend build, Supabase `app-api` deployment, and Firebase Hosting deployment.

Post-deployment verification returned HTTP 200 from `https://aditernship.web.app/` and served `assets/index-lbxEzvwE.js` with `last-modified: Tue, 08 Dec 2026 07:32:12 GMT`. The live bundle contains the new `Loading your account…` message and no longer contains the removed `Opening your account…` message. The production `whoAmI` probe without credentials returned HTTP 401 with the expected production CORS headers. This verifies deployment and fail-closed unauthenticated behavior, not authenticated sign-in success.

## 10. Phase 2 verdict

**PARTIAL.** Repository-level authentication-flow hardening and the authorization/lifecycle audit are complete, and all required repository checks pass. The duplicate `whoAmI` defect was fixed without weakening security, and a focused dispatcher regression test was added. However, the production authenticated 500 remains unconfirmed because the required Edge logs and a controlled valid-account sign-in were unavailable. The report does not claim production sign-in success.

## 11. Phase 3 readiness

Do not start Phase 3 automatically. Phase 3 should wait until an authorized operator supplies the sanitized `app-api` Edge log correlation and confirms a controlled production sign-in through `whoAmI`, profile linking, role/status response, and redirect. If those checks pass and no further production defect is found, this repository-level Phase 2 change is ready to proceed separately.


## 12. Phase 2B production investigation and final verdict

The previously unavailable production evidence was obtained through the Supabase unified logs and a controlled Manus-browser session. Password authentication succeeded with HTTP 200, Supabase returned a session, the Edge Function’s server-side `/auth/v1/user` validation returned HTTP 200, and the function received an authenticated JWT with the expected issuer, `authenticated` role, password AMR, and subject. The failing requests were authenticated POSTs with a 19-byte body corresponding to `{ "action": "whoAmI" }`; the separate 40-byte failure was an additional authenticated application request. The duplicate LoginPage request was therefore not the remaining cause.

The controlled browser reproduction initially failed after successful authentication with a generic application 500. A browser-only direct `whoAmI` call against the deployed diagnostic version returned the sanitized response `{"error":"Firestore request failed."}`. This proves the failure occurred in the Firestore REST bridge after Supabase JWT validation, not in password authentication, bearer-token delivery, profile-linking policy, role resolution, or frontend redirect logic. No Firestore error body or operation-level exception was present in the available Supabase logs, so the evidence does not support a more specific claim such as IAM denial, invalid private key, missing API, or profile conflict. The function’s prior fixed `console.error` message also discarded the inner exception; a redacted server-only classifier was added to preserve safe error classification, and the Firestore fallback now includes only an upstream HTTP status when no error message is available. Neither change weakens authentication or authorization, and neither mutates profile data.

After deployment, the same existing protected administrator account returned HTTP 200 from `whoAmI` with the existing profile, `platformAdmin` role, and `active` status. The `/admin` workspace loaded successfully; reloading `/admin` preserved the session and workspace; five sequential authenticated `whoAmI` calls all returned HTTP 200; and an unauthenticated `whoAmI` request returned HTTP 401. No user profile was created, overwritten, recreated, migrated, or otherwise changed during diagnosis. The working production result establishes that the earlier event was a transient or externally induced Firestore REST failure, but because the upstream response body/status was not captured before recovery, the deeper Google-side cause remains unproven. The report intentionally does not invent one.

## 13. Final changes, commits, and deployments

The Phase 2B commits are `01abf61` (`debug: classify sanitized API failures`) and `f282255` (`debug: expose sanitized Firestore failure status`), both pushed to `origin/main`. GitHub Actions run `48015021830` deployed `01abf61` successfully, and run `48015493136` deployed `f282255` successfully. Both runs passed frontend build, Supabase `app-api` deployment, and Firebase Hosting deployment. The final local branch is `main`, aligned with `origin/main`, with a clean worktree.

Files changed in Phase 2B are `supabase/functions/_shared/http.ts`, `supabase/functions/app-api/index.ts`, `supabase/functions/_shared/firestore.ts`, and `tests/edge-http.test.ts`. The added test verifies that unexpected diagnostics redact emails, identifiers, and bearer tokens while retaining safe backend classification. No Phase 3 work was started.

## 14. Final validation

`pnpm typecheck`, `pnpm build`, `pnpm check:edge`, `pnpm build:backend`, and `pnpm test:auth` all passed. Authentication tests passed with 8 tests and 0 failures. The complete Edge/authorization suite passed with 84 tests and 0 failures. The focused diagnostic and Firestore tests also passed. Production authentication, profile loading, role/status resolution, protected workspace loading, refresh persistence, and unauthenticated rejection were all verified in the controlled browser session described above.

Final Phase 2 verdict: **RESOLVED FOR PRODUCTION USE, WITH THE ORIGINAL UPSTREAM FIRESTORE INCIDENT’S DEEPER GOOGLE-SIDE CAUSE UNCONFIRMED**. The application is working and the exact failing subsystem is established; no speculative infrastructure or profile change was made. Do not begin Phase 3 until separately authorized.
