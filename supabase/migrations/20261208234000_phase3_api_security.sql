begin;

-- A submitted host/coordinator registration may describe an affiliation, but it
-- must remain pending until an administrator verifies both records. The source
-- values are signup metadata already defined in the Phase 2 profiles schema.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  metadata jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  requested_role text := metadata ->> 'registration_role';
  safe_role text := case
    when requested_role in ('hostSupervisor', 'universityCoordinator') then requested_role
    else 'student'
  end;
  accepted_terms boolean := lower(coalesce(metadata ->> 'terms_accepted', 'false')) = 'true';
  accepted_privacy boolean := lower(coalesce(metadata ->> 'privacy_accepted', 'false')) = 'true';
  affiliation_id uuid := null;
  safe_town text := left(coalesce(nullif(btrim(metadata ->> 'town'), ''), 'Not supplied'), 100);
  safe_region text := case when metadata ->> 'region' in ('Central', 'Eastern', 'Northern', 'Western') then metadata ->> 'region' else 'Central' end;
begin
  if safe_role = 'hostSupervisor' and length(btrim(coalesce(metadata ->> 'organization_name', ''))) >= 2 then
    insert into public.organizations (
      name, type, town, region, address, description, website, official_phone,
      registration_number, created_by, status
    ) values (
      left(btrim(metadata ->> 'organization_name'), 180),
      left(case when length(btrim(coalesce(metadata ->> 'organization_type', ''))) >= 2 then btrim(metadata ->> 'organization_type') else 'other' end, 80),
      safe_town, safe_region,
      nullif(left(btrim(metadata ->> 'organization_address'), 300), ''),
      nullif(left(btrim(metadata ->> 'organization_description'), 2000), ''),
      case when metadata ->> 'organization_website' ~ '^https://[^[:space:]]+$' then left(metadata ->> 'organization_website', 400) else null end,
      nullif(left(btrim(metadata ->> 'organization_official_phone'), 40), ''),
      nullif(left(btrim(metadata ->> 'organization_registration_number'), 120), ''),
      new.id, 'pending'
    ) returning id into affiliation_id;
  elsif safe_role = 'universityCoordinator' and length(btrim(coalesce(metadata ->> 'institution_name', ''))) >= 2 then
    insert into public.institutions (
      name, type, town, region, address, website, contact_email, official_email,
      accreditation_details, created_by, status
    ) values (
      left(btrim(metadata ->> 'institution_name'), 180),
      left(case when length(btrim(coalesce(metadata ->> 'institution_type', ''))) >= 2 then btrim(metadata ->> 'institution_type') else 'other' end, 80),
      safe_town, safe_region,
      nullif(left(btrim(metadata ->> 'institution_address'), 300), ''),
      case when metadata ->> 'institution_website' ~ '^https://[^[:space:]]+$' then left(metadata ->> 'institution_website', 400) else null end,
      nullif(lower(btrim(metadata ->> 'contact_email')), ''),
      nullif(lower(btrim(metadata ->> 'official_institutional_email')), ''),
      nullif(left(btrim(metadata ->> 'accreditation_details'), 2000), ''),
      new.id, 'pending'
    ) returning id into affiliation_id;
  end if;

  insert into public.profiles (
    id, email, display_name, phone, town, region, role, status,
    organization_id, institution_id, course, study_year, graduation_year, skills_and_interests,
    position, contact_email, organization_type, organization_address,
    organization_description, organization_website, organization_official_phone,
    organization_registration_number, interns_per_cycle, named_supervisors_available,
    placement_areas, institution_type, institution_address, department,
    institution_website, official_institutional_email, accreditation_details,
    faculties_participating, students_expected_on_placement,
    terms_accepted_at, privacy_accepted_at, terms_version, privacy_version
  ) values (
    new.id, lower(new.email),
    left(coalesce(nullif(btrim(metadata ->> 'display_name'), ''), split_part(new.email, '@', 1)), 120),
    nullif(left(btrim(metadata ->> 'phone'), 40), ''),
    nullif(left(btrim(metadata ->> 'town'), 100), ''),
    case when metadata ->> 'region' in ('Central', 'Eastern', 'Northern', 'Western') then metadata ->> 'region' else null end,
    safe_role, 'pending',
    case when safe_role = 'hostSupervisor' then affiliation_id else null end,
    case when safe_role = 'universityCoordinator' then affiliation_id else null end,
    nullif(left(btrim(metadata ->> 'course'), 180), ''),
    nullif(left(btrim(metadata ->> 'study_year'), 40), ''),
    nullif(left(btrim(metadata ->> 'graduation_year'), 10), ''),
    nullif(left(btrim(metadata ->> 'skills_and_interests'), 2000), ''),
    nullif(left(btrim(metadata ->> 'position'), 120), ''),
    nullif(lower(btrim(metadata ->> 'contact_email')), ''),
    nullif(left(btrim(metadata ->> 'organization_type'), 80), ''),
    nullif(left(btrim(metadata ->> 'organization_address'), 300), ''),
    nullif(left(btrim(metadata ->> 'organization_description'), 2000), ''),
    case when metadata ->> 'organization_website' ~ '^https://[^[:space:]]+$' then left(metadata ->> 'organization_website', 400) else null end,
    nullif(left(btrim(metadata ->> 'organization_official_phone'), 40), ''),
    nullif(left(btrim(metadata ->> 'organization_registration_number'), 120), ''),
    nullif(left(btrim(metadata ->> 'interns_per_cycle'), 40), ''),
    nullif(left(btrim(metadata ->> 'named_supervisors_available'), 40), ''),
    nullif(left(btrim(metadata ->> 'placement_areas'), 1000), ''),
    nullif(left(btrim(metadata ->> 'institution_type'), 80), ''),
    nullif(left(btrim(metadata ->> 'institution_address'), 300), ''),
    nullif(left(btrim(metadata ->> 'department'), 180), ''),
    case when metadata ->> 'institution_website' ~ '^https://[^[:space:]]+$' then left(metadata ->> 'institution_website', 400) else null end,
    nullif(lower(btrim(metadata ->> 'official_institutional_email')), ''),
    nullif(left(btrim(metadata ->> 'accreditation_details'), 2000), ''),
    nullif(left(btrim(metadata ->> 'faculties_participating'), 2000), ''),
    nullif(left(btrim(metadata ->> 'students_expected_on_placement'), 40), ''),
    case when accepted_terms then now() else null end,
    case when accepted_privacy then now() else null end,
    'phase-2', 'phase-2'
  ) on conflict (id) do nothing;
  return new;
