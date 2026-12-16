begin;

-- Correct tenant reassignment protection. The USING clause limits the old row;
-- WITH CHECK must independently limit the proposed new row.
drop policy if exists organization_media_owner_update on public.organization_media;
create policy organization_media_owner_update on public.organization_media
  for update to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.status = 'active'
        and p.role = 'hostSupervisor'
        and p.organization_id = organization_media.organization_id
    )
    or public.is_platform_admin()
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.status = 'active'
        and p.role = 'hostSupervisor'
        and p.organization_id = organization_media.organization_id
    )
    or public.is_platform_admin()
  );

drop policy if exists institution_media_manager_update on public.institution_media;
create policy institution_media_manager_update on public.institution_media
  for update to authenticated
  using (
    public.is_platform_admin()
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.status = 'active'
        and p.role in ('institutionAdmin', 'universityCoordinator')
        and p.institution_id = institution_media.institution_id
    )
  )
  with check (
    public.is_platform_admin()
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.status = 'active'
        and p.role in ('institutionAdmin', 'universityCoordinator')
        and p.institution_id = institution_media.institution_id
    )
  );

-- Direct clients do not write metadata tables; the server API performs the
-- authenticated checks and uses service_role for its controlled writes. Keep
-- SELECT grants because existing RLS-scoped reads remain supported, and do
-- not change public-schema default privileges.
revoke insert, update, delete, truncate on table
  public.organization_media,
  public.institution_media,
  public.profile_files,
  public.logbook_attachments,
  public.media_assets
from anon, authenticated;

drop policy if exists files_owner_select on public.profile_files;
create policy files_owner_select on public.profile_files
  for select to authenticated
  using (
    profile_id = auth.uid()
    or public.is_platform_admin()
    or (
      kind = 'cv'
      and exists (
        select 1 from public.placements p
        where p.student_id = profile_id
          and p.supervisor_id = auth.uid()
      )
    )
  );

drop policy if exists files_owner_insert on public.profile_files;
create policy files_owner_insert on public.profile_files
  for insert to authenticated
  with check (
    profile_id = auth.uid()
    and object_key ~ ('^profiles/' || auth.uid()::text || '/[0-9a-f-]+/[0-9a-f-]+\.(pdf|jpg|jpeg|png|webp)$')
  );

drop policy if exists attachments_student_insert on public.logbook_attachments;
create policy attachments_student_insert on public.logbook_attachments
  for insert to authenticated
  with check (
    exists (
      select 1 from public.logbook_entries e
      where e.id = entry_id and e.student_id = auth.uid()
    )
    and object_key ~ ('^logbook/' || auth.uid()::text || '/[0-9a-f-]+/[0-9a-f-]+\.(jpg|jpeg|png|webp|gif|pdf)$')
  );

comment on policy files_owner_select on public.profile_files is
  'Owners and platform admins may read all own/admin files; assigned hosts may read CVs only.';
comment on policy files_owner_insert on public.profile_files is
  'Profile file rows must be owned by the caller and use that caller''s private R2 prefix.';
comment on policy attachments_student_insert on public.logbook_attachments is
  'Logbook attachment rows must be owned by a student entry and use that student''s private R2 prefix.';

commit;
