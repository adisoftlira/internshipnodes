begin;

create extension if not exists pgcrypto;

-- PostgreSQL 17 has jsonb_object_keys(), not jsonb_object_length().
-- Keep the approved 1..30-key constraint while counting object keys portably.
create or replace function public.jsonb_object_key_count(value jsonb)
returns integer
language sql
immutable
strict
set search_path = pg_catalog
as $$
  select case
    when pg_catalog.jsonb_typeof(value) = 'object'
      then (select count(*)::integer from pg_catalog.jsonb_object_keys(value))
    else 0
  end;
$$;

-- Shared timestamp and authorization helpers. These functions are deliberately
-- small and use a fixed search_path because they are referenced by RLS.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 2 and 180),
  type text not null default 'other' check (length(btrim(type)) between 2 and 80),
  town text not null check (length(btrim(town)) between 2 and 100),
  region text not null check (region in ('Central', 'Eastern', 'Northern', 'Western')),
  address text,
  description text,
  website text check (website is null or website ~ '^https://[^[:space:]]+$'),
  official_phone text,
  registration_number text,
  contact_email text,
  status text not null default 'pending' check (status in ('pending', 'verified', 'rejected', 'archived')),
  verification_note text,
  verified_at timestamptz,
  verified_by uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.institutions (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 2 and 180),
  type text not null default 'other' check (length(btrim(type)) between 2 and 80),
  town text not null check (length(btrim(town)) between 2 and 100),
  region text not null check (region in ('Central', 'Eastern', 'Northern', 'Western')),
  address text,
  description text,
  website text check (website is null or website ~ '^https://[^[:space:]]+$'),
  contact_email text,
  official_email text,
  accreditation_details text,
  status text not null default 'pending' check (status in ('pending', 'verified', 'rejected', 'archived')),
  verification_note text,
  verified_at timestamptz,
  verified_by uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null check (length(btrim(email)) between 3 and 320),
  display_name text not null check (length(btrim(display_name)) between 1 and 120),
  phone text,
  town text,
  region text check (region is null or region in ('Central', 'Eastern', 'Northern', 'Western')),
  position text,
  contact_email text,
  role text not null default 'student' check (role in ('student', 'hostSupervisor', 'universityCoordinator', 'platformAdmin')),
  status text not null default 'pending' check (status in ('active', 'suspended', 'pending', 'rejected')),
  organization_id uuid references public.organizations(id) on delete restrict,
  institution_id uuid references public.institutions(id) on delete restrict,
  course text,
  study_year text,
  graduation_year text,
  skills_and_interests text,
  preferred_internship_field text,
  preferred_internship_location text,
  organization_type text,
  organization_address text,
  organization_description text,
  organization_website text,
  organization_official_phone text,
  organization_registration_number text,
  interns_per_cycle text,
  named_supervisors_available text,
  placement_areas text,
  institution_type text,
  institution_address text,
  department text,
  institution_website text,
  official_institutional_email text,
  accreditation_details text,
  faculties_participating text,
  students_expected_on_placement text,
  terms_accepted_at timestamptz,
  privacy_accepted_at timestamptz,
  terms_version text,
  privacy_version text,
  directory_visible boolean not null default false,
  protected_admin boolean not null default false,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (not (role = 'hostSupervisor' and organization_id is null and status = 'active')),
  check (not (role = 'universityCoordinator' and institution_id is null and status = 'active')),
  check (role <> 'platformAdmin' or protected_admin = true)
);

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'platformAdmin'
      and status = 'active'
  );
$$;

create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and status = 'active'
  );
