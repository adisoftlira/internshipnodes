# Supabase Edge Function migration notes

These notes capture official platform behavior checked while planning the API move. They are implementation references, not production credentials or deployment authorization.

- Supabase Edge Functions use TypeScript on the Deno runtime. The official quickstart supports local serve and deployment through the Supabase CLI or Dashboard. Local function serving requires Docker or a compatible runtime, while deployment can use API-based deployment if Docker is unavailable: https://supabase.com/docs/guides/functions/quickstart
- Edge Function secrets are read with `Deno.env.get`; production secrets are managed through the Supabase Dashboard or CLI. The `SUPABASE_` prefix is reserved. Supabase injects project URL and API-key environment variables, including secret-key configuration: https://supabase.com/docs/guides/functions/secrets
- Supabase documents authenticated Edge Functions using a user JWT and `withSupabase({ auth: 'user' })`. Since the application API has both public actions and protected actions, the gateway's JWT check must be configured intentionally and the handler must enforce Supabase user verification for every protected action: https://supabase.com/docs/guides/functions/auth
- Firestore has a REST API with document reads, queries, commits, and transaction endpoints. This makes a server-side REST bridge possible without Firebase Cloud Functions, but it requires Google OAuth access to Firestore: https://cloud.google.com/firestore/docs/reference/rest

## Credential boundary

The Edge Function needs a Google service-account credential with Firestore access, stored only as a Supabase Edge Function secret (not in the browser, Vite variables, Git, or chat). This replaces the automatic Firebase Admin runtime identity previously available inside Firebase Cloud Functions. Production secret setup and Edge deployment have not been performed.


## Implementation validation references

- Firestore `runQuery` accepts the transaction identifier at the request-body root (alongside `structuredQuery`), not nested in the structured query: https://cloud.google.com/firestore/docs/reference/rest/v1/projects.databases.documents/runQuery
- Firestore REST writes use `updateMask.fieldPaths` to control replacement/deletion semantics; merge masks should address leaf paths and update of a map field should mask the parent map path: https://cloud.google.com/firestore/docs/reference/rest/v1/Write
- Firestore REST supports document read, commit, query, and transaction endpoints; transient transaction conflicts use `ABORTED` and require retrying the transaction callback as a unit: https://firebase.google.com/docs/firestore/use-rest-api ; https://cloud.google.com/firestore/docs/reference/rest/v1/projects.databases.documents/beginTransaction ; https://cloud.google.com/firestore/docs/reference/rest/v1/projects.databases.documents/commit
- The service-account OAuth 2.0 JWT bearer flow requires a signed assertion and a scope that grants Firestore/Datastore access. The Edge Function mints and caches the short-lived access token server-side: https://developers.google.com/identity/protocols/oauth2/service-account
- Supabase Edge Function JWT gateway verification can be configured per function. This API deliberately disables gateway verification for its mixed public/protected route and calls Supabase Auth `getUser` for every protected action: https://supabase.com/docs/guides/functions/auth ; https://supabase.com/docs/guides/functions/function-configuration
- Supabase Edge Function secrets are server-only and custom secret names reserve the `SUPABASE_` prefix: https://supabase.com/docs/guides/functions/secrets

## Local findings

The adapter tests verify Firestore transaction placement, typed values and map masks, document-ID/reference filters, collection-group queries, cursor ordering, service-account JWT signing/cache/401 refresh, whole-callback `ABORTED` retries, and structured error metadata. The HTTP boundary is injectable and tested without production clients. The legacy email lookup is separately tested at the default 100 x 500 = 50,000 profile bound. The production Google credential, production Supabase secrets, and production profile data have not been read or changed; no Edge Function or Hosting deployment has been run.