end;
$$;



-- Phase 2 accidentally required every platform admin to be protected, which
-- prevented ordinary administrators and made the Main Admin distinction fail.
do $$
declare
  constraint_row record;
begin
  for constraint_row in
    select conname from pg_constraint
    where conrelid = 'public.profiles'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%platformAdmin%'
      and pg_get_constraintdef(oid) ilike '%protected_admin%'
  loop
    execute format('alter table public.profiles drop constraint %I', constraint_row.conname);
  end loop;
end;
$$;
alter table public.profiles add constraint profiles_protected_admin_role_check
  check (not protected_admin or role = 'platformAdmin');

create or replace function public.is_main_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'platformAdmin' and status = 'active' and protected_admin = true
  );
$$;

create or replace function public.protect_profile_privileges()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if new.role is distinct from old.role
     or new.status is distinct from old.status
     or new.protected_admin is distinct from old.protected_admin
     or new.organization_id is distinct from old.organization_id
     or new.institution_id is distinct from old.institution_id then
    if auth.uid() = old.id then
      raise exception 'Users cannot change their own privileges or affiliations';
    end if;
    if auth.role() <> 'service_role' and not public.is_platform_admin() then
      raise exception 'Privilege and affiliation changes require an administrator';
    end if;
    if auth.role() <> 'service_role' and not public.is_main_admin()
       and (old.role = 'platformAdmin' or new.role = 'platformAdmin'
         or new.protected_admin is distinct from old.protected_admin) then
      raise exception 'Only a Main Administrator may manage administrator identities';
    end if;
  end if;
  if new.protected_admin and new.role <> 'platformAdmin' then
    raise exception 'Protected administrator identities must retain the administrator role';
  end if;
  return new;
end;
$$;

-- Narrow direct reads to the same public projection used by anonymous visitors.
-- The API uses its service client for private affiliation fields after checking
-- the actor's trusted profile and organization/institution scope.
revoke select on public.organizations, public.institutions from anon, authenticated;
grant select (id, name, town, region, website, description, status) on public.organizations, public.institutions to anon, authenticated;

-- Published content is public, but creator IDs and internal timestamps are not.
revoke select on public.events, public.resources, public.faqs, public.templates, public.news, public.testimonials, public.site_pages, public.site_settings from anon, authenticated;
grant select (id, title, start_at, venue, category, description, status, created_at) on public.events to anon, authenticated;
grant select (id, title, body, category, status, created_at) on public.resources, public.templates, public.news to anon, authenticated;
grant select (id, question, answer, status, created_at) on public.faqs to anon, authenticated;
grant select (id, quote, author, organization, status, created_at) on public.testimonials to anon, authenticated;
grant select (key, eyebrow, title, description, body, sections, status) on public.site_pages to anon, authenticated;
grant select (data, status) on public.site_settings to anon, authenticated;

-- The earlier coordinator branches used profile UUIDs as placement IDs and
-- omitted active-role checks. Replace the affected policies without widening access.
drop policy if exists applications_owner_or_related_select on public.applications;
create policy applications_owner_or_related_select on public.applications for select to authenticated using (
  public.is_platform_admin()
  or (student_id = auth.uid() and public.is_active_user())
  or exists (
    select 1 from public.profiles p join public.internship_listings l on l.organization_id = p.organization_id
    where p.id = auth.uid() and p.role = 'hostSupervisor' and p.status = 'active' and l.id = internship_id
  )
  or exists (
    select 1 from public.profiles p join public.internship_listings l on l.institution_id = p.institution_id
    join public.institutions i on i.id = p.institution_id
    where p.id = auth.uid() and p.role = 'universityCoordinator' and p.status = 'active' and i.status = 'verified' and l.id = internship_id
  )
);