$$;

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
begin
  insert into public.profiles (
    id, email, display_name, phone, town, region, role, status,
    course, study_year, graduation_year, skills_and_interests,
    position, contact_email, organization_type, organization_address,
    organization_description, organization_website, organization_official_phone,
    organization_registration_number, interns_per_cycle, named_supervisors_available,
    placement_areas, institution_type, institution_address, department,
    institution_website, official_institutional_email, accreditation_details,
    faculties_participating, students_expected_on_placement,
    terms_accepted_at, privacy_accepted_at, terms_version, privacy_version
  ) values (
    new.id,
    lower(new.email),
    left(coalesce(nullif(btrim(metadata ->> 'display_name'), ''), split_part(new.email, '@', 1)), 120),
    nullif(left(btrim(metadata ->> 'phone'), 40), ''),
    nullif(left(btrim(metadata ->> 'town'), 100), ''),
    case when metadata ->> 'region' in ('Central', 'Eastern', 'Northern', 'Western') then metadata ->> 'region' else null end,
    safe_role,
    'pending',
    nullif(left(btrim(metadata ->> 'course'), 180), ''),
    nullif(left(btrim(metadata ->> 'study_year'), 40), ''),
    nullif(left(btrim(metadata ->> 'graduation_year'), 10), ''),
    nullif(left(btrim(metadata ->> 'skills_and_interests'), 2000), ''),
    nullif(left(btrim(metadata ->> 'position'), 120), ''),
    nullif(lower(btrim(metadata ->> 'contact_email')), ''),
    nullif(left(btrim(metadata ->> 'organization_type'), 80), ''),
    nullif(left(btrim(metadata ->> 'organization_address'), 300), ''),
    nullif(left(btrim(metadata ->> 'organization_description'), 2000), ''),
    nullif(left(btrim(metadata ->> 'organization_website'), 400), ''),
    nullif(left(btrim(metadata ->> 'organization_official_phone'), 40), ''),
    nullif(left(btrim(metadata ->> 'organization_registration_number'), 120), ''),
    nullif(left(btrim(metadata ->> 'interns_per_cycle'), 40), ''),
    nullif(left(btrim(metadata ->> 'named_supervisors_available'), 40), ''),
    nullif(left(btrim(metadata ->> 'placement_areas'), 1000), ''),
    nullif(left(btrim(metadata ->> 'institution_type'), 80), ''),
    nullif(left(btrim(metadata ->> 'institution_address'), 300), ''),
    nullif(left(btrim(metadata ->> 'department'), 180), ''),
    nullif(left(btrim(metadata ->> 'institution_website'), 400), ''),
    nullif(lower(btrim(metadata ->> 'official_institutional_email')), ''),
    nullif(left(btrim(metadata ->> 'accreditation_details'), 2000), ''),
    nullif(left(btrim(metadata ->> 'faculties_participating'), 2000), ''),
    nullif(left(btrim(metadata ->> 'students_expected_on_placement'), 40), ''),
    case when accepted_terms then now() else null end,
    case when accepted_privacy then now() else null end,
    'phase-2',
    'phase-2'
  ) on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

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
    if auth.uid() = old.id or (not public.is_platform_admin() and auth.role() <> 'service_role') then
      raise exception 'Profile privileges and affiliations require a trusted server operation';
    end if;
  end if;
  if new.role = 'platformAdmin' and new.protected_admin is not true then
    raise exception 'Platform administrators must be operator-managed';
  end if;
  return new;
end;
$$;

create trigger protect_profile_privileges_before_update
  before update on public.profiles
  for each row execute function public.protect_profile_privileges();

create table public.internship_listings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  institution_id uuid references public.institutions(id) on delete set null,
  title text not null check (length(btrim(title)) between 3 and 180),
  role text not null check (length(btrim(role)) between 2 and 180),
  discipline text,
  town text not null check (length(btrim(town)) between 2 and 100),
  district text,
  region text not null check (region in ('Central', 'Eastern', 'Northern', 'Western')),
  slots_total integer not null check (slots_total > 0 and slots_total <= 1000),
  slots_available integer not null check (slots_available >= 0 and slots_available <= slots_total),
  support text,
  stipend text,
  duration_weeks integer check (duration_weeks is null or duration_weeks between 1 and 104),
  application_deadline timestamptz,
  expected_start_date date,
  expected_end_date date,
  supervisor_name text,
  coordinator_visit_week text,
  coordinator_visit_purpose text,
  description text not null check (length(btrim(description)) between 10 and 10000),
  requirements text,
  application_instructions text,
  featured boolean not null default false,
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  published_at timestamptz,
  published_by uuid references auth.users(id) on delete set null,
  archived_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (expected_end_date is null or expected_start_date is null or expected_end_date >= expected_start_date),
  check (status <> 'published' or published_at is not null)
);

create table public.placement_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  submitted_by uuid not null references auth.users(id) on delete restrict,
  title_or_field text not null check (length(btrim(title_or_field)) between 3 and 180),
  interns_required integer not null check (interns_required between 1 and 1000),
  required_programs_skills text,
  town text not null check (length(btrim(town)) between 2 and 100),
  region text not null check (region in ('Central', 'Eastern', 'Northern', 'Western')),
  duration_weeks integer not null check (duration_weeks between 1 and 104),
  expected_start_date date,
  application_deadline timestamptz,
  compensation text,
  supervisor_name text not null,
  supervisor_email text not null,
  supervisor_phone text,
  additional_requirements text,
  status text not null default 'pending' check (status in ('pending', 'underReview', 'changesRequested', 'rejected', 'approved', 'published')),
  review_note text,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  listing_id uuid references public.internship_listings(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.placement_change_requests (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.internship_listings(id) on delete restrict,
  organization_id uuid not null references public.organizations(id) on delete restrict,
  submitted_by uuid not null references auth.users(id) on delete restrict,
  changes jsonb not null check (jsonb_typeof(changes) = 'object' and public.jsonb_object_key_count(changes) between 1 and 30),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'published')),
  review_note text,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.applications (
  id uuid primary key default gen_random_uuid(),
  internship_id uuid not null references public.internship_listings(id) on delete restrict,
  student_id uuid not null references public.profiles(id) on delete restrict,
  status text not null default 'applied' check (status in ('applied', 'underReview', 'shortlisted', 'accepted', 'rejected', 'withdrawn')),
  submitted_at timestamptz not null default now(),
  withdrawn_at timestamptz,
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  decision_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (student_id, internship_id)
);

