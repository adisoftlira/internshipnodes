# Cloudflare R2 Storage Integration Report

Date: 2026-12-12
Branch: `feature/cloudflare-r2-storage`

## Result

The existing profile-file and logbook-attachment workflows now use private Cloudflare R2 through the Supabase `app-api` Edge Function. Firebase Hosting remains the frontend host, Supabase Auth and PostgreSQL/RLS remain the identity and metadata layers, and R2 stores only the private file bytes. No migration was added because the existing `profile_files` and `logbook_attachments` metadata tables already support the required object key, content type, original name, size, and active-row state.

Production deployment has **not** been claimed from this feature branch. The existing repository workflow deploys the Edge Function and Firebase Hosting from `main` after its migration gate succeeds.

## Security controls

- R2 credentials are read only in the server-side Edge Function from `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, and `R2_ENDPOINT`.
- The R2 endpoint must be HTTPS. Credentials, the S3 client, and presigning code are not imported by browser code.
- Upload and download URLs are private, signed, and expire after five minutes.
- Upload metadata is validated on the server for allowlisted extension/MIME combinations and size limits: CVs 8 MiB, verification documents 10 MiB, and logbook attachments 8 MiB.
- Upload completion verifies the R2 object with `HeadObject` before PostgreSQL metadata is inserted. Size, MIME type, key prefix, and key extension must match the requested file.
- Object keys are scoped to the authenticated profile or logbook entry and reject traversal, backslashes, and extension mismatches.
- Profile CV access is limited to the student owner, platform administrator, or a host supervisor with a verified organization and active/completed placement for that student. Verification documents are limited to their owner or platform administrator.
- Logbook attachment access is limited to the student owner, the assigned host supervisor with verified organization access, or a platform administrator.
- Existing active metadata rows are deactivated before the replacement row is recorded.
- Existing exact-origin CORS and authenticated action routing remain in force. Unauthenticated requests are rejected before file actions.

## Files changed

- `supabase/functions/app-api/r2.ts` — server-only R2 client, validation, key generation, signed URL helpers, and object metadata checks.
- `supabase/functions/app-api/index.ts` — secure file actions, authorization, R2 configuration, object verification, and workspace metadata.
- `src/lib/fileUpload.ts` — browser helper for PUT uploads to server-issued signed URLs.
- `src/pages/ProfilePage.tsx` — profile CV and verification-document upload/download contract.
- `src/pages/ConnectedLogbook.tsx` — logbook attachment upload/download contract.
- `tests/phase3-api-security.test.mjs` — source-level R2 credential, validation, authorization, expiry, and metadata assertions.
- `README.md`, `SUPABASE_SETUP.md`, `supabase/DATABASE_SCHEMA.md`, `supabase/functions/README.md` — architecture, setup, limits, and deployment documentation.
- `R2_STORAGE_IMPLEMENTATION_REPORT.md` — this report.

## Verification

The following checks passed locally after the final code changes:

- `pnpm typecheck`
- `pnpm build` (the existing Vite chunk-size warning remains)
- Database/schema regression suite: **23 passed**
- Security regression bundle: **19 passed**
- `npx --yes deno check --node-modules-dir=auto supabase/functions/app-api/index.ts`
- Credential exposure scan across frontend/public/build/environment files
- `git diff --check`

The repository has no configured lint script (`package.json` reports `lint-script=none`). Live authenticated upload/download testing was not possible in the sandbox because it requires authorized test accounts and a reachable R2 object; the static contract and Deno checks cover the implemented paths, while the production workflow remains the deployment gate.

## Manual deployment steps

1. Keep the R2 bucket private and configure bucket CORS for only the Firebase production origins and approved local development origin(s), allowing signed `PUT` and `GET` requests and exposing only required response headers.
2. Confirm the five R2 secrets are configured on the target Supabase project as Edge Function secrets; do not place them in Firebase, Vite, GitHub frontend variables, or client code.
3. Push/merge this branch through the repository's normal review workflow. The existing `main` workflow deploys `app-api` and Firebase Hosting only when its existing migration gate is satisfied.
4. After deployment, run authenticated tests for owner upload/download, invalid MIME/extension, oversized metadata, cross-user access, assigned-host access, and allowed/denied CORS preflights.
