# Supabase Edge Function migration notes

These notes capture official platform behavior checked while planning the API move. They are implementation references, not production credentials or deployment authorization.

- Supabase Edge Functions use TypeScript on the Deno runtime. The official quickstart supports local serve and deployment through the Supabase CLI or Dashboard. Local function serving requires Docker or a compatible runtime, while deployment can use API-based deployment if Docker is unavailable: https://supabase.com/docs/guides/functions/quickstart
- Edge Function secrets are read with `Deno.env.get`; production secrets are managed through the Supabase Dashboard or CLI. The `SUPABASE_` prefix is reserved. Supabase injects project URL and API-key environment variables, including secret-key configuration: https://supabase.com/docs/guides/functions/secrets
- Supabase documents authenticated Edge Functions using a user JWT and `withSupabase({ auth: 'user' })`. Since the application API has both public actions and protected actions, the gateway's JWT check must be configured intentionally and the handler must enforce Supabase user verification for every protected action: https://supabase.com/docs/guides/functions/auth
- Firestore has a REST API with document reads, queries, commits, and transaction endpoints. This makes a server-side REST bridge possible without Firebase Cloud Functions, but it requires Google OAuth access to Firestore: https://cloud.google.com/firestore/docs/reference/rest

## Credential boundary

The Edge Function needs a Google service-account credential with Firestore access, stored only as a Supabase Edge Function secret (not in the browser, Vite variables, Git, or chat). This replaces the automatic Firebase Admin runtime identity previously available inside Firebase Cloud Functions. Production secret setup and Edge deployment have not been performed.