create table public.placements (
  id uuid primary key default gen_random_uuid(),
  application_id uuid unique references public.applications(id) on delete restrict,
  student_id uuid not null references public.profiles(id) on delete restrict,
  internship_id uuid not null references public.internship_listings(id) on delete restrict,
  organization_id uuid not null references public.organizations(id) on delete restrict,
  supervisor_id uuid references public.profiles(id) on delete set null,
  institution_id uuid references public.institutions(id) on delete set null,
  start_date date,
  end_date date,
  status text not null default 'active' check (status in ('active', 'completed', 'cancelled', 'archived')),
  assigned_at timestamptz not null default now(),
  completed_at timestamptz,
  archived_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date is null or start_date is null or end_date >= start_date)
);

create table public.logbook_entries (
  id uuid primary key default gen_random_uuid(),
  placement_id uuid not null references public.placements(id) on delete restrict,
  student_id uuid not null references public.profiles(id) on delete restrict,
  week integer not null check (week between 1 and 104),
  date_start date,
  date_end date,
  hours numeric(6,2) not null default 0 check (hours between 0 and 168),
  topic text not null check (length(btrim(topic)) between 2 and 180),
  theory text,
  tasks text not null check (length(btrim(tasks)) between 2 and 10000),
  result text,
  challenges text,
  lessons text,
  notes text,
  status text not null default 'draft' check (status in ('draft', 'pending', 'returned', 'signed')),
  submitted_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  review_note text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (date_end is null or date_start is null or date_end >= date_start),
  unique (placement_id, week)
);

create table public.logbook_reviews (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references public.logbook_entries(id) on delete restrict,
  reviewer_id uuid not null references public.profiles(id) on delete restrict,
  decision text not null check (decision in ('signed', 'returned')),
  note text,
  created_at timestamptz not null default now()
);

