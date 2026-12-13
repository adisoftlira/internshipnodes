# Edge Function usage investigation

The repository contains several request-amplification paths that could contribute to high Edge Function usage, but the reported production totals cannot be attributed to one cause from this sandbox. Supabase dashboard telemetry, request logs, and database query metrics were not available. The changes in this branch reduce duplicate safe reads, cancel obsolete public requests, bound read retries, throttle authentication refreshes, and cache the expensive public-insights calculation.

## Reported usage and evidence status

The reported billing-cycle totals are 3,304,297 Edge Function invocations and 6.865 GB of log ingestion. They are treated as production observations supplied with the task. The repository does not contain function-level invocation counts, user-agent breakdowns, request origins, duration histograms, or database query counts for that cycle.

The investigation therefore separates code-confirmed behavior from production hypotheses. A production reduction must be measured after deployment against the same billing and dashboard dimensions.

## Confirmed repository findings

### Safe reads had no request coordination

`src/lib/api.ts` previously issued one POST request for every `callApi` invocation. It had no in-flight deduplication, cache, retry classification, request cancellation option, or shared Supabase session lookup. This is a confirmed request-efficiency defect. It can amplify duplicate React effects, route remounts, and multiple components requesting the same public data.

The client now identifies read-only actions, shares identical in-flight reads, caches anonymous public responses for 15 seconds, and retries only transient failures for read actions. The default retry limit is two retries and the hard maximum is three. Mutations are never automatically retried or deduplicated.

### Authentication focus refresh could repeat `whoAmI`

`src/lib/AuthContext.tsx` registered a correctly cleaned-up auth listener and focus listener. The focus listener refreshed the profile on every focus event while a session existed. The initial session effect and focus handler could also request the same profile concurrently. The listener cleanup itself was correct, so duplicate event-listener registration was not confirmed.

The provider now shares one in-flight `whoAmI` request and ignores focus refreshes for 30 seconds after a successful profile refresh. The auth listener and effect cleanup remain unchanged.

### Public effects used stale-result guards without cancellation

`usePublishedRecords`, `usePublishedSiteSettings`, and `useSitePage` prevented stale state updates with an `active` flag, but they did not cancel the underlying fetch. They now create an `AbortController` and abort obsolete public requests during effect cleanup. The active guard remains in place for response safety.

### `getPublicInsights` scanned a large listing set per uncached invocation

The current Edge Function implementation queried up to 5,000 rows from `public_internship_listings` and recalculated regional, district, discipline, institution, slot, and monthly trend aggregates on every invocation. A history entry on December 8, 2026 named a previous cache for this path, but the current Supabase implementation did not retain that cache.

`supabase/functions/app-api/index.ts` now shares an isolate-local in-flight calculation and keeps the result for five minutes. This is a bounded optimization. It is not a cross-isolate cache and does not prove that production invocations or database reads will fall by a particular percentage.

### Existing controls already present

The Edge Function already had bounded JSON request bodies, origin checks, request IDs, server-side authorization, role and affiliation checks, pagination or explicit limits on the main workspace paths, and in-memory per-isolate rate limiting. Errors are logged as redacted event, request ID, and database error code fields rather than full request bodies or private records.

## Findings that remain hypotheses

React StrictMode can run mount effects twice in development and test environments. It can expose duplicate requests when a component mounts, but it is not by itself evidence of equivalent production duplication. The shared client now prevents concurrent identical read requests when callers do not supply an abort signal.

The recent feature commits increased the number of available API paths and workspace queries. Phase 1 logbook, Phase 2 supervision, and Phase 3 institution analytics each add legitimate workflows and bounded data reads. Their proximity to the reported period makes them candidates for dashboard correlation, not confirmed causes.

Coordinator and admin pages make several bounded requests. The coordinator page loads workspace and visit history together, then loads placement details only when a drill-down is opened. The admin dashboard performs parallel collection reads and some enrichment queries. These paths can be expensive for large datasets, but repository inspection alone does not establish their share of the reported invocation total.

No uncontrolled `setInterval` polling was found under `src`. No recursive call from `app-api` back into itself was found. No repository-defined scheduled task or background AI request was found. The repository contains no production telemetry that can exclude external clients, bots, stale deployments, or traffic outside the checked-in frontend.

## Implemented changes