drop policy if exists placements_related_select on public.placements;
create policy placements_related_select on public.placements for select to authenticated using (
  public.is_platform_admin()
  or (student_id = auth.uid() and public.is_active_user())
  or exists (select 1 from public.profiles h where h.id = auth.uid() and h.role = 'hostSupervisor' and h.status = 'active' and h.organization_id = placements.organization_id and h.id = placements.supervisor_id)
  or exists (select 1 from public.profiles c join public.institutions i on i.id = c.institution_id where c.id = auth.uid() and c.role = 'universityCoordinator' and c.status = 'active' and i.status = 'verified' and c.institution_id = placements.institution_id)
);

drop policy if exists logbook_owner_or_related_select on public.logbook_entries;
create policy logbook_owner_or_related_select on public.logbook_entries for select to authenticated using (
  public.is_platform_admin()
  or (student_id = auth.uid() and public.is_active_user())
  or exists (select 1 from public.placements p join public.profiles h on h.id = auth.uid() where p.id = placement_id and p.supervisor_id = h.id and p.organization_id = h.organization_id and h.role = 'hostSupervisor' and h.status = 'active')
  or exists (select 1 from public.placements p join public.profiles c on c.id = auth.uid() join public.institutions i on i.id = c.institution_id where p.id = placement_id and p.institution_id = c.institution_id and c.role = 'universityCoordinator' and c.status = 'active' and i.status = 'verified')
);

drop policy if exists support_conversations_participant_select on public.support_conversations;
create policy support_conversations_participant_select on public.support_conversations for select to authenticated using (
  public.is_platform_admin() or (host_id = auth.uid() and exists (select 1 from public.profiles h where h.id = auth.uid() and h.role = 'hostSupervisor' and h.status = 'active'))
);
drop policy if exists support_conversations_participant_update on public.support_conversations;
create policy support_conversations_participant_update on public.support_conversations for update to authenticated
using (public.is_platform_admin() or (host_id = auth.uid() and exists (select 1 from public.profiles h where h.id = auth.uid() and h.role = 'hostSupervisor' and h.status = 'active')))
with check (public.is_platform_admin() or (host_id = auth.uid() and exists (select 1 from public.profiles h where h.id = auth.uid() and h.role = 'hostSupervisor' and h.status = 'active')));
drop policy if exists support_messages_participant_select on public.support_messages;
create policy support_messages_participant_select on public.support_messages for select to authenticated using (
  public.is_platform_admin() or exists (select 1 from public.support_conversations c join public.profiles h on h.id = auth.uid() where c.id = conversation_id and c.host_id = auth.uid() and h.role = 'hostSupervisor' and h.status = 'active')
);
drop policy if exists support_messages_participant_insert on public.support_messages;
create policy support_messages_participant_insert on public.support_messages for insert to authenticated with check (
  sender_id = auth.uid() and (
    (sender_role = 'hostSupervisor' and exists (select 1 from public.profiles h join public.support_conversations c on c.host_id = h.id where h.id = auth.uid() and h.role = 'hostSupervisor' and h.status = 'active' and c.id = conversation_id))
    or (sender_role = 'platformAdmin' and public.is_platform_admin() and exists (select 1 from public.support_conversations c where c.id = conversation_id))
  )
);

-- The current assessment UI is read-only. Remove broad assessor mutation rights;
-- a future write workflow must add an explicit, field-safe RPC and tests.
drop policy if exists assessments_assessor_update on public.assessments;
revoke update on public.assessments from authenticated;

-- Students may see their own skills, while staff only see skills tied to a
-- placement they supervise or to their own institution.
drop policy if exists skills_student_select on public.student_skills;
create policy skills_student_select on public.student_skills for select to authenticated using (
  (student_id = auth.uid() and public.is_active_user())
  or public.is_platform_admin()
  or exists (
    select 1 from public.skill_endorsements e
    join public.placements p on p.id = e.placement_id
    join public.profiles h on h.id = auth.uid() and h.role = 'hostSupervisor' and h.status = 'active'
    where e.skill_id = student_skills.id and p.supervisor_id = h.id and p.organization_id = h.organization_id
  )
  or exists (
    select 1 from public.placements p
    join public.profiles c on c.id = auth.uid() and c.role = 'universityCoordinator' and c.status = 'active'
    join public.institutions i on i.id = c.institution_id and i.status = 'verified'
    where p.student_id = student_skills.student_id and p.institution_id = c.institution_id
  )
);

drop policy if exists logbook_student_insert on public.logbook_entries;
create policy logbook_student_insert on public.logbook_entries for insert to authenticated with check (
  student_id = auth.uid() and public.is_active_user()
  and exists (select 1 from public.profiles s where s.id = auth.uid() and s.role = 'student')
  and status in ('draft', 'pending')
  and exists (select 1 from public.placements p where p.id = placement_id and p.student_id = auth.uid() and p.status = 'active')
);
drop policy if exists logbook_student_update on public.logbook_entries;
create policy logbook_student_update on public.logbook_entries for update to authenticated
using (student_id = auth.uid() and public.is_active_user() and status in ('draft', 'returned'))
with check (student_id = auth.uid() and public.is_active_user() and status in ('draft', 'returned', 'pending'));

