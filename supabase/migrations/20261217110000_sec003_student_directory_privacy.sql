begin;

-- SEC-003: never expose the base profiles table through the public directory
-- policy. The reconciled schema grants authenticated users broad table
-- privileges, so a public row policy would expose every selected column of a
-- consented student's profile through the Supabase Data API.
drop policy if exists profiles_public_directory_select on public.profiles;
revoke select on public.profiles from anon, authenticated;

-- This view is intentionally security-definer (the PostgreSQL default). Its
-- WHERE clause and explicit column list are the public boundary. The prior
-- security-invoker view caused the base-table RLS policy to be required and
-- was the reason the broad public profile policy existed.
drop view if exists public.public_student_profiles;
create view public.public_student_profiles as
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

commit;
