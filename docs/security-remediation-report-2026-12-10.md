# RedSentinel security remediation report

**Application:** InternshipNodes / Aditernship
**Assessment date:** 10 December 2026
**Production site:** https://aditernship.web.app/
**Supabase project:** `stgxmbocnxpchndpdutr`
**CSP release commit:** `4db77d95ab400fadac4ab2858c6c9663ad533041`
**Pull request:** https://github.com/adisoftlira/internshipnodes/pull/16
**Successful production workflow:** https://github.com/adisoftlira/internshipnodes/actions/runs/48490324672

The remediation preserves Firebase Hosting, Supabase Auth/PostgreSQL/Edge Functions, the React frontend, existing roles, permissions, workflows, and the production deployment model. The CSP release changed frontend styling and Firebase headers only; the Edge Function was not changed in that release.

## Finding-by-finding status

| # | Control | Change and evidence | Status |
|---:|---|---|---|
| 1 | HTTP security headers | Firebase Hosting enforces CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, restrictive `Permissions-Policy`, COOP, and HSTS. The live response contains all of them. | Fixed and live |
| 2 | CSP hardening | Removed all React `style={{...}}` attributes from `src`. Static styles now use external CSS utilities. Dynamic progress, password-strength, and calendar states use bounded CSS classes. Firebase Hosting now uses `script-src 'self'` and `style-src 'self' https://fonts.googleapis.com`; neither `unsafe-inline` nor `unsafe-eval` appears in the deployed policy. | Fixed and live |
| 3 | Admin panel route exposure | `/admin`, `/admin/users`, and `/dashboard` return only the React SPA shell. `ProtectedAdminRoute` guards the actual views. A public login route is not an authorization defect. | Fixed by existing control; live route check passed |
| 4 | Server-side admin authorization and RLS | The Edge Function derives identity from the verified Supabase Auth JWT and trusted `profiles` row. Existing RLS and role/affiliation checks remain in force. Static security tests cover admin, host, coordinator, support, notification, placement, assessment, and file boundaries. | Fixed and regression-tested |
| 5 | Protected privilege management | Main Admin checks require an active `platformAdmin` with `protected_admin=true`. `setAdminAccess` prevents self-change and protected-identity changes. Ordinary admins cannot mint or mutate protected administrator identities. | Fixed and regression-tested |
| 6 | Actual email domain and provider identification | Repository and configuration review found no verified application mail-sending domain, SMTP provider, DKIM selector, or authoritative DNS credentials. The Resend and other mail connectors visible in the session are disabled and are not evidence of an application provider. | Unresolved; owner must identify the provider and sending domain |
| 7 | SPF | Public DNS checks on 10 December 2026 returned no TXT records for `adisoftinvestments.com` or `aditernship.web.app`. No SPF value was invented. | Unresolved; publish only the provider-authorized SPF record on the verified sending domain |
| 8 | DKIM | No provider or selector is known, so no DKIM record was added. | Unresolved; provider-generated selector and value required |
| 9 | DMARC | Public checks returned no `_dmarc` TXT record for either reviewed domain. A monitoring policy must be added after the real sending domain and legitimate mail sources are confirmed. | Unresolved; provider/domain confirmation required |
| 10 | MTA-STS | Neither reviewed domain is a verified receiving domain. `adisoftinvestments.com` does not resolve, and `aditernship.web.app/.well-known/mta-sts.txt` returns the SPA HTML rather than an MTA-STS policy. No MTA-STS record or policy was created. | Unresolved; configure only for a verified mail-receiving domain |
| 11 | DNSSEC | DNS queries returned no DS records for either reviewed domain. No DNS-management connector or DNS credentials were available. | Unresolved; enable at the authoritative DNS provider after domain-owner review |
| 12 | TLS and certificate configuration | The live site negotiated TLS 1.3 with `TLS_AES_128_GCM_SHA256`; certificate verification succeeded. Firebase Hosting continues to serve the site over HTTPS with HSTS. | Preserved and verified live |
| 13 | Security.txt and reporting path | `public/.well-known/security.txt` contains the contact route and policy route. The live response is HTTP 200, `text/plain`, and contains the expected fields. | Fixed and live |
| 14 | Regression, API, CORS, authentication, and workflow testing | Hosting tests now reject unsafe CSP directives, inline page styles, wildcard CORS, and missing security headers. Live checks covered allowed and denied preflight, unauthenticated `whoAmI`, public listings, unknown admin-like actions, protected SPA routes, headers, security.txt, asset serving, and TLS. Authenticated OAuth and role-matrix tests require dedicated test identities and were not fabricated. File workflows remain intentionally fail-closed under `FILE_STORAGE_PHASE4`. | Fixed where verifiable; authenticated test identities remain a test prerequisite |

