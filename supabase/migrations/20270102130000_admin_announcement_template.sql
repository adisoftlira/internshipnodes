-- Admin announcements sent from the Communications panel use the
-- `admin_announcement` notification type. Without an active template the
-- delivery worker fails every queued admin email with `missing_template`.
-- Seed the template (idempotent) so admin campaigns actually deliver.
insert into public.email_templates (
  template_key, version, category_key, locale, display_name, subject, status,
  metadata, created_by
)
select
  'admin_announcement', 1, 'account_transactional', 'en',
  'Administrator announcement', '{{title}}', 'active',
  jsonb_build_object('renderer', 'notification-v1'), admin.id
from (
  select id from public.profiles
  where role = 'platformAdmin' and status = 'active'
  order by created_at limit 1
) as admin
where not exists (
  select 1 from public.email_templates existing
  where existing.template_key = 'admin_announcement' and existing.version = 1
)
on conflict (template_key, version) do nothing;
