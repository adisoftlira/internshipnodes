begin;

-- Phase 2: institution-configurable supervision, competency and assessment workspace.
alter table public.coordinator_visits
  add column if not exists meeting_method text not null default 'physical' check (meeting_method in ('physical', 'virtual')),
  add column if not exists location text,
  add column if not exists participants text,
  add column if not exists discussion_notes text,
  add column if not exists observations text,
  add column if not exists student_progress text,
  add column if not exists challenges_identified text,
  add column if not exists recommendations text,
  add column if not exists follow_up_actions text,
  add column if not exists responsible_person text,
  add column if not exists follow_up_date date;

create table if not exists public.supervision_configurations (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  programme_key text,
  frequency_days integer not null default 30 check (frequency_days between 1 and 365),
  required_reports text[] not null default array['daily','weekly','visit']::text[],
  approval_workflow text not null default 'hostAndCoordinator' check (approval_workflow in ('hostSupervisor','hostAndCoordinator')),
  reporting_requirements jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists supervision_configurations_scope_idx on public.supervision_configurations (institution_id, coalesce(programme_key, '')) where active;

create table if not exists public.competency_frameworks (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  programme_key text,
  name text not null check (length(btrim(name)) between 2 and 180),
  description text,
  active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.competencies (
  id uuid primary key default gen_random_uuid(),
  framework_id uuid not null references public.competency_frameworks(id) on delete cascade,
  code text not null check (length(btrim(code)) between 1 and 40),
  name text not null check (length(btrim(name)) between 2 and 180),
  assessment_criteria text not null check (length(btrim(assessment_criteria)) between 2 and 5000),
  expected_proficiency text not null default 'Developing' check (length(btrim(expected_proficiency)) between 2 and 80),
  sort_order integer not null default 0 check (sort_order between 0 and 10000),
  active boolean not null default true,
  unique (framework_id, code)
);
create table if not exists public.placement_competencies (
  id uuid primary key default gen_random_uuid(),
  placement_id uuid not null references public.placements(id) on delete cascade,
  competency_id uuid not null references public.competencies(id) on delete cascade,
  target_level text,
  progress_note text,
  status text not null default 'not_started' check (status in ('not_started','developing','achieved','needs_support')),
  unique (placement_id, competency_id)
);
create table if not exists public.competency_assessments (
  id uuid primary key default gen_random_uuid(),
  placement_competency_id uuid not null references public.placement_competencies(id) on delete cascade,
  assessor_id uuid not null references public.profiles(id) on delete restrict,
  assessor_role text not null check (assessor_role in ('hostSupervisor','universityCoordinator')),
  rating numeric(5,2) not null check (rating between 0 and 100),
  evidence text not null check (length(btrim(evidence)) between 2 and 5000),
  comment text,
  status text not null default 'draft' check (status in ('draft','submitted','finalised')),
  submitted_at timestamptz,
  finalised_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.assessment_rubrics (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  programme_key text,
  name text not null check (length(btrim(name)) between 2 and 180),
  assessment_period text not null default 'placement',
  scoring_scale jsonb not null default '{"min":0,"max":100}'::jsonb,
  recommendation_options text[] not null default array['pass','conditional','fail']::text[],
  version integer not null default 1 check (version > 0),
  active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.assessment_criteria (
  id uuid primary key default gen_random_uuid(),
  rubric_id uuid not null references public.assessment_rubrics(id) on delete cascade,
  name text not null check (length(btrim(name)) between 2 and 180),
  description text not null check (length(btrim(description)) between 2 and 5000),
  weight numeric(6,3) not null check (weight > 0 and weight <= 100),
  max_score numeric(6,2) not null default 100 check (max_score > 0 and max_score <= 1000),
  sort_order integer not null default 0 check (sort_order >= 0),
  unique (rubric_id, name)
);
create table if not exists public.placement_assessments (
  id uuid primary key default gen_random_uuid(),
  placement_id uuid not null references public.placements(id) on delete restrict,
  rubric_id uuid not null references public.assessment_rubrics(id) on delete restrict,
  assessor_id uuid not null references public.profiles(id) on delete restrict,
  assessor_role text not null check (assessor_role in ('hostSupervisor','universityCoordinator')),
  assessment_period text not null,
  status text not null default 'draft' check (status in ('draft','submitted','finalised')),
  overall_score numeric(7,2) check (overall_score between 0 and 100),
  final_recommendation text,
  comments text,
  submitted_at timestamptz,
  finalised_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (placement_id, rubric_id, assessor_id, assessment_period)
);
create table if not exists public.placement_assessment_scores (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid not null references public.placement_assessments(id) on delete cascade,
  criterion_id uuid not null references public.assessment_criteria(id) on delete restrict,
  score numeric(7,2) not null check (score >= 0),
  comment text,
  unique (assessment_id, criterion_id)
);

create index if not exists supervision_visits_follow_up_idx on public.coordinator_visits (institution_id, follow_up_date);
create index if not exists competency_assessments_status_idx on public.competency_assessments (assessor_id, status);
create index if not exists placement_assessments_scope_idx on public.placement_assessments (placement_id, status);

create trigger supervision_configurations_updated_at before update on public.supervision_configurations for each row execute function public.set_updated_at();
create trigger competency_frameworks_updated_at before update on public.competency_frameworks for each row execute function public.set_updated_at();
create trigger competency_assessments_updated_at before update on public.competency_assessments for each row execute function public.set_updated_at();
create trigger assessment_rubrics_updated_at before update on public.assessment_rubrics for each row execute function public.set_updated_at();
create trigger placement_assessments_updated_at before update on public.placement_assessments for each row execute function public.set_updated_at();

alter table public.supervision_configurations enable row level security;
alter table public.competency_frameworks enable row level security;
alter table public.competencies enable row level security;
alter table public.placement_competencies enable row level security;
alter table public.competency_assessments enable row level security;
alter table public.assessment_rubrics enable row level security;
alter table public.assessment_criteria enable row level security;
alter table public.placement_assessments enable row level security;
alter table public.placement_assessment_scores enable row level security;

grant select on public.supervision_configurations, public.competency_frameworks, public.competencies, public.placement_competencies, public.competency_assessments, public.assessment_rubrics, public.assessment_criteria, public.placement_assessments, public.placement_assessment_scores to authenticated;

create policy supervision_configuration_institution_select on public.supervision_configurations for select to authenticated using (public.is_platform_admin() or exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active' and p.institution_id = supervision_configurations.institution_id));
create policy competency_framework_institution_select on public.competency_frameworks for select to authenticated using (public.is_platform_admin() or exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active' and p.institution_id = competency_frameworks.institution_id));
create policy competency_related_select on public.competencies for select to authenticated using (public.is_platform_admin() or exists (select 1 from public.competency_frameworks f join public.profiles p on p.institution_id = f.institution_id where f.id = competencies.framework_id and p.id = auth.uid() and p.status = 'active'));
create policy placement_competency_related_select on public.placement_competencies for select to authenticated using (public.is_platform_admin() or exists (select 1 from public.placements p where p.id = placement_id and (p.student_id = auth.uid() or p.supervisor_id = auth.uid() or exists (select 1 from public.profiles c where c.id = auth.uid() and c.role = 'universityCoordinator' and c.status = 'active' and c.institution_id = p.institution_id))));
create policy competency_assessment_related_select on public.competency_assessments for select to authenticated using (public.is_platform_admin() or assessor_id = auth.uid() or exists (select 1 from public.placement_competencies pc join public.placements p on p.id = pc.placement_id where pc.id = placement_competency_id and (p.student_id = auth.uid() or p.supervisor_id = auth.uid() or exists (select 1 from public.profiles c where c.id = auth.uid() and c.role = 'universityCoordinator' and c.institution_id = p.institution_id))));
create policy assessment_rubric_institution_select on public.assessment_rubrics for select to authenticated using (public.is_platform_admin() or exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active' and p.institution_id = assessment_rubrics.institution_id));
create policy assessment_criteria_related_select on public.assessment_criteria for select to authenticated using (public.is_platform_admin() or exists (select 1 from public.assessment_rubrics r join public.profiles p on p.institution_id = r.institution_id where r.id = assessment_criteria.rubric_id and p.id = auth.uid() and p.status = 'active'));
create policy placement_assessment_related_select on public.placement_assessments for select to authenticated using (public.is_platform_admin() or assessor_id = auth.uid() or exists (select 1 from public.placements p where p.id = placement_id and (p.student_id = auth.uid() or p.supervisor_id = auth.uid() or exists (select 1 from public.profiles c where c.id = auth.uid() and c.role = 'universityCoordinator' and c.status = 'active' and c.institution_id = p.institution_id))));
create policy placement_assessment_scores_related_select on public.placement_assessment_scores for select to authenticated using (public.is_platform_admin() or exists (select 1 from public.placement_assessments a where a.id = assessment_id and (a.assessor_id = auth.uid() or exists (select 1 from public.placements p join public.profiles c on c.institution_id = p.institution_id where p.id = a.placement_id and (p.student_id = auth.uid() or p.supervisor_id = auth.uid() or (c.id = auth.uid() and c.role = 'universityCoordinator' and c.status = 'active'))))));

-- All writes are server-authorized. Finalised records are immutable at the database boundary as well as in the API.
revoke insert, update, delete on public.supervision_configurations, public.competency_frameworks, public.competencies, public.placement_competencies, public.competency_assessments, public.assessment_rubrics, public.assessment_criteria, public.placement_assessments, public.placement_assessment_scores from authenticated;
revoke update, delete on public.coordinator_visits from authenticated;

create or replace function public.prevent_finalised_assessment_mutation() returns trigger language plpgsql as $$
begin
  if old.status = 'finalised' then raise exception 'Finalised assessment records are immutable'; end if;
  return new;
end;
$$;
create trigger competency_assessments_finalised_guard before update on public.competency_assessments for each row execute function public.prevent_finalised_assessment_mutation();
create trigger placement_assessments_finalised_guard before update on public.placement_assessments for each row execute function public.prevent_finalised_assessment_mutation();

commit;
