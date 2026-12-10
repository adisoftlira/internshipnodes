# RedSentinel security remediation report

**Application:** InternshipNodes / Aditernship  
**Assessment date:** 10 December 2026  
**Production site:** https://aditernship.web.app/  
**Supabase project:** `stgxmbocnxpchndpdutr`  
**Production deployment commit:** `23c1b746043f5dd366fdc69858a6c008cdc0e114`  
**Remediation commit:** `2b236c6f53e37f5d60100b4ac2e9e8adf68f9a3e`  
**Pull request:** https://github.com/adisoftlira/internshipnodes/pull/14  
**Workflow run:** https://github.com/adisoftlira/internshipnodes/actions/runs/48488872187

The supplied RedSentinel text contains five numbered sections and fourteen actionable controls when its sub-controls are separated. The remediation preserves Firebase Hosting, Supabase Auth/PostgreSQL/Edge Functions, the React frontend, existing roles, permissions, workflows, and the production deployment model.

## Finding-by-finding status

| # | Control | Change and evidence | Status |
|---:|---|---|---|
| 1 | HTTP security headers | Added Firebase Hosting headers in `firebase.json`: CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, restrictive `Permissions-Policy`, COOP, and HSTS. Live `curl -I https://aditernship.web.app/` returned all of them. | Fixed and live |
| 2 | CSP dependency validation | The enforced policy allows the actual Google Fonts and Supabase dependencies. `style-src 'unsafe-inline'` is retained because the existing React UI uses inline style attributes; scripts remain restricted to `'self'`. `tests/hosting-security.test.mjs` checks the reviewed dependencies and directives. | Fixed and live |
| 3 | Admin panel route exposure | `/admin`, `/admin/users`, and `/dashboard` return only the React SPA shell. `ProtectedAdminRoute` guards the actual views. A public login route is not treated as an authorization defect. | Fixed by existing control; live route check passed |
| 4 | Server-side admin authorization and RLS | The deployed Edge Function derives identity from the verified Supabase Auth JWT and trusted `profiles` row. Existing RLS and role/affiliation checks remain in force. Static security tests cover admin, host, coordinator, support, notification, placement, assessment, and file boundaries. | Fixed and regression-tested |
| 5 | Protected privilege management | Main Admin checks require an active `platformAdmin` with `protected_admin=true`. `setAdminAccess` prevents self-change and protected-identity changes. Ordinary admins cannot mint or mutate protected administrator identities. | Fixed and regression-tested |
| 6 | Actual email domain and provider identification | Repository/configuration review found no verified application mail-sending domain, SMTP provider, Resend, SendGrid, Mailgun, Zoho, Google Workspace, DKIM selector, or DNS-provider credential. No email DNS record was invented. | Unresolved; manual provider identification required |
| 7 | SPF | Public DNS checks for `adisoftinvestments.com` and `aditernship.web.app` returned no TXT records. The application’s sending domain is not verified, so no safe SPF value can be published. | Unresolved; do not add a guessed record |
| 8 | DKIM | No provider or selector is known. No DKIM record was added. | Unresolved; provider-generated selector required |
| 9 | DMARC | Public checks returned no `_dmarc` TXT record. A monitoring policy cannot be chosen safely until the real sending domain and legitimate mail sources are confirmed. | Unresolved; provider/domain confirmation required |
| 10 | MTA-STS | No verified mail-receiving domain or mail provider was identified. No MTA-STS policy was created. | Unresolved; manual mail-domain decision required |
| 11 | DNSSEC | No DNS-management connector or DNS credentials were available. DNSSEC was not changed. | Unresolved; enable at the authoritative DNS provider after domain-owner review |
| 12 | TLS and certificate configuration | The live site negotiated TLS 1.3 with `TLS_AES_128_GCM_SHA256`; the certificate verification succeeded. Firebase Hosting continues to serve the site over HTTPS with HSTS. | Preserved and verified live |
| 13 | Security.txt and reporting path | Added `public/.well-known/security.txt` with the site contact route, policy route, canonical URL, and expiry `2027-12-10T00:00:00.000Z`. The live response is HTTP 200, `text/plain`, and contains the expected fields. | Fixed and live |
| 14 | Regression, API, CORS, authentication, and workflow testing | Added `tests/hosting-security.test.mjs` and included it in `test:security-bundle`. Live checks covered allowed and denied preflight, unauthenticated `whoAmI`, public listings, unknown admin-like actions, protected SPA routes, headers, security.txt, and TLS. Authenticated OAuth and role-matrix tests require dedicated test identities and were not fabricated. File workflows remain intentionally fail-closed under `FILE_STORAGE_PHASE4`. | Fixed where verifiable; authenticated test identities remain a test prerequisite |

## Files changed

- `firebase.json` — production security headers and CSP.
- `public/.well-known/security.txt` — disclosure metadata.
- `supabase/functions/app-api/index.ts` — corrected production origin and removed wildcard response CORS.
- `tests/hosting-security.test.mjs` — hosting, CSP, security.txt, and CORS regression tests.
- `tests/schema-reconciliation.test.mjs` — corrected an inherited assertion to match the already-applied migration state.
- `package.json` — includes the hosting test in `test:security-bundle`.

## Automated validation

All checks passed before commit:

- `pnpm build` — passed; `dist/.well-known/security.txt` exists.
- `pnpm test:database-schema` — 23 tests passed.
- `pnpm test:security-bundle` — 19 tests passed.
- `node --test tests/schema-reconciliation.test.mjs` — 6 tests passed.
- `pnpm typecheck` — passed through the build script.
- `python3 -m json.tool firebase.json` and `package.json` — passed.
- `git diff --check` — passed.

## Deployment and live evidence

Pull request #14 was merged into `main`. Workflow run `48488872187` completed successfully. The workflow built the frontend, deployed `app-api` to Supabase, and deployed Firebase Hosting live.

Observed live responses after deployment:

- `GET /` — HTTP 200 with CSP, frame denial, MIME sniffing protection, referrer policy, permissions policy, COOP, and HSTS.
- `GET /.well-known/security.txt` — HTTP 200, `text/plain`, expected disclosure fields.
- Allowed preflight from `https://aditernship.web.app` — HTTP 204 with `Access-Control-Allow-Origin: https://aditernship.web.app`.
- Denied preflight from `https://evil.example` — HTTP 204 without `Access-Control-Allow-Origin`.
- Unauthenticated `whoAmI` — HTTP 401 with `UNAUTHENTICATED`.
- Public listing request — HTTP 200 with an empty public result.
- Unknown admin-like action — HTTP 404.
- `/admin`, `/admin/users`, and `/dashboard` — HTTP 200 SPA shell; client-side authorization remains the view boundary.
- TLS — TLS 1.3, certificate verification successful.

## Remaining manual actions

The site and API remediation is deployed. Email/DNS hardening remains open because the actual mail domain, provider, authoritative DNS access, and legitimate sender inventory were not available. The owner must identify those first, then publish provider-generated SPF/DKIM and a staged DMARC policy, decide whether MTA-STS applies, and enable DNSSEC at the authoritative DNS provider. No guessed records were added, and no existing mail delivery was changed.

Authenticated OAuth-flow and role-matrix tests should be run with dedicated student, host, coordinator, ordinary-admin, and Main Admin test accounts before treating those workflow checks as fully exercised. The existing file-storage phase remains intentionally disabled and fail-closed; no upload authorization was bypassed or enabled by this remediation.