create table public.student_skills (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete restrict,
  skill_key text not null check (length(btrim(skill_key)) between 2 and 120),
  name text not null check (length(btrim(name)) between 2 and 160),
  practice_percent integer not null default 0 check (practice_percent between 0 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (student_id, skill_key)
);

create table public.skill_endorsements (
  id uuid primary key default gen_random_uuid(),
  skill_id uuid not null references public.student_skills(id) on delete restrict,
  placement_id uuid not null references public.placements(id) on delete restrict,
  student_id uuid not null references public.profiles(id) on delete restrict,
  supervisor_id uuid not null references public.profiles(id) on delete restrict,
  note text not null check (length(btrim(note)) between 2 and 2000),
  created_at timestamptz not null default now(),
  unique (skill_id, placement_id, supervisor_id)
);

create table public.coordinator_visits (
  id uuid primary key default gen_random_uuid(),
  placement_id uuid not null references public.placements(id) on delete restrict,
  institution_id uuid not null references public.institutions(id) on delete restrict,
  coordinator_id uuid not null references public.profiles(id) on delete restrict,
  visit_at timestamptz not null,
  purpose text not null check (length(btrim(purpose)) between 2 and 1000),
  notes text,
  status text not null default 'planned' check (status in ('planned', 'completed', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  type text not null check (length(btrim(type)) between 2 and 80),
  title text not null check (length(btrim(title)) between 1 and 180),
  message text not null check (length(btrim(message)) between 1 and 4000),
  href text,
  read_at timestamptz,
  dedupe_key text,
  created_at timestamptz not null default now()
);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 2 and 180),
  start_at timestamptz not null,
  venue text not null check (length(btrim(venue)) between 2 and 240),
  category text not null check (length(btrim(category)) between 2 and 80),
  description text,
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  published_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.resources (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 2 and 180),
  body text not null,
  category text,
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  published_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.faqs (
  id uuid primary key default gen_random_uuid(),
  question text not null check (length(btrim(question)) between 3 and 300),
  answer text not null,
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  published_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.templates (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 2 and 180),
  body text not null,
  category text,
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  published_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.news (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 2 and 240),
  body text not null,
  category text,
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  published_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.testimonials (
  id uuid primary key default gen_random_uuid(),
  quote text not null check (length(btrim(quote)) between 3 and 2000),
  author text not null check (length(btrim(author)) between 2 and 160),
  organization text,
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  published_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.site_pages (
  key text primary key check (key in ('home', 'about', 'contact', 'terms', 'privacy', 'cv', 'report')),
  eyebrow text,
  title text not null check (length(btrim(title)) between 1 and 240),
  description text,
  body text,
  sections jsonb not null default '[]'::jsonb check (jsonb_typeof(sections) = 'array'),
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.site_settings (
  id uuid primary key default gen_random_uuid(),
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index one_published_site_settings on public.site_settings (status) where status = 'published';

create table public.enquiries (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('contact', 'partnership', 'support', 'other')),
  name text not null check (length(btrim(name)) between 2 and 160),
  email text not null check (length(btrim(email)) between 3 and 320),
  institution text,
  town text,
  interest text,
  message text not null check (length(btrim(message)) between 2 and 5000),
  status text not null default 'new' check (status in ('new', 'inProgress', 'resolved', 'closed')),
  resolved_by uuid references auth.users(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.support_conversations (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references public.profiles(id) on delete restrict,
  subject text not null check (length(btrim(subject)) between 2 and 240),
  status text not null default 'open' check (status in ('open', 'waitingForHost', 'waitingForAdmin', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.support_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.support_conversations(id) on delete restrict,
  sender_id uuid not null references public.profiles(id) on delete restrict,
  sender_role text not null check (sender_role in ('hostSupervisor', 'platformAdmin')),
  message text not null check (length(btrim(message)) between 1 and 5000),
  created_at timestamptz not null default now()
);

create table public.content_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references public.profiles(id) on delete set null,
  reporter_email text,
  target_type text not null check (target_type in ('internship', 'organization', 'institution', 'content')),
  target_id uuid not null,
  reason text not null check (length(btrim(reason)) between 2 and 160),
  details text,
  status text not null default 'new' check (status in ('new', 'underReview', 'dismissed', 'actionTaken')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  action text not null check (length(btrim(action)) between 2 and 120),
  target_type text not null check (length(btrim(target_type)) between 2 and 120),
  target_id uuid,
  before_data jsonb,
  after_data jsonb,
  request_id text,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now()
);

create table public.weekly_email_subscriptions (
  email text primary key check (email = lower(email) and length(email) between 3 and 320),
  status text not null default 'active' check (status in ('active', 'unsubscribed')),
  confirmed_at timestamptz,
  unsubscribed_at timestamptz,
  source text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.profile_files (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete restrict,
  kind text not null check (kind in ('cv', 'verificationDocument')),
  object_key text not null unique,
  original_name text not null check (length(btrim(original_name)) between 1 and 255),
  content_type text not null check (length(btrim(content_type)) between 3 and 120),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  checksum text,
  active boolean not null default true,
  uploaded_at timestamptz not null default now()
);

create table public.logbook_attachments (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references public.logbook_entries(id) on delete restrict,
  object_key text not null unique,
  original_name text not null check (length(btrim(original_name)) between 1 and 255),
  content_type text not null check (length(btrim(content_type)) between 3 and 120),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  active boolean not null default true,
  uploaded_at timestamptz not null default now()
);

create table public.assessments (
  id uuid primary key default gen_random_uuid(),
  placement_id uuid not null references public.placements(id) on delete restrict,
  student_id uuid not null references public.profiles(id) on delete restrict,
  assessor_id uuid references public.profiles(id) on delete set null,
  assessor_role text not null check (assessor_role in ('hostSupervisor', 'universityCoordinator', 'platformAdmin')),
  title text not null check (length(btrim(title)) between 2 and 180),
  due_date date,
  status text not null default 'pending' check (status in ('pending', 'submitted', 'signed', 'completed', 'returned')),
  score numeric(6,2) check (score is null or score between 0 and 100),
  feedback text,
  submitted_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Updated-at triggers are applied uniformly to mutable application records.
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'organizations', 'institutions', 'profiles', 'internship_listings',
    'placement_requests', 'placement_change_requests', 'applications',
    'placements', 'logbook_entries', 'student_skills', 'coordinator_visits',
    'events', 'resources', 'faqs', 'templates', 'news', 'testimonials',
    'site_pages', 'site_settings', 'enquiries', 'support_conversations',
    'content_reports', 'weekly_email_subscriptions', 'assessments'
  ] loop
    execute format('create trigger %I_updated_at before update on public.%I for each row execute function public.set_updated_at()', table_name, table_name);
  end loop;
end;
$$;

-- Ownership and query indexes.
create index organizations_status_region_idx on public.organizations (status, region, town);
create index institutions_status_region_idx on public.institutions (status, region, town);
create index profiles_role_status_created_idx on public.profiles (role, status, created_at desc);
create index profiles_organization_status_idx on public.profiles (organization_id, status);
create index profiles_institution_status_idx on public.profiles (institution_id, status);
create index profiles_directory_visible_idx on public.profiles (directory_visible) where directory_visible = true;
create index listings_public_filter_idx on public.internship_listings (status, region, town, application_deadline);
create index listings_organization_status_idx on public.internship_listings (organization_id, status);
create index listings_deadline_idx on public.internship_listings (application_deadline) where status = 'published';
create index placement_requests_org_status_idx on public.placement_requests (organization_id, status, created_at desc);
create index change_requests_listing_status_idx on public.placement_change_requests (listing_id, status, created_at desc);
create index applications_student_status_idx on public.applications (student_id, status, created_at desc);
create index applications_listing_status_idx on public.applications (internship_id, status, created_at desc);
create index placements_student_status_idx on public.placements (student_id, status);
create index placements_org_status_idx on public.placements (organization_id, status);
create index placements_supervisor_status_idx on public.placements (supervisor_id, status);
create index placements_institution_status_idx on public.placements (institution_id, status);
create index logbook_placement_week_idx on public.logbook_entries (placement_id, week);
create index logbook_student_created_idx on public.logbook_entries (student_id, created_at desc);
create index logbook_status_submitted_idx on public.logbook_entries (status, submitted_at);
create index skills_student_idx on public.student_skills (student_id, updated_at desc);
create index endorsements_placement_idx on public.skill_endorsements (placement_id, created_at desc);
create index visits_institution_date_idx on public.coordinator_visits (institution_id, visit_at);
create index notifications_recipient_idx on public.notifications (recipient_id, read_at, created_at desc);
create index content_reports_status_idx on public.content_reports (status, created_at desc);
create index support_host_updated_idx on public.support_conversations (host_id, updated_at desc);
create index support_messages_conversation_idx on public.support_messages (conversation_id, created_at);
create index audit_target_created_idx on public.audit_logs (target_type, target_id, created_at desc);
create index audit_actor_created_idx on public.audit_logs (actor_id, created_at desc);
create index files_profile_kind_idx on public.profile_files (profile_id, kind, active);
create index attachments_entry_idx on public.logbook_attachments (entry_id, active);
create index assessments_student_status_idx on public.assessments (student_id, status, due_date);

-- Safe public projections. These views intentionally omit contact details and review metadata.
create view public.public_organizations with (security_invoker = true) as
  select id, name, town, region, website, description
  from public.organizations
  where status = 'verified';

create view public.public_institutions with (security_invoker = true) as
  select id, name, town, region, website, description
  from public.institutions
  where status = 'verified';

create view public.public_internship_listings with (security_invoker = true) as
  select l.id, l.title, l.role, l.discipline, l.town, l.district, l.region,
         l.slots_available, l.support, l.stipend, l.duration_weeks,
         l.application_deadline, l.expected_start_date, l.expected_end_date,
         l.supervisor_name, l.description, l.requirements,
         l.application_instructions, l.featured, l.published_at,
         o.name as organization_name
  from public.internship_listings l
  join public.organizations o on o.id = l.organization_id
  where l.status = 'published' and o.status = 'verified';

create view public.public_site_pages with (security_invoker = true) as
  select key, eyebrow, title, description, body, sections
  from public.site_pages
  where status = 'published';

create view public.public_events with (security_invoker = true) as
  select id, title, start_at, venue, category, description
  from public.events
  where status = 'published';

-- RLS is enabled for every table exposed to the Supabase API.
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'organizations', 'institutions', 'profiles', 'internship_listings',
    'placement_requests', 'placement_change_requests', 'applications',
    'placements', 'logbook_entries', 'logbook_reviews', 'student_skills',
    'skill_endorsements', 'coordinator_visits', 'notifications', 'events',
    'resources', 'faqs', 'templates', 'news', 'testimonials', 'site_pages',
    'site_settings', 'enquiries', 'support_conversations', 'support_messages',
    'content_reports', 'audit_logs', 'weekly_email_subscriptions',
    'profile_files', 'logbook_attachments', 'assessments'
  ] loop
    execute format('alter table public.%I enable row level security', table_name);
  end loop;
end;
$$;

-- Public published reads. Base-table grants are narrowed by these policies.
create policy public_read_verified_organizations on public.organizations for select to anon, authenticated using (status = 'verified');
create policy public_read_verified_institutions on public.institutions for select to anon, authenticated using (status = 'verified');
create policy public_read_published_listings on public.internship_listings for select to anon, authenticated using (
  status = 'published' and exists (select 1 from public.organizations o where o.id = public.internship_listings.organization_id and o.status = 'verified')
);
create policy public_read_published_events on public.events for select to anon, authenticated using (status = 'published');
create policy public_read_published_resources on public.resources for select to anon, authenticated using (status = 'published');
create policy public_read_published_faqs on public.faqs for select to anon, authenticated using (status = 'published');
create policy public_read_published_templates on public.templates for select to anon, authenticated using (status = 'published');
create policy public_read_published_news on public.news for select to anon, authenticated using (status = 'published');
create policy public_read_published_testimonials on public.testimonials for select to anon, authenticated using (status = 'published');
create policy public_read_published_pages on public.site_pages for select to anon, authenticated using (status = 'published');
create policy public_read_published_settings on public.site_settings for select to anon, authenticated using (status = 'published');

-- Profiles: ordinary users can read/update their own non-privileged row; admins have full operational read/write.
create policy profiles_self_select on public.profiles for select to authenticated using (id = auth.uid() or public.is_platform_admin());
create policy profiles_self_update on public.profiles for update to authenticated using (id = auth.uid() or public.is_platform_admin()) with check (id = auth.uid() or public.is_platform_admin());
create policy profiles_admin_insert on public.profiles for insert to authenticated with check (public.is_platform_admin());
create policy profiles_admin_delete on public.profiles for delete to authenticated using (public.is_platform_admin());

-- Verified affiliations: pending records may be submitted by their creator, but only admins verify them.
create policy organizations_member_select on public.organizations for select to authenticated using (
  status = 'verified' or public.is_platform_admin() or exists (select 1 from public.profiles p where p.id = auth.uid() and p.organization_id = public.organizations.id)
);
create policy organizations_member_insert on public.organizations for insert to authenticated with check (created_by = auth.uid() and status = 'pending');
create policy organizations_admin_update on public.organizations for update to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy organizations_admin_delete on public.organizations for delete to authenticated using (public.is_platform_admin());
create policy institutions_member_select on public.institutions for select to authenticated using (
  status = 'verified' or public.is_platform_admin() or exists (select 1 from public.profiles p where p.id = auth.uid() and p.institution_id = public.institutions.id)
);
create policy institutions_member_insert on public.institutions for insert to authenticated with check (created_by = auth.uid() and status = 'pending');
create policy institutions_admin_update on public.institutions for update to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy institutions_admin_delete on public.institutions for delete to authenticated using (public.is_platform_admin());

-- Listings are admin-owned. Hosts submit requests instead of creating or publishing public listings.
create policy listings_owner_or_admin_select on public.internship_listings for select to authenticated using (
  public.is_platform_admin() or exists (select 1 from public.profiles p where p.id = auth.uid() and p.organization_id = public.internship_listings.organization_id)
  or (status = 'published' and exists (select 1 from public.organizations o where o.id = public.internship_listings.organization_id and o.status = 'verified'))
);
create policy listings_admin_insert on public.internship_listings for insert to authenticated with check (public.is_platform_admin());
create policy listings_admin_update on public.internship_listings for update to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy listings_admin_delete on public.internship_listings for delete to authenticated using (public.is_platform_admin());

create policy placement_requests_owner_or_admin_select on public.placement_requests for select to authenticated using (
  public.is_platform_admin() or exists (select 1 from public.profiles p where p.id = auth.uid() and p.organization_id = public.placement_requests.organization_id)
);
create policy placement_requests_owner_insert on public.placement_requests for insert to authenticated with check (
  submitted_by = auth.uid() and status = 'pending' and exists (select 1 from public.profiles p join public.organizations o on o.id = p.organization_id where p.id = auth.uid() and p.role = 'hostSupervisor' and p.status = 'active' and p.organization_id = public.placement_requests.organization_id and o.status = 'verified')
);
create policy placement_requests_owner_update on public.placement_requests for update to authenticated using (
  submitted_by = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.organization_id = public.placement_requests.organization_id) and status in ('pending', 'changesRequested')
) with check (submitted_by = auth.uid() and status in ('pending', 'changesRequested'));
create policy placement_requests_admin_update on public.placement_requests for update to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());

create policy change_requests_owner_or_admin_select on public.placement_change_requests for select to authenticated using (
  public.is_platform_admin() or exists (select 1 from public.profiles p where p.id = auth.uid() and p.organization_id = public.placement_change_requests.organization_id)
);
create policy change_requests_owner_insert on public.placement_change_requests for insert to authenticated with check (
  submitted_by = auth.uid() and status = 'pending' and exists (select 1 from public.profiles p join public.organizations o on o.id = p.organization_id join public.internship_listings l on l.id = public.placement_change_requests.listing_id and l.organization_id = p.organization_id where p.id = auth.uid() and p.role = 'hostSupervisor' and p.status = 'active' and p.organization_id = public.placement_change_requests.organization_id and o.status = 'verified')
);
create policy change_requests_admin_update on public.placement_change_requests for update to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());

create policy applications_owner_or_related_select on public.applications for select to authenticated using (
  public.is_platform_admin() or student_id = auth.uid() or exists (select 1 from public.profiles p join public.internship_listings l on l.organization_id = p.organization_id where p.id = auth.uid() and p.role = 'hostSupervisor' and l.id = internship_id) or exists (select 1 from public.profiles p join public.internship_listings l on l.institution_id = p.institution_id where p.id = auth.uid() and p.role = 'universityCoordinator' and l.id = internship_id)
);
create policy applications_student_insert on public.applications for insert to authenticated with check (
  student_id = auth.uid() and status = 'applied' and exists (select 1 from public.profiles p join public.internship_listings l on l.id = internship_id join public.organizations o on o.id = l.organization_id where p.id = auth.uid() and p.role = 'student' and p.status = 'active' and l.status = 'published' and l.slots_available > 0 and o.status = 'verified')
);
create policy applications_student_withdraw on public.applications for update to authenticated using (student_id = auth.uid() and status = 'applied') with check (student_id = auth.uid() and status = 'withdrawn');
create policy applications_admin_update on public.applications for update to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());

create policy placements_related_select on public.placements for select to authenticated using (
  public.is_platform_admin() or student_id = auth.uid() or supervisor_id = auth.uid() or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'universityCoordinator' and p.institution_id = public.placements.institution_id)
);
create policy placements_admin_insert on public.placements for insert to authenticated with check (public.is_platform_admin());
create policy placements_admin_update on public.placements for update to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());

create policy logbook_owner_or_related_select on public.logbook_entries for select to authenticated using (
  public.is_platform_admin() or student_id = auth.uid() or exists (select 1 from public.placements p where p.id = placement_id and (p.supervisor_id = auth.uid() or exists (select 1 from public.profiles c where c.id = auth.uid() and c.role = 'universityCoordinator' and c.institution_id = p.institution_id)))
);
create policy logbook_student_insert on public.logbook_entries for insert to authenticated with check (student_id = auth.uid() and status = 'draft' and exists (select 1 from public.placements p where p.id = placement_id and p.student_id = auth.uid() and p.status = 'active'));
create policy logbook_student_update on public.logbook_entries for update to authenticated using (student_id = auth.uid() and status in ('draft', 'returned')) with check (student_id = auth.uid() and status in ('draft', 'pending'));
create policy logbook_supervisor_review on public.logbook_entries for update to authenticated using (exists (select 1 from public.placements p where p.id = placement_id and p.supervisor_id = auth.uid()) and status = 'pending') with check (status in ('signed', 'returned') and reviewed_by = auth.uid());
create policy logbook_admin_select on public.logbook_entries for select to authenticated using (public.is_platform_admin());
create policy logbook_reviews_related_select on public.logbook_reviews for select to authenticated using (reviewer_id = auth.uid() or public.is_platform_admin() or exists (select 1 from public.logbook_entries e join public.placements p on p.id = e.placement_id where e.id = entry_id and (e.student_id = auth.uid() or p.supervisor_id = auth.uid() or exists (select 1 from public.profiles c where c.id = auth.uid() and c.role = 'universityCoordinator' and c.institution_id = p.institution_id))));
create policy logbook_reviews_supervisor_insert on public.logbook_reviews for insert to authenticated with check (reviewer_id = auth.uid() and exists (select 1 from public.logbook_entries e join public.placements p on p.id = e.placement_id where e.id = entry_id and p.supervisor_id = auth.uid()));

create policy skills_student_select on public.student_skills for select to authenticated using (student_id = auth.uid() or public.is_platform_admin() or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('hostSupervisor', 'universityCoordinator')));
create policy skills_student_insert on public.student_skills for insert to authenticated with check (student_id = auth.uid());
create policy skills_student_update on public.student_skills for update to authenticated using (student_id = auth.uid()) with check (student_id = auth.uid());
create policy skills_student_delete on public.student_skills for delete to authenticated using (student_id = auth.uid());
create policy endorsements_related_select on public.skill_endorsements for select to authenticated using (student_id = auth.uid() or supervisor_id = auth.uid() or public.is_platform_admin() or exists (select 1 from public.profiles p join public.placements pl on pl.institution_id = p.institution_id where p.id = auth.uid() and p.role = 'universityCoordinator' and pl.id = placement_id));
create policy endorsements_supervisor_insert on public.skill_endorsements for insert to authenticated with check (supervisor_id = auth.uid() and exists (select 1 from public.placements p where p.id = placement_id and p.student_id = student_id and p.supervisor_id = auth.uid() and p.status = 'active'));

create policy visits_related_select on public.coordinator_visits for select to authenticated using (coordinator_id = auth.uid() or public.is_platform_admin() or exists (select 1 from public.placements p where p.id = placement_id and p.student_id = auth.uid()));
create policy visits_coordinator_insert on public.coordinator_visits for insert to authenticated with check (coordinator_id = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'universityCoordinator' and p.institution_id = public.coordinator_visits.institution_id));
create policy visits_coordinator_update on public.coordinator_visits for update to authenticated using (coordinator_id = auth.uid()) with check (coordinator_id = auth.uid());
create policy visits_admin_update on public.coordinator_visits for update to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());

