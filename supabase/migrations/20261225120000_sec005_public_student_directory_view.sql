begin;

-- SEC-005: restore the public student directory projection to the intended
-- security-definer boundary. Production still reports the view as
-- security-invoker, so anonymous reads fall through to public.profiles, which
-- SEC-003 deliberately revoked. The projection and its WHERE clause remain the
-- only public surface; no base-table grant is added here.
create or replace view public.public_student_profiles with (security_invoker = false) as
select
  p.id,
  case when coalesce((p.directory_visibility ->> 'displayName')::boolean, true) then p.display_name end as display_name,
  case when coalesce((p.directory_visibility ->> 'biography')::boolean, false) then p.biography end as biography,
  case when coalesce((p.directory_visibility ->> 'institution')::boolean, true) then i.name end as institution_name,
  case when coalesce((p.directory_visibility ->> 'course')::boolean, true) then p.course end as course,
  case when coalesce((p.directory_visibility ->> 'education')::boolean, false) then p.education end as education,
  case when coalesce((p.directory_visibility ->> 'skillsAndInterests')::boolean, true) then p.skills_and_interests end as skills_and_interests,
  case when coalesce((p.directory_visibility ->> 'experience')::boolean, false) then p.experience end as experience,
  case when coalesce((p.directory_visibility ->> 'interests')::boolean, false) then p.preferred_internship_field end as interests,
  case when coalesce((p.directory_visibility ->> 'links')::boolean, false) then p.linkedin_url end as linkedin_url,
  case when coalesce((p.directory_visibility ->> 'links')::boolean, false) then p.portfolio_url end as portfolio_url,
  case when coalesce((p.directory_visibility ->> 'links')::boolean, false) then p.github_url end as github_url,
  case when coalesce((p.directory_visibility ->> 'location')::boolean, false) then p.town end as town,
  case when coalesce((p.directory_visibility ->> 'location')::boolean, false) then p.region end as region
from public.profiles p
left join public.institutions i on i.id = p.institution_id and i.status = 'verified'
where p.role = 'student' and p.status = 'active' and p.directory_visible = true;

grant select on public.public_student_profiles to anon, authenticated;

do $$
begin
  if exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'public_student_profiles'
      and c.relkind = 'v'
      and 'security_invoker=true' = any(coalesce(c.reloptions, '{}'::text[]))
  ) then
    raise exception 'public_student_profiles must remain a security-definer projection';
  end if;

  if not has_table_privilege('anon', 'public.public_student_profiles', 'select') then
    raise exception 'anon must be able to select the public student directory projection';
  end if;

  if has_table_privilege('anon', 'public.profiles', 'select') then
    raise exception 'anon must not be able to select public.profiles directly';
  end if;
end $$;

commit;
