# Navigation and interaction audit

## Result

The audit started from current GitHub `main` at `8d06896d3b0a8498920e45942244c398bacddbc1` and used a separate review branch, `fix/navigation-interactions-audit`. Browser regressions now pass for the retained Login popup, role-aware Workspace navigation, history behavior, direct URLs, mobile navigation, and failed-request recovery. No deployment or production changes were made.

## Reproduced causes

- **Login appeared inert in the audit environment.** The Login popup opened, but its submit action was disabled because this local checkout had no `VITE_SUPABASE_URL` or `VITE_SUPABASE_PUBLISHABLE_KEY`. The UI did not explain the disabled state. The app did not exhibit a browser runtime exception. This reproduces the reported disabled appearance, but does not establish production configuration.
- **Workspace advertised one destination for every role.** The shared quick-navigation dock sent all signed-in users to `/dashboard`, even though account navigation and route guards separate student, host supervisor, university coordinator, and platform administrator workspaces.
- **Popup close and browser history disagreed.** Closing the Login/Signup popup replaced the modal location with its background page. The pushed background entry remained in history, so Back could appear not to move.
- **Role redirects were inconsistent.** Login and registration defaulted most roles to the student dashboard. Direct unauthenticated Profile and Admin flows could also retain a protected page as the visible popup background.
- **Async failures could look like dead controls or stale pages.** API calls had no timeout. Several page requests lacked visible failure/retry states, and overlapping workspace requests could allow old results to replace current-scope data or clear loading at the wrong time.
- **Private-file links could be blocked.** The host CV and logbook attachment flows opened a new tab only after awaiting a signed-URL request, which browsers may reject as an unsolicited popup.
- **Mobile navigation could overflow its viewport.** Its inherited width and negative-margin styles contradicted the intended compact dropdown layout.
- **Home content hooks received fresh empty arrays on every render.** The unstable fallback references could repeatedly retrigger published-record loading and rerenders.

The route-destination inventory did not find unmatched literal internal destinations. Unknown direct paths already recover to Home; regression coverage now protects that behavior.

## Changes made

- Centralized role-to-workspace routing. Workspace now resolves to the authenticated role's destination. Login and signup redirect by role, and access restrictions remain enforced by existing route/backend authorization.
- Kept `/login` and `/signup` as aliases to the retained popup. Auth links now track modal history so close, Escape, backdrop, Back, and Forward return to the expected page without leaving a duplicate background entry.
- Made unauthenticated direct Profile/Admin flows show a safe Home background while preserving the requested route as the post-login return target. Added clear sign-in configuration and loading feedback rather than unexplained disabled controls.
- Added a 20-second API timeout with an actionable error. Added retry/error and loading states to affected data views, prevented stale organization/coordinator responses from overwriting newer state, and made report submission prevent duplicates while pending.
- Opened private-file tabs synchronously from the user action, detached their opener, then navigated to the signed URL after authorization completes. Added per-file loading feedback and failure cleanup.
- Synchronized the internship region filter with the URL and browser history. Stabilized Home fallback arrays and corrected the mobile menu width/overflow.
- Added Playwright browser tests, configuration, a focused lint command, and ignored generated browser-test output.

## Files changed

- `.gitignore`, `biome.json`, `package.json`, `pnpm-lock.yaml`
- `playwright.config.mjs`, `tests/e2e/navigation.spec.mjs`
- `src/App.tsx`
- `src/components/AppShell.tsx`, `src/components/AuthLink.tsx`, `src/components/ProtectedAdminRoute.tsx`
- `src/lib/api.ts`, `src/lib/navigation.ts`
- `src/pages/ConnectedLogbook.tsx`, `src/pages/CoordinatorDashboardPage.tsx`, `src/pages/HomePage.tsx`, `src/pages/InternshipsPage.tsx`, `src/pages/LoginPage.tsx`, `src/pages/OrganizationDashboardPage.tsx`, `src/pages/PlacementExtensions.tsx`, `src/pages/ProfilePage.tsx`, `src/pages/SignupPage.tsx`
- `src/styles.css`

## Validation

| Check | Result |
| --- | --- |
| Focused `pnpm lint` | Passed; 48 files checked for configured correctness/suspicious/complexity rules |
| `pnpm typecheck` | Passed |
| `pnpm test:database-schema` | Passed, 23/23 |
| `pnpm test:security-bundle` | Passed, 19/19 |
| `pnpm build` | Passed; Vite reports the minified JavaScript bundle is 566.02 kB, above its 500 kB advisory threshold |
| `CI=1 pnpm exec playwright test` | Passed, 23 passed and 1 desktop-only skip across desktop/mobile cases |
| `git diff --check` | Passed before report creation; final staged diff will be checked before commit |

The browser suite uses mocked application API responses. It validates client navigation and UI recovery, not a live Supabase project or production secrets. The local Login disabled-state reproduction was due to missing public Supabase configuration in this audit environment.

## Remaining issues

- The repository had no lint configuration. The added `pnpm lint` is intentionally focused. A broader recommended Biome scan reports 59 errors and 133 warnings across the existing codebase, including hook-dependency and accessibility diagnostics; these are not addressed by this navigation-focused change.
- The production JavaScript bundle is above Vite's 500 kB advisory threshold.
- Live authentication and role checks against Supabase were not performed. Existing server-side authorization and Supabase Auth architecture were preserved; the browser suite tests the role-route behavior with controlled fixtures.
- The changes are review-only. No deployment, migration, production traffic, secrets, or GitHub variables were altered.