create policy notifications_recipient_select on public.notifications for select to authenticated using (recipient_id = auth.uid() or public.is_platform_admin());
create policy notifications_recipient_update on public.notifications for update to authenticated using (recipient_id = auth.uid()) with check (recipient_id = auth.uid());

-- Only administrators can mutate published content and site configuration.
do $$
declare
  table_name text;
begin
  foreach table_name in array array['events', 'resources', 'faqs', 'templates', 'news', 'testimonials', 'site_pages', 'site_settings'] loop
    execute format('create policy %I_admin_insert on public.%I for insert to authenticated with check (public.is_platform_admin())', table_name, table_name);
    execute format('create policy %I_admin_update on public.%I for update to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin())', table_name, table_name);
    execute format('create policy %I_admin_delete on public.%I for delete to authenticated using (public.is_platform_admin())', table_name, table_name);
  end loop;
end;
$$;

create policy enquiries_public_insert on public.enquiries for insert to anon, authenticated with check (status = 'new');
create policy enquiries_admin_read on public.enquiries for select to authenticated using (public.is_platform_admin());
create policy enquiries_admin_update on public.enquiries for update to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());

create policy support_conversations_participant_select on public.support_conversations for select to authenticated using (host_id = auth.uid() or public.is_platform_admin());
create policy support_conversations_host_insert on public.support_conversations for insert to authenticated with check (host_id = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'hostSupervisor' and p.status = 'active'));
create policy support_conversations_participant_update on public.support_conversations for update to authenticated using (host_id = auth.uid() or public.is_platform_admin()) with check (host_id = auth.uid() or public.is_platform_admin());
create policy support_messages_participant_select on public.support_messages for select to authenticated using (sender_id = auth.uid() or public.is_platform_admin() or exists (select 1 from public.support_conversations c where c.id = conversation_id and c.host_id = auth.uid()));
create policy support_messages_participant_insert on public.support_messages for insert to authenticated with check (sender_id = auth.uid() and (sender_role = 'hostSupervisor' or public.is_platform_admin()) and exists (select 1 from public.support_conversations c where c.id = conversation_id and (c.host_id = auth.uid() or public.is_platform_admin())));