drop policy if exists skills_student_insert on public.student_skills;
create policy skills_student_insert on public.student_skills for insert to authenticated with check (student_id = auth.uid() and public.is_active_user() and exists (select 1 from public.profiles s where s.id = auth.uid() and s.role = 'student'));
drop policy if exists skills_student_update on public.student_skills;
create policy skills_student_update on public.student_skills for update to authenticated using (student_id = auth.uid() and public.is_active_user() and exists (select 1 from public.profiles s where s.id = auth.uid() and s.role = 'student')) with check (student_id = auth.uid() and public.is_active_user() and exists (select 1 from public.profiles s where s.id = auth.uid() and s.role = 'student'));
drop policy if exists skills_student_delete on public.student_skills;
create policy skills_student_delete on public.student_skills for delete to authenticated using (student_id = auth.uid() and public.is_active_user() and exists (select 1 from public.profiles s where s.id = auth.uid() and s.role = 'student'));
drop policy if exists endorsements_supervisor_insert on public.skill_endorsements;
create policy endorsements_supervisor_insert on public.skill_endorsements for insert to authenticated with check (
  supervisor_id = auth.uid() and exists (
    select 1 from public.placements p
    join public.profiles h on h.id = auth.uid() and h.role = 'hostSupervisor' and h.status = 'active'
    join public.organizations o on o.id = h.organization_id and o.status = 'verified'
    where p.id = placement_id and p.student_id = student_id and p.supervisor_id = h.id
      and p.organization_id = h.organization_id and p.status = 'active'
  )
);

drop policy if exists visits_related_select on public.coordinator_visits;
create policy visits_related_select on public.coordinator_visits for select to authenticated using (
  public.is_platform_admin()
  or (coordinator_id = auth.uid() and exists (
    select 1 from public.profiles c join public.institutions i on i.id = c.institution_id
    where c.id = auth.uid() and c.role = 'universityCoordinator' and c.status = 'active'
      and i.status = 'verified' and c.institution_id = coordinator_visits.institution_id
  ))
  or exists (select 1 from public.placements p where p.id = placement_id and p.student_id = auth.uid() and public.is_active_user())
);
drop policy if exists visits_coordinator_insert on public.coordinator_visits;
create policy visits_coordinator_insert on public.coordinator_visits for insert to authenticated with check (
  coordinator_id = auth.uid() and exists (
    select 1 from public.profiles c join public.institutions i on i.id = c.institution_id
    join public.placements p on p.id = placement_id and p.institution_id = c.institution_id
    where c.id = auth.uid() and c.role = 'universityCoordinator' and c.status = 'active'
      and i.status = 'verified' and c.institution_id = coordinator_visits.institution_id
  )
);
drop policy if exists visits_coordinator_update on public.coordinator_visits;
create policy visits_coordinator_update on public.coordinator_visits for update to authenticated
using (coordinator_id = auth.uid() and exists (
  select 1 from public.profiles c join public.institutions i on i.id = c.institution_id
  where c.id = auth.uid() and c.role = 'universityCoordinator' and c.status = 'active'
    and i.status = 'verified' and c.institution_id = coordinator_visits.institution_id
))
with check (coordinator_id = auth.uid() and exists (
  select 1 from public.profiles c join public.institutions i on i.id = c.institution_id
  join public.placements p on p.id = placement_id and p.institution_id = c.institution_id
  where c.id = auth.uid() and c.role = 'universityCoordinator' and c.status = 'active'
    and i.status = 'verified' and c.institution_id = coordinator_visits.institution_id
));

drop policy if exists notifications_recipient_select on public.notifications;
create policy notifications_recipient_select on public.notifications for select to authenticated using (recipient_id = auth.uid() and public.is_active_user() or public.is_platform_admin());
drop policy if exists notifications_recipient_update on public.notifications;
create policy notifications_recipient_update on public.notifications for update to authenticated using (recipient_id = auth.uid() and public.is_active_user()) with check (recipient_id = auth.uid() and public.is_active_user());

drop policy if exists logbook_reviews_related_select on public.logbook_reviews;
create policy logbook_reviews_related_select on public.logbook_reviews for select to authenticated using (
  public.is_platform_admin()
  or (reviewer_id = auth.uid() and public.is_active_user())
  or exists (select 1 from public.logbook_entries e where e.id = entry_id and e.student_id = auth.uid() and public.is_active_user())
  or exists (select 1 from public.logbook_entries e join public.placements p on p.id = e.placement_id join public.profiles h on h.id = auth.uid() where e.id = entry_id and p.supervisor_id = h.id and h.role = 'hostSupervisor' and h.status = 'active' and h.organization_id = p.organization_id)
  or exists (select 1 from public.logbook_entries e join public.placements p on p.id = e.placement_id join public.profiles c on c.id = auth.uid() join public.institutions i on i.id = c.institution_id where e.id = entry_id and p.institution_id = c.institution_id and c.role = 'universityCoordinator' and c.status = 'active' and i.status = 'verified')
);
drop policy if exists logbook_reviews_supervisor_insert on public.logbook_reviews;
create policy logbook_reviews_supervisor_insert on public.logbook_reviews for insert to authenticated with check (
  reviewer_id = auth.uid() and exists (
    select 1 from public.logbook_entries e join public.placements p on p.id = e.placement_id
    join public.profiles h on h.id = auth.uid() and h.role = 'hostSupervisor' and h.status = 'active'
    where e.id = entry_id and p.supervisor_id = h.id and p.organization_id = h.organization_id
  )
);

