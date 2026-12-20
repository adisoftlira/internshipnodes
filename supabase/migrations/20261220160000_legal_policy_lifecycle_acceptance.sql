begin;

alter table public.legal_document_versions
  add column if not exists change_summary text not null default 'Initial publication',
  add column if not exists requires_reacceptance boolean not null default false,
  add column if not exists is_current boolean not null default true;

-- Publication state is a pointer, never an UPDATE to the immutable evidence row.
create table if not exists public.legal_document_publications (
  document_id uuid primary key references public.legal_documents(id) on delete restrict,
  version_id uuid not null unique references public.legal_document_versions(id) on delete restrict,
  published_at timestamptz not null default now(),
  published_by uuid references public.profiles(id) on delete set null
);
drop policy if exists legal_publication_admin_read on public.legal_document_publications;
insert into public.legal_document_publications(document_id, version_id, published_at, published_by)
select distinct on (v.document_id) v.document_id, v.id, v.published_at, v.published_by
from public.legal_document_versions v
join public.legal_documents d on d.id=v.document_id and d.status='published'
order by v.document_id, v.version desc
on conflict (document_id) do nothing;
alter table public.legal_document_publications enable row level security;
revoke all on public.legal_document_publications from anon, authenticated;
create policy legal_publication_admin_read on public.legal_document_publications
  for select to authenticated using (public.is_platform_admin());

create index if not exists legal_document_versions_history_idx
  on public.legal_document_versions(document_id, version desc);

-- Historical publication evidence is append-only; restoration is a new version.
create or replace function public.reject_legal_version_mutation()
returns trigger language plpgsql as $$
begin
  raise exception 'Published legal policy versions are immutable';
end;
$$;
drop trigger if exists legal_document_versions_immutable_update on public.legal_document_versions;
create trigger legal_document_versions_immutable_update
  before update or delete on public.legal_document_versions
  for each row execute function public.reject_legal_version_mutation();

-- Manage current visibility separately from document status to allow controlled unpublish.
alter table public.legal_documents
  add column if not exists unpublished_at timestamptz,
  add column if not exists unpublished_by uuid references public.profiles(id) on delete set null;

create or replace view public.public_legal_documents as
  select v.id, v.document_id, v.version, v.title, v.slug, v.description, v.blocks,
         p.published_at, v.published_by, v.change_summary, v.requires_reacceptance
  from public.legal_document_versions v
  join public.legal_document_publications p on p.version_id = v.id;
grant select on public.public_legal_documents to anon, authenticated;
drop policy if exists legal_versions_public_published_select on public.legal_document_versions;
drop policy if exists legal_versions_admin_select on public.legal_document_versions;
revoke all on public.legal_document_versions from anon, authenticated;
grant select on public.legal_document_versions to authenticated;
create policy legal_versions_admin_select on public.legal_document_versions
  for select to authenticated using (public.is_platform_admin());

create table if not exists public.legal_policy_requirements (
  document_id uuid primary key references public.legal_documents(id) on delete restrict,
  workflow text not null default 'general' check (workflow in ('registration','academic_services_request','provider_assignment','general')),
  required boolean not null default false,
  require_reacceptance_on_material_change boolean not null default false,
  affected_roles text[] not null default '{}',
  material_change_description text,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null,
  check (cardinality(affected_roles) <= 8)
);

-- No legacy acceptance metadata is migrated: only a deliberate, authenticated acceptance creates evidence.
create table if not exists public.legal_policy_acceptances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  document_id uuid not null references public.legal_documents(id) on delete restrict,
  version_id uuid not null references public.legal_document_versions(id) on delete restrict,
  accepted_at timestamptz not null default now(),
  acceptance_method text not null default 'explicit_checkbox' check (acceptance_method in ('explicit_checkbox','workflow_confirmation')),
  workflow text not null default 'general' check (workflow in ('registration','academic_services_request','provider_assignment','general')),
  unique(user_id, version_id, workflow)
);
create index if not exists legal_acceptances_user_version_idx on public.legal_policy_acceptances(user_id, document_id, version_id);
create index if not exists legal_acceptances_document_time_idx on public.legal_policy_acceptances(document_id, accepted_at desc);
create index if not exists legal_acceptances_workflow_idx on public.legal_policy_acceptances(workflow, user_id);

create or replace function public.publish_legal_document(
  p_document_id uuid, p_actor_id uuid, p_change_summary text,
  p_source_version_id uuid default null, p_requires_reacceptance boolean default false
) returns public.legal_document_versions
language plpgsql security definer set search_path = public, pg_temp as $$
declare doc public.legal_documents%rowtype; source public.legal_document_versions%rowtype;
  next_version integer; saved public.legal_document_versions%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Service role required'; end if;
  if not exists (select 1 from public.profiles where id=p_actor_id and role='platformAdmin' and status='active') then
    raise exception 'Active administrator required';
  end if;
  select * into doc from public.legal_documents where id=p_document_id for update;
  if not found then raise exception 'Policy not found'; end if;
  if p_source_version_id is null then
    source.title := doc.title; source.slug := doc.slug; source.description := doc.description; source.blocks := doc.blocks;
  else
    select * into source from public.legal_document_versions where id=p_source_version_id and document_id=p_document_id;
    if not found then raise exception 'Historical version not found'; end if;
    update public.legal_documents set title=source.title, slug=source.slug, description=source.description, blocks=source.blocks where id=p_document_id;
  end if;
  select coalesce(max(version),0)+1 into next_version from public.legal_document_versions where document_id=p_document_id;
  insert into public.legal_document_versions(document_id,version,title,slug,description,blocks,published_at,published_by,change_summary,requires_reacceptance)
  values(p_document_id,next_version,source.title,source.slug,source.description,source.blocks,now(),p_actor_id,left(coalesce(nullif(btrim(p_change_summary),''),'Publication'),1000),p_requires_reacceptance) returning * into saved;
  insert into public.legal_document_publications(document_id,version_id,published_at,published_by)
  values(p_document_id,saved.id,saved.published_at,p_actor_id)
  on conflict(document_id) do update set version_id=excluded.version_id,published_at=excluded.published_at,published_by=excluded.published_by;
  update public.legal_documents set version=next_version,status='published',published_at=saved.published_at,
    unpublished_at=null,unpublished_by=null,updated_at=now(),updated_by=p_actor_id where id=p_document_id;
  return saved;