create policy reports_public_insert on public.content_reports for insert to anon, authenticated with check (status = 'new' and (reporter_id is null or reporter_id = auth.uid()));
create policy reports_admin_select on public.content_reports for select to authenticated using (public.is_platform_admin());
create policy reports_admin_update on public.content_reports for update to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy audit_admin_select on public.audit_logs for select to authenticated using (public.is_platform_admin());
create policy subscriptions_public_insert on public.weekly_email_subscriptions for insert to anon, authenticated with check (email = lower(email) and status = 'active');
create policy files_owner_select on public.profile_files for select to authenticated using (profile_id = auth.uid() or public.is_platform_admin() or exists (select 1 from public.placements p where p.student_id = profile_id and p.supervisor_id = auth.uid()));
create policy files_owner_insert on public.profile_files for insert to authenticated with check (profile_id = auth.uid());
create policy files_admin_update on public.profile_files for update to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy attachments_related_select on public.logbook_attachments for select to authenticated using (public.is_platform_admin() or exists (select 1 from public.logbook_entries e join public.placements p on p.id = e.placement_id where e.id = entry_id and (e.student_id = auth.uid() or p.supervisor_id = auth.uid())));
create policy attachments_student_insert on public.logbook_attachments for insert to authenticated with check (exists (select 1 from public.logbook_entries e where e.id = entry_id and e.student_id = auth.uid()));
create policy assessments_related_select on public.assessments for select to authenticated using (student_id = auth.uid() or assessor_id = auth.uid() or public.is_platform_admin() or exists (select 1 from public.profiles c join public.placements p on p.institution_id = c.institution_id where c.id = auth.uid() and c.role = 'universityCoordinator' and p.id = placement_id));
create policy assessments_assessor_update on public.assessments for update to authenticated using (assessor_id = auth.uid()) with check (assessor_id = auth.uid());
create policy assessments_admin_insert on public.assessments for insert to authenticated with check (public.is_platform_admin());

-- Grants expose only rows admitted by RLS. Privileged cross-record mutations belong in Phase 3 server operations.
grant usage on schema public to anon, authenticated;
grant select on public.public_organizations, public.public_institutions, public.public_internship_listings, public.public_site_pages, public.public_events to anon, authenticated;
grant select on public.organizations, public.institutions, public.internship_listings, public.events, public.resources, public.faqs, public.templates, public.news, public.testimonials, public.site_pages, public.site_settings to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant insert on public.enquiries, public.content_reports, public.weekly_email_subscriptions to anon;

commit;
