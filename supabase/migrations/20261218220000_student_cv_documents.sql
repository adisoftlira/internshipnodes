begin;

create table public.student_cv_documents (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 120),
  status text not null default 'draft' check (status in ('draft', 'ready', 'archived')),
  content jsonb not null default jsonb_build_object(
    'personalDetails', '{}'::jsonb,
    'professionalProfile', '{}'::jsonb,
    'education', '[]'::jsonb,
    'workExperience', '[]'::jsonb,
    'skills', '[]'::jsonb,
    'projects', '[]'::jsonb,
    'certifications', '[]'::jsonb,
    'awards', '[]'::jsonb,
    'volunteering', '[]'::jsonb,
    'extracurriculars', '[]'::jsonb,
    'references', '[]'::jsonb
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint student_cv_documents_content_shape_check check (
    jsonb_typeof(content) = 'object'
    and jsonb_typeof(content -> 'personalDetails') = 'object'
    and jsonb_typeof(content -> 'professionalProfile') = 'object'
    and jsonb_typeof(content -> 'education') = 'array'
    and jsonb_typeof(content -> 'workExperience') = 'array'
    and jsonb_typeof(content -> 'skills') = 'array'
    and jsonb_typeof(content -> 'projects') = 'array'
    and jsonb_typeof(content -> 'certifications') = 'array'
    and (content ? 'awards' = false or jsonb_typeof(content -> 'awards') = 'array')
    and (content ? 'volunteering' = false or jsonb_typeof(content -> 'volunteering') = 'array')
    and (content ? 'extracurriculars' = false or jsonb_typeof(content -> 'extracurriculars') = 'array')
    and jsonb_typeof(content -> 'references') = 'array'
  )
);

create index student_cv_documents_owner_updated_idx
  on public.student_cv_documents (student_id, updated_at desc);

create trigger student_cv_documents_set_updated_at
  before update on public.student_cv_documents
  for each row execute function public.set_updated_at();

alter table public.student_cv_documents enable row level security;

create policy student_cv_documents_select_own_active_student
  on public.student_cv_documents for select to authenticated
  using (
    student_id = (select auth.uid())
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid())
        and p.role = 'student'
        and p.status = 'active'
    )
  );

create policy student_cv_documents_insert_own_active_student
  on public.student_cv_documents for insert to authenticated
  with check (
    student_id = (select auth.uid())
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid())
        and p.role = 'student'
        and p.status = 'active'
    )
  );

create policy student_cv_documents_update_own_active_student
  on public.student_cv_documents for update to authenticated
  using (
    student_id = (select auth.uid())
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid())
        and p.role = 'student'
        and p.status = 'active'
    )
  )
  with check (
    student_id = (select auth.uid())
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid())
        and p.role = 'student'
        and p.status = 'active'
    )
  );

create policy student_cv_documents_delete_own_active_student
  on public.student_cv_documents for delete to authenticated
  using (
    student_id = (select auth.uid())
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid())
        and p.role = 'student'
        and p.status = 'active'
    )
  );

revoke all privileges on public.student_cv_documents from anon, authenticated;
grant select (id, student_id, title, status, content, created_at, updated_at)
  on public.student_cv_documents to authenticated;
grant insert (title, content)
  on public.student_cv_documents to authenticated;
grant update (title)
  on public.student_cv_documents to authenticated;
grant delete on public.student_cv_documents to authenticated;

commit;
