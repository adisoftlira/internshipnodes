begin;

-- SEC-002: replace the historical blanket authenticated DML grant with an
-- explicit allow-list. Existing migrations remain immutable; this migration
-- corrects the deployed privilege state forward-only.
revoke all on schema public from anon, authenticated;
grant usage on schema public to anon, authenticated;

-- Revoke inherited table/sequence access first. The explicit grants below are
-- the reviewed permission matrix for the current application workflows.
revoke all privileges on all tables in schema public from anon, authenticated;
revoke all privileges on all sequences in schema public from anon, authenticated;

-- Newly-created public tables must start closed to API roles. The migration
-- runner is the schema owner on the deployed project; the role-qualified form
-- also covers the standard Supabase postgres owner explicitly.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;

-- Public read projections only. These are security-invoker views, so their
-- underlying RLS and column projections remain authoritative.
grant select on public.public_organizations,
  public.public_institutions,
  public.public_internship_listings,
  public.public_site_pages,
  public.public_events,
  public.public_student_profiles
  to anon, authenticated;

-- Public base-table reads are column allow-lists, not whole-row grants.
grant select (id, name, town, region, website, description, status)
  on public.organizations, public.institutions to anon, authenticated;
grant select (id, title, role, discipline, town, district, region,
  slots_available, support, stipend, duration_weeks, application_deadline,
  expected_start_date, expected_end_date, supervisor_name, description,
  requirements, application_instructions, featured, published_at,
  organization_id, institution_id, status)
  on public.internship_listings to anon, authenticated;
grant select (id, title, start_at, venue, category, description, status, created_at)
  on public.events to anon, authenticated;
grant select (id, title, body, category, status, created_at)
  on public.resources, public.templates, public.news to anon, authenticated;
grant select (id, question, answer, status, created_at)
  on public.faqs to anon, authenticated;
grant select (id, quote, author, organization, status, created_at)
  on public.testimonials to anon, authenticated;
grant select (key, eyebrow, title, description, body, sections, status)
  on public.site_pages to anon, authenticated;
grant select (data, status) on public.site_settings to anon, authenticated;
grant select on public.organization_media, public.institution_media to anon, authenticated;

-- Public submissions are the only anonymous writes.
grant insert on public.enquiries, public.content_reports,
  public.weekly_email_subscriptions to anon;

-- Authenticated row-scoped reads used by student, host, institution and admin
-- workspaces. RLS policies remain the row-level authorization boundary.
grant select on public.profiles,
  public.placement_requests,
  public.placement_change_requests,
  public.applications,
  public.placements,
  public.logbook_entries,
  public.logbook_reviews,
  public.student_skills,
  public.skill_endorsements,
  public.coordinator_visits,
  public.notifications,
  public.support_conversations,
  public.support_messages,
  public.profile_files,
  public.logbook_attachments,
  public.assessments,
  public.logbook_configurations,
  public.logbook_daily_records,
  public.logbook_attendance,
  public.logbook_weekly_reports,
  public.supervision_configurations,
  public.competency_frameworks,
  public.competencies,
  public.placement_competencies,
  public.competency_assessments,
  public.assessment_rubrics,
  public.assessment_criteria,
  public.placement_assessments,
  public.placement_assessment_scores,
  public.institution_programmes,
  public.institution_configuration_versions,
  public.logbook_template_versions,
  public.report_template_versions,
  public.report_exports,
  public.notification_preferences,
  public.notification_deliveries,
  public.integration_endpoints,
  public.integration_deliveries,
  public.data_exchange_jobs,
  public.support_internal_notes,
  public.media_assets,
  public.website_image_assignments
  to authenticated;

grant select on public.placement_history to authenticated;

-- Direct authenticated writes retained only where the RLS policies and the
-- application workflow require them. Sensitive admin/server mutations use
-- service_role or restricted SECURITY DEFINER RPCs instead.
grant update (display_name, phone, town, region, position, contact_email,
  course, study_year, graduation_year, skills_and_interests,
  preferred_internship_field, preferred_internship_location,
  biography, education, experience, linkedin_url, portfolio_url, github_url,
  organization_type, organization_address, organization_description,
  organization_website, organization_official_phone,
  organization_registration_number, interns_per_cycle,
  named_supervisors_available, placement_areas, institution_type,
  institution_address, department, institution_website,
  official_institutional_email, accreditation_details,
  faculties_participating, students_expected_on_placement,
  directory_visible, directory_visibility, last_seen_at)
  on public.profiles to authenticated;
grant update (name, type, industry, town, region, address, website,
  description, official_phone, contact_email)
  on public.organizations to authenticated;
grant update (name, type, industry, town, region, address, website,
  description, contact_email, official_email, official_phone,
  accreditation_details)
  on public.institutions to authenticated;

grant insert, update on public.placement_requests to authenticated;
grant insert on public.placement_change_requests to authenticated;
grant insert on public.logbook_entries to authenticated;
-- Legacy logbook review is server-authoritative. Do not expose direct host
-- UPDATE, which would allow PostgREST callers to bypass field/state checks.
revoke update on public.logbook_entries from authenticated;
grant insert on public.logbook_reviews to authenticated;
grant insert, update, delete on public.student_skills to authenticated;
grant insert on public.coordinator_visits to authenticated;
grant update on public.notifications to authenticated;
grant insert on public.support_conversations, public.support_messages to authenticated;
grant insert, update on public.notification_preferences to authenticated;

-- Applications are created/withdrawn only through the existing restricted RPCs;
-- no direct authenticated table DML is granted here.
revoke insert, update, delete on public.applications from authenticated;

-- Explicitly keep sensitive operational tables closed to the API roles even if
-- a future migration accidentally adds a permissive policy.
revoke insert, update, delete on public.audit_logs,
  public.placement_history,
  public.notification_deliveries,
  public.integration_endpoints,
  public.integration_deliveries,
  public.data_exchange_jobs,
  public.api_rate_limit_events,
  public.support_internal_notes,
  public.media_assets,
  public.website_image_assignments,
  public.media_upload_intents,
  public.organization_media,
  public.institution_media
  from anon, authenticated;

-- Preserve the existing restricted RPC entry points and keep all other
-- SECURITY DEFINER/admin functions non-callable by API roles.
revoke all on function public.apply_for_listing(uuid) from public, anon;
grant execute on function public.apply_for_listing(uuid) to authenticated;
revoke all on function public.withdraw_application(uuid) from public, anon;
grant execute on function public.withdraw_application(uuid) to authenticated;

commit;
