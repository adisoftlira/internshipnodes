begin;

create table public.student_saved_placements (
  student_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  internship_id uuid not null references public.internship_listings(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (student_id, internship_id)
);

create index student_saved_placements_student_created_idx
  on public.student_saved_placements (student_id, created_at desc);

alter table public.student_saved_placements enable row level security;

create policy student_saved_placements_select_own_active_student
  on public.student_saved_placements for select to authenticated
  using (
    student_id = (select auth.uid())
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid())
        and p.role = 'student'
        and p.status = 'active'
    )
  );

create policy student_saved_placements_insert_own_active_student
  on public.student_saved_placements for insert to authenticated
  with check (
    student_id = (select auth.uid())
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid())
        and p.role = 'student'
        and p.status = 'active'
    )
    and exists (
      select 1 from public.internship_listings l
      where l.id = internship_id
        and l.status = 'published'
    )
  );

create policy student_saved_placements_delete_own_active_student
  on public.student_saved_placements for delete to authenticated
  using (
    student_id = (select auth.uid())
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid())
        and p.role = 'student'
        and p.status = 'active'
    )
  );

revoke all privileges on public.student_saved_placements from anon, authenticated;
grant select (student_id, internship_id, created_at), insert (internship_id), delete
  on public.student_saved_placements to authenticated;

commit;
