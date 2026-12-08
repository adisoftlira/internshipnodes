

## Final controlled production verification

A controlled Manus sandbox browser session used the existing authorized test account already present in the production sign-in form. The sign-in request returned HTTP 200 from Supabase Auth, followed by a successful authenticated session validation request. The initial post-login `whoAmI` failed with the generic application 500. A browser-only direct call to the authenticated production `whoAmI` endpoint then returned the sanitized body `{"error":"Firestore request failed."}` with HTTP 500. This isolated the failure to the Firestore REST bridge after Supabase authentication; it did not indicate a failed password login, malformed bearer token, profile-linking policy rejection, or frontend redirect failure.

The redacted diagnostic deployment was followed by a second controlled call. `whoAmI` returned HTTP 200 and the existing profile had role `platformAdmin` and status `active`. The protected `/admin` workspace loaded successfully. Reloading `/admin` preserved the session and workspace. Five sequential authenticated `whoAmI` calls returned `[200, 200, 200, 200, 200]`. A separate unauthenticated `whoAmI` call returned HTTP 401 with `Sign in with your Supabase account to continue.` No profile mutation was performed.

## Final log correlation and limitation

Supabase unified logs for the original incident showed successful password authentication, successful Supabase `/auth/v1/user` validation, and authenticated `app-api` POSTs returning 500. The 19-byte failures were `whoAmI`; one 40-byte failure was a separate authenticated action. The original deployed handler logged only a fixed sentence, and the unified logs did not contain the inner Firestore exception or a parseable upstream Firestore error body. The evidence therefore establishes a Firestore REST request failure as the exact failing subsystem but cannot prove the deeper Google-side reason. IAM denial, private-key formatting, API enablement, transient Google error, and profile-data conflict were not assumed or changed speculatively.

## Phase 2B deployment evidence

Commit `01abf61` added redacted server-only unexpected-error classification and its regression test. Commit `f282255` added a sanitized upstream HTTP-status fallback for Firestore errors. Both commits were pushed to `origin/main`. GitHub Actions run `48015021830` deployed `01abf61` successfully; run `48015493136` deployed `f282255` successfully. Both workflows passed frontend build, Supabase Edge Function deployment, and Firebase Hosting deployment. The final branch was `main` aligned with `origin/main`, with a clean worktree.

The current live result is production success, not merely local-test success: authenticated profile loading, role/status resolution, protected administrator workspace access, refresh persistence, and unauthenticated rejection were each exercised. No Phase 3 work was begun.