## CSP implementation files

- `firebase.json` — production security headers and the hardened CSP.
- `src/styles.css` — external utilities and bounded dynamic-state classes.
- `src/components/ui.tsx` and the affected pages — removed inline style attributes and assigned CSP-safe classes.
- `tests/hosting-security.test.mjs` — hosting, CSP, security.txt, CORS, and inline-style regression assertions.

## Automated validation

All checks passed on the corrected branch before the production release:

- `pnpm build` — passed; `dist/.well-known/security.txt` exists.
- `pnpm test:database-schema` — 23 tests passed.
- `pnpm test:security-bundle` — 19 tests passed.
- `node --test tests/schema-reconciliation.test.mjs` — 6 tests passed.
- `pnpm typecheck` — passed.
- JSON validation for `firebase.json` — passed.
- `git diff --check` — passed.
- Source scan — no React `style={{...}}` attributes remain in `src`.
- Source/configuration scan — no `unsafe-inline` or `unsafe-eval` remains in `firebase.json`, `src`, or `public`.

## Deployment and live evidence

Pull request #16 was merged into `main`. Workflow run `48490324672` completed successfully with head SHA `4db77d95ab400fadac4ab2858c6c9663ad533041`. It deployed Firebase Hosting. The Edge Function remained unchanged for this CSP release. An earlier workflow attempt, `48490204300`, failed during the release process and is not the final deployment status.

Observed live responses after the successful release:

- `GET /` — HTTP 200 with `script-src 'self'`, `style-src 'self' https://fonts.googleapis.com`, and no `unsafe-inline` or `unsafe-eval`.
- Representative JavaScript and CSS assets — served successfully from the deployed build.
- `GET /.well-known/security.txt` — HTTP 200, `text/plain`, expected disclosure fields.
- Allowed preflight from `https://aditernship.web.app` — HTTP 204 with `Access-Control-Allow-Origin: https://aditernship.web.app`.
- Denied preflight from `https://evil.example` — HTTP 204 without `Access-Control-Allow-Origin`.
- Unauthenticated `whoAmI` — HTTP 401.
- Public listing request — HTTP 200 with an empty public result.
- Unknown admin-like action — HTTP 404.
- `/admin`, `/admin/users`, and `/dashboard` — HTTP 200 SPA shell; client-side authorization remains the view boundary.
- TLS — TLS 1.3, certificate verification successful.

## Remaining manual actions

The application and CSP remediation is deployed. Email and DNS hardening remains open because the actual mail domain, provider, authoritative DNS access, and legitimate sender inventory are not available. The owner must identify those first, then publish provider-generated SPF and DKIM records, add a staged DMARC monitoring policy, decide whether MTA-STS applies, and enable DNSSEC at the authoritative provider. No guessed records were added, and no existing mail delivery was changed.

Authenticated OAuth-flow and role-matrix tests should be run with dedicated student, host, university-coordinator, ordinary-admin, and Main Admin accounts before treating those workflow checks as fully exercised. The existing file-storage phase remains intentionally disabled and fail-closed; this remediation did not enable uploads or bypass upload authorization.
