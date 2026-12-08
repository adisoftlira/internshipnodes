/**
 * Phase 1 placeholder.
 *
 * The former application API depended on the legacy Firebase database backend.
 * The fresh Supabase PostgreSQL/R2 implementation is intentionally deferred to
 * a later phase. Keep this deployable endpoint so Hosting and Edge deployment
 * workflows remain valid without exposing fake application data.
 */
const headers = {
  'content-type': 'application/json; charset=utf-8',
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
};

Deno.serve((request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  return new Response(JSON.stringify({
    error: 'Application data services are unavailable during the Phase 1 backend reset.',
    code: 'BACKEND_RESET_IN_PROGRESS',
  }), { status: 503, headers });
});