end;
$$;
revoke all on function public.publish_legal_document(uuid,uuid,text,uuid,boolean) from public, anon, authenticated;
grant execute on function public.publish_legal_document(uuid,uuid,text,uuid,boolean) to service_role;

create or replace function public.unpublish_legal_document(p_document_id uuid,p_actor_id uuid,p_archive boolean default false)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Service role required'; end if;
  if not exists (select 1 from public.profiles where id=p_actor_id and role='platformAdmin' and status='active') then
    raise exception 'Active administrator required';
  end if;
  perform 1 from public.legal_documents where id=p_document_id for update;
  if not found then raise exception 'Policy not found'; end if;
  delete from public.legal_document_publications where document_id=p_document_id;
  update public.legal_documents set status=case when p_archive then 'archived' else 'draft' end,
    unpublished_at=now(),unpublished_by=p_actor_id,updated_at=now(),updated_by=p_actor_id where id=p_document_id;
end;
$$;
revoke all on function public.unpublish_legal_document(uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function public.unpublish_legal_document(uuid,uuid,boolean) to service_role;

alter table public.legal_policy_requirements enable row level security;
alter table public.legal_policy_acceptances enable row level security;
revoke all on public.legal_policy_requirements from anon, authenticated;
revoke all on public.legal_policy_acceptances from anon, authenticated;
grant select, insert on public.legal_policy_acceptances to authenticated;
grant select, insert, update, delete on public.legal_policy_requirements to authenticated;
create policy legal_requirements_admin_read on public.legal_policy_requirements for select to authenticated using (public.is_platform_admin());
create policy legal_requirements_admin_write on public.legal_policy_requirements for all to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy legal_acceptances_owner_read on public.legal_policy_acceptances for select to authenticated using (auth.uid() = user_id);
create policy legal_acceptances_owner_insert on public.legal_policy_acceptances for insert to authenticated with check (auth.uid() = user_id);
create policy legal_acceptances_admin_read on public.legal_policy_acceptances for select to authenticated using (public.is_platform_admin());

create or replace function public.validate_legal_acceptance_insert()
returns trigger language plpgsql security invoker set search_path = public, pg_temp as $$
declare current_version public.legal_document_versions%rowtype; required_workflow text; applicable_roles text[]; actor_role text;
begin
  if auth.uid() is null or auth.uid() <> new.user_id then
    raise exception 'Acceptance must be submitted by the authenticated user';
  end if;
  select v.* into current_version from public.legal_document_versions v
    join public.legal_document_publications p on p.version_id = v.id
    where v.id = new.version_id and v.document_id = new.document_id;
  if not found then raise exception 'Only the current published policy version can be accepted'; end if;
  select workflow, affected_roles into required_workflow, applicable_roles from public.legal_policy_requirements where document_id=new.document_id;
  if not found or required_workflow <> new.workflow then raise exception 'Acceptance workflow does not match the administrator-configured policy workflow'; end if;
  select role into actor_role from public.profiles where id=auth.uid();
  if cardinality(applicable_roles) > 0 and not (actor_role = any(applicable_roles)) then raise exception 'Policy acceptance is not configured for this account role'; end if;
  new.accepted_at := now();
  new.acceptance_method := 'explicit_checkbox';
  return new;
end;
$$;
drop trigger if exists legal_acceptances_validate_insert on public.legal_policy_acceptances;
create trigger legal_acceptances_validate_insert before insert on public.legal_policy_acceptances
  for each row execute function public.validate_legal_acceptance_insert();

create or replace function public.reject_legal_acceptance_evidence_mutation()
returns trigger language plpgsql as $$
begin
  raise exception 'Acceptance evidence is immutable';
end;
$$;
drop trigger if exists legal_acceptances_immutable_evidence on public.legal_policy_acceptances;
create trigger legal_acceptances_immutable_evidence before update or delete on public.legal_policy_acceptances
  for each row execute function public.reject_legal_acceptance_evidence_mutation();

-- Explicit workflow defaults are limited to applicable policy types; requirements remain admin-configurable.
insert into public.legal_policy_requirements(document_id, workflow, required, require_reacceptance_on_material_change, affected_roles)
select id,
  case slug when 'academic-integrity-policy' then 'academic_services_request'
       when 'academic-services-terms' then 'academic_services_request'
       else 'registration' end,
  slug in ('terms-of-service','privacy-policy','academic-integrity-policy','academic-services-terms'),
  slug in ('terms-of-service','privacy-policy','academic-integrity-policy','academic-services-terms'),
  case slug when 'academic-integrity-policy' then array['student']
       when 'academic-services-terms' then array['student']
       else array['student','hostSupervisor','universityCoordinator'] end
from public.legal_documents
on conflict (document_id) do nothing;

comment on table public.legal_document_versions is 'Append-only published policy snapshots. Restoration always appends a new version.';
comment on table public.legal_policy_acceptances is 'Immutable evidence of explicit user acknowledgement; identity and accepted version are server-validated.';
comment on table public.legal_policy_requirements is 'Administrator-configured acknowledgement rules by policy, workflow, role and material-change status.';

commit;