drop policy if exists files_owner_select on public.profile_files;
create policy files_owner_select on public.profile_files for select to authenticated using (
  public.is_platform_admin()
  or (profile_id = auth.uid() and public.is_active_user())
  or exists (select 1 from public.placements p join public.profiles h on h.id = auth.uid() where p.student_id = profile_id and p.supervisor_id = h.id and h.role = 'hostSupervisor' and h.status = 'active' and h.organization_id = p.organization_id)
);
drop policy if exists files_owner_insert on public.profile_files;
create policy files_owner_insert on public.profile_files for insert to authenticated with check (profile_id = auth.uid() and public.is_active_user());
drop policy if exists attachments_related_select on public.logbook_attachments;
create policy attachments_related_select on public.logbook_attachments for select to authenticated using (
  public.is_platform_admin()
  or exists (select 1 from public.logbook_entries e where e.id = entry_id and e.student_id = auth.uid() and public.is_active_user())
  or exists (select 1 from public.logbook_entries e join public.placements p on p.id = e.placement_id join public.profiles h on h.id = auth.uid() where e.id = entry_id and p.supervisor_id = h.id and h.role = 'hostSupervisor' and h.status = 'active' and h.organization_id = p.organization_id)
);
drop policy if exists attachments_student_insert on public.logbook_attachments;
create policy attachments_student_insert on public.logbook_attachments for insert to authenticated with check (
  public.is_active_user() and exists (select 1 from public.logbook_entries e where e.id = entry_id and e.student_id = auth.uid())
);

drop policy if exists assessments_related_select on public.assessments;
create policy assessments_related_select on public.assessments for select to authenticated using (
  (student_id = auth.uid() and public.is_active_user())
  or (assessor_id = auth.uid() and exists (
    select 1 from public.profiles a join public.organizations o on o.id = a.organization_id
    join public.placements pl on pl.id = assessments.placement_id
    where a.id = auth.uid() and a.role = 'hostSupervisor' and a.status = 'active'
      and a.organization_id = pl.organization_id and o.status = 'verified'
  ))
  or (assessor_id = auth.uid() and exists (
    select 1 from public.profiles a join public.institutions i on i.id = a.institution_id
    join public.placements pl on pl.id = assessments.placement_id and pl.institution_id = a.institution_id
    where a.id = auth.uid() and a.role = 'universityCoordinator' and a.status = 'active' and i.status = 'verified'
  ))
  or public.is_platform_admin()
  or exists (
    select 1 from public.placements pl
    join public.profiles c on c.id = auth.uid() and c.role = 'universityCoordinator' and c.status = 'active'
    join public.institutions i on i.id = c.institution_id and i.status = 'verified'
    where pl.id = assessments.placement_id and pl.institution_id = c.institution_id
  )
);

revoke update on public.support_conversations from authenticated;

-- Slot reservation and release must not be bypassed with direct table writes.
revoke insert, update on public.applications from authenticated;
drop policy if exists applications_student_insert on public.applications;
create policy applications_student_insert on public.applications for insert to authenticated with check (false);
drop policy if exists applications_student_withdraw on public.applications;
create policy applications_student_withdraw on public.applications for update to authenticated using (false) with check (false);

-- The Phase 2 coordinator endorsement policy compared a profile UUID with a
-- placement UUID and did not enforce institution membership correctly.
drop policy if exists endorsements_related_select on public.skill_endorsements;
create policy endorsements_related_select on public.skill_endorsements for select to authenticated using (
  (student_id = auth.uid() and public.is_active_user())
  or (supervisor_id = auth.uid() and exists (select 1 from public.profiles h where h.id = auth.uid() and h.role = 'hostSupervisor' and h.status = 'active'))
  or public.is_platform_admin()
  or exists (
    select 1 from public.placements pl
    join public.profiles c on c.id = auth.uid() and c.role = 'universityCoordinator' and c.status = 'active'
    join public.institutions i on i.id = c.institution_id and i.status = 'verified'
    where pl.id = skill_endorsements.placement_id and pl.institution_id = c.institution_id
  )
);

drop policy if exists visits_coordinator_update on public.coordinator_visits;
create policy visits_coordinator_update on public.coordinator_visits for update to authenticated
using (coordinator_id = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'universityCoordinator' and p.status = 'active' and p.institution_id = coordinator_visits.institution_id))
with check (coordinator_id = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'universityCoordinator' and p.status = 'active' and p.institution_id = coordinator_visits.institution_id));

