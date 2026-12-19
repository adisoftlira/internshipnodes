begin;

-- Repair only missing current event mappings. Existing template versions and
-- historical delivery rows (including missing_template failures) are untouched.
-- If no active platform administrator exists yet, insert no rows; the dry-run
-- automation health endpoint will continue to report the unresolved templates.
insert into public.email_templates (
  template_key, version, category_key, locale, display_name, subject, status,
  metadata, created_by
)
select
  event.template_key, 1, 'account_transactional', 'en', event.display_name,
  event.subject,
  case when exists (
    select 1 from public.email_templates active
    where active.template_key = event.template_key and active.status = 'active'
  ) then 'draft' else 'active' end,
  jsonb_build_object('renderer', 'notification-v1'), admin.id
from (values
  ('verification_approved', 'Account verification approved', 'Your InternshipNodes account verification is complete'),
  ('verification_rejected', 'Account verification update', 'There is an update to your InternshipNodes account verification'),
  ('logbook_daily_records_approved', 'Daily logbook records approved', 'Your daily logbook records have been approved'),
  ('logbook_daily_records_returned', 'Daily logbook records returned', 'Your daily logbook records need an update'),
  ('logbook_weekly_reports_approved', 'Weekly logbook report approved', 'Your weekly logbook report has been approved'),
  ('logbook_weekly_reports_returned', 'Weekly logbook report returned', 'Your weekly logbook report needs an update')
) as event(template_key, display_name, subject)
cross join lateral (
  select id
  from public.profiles
  where role = 'platformAdmin' and status = 'active'
  order by created_at
  limit 1
) as admin
where not exists (
  select 1 from public.email_templates existing
  where existing.template_key = event.template_key and existing.version = 1
)
on conflict (template_key, version) do nothing;

commit;
