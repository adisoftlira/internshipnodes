begin;

alter table public.profiles
  add column if not exists biography text,
  add column if not exists education text,
  add column if not exists experience text,
  add column if not exists linkedin_url text,
  add column if not exists portfolio_url text,
  add column if not exists github_url text,
  add column if not exists directory_visibility jsonb not null default '{"displayName": true, "biography": true, "institution": true, "course": true, "education": true, "skillsAndInterests": true, "experience": true, "interests": true, "links": true, "location": false, "profilePicture": true}'::jsonb;

alter table public.profiles drop constraint if exists profiles_directory_visibility_object;
alter table public.profiles add constraint profiles_directory_visibility_object
  check (jsonb_typeof(directory_visibility) = 'object');

alter table public.profile_files drop constraint if exists profile_files_kind_check;
alter table public.profile_files add constraint profile_files_kind_check
  check (kind in ('cv', 'verificationDocument', 'profilePicture'));

create index if not exists profiles_public_directory_idx
  on public.profiles (status, role, directory_visible, updated_at desc)
  where role = 'student' and status = 'active' and directory_visible = true;

create index if not exists profile_files_active_picture_idx
  on public.profile_files (profile_id, active)
  where kind = 'profilePicture' and active = true;

-- This projection is the database-level public boundary. It never includes email,
-- phone, CVs, verification documents, placements, logbooks, or permissions.
create or replace view public.public_student_profiles with (security_invoker = true) as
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

-- Public reads are admitted only for explicitly consented, active student rows.
drop policy if exists profiles_public_directory_select on public.profiles;
create policy profiles_public_directory_select on public.profiles
  for select to anon, authenticated
  using (role = 'student' and status = 'active' and directory_visible = true);

grant select on public.public_student_profiles to anon, authenticated;
grant select (id, display_name, biography, course, skills_and_interests, education, experience,
  linkedin_url, portfolio_url, github_url, town, region, directory_visible, directory_visibility)
  on public.profiles to anon;

commit;
