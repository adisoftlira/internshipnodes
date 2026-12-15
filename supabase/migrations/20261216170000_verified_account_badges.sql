begin;

-- Public projections are the only source consumed by anonymous public pages. Their
-- verified flags are constants derived from the status predicates below, never from
-- profile-editable data.
drop view if exists public.public_organizations;
create view public.public_organizations with (security_invoker = true) as
  select id, name, type, industry, town, region, address, website, description,
         true as verified, 'hostOrganization'::text as account_type
  from public.organizations
  where status = 'verified';

drop view if exists public.public_institutions;
create view public.public_institutions with (security_invoker = true) as
  select id, name, type, industry, town, region, address, website, description,
         true as verified, 'educationalInstitution'::text as account_type
  from public.institutions
  where status = 'verified';

drop view if exists public.public_internship_listings;
create view public.public_internship_listings with (security_invoker = true) as
  select l.id, l.organization_id, l.title, l.role, l.discipline, l.town, l.district, l.region,
         l.slots_available, l.support, l.stipend, l.duration_weeks,
         l.application_deadline, l.expected_start_date, l.expected_end_date,
         l.supervisor_name, l.description, l.requirements,
         l.application_instructions, l.featured, l.published_at,
         o.name as organization_name,
         true as organization_verified,
         l.institution_id,
         i.name as institution_name,
         (i.id is not null) as institution_verified
  from public.internship_listings l
  join public.organizations o on o.id = l.organization_id and o.status = 'verified'
  left join public.institutions i on i.id = l.institution_id and i.status = 'verified'
  where l.status = 'published';

grant select (id, name, type, industry, town, region, address, website, description, verified, account_type)
  on public.public_organizations to anon, authenticated;
grant select (id, name, type, industry, town, region, address, website, description, verified, account_type)
  on public.public_institutions to anon, authenticated;
grant select (id, organization_id, title, role, discipline, town, district, region, slots_available, support, stipend,
  duration_weeks, application_deadline, expected_start_date, expected_end_date, supervisor_name, description,
  requirements, application_instructions, featured, published_at, organization_name, organization_verified,
  institution_id, institution_name, institution_verified)
  on public.public_internship_listings to anon, authenticated;

commit;