| Area | Change | Files |
|---|---|---|
| Browser API client | Read-action registry, stable request keys, in-flight deduplication, 15-second anonymous public cache, shared session lookup, abort support, bounded transient retries, mutation no-retry behavior | `src/lib/api.ts` |
| Authentication | In-flight `whoAmI` sharing and 30-second focus-refresh throttle | `src/lib/AuthContext.tsx` |
| Public effects | Abort obsolete fetches during effect cleanup | `src/lib/usePublishedRecords.ts`, `src/lib/usePublishedSiteSettings.ts`, `src/lib/siteContent.ts` |
| Edge Function | Five-minute isolate-local cache and in-flight sharing for `getPublicInsights` | `supabase/functions/app-api/index.ts` |
| Regression coverage | Tests for retry boundaries, read deduplication, mutation safety, public cache scope, auth throttling, effect cleanup, and insights caching | `tests/api-request-efficiency.test.mjs`, `package.json` |

The implementation does not change database schema, RLS policies, authentication claims, role checks, private file handling, AI behavior, or mutation payloads.

## Validation

The following checks passed on the feature branch:

- `pnpm typecheck`
- `pnpm build`
- `pnpm lint`
- `pnpm test:api-efficiency` — 7 passed
- `pnpm test:phase4` — 6 passed
- `pnpm test:security-bundle` — 19 passed
- `pnpm test:e2e` — 23 passed, 1 expected skip
- `pnpm audit --prod` — no known vulnerabilities
- `git diff --check`

The full `pnpm test:all` suite also passed. Edge Function Deno validation was not available in the sandbox because Deno is not installed.

## Required Supabase Dashboard verification

After deployment, the repository owner should compare a fixed pre-deployment window with an equivalent post-deployment window in the target Supabase project.

1. Open **Supabase Dashboard → Project → Edge Functions → app-api → Invocations**. Record total invocations, successful responses, 4xx responses, 5xx responses, p50/p95 duration, and the time range. If the dashboard separates function versions or regions, record those dimensions too.
2. Open the function logs and group or filter by the action field where available. The current response carries `x-request-id`; retain a sample request ID for correlating a browser request with a function log entry.
3. Break down traffic by status code, request origin or referer, user-agent, country or region, and authenticated versus anonymous traffic where the dashboard exposes those dimensions. Look specifically for bots, stale clients, repeated browser user-agents, and traffic not coming from the Firebase production origins.
4. Compare `whoAmI`, `getPublicInternshipListings`, `getPublicContent`, `getPublicSitePage`, `getPublicSiteSettings`, `getPublicInstitutions`, `getPublicInsights`, `getMyLogbookWorkspace`, `getMyCoordinatorWorkspace`, `dashboard`, and any other high-volume actions separately. Do not infer action volume from total function volume.
5. Inspect **Database → Query Performance** or the project query insights view for the tables and views used by those actions. Compare calls, mean and p95 execution time, rows read, and cache hit information where available. Pay particular attention to `public_internship_listings`, `profiles`, `placements`, logbook tables, and admin dashboard collections.
6. Inspect **Logs → Edge Functions** or the log explorer for log ingestion volume and log level. Confirm that unexpected 5xx bursts, rate-limit responses, or repeated request IDs are not driving ingestion. Do not disable error logs to make the metric smaller.
7. Verify that the deployed function revision contains the `getPublicInsights` cache and that the deployed frontend contains the new API client. A cache is isolate-local, so measure behavior across the observed regions or isolates rather than assuming one warm cache.
8. Review the first 24 hours and first full billing-aligned period after release. Claim a usage reduction only when the dashboard shows it for a comparable traffic window.

## Deployment and rollback

The branch is `feature/reduce-edge-function-usage`. Deploy it through the normal pull-request and protected `main` workflow after review. Do not apply a database migration for this change. Confirm the existing Supabase migration gate and live schema prerequisites before deploying the Edge Function, as required by the repository production workflow.

If the release causes stale public data, unexpected retry volume, or client errors, revert the application commit and redeploy the previous known-good frontend and `app-api` revision through the protected workflow. The change has no destructive SQL and no schema rollback requirement. If a rapid rollback is needed before the normal workflow completes, use the platform's previously approved function revision rollback procedure and record the revision ID.

## Branch and pull request

- Branch: `feature/reduce-edge-function-usage`
- Commit: `0e0f229` (`Reduce duplicate Edge Function requests`)
- Pull request: [#26](https://github.com/adisoftlira/internshipnodes/pull/26)
- Merge status: not merged
