-- Profile editor parity: the API allowlist already permits these personal and
-- professional fields for the owner. Grant only those columns; RLS, protected
-- field triggers, and the Edge Function actor/role checks remain authoritative.
grant update (
  biography,
  education,
  experience,
  linkedin_url,
  portfolio_url,
  github_url,
  directory_visibility
) on public.profiles to authenticated;