-- Append columns only so CREATE OR REPLACE remains compatible with Phase 2.
create or replace view public.public_internship_listings with (security_invoker = true) as
  select l.id, l.title, l.role, l.discipline, l.town, l.district, l.region,
         l.slots_available, l.support, l.stipend, l.duration_weeks,
         l.application_deadline, l.expected_start_date, l.expected_end_date,
         l.supervisor_name, l.description, l.requirements,
         l.application_instructions, l.featured, l.published_at,
         o.name as organization_name,
         l.institution_id,
         i.name as institution_name
  from public.internship_listings l
  join public.organizations o on o.id = l.organization_id
  left join public.institutions i on i.id = l.institution_id and i.status = 'verified'
  where l.status = 'published' and o.status = 'verified';

-- Anonymous callers may query only public fields on base tables; contact and
-- internal fields are not exposed even when a row is otherwise public.
revoke select on public.organizations, public.institutions, public.internship_listings from anon;
grant select (id, name, town, region, website, description, status) on public.organizations to anon;
grant select (id, name, town, region, website, description, status) on public.institutions to anon;
grant select (id, title, role, discipline, town, district, region, slots_available, support, stipend, duration_weeks, application_deadline, expected_start_date, expected_end_date, supervisor_name, description, requirements, application_instructions, featured, published_at, organization_id, institution_id, status) on public.internship_listings to anon;

grant select (id, title, start_at, venue, category, description, status, created_at) on public.events to anon;
grant select (id, title, body, category, status, created_at) on public.resources, public.templates, public.news to anon;
grant select (id, question, answer, status, created_at) on public.faqs to anon;
grant select (id, quote, author, organization, status, created_at) on public.testimonials to anon;
grant select (key, eyebrow, title, description, body, sections, status) on public.site_pages to anon;
grant select (data, status) on public.site_settings to anon;

