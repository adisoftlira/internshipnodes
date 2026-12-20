begin;

-- Phase 10 management centre: extend the existing site_settings document rather
-- than creating a parallel configuration store. The application validates the
-- versioned features and socialLinks contracts before the existing audited
-- admin_save_site_settings RPC persists them.
comment on table public.site_settings is
  'Published/draft website management document. Application contract includes versioned socialLinks and features registries.';
create index if not exists site_settings_status_updated_idx
  on public.site_settings (status, updated_at desc);

-- Keep the public API projection intentionally read-only to API roles; writes
-- continue through the service-side administrator RPC and audit path.
revoke insert, update, delete on public.site_settings from anon, authenticated;

commit;
