

# Site management and administrator editing extension

## Scope and architecture

Extend the existing protected administrator workspace without rebuilding the application. Add one validated `siteSettings` Firestore record for published public-site copy and navigation, plus a safe public read for verified institutions. Keep Firestore browser access deny-all; public reads go through the unauthenticated allowlisted Edge API, while settings writes require an active `platformAdmin` and are audited. Preserve the existing Supabase Auth, Edge Function, Firestore REST, React/Vite, and Firebase Hosting architecture.

The settings surface covers the public brand name/subtitle, home hero eyebrow/title/description, home CTA labels, quick-link labels/descriptions, region descriptions, Resources and partner-directory copy, legal page headings/descriptions/sections, and footer copyright. The admin form edits the whole validated record with publish/draft status, then the public shell and pages use only the published projection. A verified institution directory uses safe public fields (`name`, `town`, `region`, `website`) and never exposes contact, affiliation, or account fields.

## Implementation files

- `supabase/functions/app-api/index.ts`: validate and save/delete site settings, return the published public projection, return verified institutions, include settings in the admin dashboard, and add searchable settings/directory records where appropriate.
- `src/lib/siteSettings.ts`, `src/lib/usePublishedSiteSettings.ts`: typed defaults, safe client loading, and prototype fallback behavior.
- `src/components/AppShell.tsx`, `src/pages/HomePage.tsx`, `src/pages/ResourcesPage.tsx`, `src/pages/PolicyPages.tsx`: consume published settings while retaining safe local fallback copy when the API is unavailable or unconfigured.
- `src/pages/AdminPage.tsx`: add a Site settings section with explicit fields, status/publish confirmation, and verified public directory visibility in the existing Partners section.
- `tests/`: add pure validation/public-projection coverage and extend existing action/dispatch regression checks where practical.
- `public/manus-routes.json`, `TODO.md`: keep route metadata and delivery outcomes current.

## Safety and delivery

Only allow known setting keys, bounded strings, bounded arrays, supported internal links, and published/draft/archived status. Public responses are allowlisted and never include admin metadata, unpublished content, contact details, credentials, or private records. Institution publication is derived from `status === verified`; administrators continue to manage verification through the existing affiliation workflow. Update the deployment workflow only if checks require it; release through a feature branch and pull request, merge to `main`, and verify the production GitHub Actions run before claiming deployment.