-- Authenticated student application creation is a single database transaction:
-- a locked listing slot, unique application, and slot decrement commit together.
create or replace function public.apply_for_listing(p_internship_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_user uuid := auth.uid();
  v_listing public.internship_listings%rowtype;
  v_application uuid;
begin
  if v_user is null or not exists (select 1 from public.profiles where id = v_user and role = 'student' and status = 'active') then
    raise exception using errcode = '42501', message = 'Active student profile required';
  end if;
  select * into v_listing from public.internship_listings where id = p_internship_id for update;
  if not found or v_listing.status <> 'published' or v_listing.slots_available < 1 then
    raise exception using errcode = 'P0002', message = 'Placement is unavailable';
  end if;
  if not exists (select 1 from public.organizations o where o.id = v_listing.organization_id and o.status = 'verified') then
    raise exception using errcode = 'P0002', message = 'Placement is unavailable';
  end if;
  insert into public.applications (internship_id, student_id, status)
  values (p_internship_id, v_user, 'applied') returning id into v_application;
  update public.internship_listings set slots_available = slots_available - 1 where id = p_internship_id;
  insert into public.audit_logs (actor_id, action, target_type, target_id, after_data)
  values (v_user, 'application_submitted', 'application', v_application, jsonb_build_object('internship_id', p_internship_id));
  return v_application;
end;
$$;
revoke all on function public.apply_for_listing(uuid) from public, anon;
grant execute on function public.apply_for_listing(uuid) to authenticated;

-- Applications reserve capacity at submission. A student may release that
-- reservation only while the application is still in an active review state.
create or replace function public.withdraw_application(p_application_id uuid)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_user uuid := auth.uid();
  v_app public.applications%rowtype;
begin
  if v_user is null or not exists (select 1 from public.profiles where id = v_user and role = 'student' and status = 'active') then
    raise exception using errcode = '42501', message = 'Active student profile required';
  end if;
  select * into v_app from public.applications where id = p_application_id and student_id = v_user for update;
  if not found or v_app.status not in ('applied', 'underReview', 'shortlisted') then
    raise exception using errcode = 'P0002', message = 'Application cannot be withdrawn';
  end if;
  update public.applications set status = 'withdrawn', withdrawn_at = now() where id = v_app.id;
  update public.internship_listings set slots_available = least(slots_total, slots_available + 1) where id = v_app.internship_id;
  insert into public.audit_logs (actor_id, action, target_type, target_id, before_data, after_data)
  values (v_user, 'application_withdrawn', 'application', v_app.id, jsonb_build_object('status', v_app.status), jsonb_build_object('status', 'withdrawn'));
end;
$$;
revoke all on function public.withdraw_application(uuid) from public, anon;
grant execute on function public.withdraw_application(uuid) to authenticated;

-- Service-role-only administrative transactions require an active platform
-- administrator actor UUID, rechecked against trusted profiles in PostgreSQL.
create or replace function public.admin_review_application(p_actor uuid, p_application_id uuid, p_status text, p_note text)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_app public.applications%rowtype;
  v_listing public.internship_listings%rowtype;
  v_placement uuid;
begin
  if not exists (select 1 from public.profiles where id = p_actor and role = 'platformAdmin' and status = 'active') then
    raise exception using errcode = '42501', message = 'Active administrator required';
  end if;
  if p_status not in ('underReview', 'shortlisted', 'accepted', 'rejected') then raise exception using errcode = '22023', message = 'Invalid application decision'; end if;
  select * into v_app from public.applications where id = p_application_id for update;
  if not found or v_app.status not in ('applied', 'underReview', 'shortlisted') then raise exception using errcode = 'P0002', message = 'Application cannot be reviewed'; end if;
  if p_status = 'accepted' then
    select * into v_listing from public.internship_listings where id = v_app.internship_id for update;
    if not found or v_listing.status <> 'published' then raise exception using errcode = 'P0002', message = 'Placement is no longer available'; end if;
    insert into public.placements (application_id, student_id, internship_id, organization_id, institution_id, start_date, end_date, status, created_by)
    values (v_app.id, v_app.student_id, v_listing.id, v_listing.organization_id, v_listing.institution_id, v_listing.expected_start_date, v_listing.expected_end_date, 'active', p_actor)
    returning id into v_placement;
  end if;
  if p_status = 'rejected' then
    update public.internship_listings set slots_available = least(slots_total, slots_available + 1) where id = v_app.internship_id;
  end if;
  update public.applications set status = p_status, decision_note = nullif(left(btrim(coalesce(p_note, '')), 1000), ''), reviewed_by = p_actor, reviewed_at = now() where id = v_app.id;
  insert into public.audit_logs (actor_id, action, target_type, target_id, before_data, after_data)
  values (p_actor, 'application_reviewed', 'application', v_app.id, jsonb_build_object('status', v_app.status), jsonb_build_object('status', p_status, 'placement_id', v_placement));
  insert into public.notifications (recipient_id, type, title, message, href)
  values (v_app.student_id, 'application_' || p_status, 'Application update', 'Your placement application status changed to ' || p_status || '.', '/dashboard');
end;
$$;

create or replace function public.admin_review_placement_request(p_actor uuid, p_request_id uuid, p_status text, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_request public.placement_requests%rowtype;
  v_listing uuid;
begin
  if not exists (select 1 from public.profiles where id = p_actor and role = 'platformAdmin' and status = 'active') then raise exception using errcode = '42501', message = 'Active administrator required'; end if;
  if p_status not in ('underReview', 'changesRequested', 'rejected', 'approved') then raise exception using errcode = '22023', message = 'Invalid request decision'; end if;
  select * into v_request from public.placement_requests where id = p_request_id for update;
  if not found or v_request.status not in ('pending', 'underReview', 'changesRequested') then raise exception using errcode = 'P0002', message = 'Placement request cannot be reviewed'; end if;
  if p_status = 'approved' then
    if not exists (select 1 from public.organizations where id = v_request.organization_id and status = 'verified') then raise exception using errcode = 'P0002', message = 'Host organisation must be verified'; end if;
    insert into public.internship_listings (
      organization_id, title, role, town, region, slots_total, slots_available, duration_weeks,
      application_deadline, expected_start_date, support, supervisor_name, description, requirements,
      status, created_by
    ) values (
      v_request.organization_id, v_request.title_or_field, v_request.title_or_field, v_request.town,
      v_request.region, v_request.interns_required, v_request.interns_required, v_request.duration_weeks,
      v_request.application_deadline, v_request.expected_start_date, v_request.compensation,
      v_request.supervisor_name,
      left(coalesce(nullif(btrim(v_request.additional_requirements), ''), 'Placement opportunity for ' || v_request.title_or_field), 10000),
      v_request.required_programs_skills, 'draft', p_actor
    ) returning id into v_listing;
  end if;
  update public.placement_requests set status = p_status, review_note = nullif(left(btrim(coalesce(p_note, '')), 1500), ''), reviewed_by = p_actor, reviewed_at = now(), listing_id = coalesce(v_listing, listing_id) where id = v_request.id;
  insert into public.audit_logs (actor_id, action, target_type, target_id, before_data, after_data)
  values (p_actor, 'placement_request_reviewed', 'placement_request', v_request.id, jsonb_build_object('status', v_request.status), jsonb_build_object('status', p_status, 'listing_id', v_listing));
  insert into public.notifications (recipient_id, type, title, message, href)
  values (v_request.submitted_by, 'placement_request_' || p_status, 'Placement request update', 'Your placement request status changed to ' || p_status || '.', '/organization');
  return jsonb_build_object('listing_id', v_listing);
end;
$$;

create or replace function public.admin_publish_placement_request(p_actor uuid, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_request public.placement_requests%rowtype;
  v_listing public.internship_listings%rowtype;
begin
  if not exists (select 1 from public.profiles where id = p_actor and role = 'platformAdmin' and status = 'active') then raise exception using errcode = '42501', message = 'Active administrator required'; end if;
  select * into v_request from public.placement_requests where id = p_request_id for update;
  if not found or v_request.status <> 'approved' or v_request.listing_id is null then raise exception using errcode = 'P0002', message = 'Approved request with draft listing required'; end if;
  select * into v_listing from public.internship_listings where id = v_request.listing_id for update;
  if not found or v_listing.status <> 'draft' or not exists (select 1 from public.organizations o where o.id = v_listing.organization_id and o.status = 'verified') then raise exception using errcode = 'P0002', message = 'Listing is not eligible for publication'; end if;
  update public.internship_listings set status = 'published', published_at = now(), published_by = p_actor where id = v_listing.id;
  update public.placement_requests set status = 'published', reviewed_by = p_actor, reviewed_at = now() where id = v_request.id;
  insert into public.audit_logs (actor_id, action, target_type, target_id, before_data, after_data)
  values (p_actor, 'placement_published', 'internship_listing', v_listing.id, jsonb_build_object('status', 'draft'), jsonb_build_object('status', 'published', 'request_id', v_request.id));
  return jsonb_build_object('listing_id', v_listing.id);
end;
$$;

create or replace function public.admin_publish_placement_change_request(p_actor uuid, p_change_request_id uuid)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_change public.placement_change_requests%rowtype;
  v_listing public.internship_listings%rowtype;
  v_before jsonb;
  v_allowed jsonb;
begin
  if not exists (select 1 from public.profiles where id = p_actor and role = 'platformAdmin' and status = 'active') then raise exception using errcode = '42501', message = 'Active administrator required'; end if;
  select * into v_change from public.placement_change_requests where id = p_change_request_id for update;
  if not found or v_change.status <> 'approved' then raise exception using errcode = 'P0002', message = 'Only an approved change request may be published'; end if;
  select * into v_listing from public.internship_listings where id = v_change.listing_id for update;
  if not found or v_listing.status <> 'published' or v_listing.organization_id <> v_change.organization_id then raise exception using errcode = 'P0002', message = 'Published listing does not match the change request'; end if;
  if not exists (select 1 from public.organizations o where o.id = v_listing.organization_id and o.status = 'verified') then raise exception using errcode = 'P0002', message = 'Host organisation is not verified'; end if;
  v_before := to_jsonb(v_listing);
  if exists (select 1 from jsonb_object_keys(v_change.changes) as keys(field) where field not in ('title','role','discipline','town','district','region','support','stipend','duration_weeks','application_deadline','expected_start_date','expected_end_date','supervisor_name','coordinator_visit_week','coordinator_visit_purpose','description','requirements','application_instructions')) then
    raise exception using errcode = '22023', message = 'Change request contains unsupported fields';
  end if;
  v_allowed := v_change.changes;
  v_listing := jsonb_populate_record(v_listing, v_allowed);
  update public.internship_listings set
    title = v_listing.title, role = v_listing.role, discipline = v_listing.discipline,
    town = v_listing.town, district = v_listing.district, region = v_listing.region,
    support = v_listing.support, stipend = v_listing.stipend, duration_weeks = v_listing.duration_weeks,
    application_deadline = v_listing.application_deadline, expected_start_date = v_listing.expected_start_date,
    expected_end_date = v_listing.expected_end_date, supervisor_name = v_listing.supervisor_name,
    coordinator_visit_week = v_listing.coordinator_visit_week, coordinator_visit_purpose = v_listing.coordinator_visit_purpose,
    description = v_listing.description, requirements = v_listing.requirements,
    application_instructions = v_listing.application_instructions
  where id = v_listing.id;
  update public.placement_change_requests set status = 'published', published_at = now(), reviewed_by = p_actor, reviewed_at = now() where id = v_change.id;
  insert into public.audit_logs (actor_id, action, target_type, target_id, before_data, after_data)
  values (p_actor, 'placement_change_published', 'internship_listing', v_listing.id, v_before, v_allowed);
end;
$$;

-- Save settings and rotate the single published record atomically.
create or replace function public.admin_save_site_settings(p_actor uuid, p_data jsonb, p_status text)
returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_id uuid;
begin
  if not exists (select 1 from public.profiles where id = p_actor and role = 'platformAdmin' and status = 'active') then
    raise exception using errcode = '42501', message = 'Active administrator required';
  end if;
  if jsonb_typeof(p_data) <> 'object' or p_status not in ('draft', 'published', 'archived') then
    raise exception using errcode = '22023', message = 'Invalid site settings';
  end if;
  perform pg_advisory_xact_lock(hashtext('internshipnodes_site_settings_publish'));
  if p_status = 'published' then
    update public.site_settings set status = 'archived' where status = 'published';
  end if;
  insert into public.site_settings(data, status, updated_by)
  values (p_data, p_status, p_actor)
  returning id into v_id;
  insert into public.audit_logs(actor_id, action, target_type, target_id, after_data)
  values (p_actor, 'site_settings_saved', 'site_settings', v_id, jsonb_build_object('status', p_status));
  return v_id;
end;
$$;

revoke all on function public.admin_save_site_settings(uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.admin_save_site_settings(uuid, jsonb, text) to service_role;

revoke all on function public.admin_review_application(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.admin_review_placement_request(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.admin_publish_placement_request(uuid, uuid) from public, anon, authenticated;
revoke all on function public.admin_publish_placement_change_request(uuid, uuid) from public, anon, authenticated;
grant execute on function public.admin_review_application(uuid, uuid, text, text) to service_role;
grant execute on function public.admin_review_placement_request(uuid, uuid, text, text) to service_role;
grant execute on function public.admin_publish_placement_request(uuid, uuid) to service_role;
grant execute on function public.admin_publish_placement_change_request(uuid, uuid) to service_role;

commit;
