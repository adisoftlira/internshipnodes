begin;

-- Phase 1 email foundation. Reuse notification_deliveries as the single delivery
-- ledger; this migration deliberately does not create a competing queue/worker.

create table public.email_categories (
  category_key text primary key check (category_key ~ '^[a-z][a-z0-9_.-]{1,63}$'),
  display_name text not null check (length(btrim(display_name)) between 2 and 120),
  description text not null default '' check (length(description) <= 1000),
  category_type text not null check (category_type in ('optional', 'transactional', 'security')),
  eligible_roles text[] not null check (
    cardinality(eligible_roles) > 0
    and eligible_roles <@ array['student','hostSupervisor','universityCoordinator','institutionAdmin','platformAdmin']::text[]
  ),
  enabled boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.email_categories (category_key, display_name, description, category_type, eligible_roles)
values
  ('weekly_placement_updates', 'Weekly placement updates', 'Optional updates about newly published placement opportunities.', 'optional', array['student']::text[]),
  ('platform_news', 'Platform news', 'Optional product and programme news.', 'optional', array['student','hostSupervisor','universityCoordinator','institutionAdmin','platformAdmin']::text[]),
  ('learning_resources', 'Learning resources', 'Optional learning, skills, and career resources.', 'optional', array['student','hostSupervisor','universityCoordinator']::text[]),
  ('account_transactional', 'Account and service messages', 'Required messages about account, placement, application, and service activity.', 'transactional', array['student','hostSupervisor','universityCoordinator','institutionAdmin','platformAdmin']::text[]),
  ('account_security', 'Account security', 'Required security, authentication, and safety messages.', 'security', array['student','hostSupervisor','universityCoordinator','institutionAdmin','platformAdmin']::text[])
on conflict (category_key) do nothing;

create table public.email_preferences (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  category_key text not null references public.email_categories(category_key) on delete restrict,
  subscribed boolean not null default false,
  consent_at timestamptz,
  consent_source text,
  consent_version text,
  unsubscribed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (profile_id, category_key),
  constraint email_preferences_opt_in_requires_consent_check check (not subscribed or (consent_at is not null and consent_source is not null and consent_version is not null))
);
create index email_preferences_category_subscribed_idx on public.email_preferences (category_key, subscribed, updated_at desc);

create table public.email_preference_events (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  category_key text not null references public.email_categories(category_key) on delete restrict,
  event_type text not null check (event_type in ('subscribed', 'unsubscribed')),
  consent_source text,
  consent_version text,
  created_at timestamptz not null default now()
);
create index email_preference_events_profile_idx on public.email_preference_events (profile_id, created_at desc);

-- Extend the existing account-free subscriber table. Existing active rows remain
-- intact but are explicitly marked legacy_unverified: the previous endpoint set
-- confirmed_at without proof of double opt-in, so future senders must require
-- double_opt_in_status = 'confirmed'.
alter table public.weekly_email_subscriptions
  drop constraint if exists weekly_email_subscriptions_status_check;
alter table public.weekly_email_subscriptions
  add constraint weekly_email_subscriptions_status_check
  check (status in ('pending_confirmation', 'active', 'unsubscribed', 'suppressed'));
alter table public.weekly_email_subscriptions
  add column consent_at timestamptz,
  add column consent_version text,
  add column double_opt_in_status text not null default 'legacy_unverified'
    check (double_opt_in_status in ('pending_confirmation', 'confirmed', 'legacy_unverified', 'expired')),
  add column confirmation_requested_at timestamptz,
  add column confirmation_expires_at timestamptz,
  add column confirmation_token_hash text,
  add column unsubscribe_token_hash text,
  add constraint weekly_email_subscriptions_confirmation_hash_check
    check (confirmation_token_hash is null or confirmation_token_hash ~ '^[a-f0-9]{64}$'),
  add constraint weekly_email_subscriptions_unsubscribe_hash_check
    check (unsubscribe_token_hash is null or unsubscribe_token_hash ~ '^[a-f0-9]{64}$'),
  add constraint weekly_email_subscriptions_confirmation_lifecycle_check
    check (double_opt_in_status <> 'confirmed' or (confirmed_at is not null and consent_at is not null));
create unique index weekly_email_subscriptions_confirmation_token_idx
  on public.weekly_email_subscriptions (confirmation_token_hash) where confirmation_token_hash is not null;
create unique index weekly_email_subscriptions_unsubscribe_token_idx
  on public.weekly_email_subscriptions (unsubscribe_token_hash) where unsubscribe_token_hash is not null;
create index weekly_email_subscriptions_status_optin_idx
  on public.weekly_email_subscriptions (status, double_opt_in_status, created_at desc);

create table public.email_suppressions (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(email) and length(email) between 3 and 320),
  subscription_email text references public.weekly_email_subscriptions(email) on delete set null,
  reason text not null check (reason in ('hard_bounce', 'spam_complaint', 'manual', 'abuse', 'other')),
  source text not null check (source in ('provider', 'admin', 'unsubscribe', 'system')),
  active boolean not null default true,
  suppressed_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null,
  cleared_at timestamptz,
  cleared_by uuid references public.profiles(id) on delete set null,
  notes text check (notes is null or length(notes) <= 1000),
  created_at timestamptz not null default now(),
  constraint email_suppressions_lifecycle_check check (active = (cleared_at is null))
);
create unique index email_suppressions_active_email_idx on public.email_suppressions (email) where active;
create index email_suppressions_subscription_idx on public.email_suppressions (subscription_email, suppressed_at desc);

create table public.newsletter_subscription_events (
  id uuid primary key default gen_random_uuid(),
  email text not null references public.weekly_email_subscriptions(email) on delete restrict,
  event_type text not null check (event_type in ('consent_given', 'confirmation_requested', 'confirmed', 'confirmation_expired', 'unsubscribed', 'suppressed', 'suppression_cleared')),
  source text not null check (length(btrim(source)) between 1 and 80),
  consent_version text,
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default now()
);
create index newsletter_subscription_events_email_idx on public.newsletter_subscription_events (email, created_at desc);

create table public.email_templates (
  id uuid primary key default gen_random_uuid(),
  template_key text not null check (template_key ~ '^[a-z][a-z0-9_.-]{1,63}$'),
  version integer not null check (version > 0),
  category_key text not null references public.email_categories(category_key) on delete restrict,
  locale text not null default 'en' check (locale ~ '^[a-z]{2,3}(-[A-Z]{2})?$'),
  display_name text not null check (length(btrim(display_name)) between 2 and 160),
  subject text not null check (length(btrim(subject)) between 1 and 180),
  provider_key text check (provider_key is null or provider_key ~ '^[a-z][a-z0-9_.-]{1,39}$'),
  provider_template_id text check (provider_template_id is null or length(provider_template_id) <= 160),
  status text not null default 'draft' check (status in ('draft', 'active', 'archived')),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (template_key, version)
);
create index email_templates_category_status_idx on public.email_templates (category_key, status, template_key, version desc);

create table public.email_campaigns (
  id uuid primary key default gen_random_uuid(),
  campaign_key text not null unique check (campaign_key ~ '^[a-z][a-z0-9_.-]{1,63}$'),
  display_name text not null check (length(btrim(display_name)) between 2 and 160),
  category_key text not null references public.email_categories(category_key) on delete restrict,
  template_id uuid references public.email_templates(id) on delete restrict,
  target_roles text[] not null default array[]::text[] check (
    target_roles <@ array['student','hostSupervisor','universityCoordinator','institutionAdmin','platformAdmin']::text[]
  ),
  include_newsletter_subscribers boolean not null default false,
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'cancelled')),
  scheduled_at timestamptz,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_by uuid not null references public.profiles(id) on delete restrict,
  updated_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint email_campaigns_scheduled_at_check check (status <> 'scheduled' or scheduled_at is not null)
);
create index email_campaigns_status_schedule_idx on public.email_campaigns (status, scheduled_at) where status = 'scheduled';
create index email_campaigns_category_created_idx on public.email_campaigns (category_key, created_at desc);

-- Reuse Phase 4 delivery records for account and non-account email recipients.
alter table public.notification_deliveries
  alter column recipient_id drop not null,
  add column newsletter_subscription_email text references public.weekly_email_subscriptions(email) on delete restrict,
  add column email_category_key text references public.email_categories(category_key) on delete restrict,
  add column email_template_id uuid references public.email_templates(id) on delete restrict,
  add column email_campaign_id uuid references public.email_campaigns(id) on delete restrict,
  add constraint notification_deliveries_recipient_identity_check
    check (num_nonnulls(recipient_id, newsletter_subscription_email) = 1),
  add constraint notification_deliveries_email_metadata_check
    check ((email_category_key is null and email_template_id is null and email_campaign_id is null and newsletter_subscription_email is null)
      or channel = 'email');
create index notification_deliveries_newsletter_status_idx
  on public.notification_deliveries (newsletter_subscription_email, status, queued_at desc)
  where newsletter_subscription_email is not null;
create index notification_deliveries_campaign_status_idx
  on public.notification_deliveries (email_campaign_id, status, queued_at desc)
  where email_campaign_id is not null;
create unique index notification_deliveries_campaign_newsletter_dedupe_idx
  on public.notification_deliveries (email_campaign_id, newsletter_subscription_email)
  where email_campaign_id is not null and newsletter_subscription_email is not null;
create unique index notification_deliveries_campaign_account_dedupe_idx
  on public.notification_deliveries (email_campaign_id, recipient_id)
  where email_campaign_id is not null and recipient_id is not null;

comment on column public.notification_preferences.email_enabled is
  'Legacy master switch for optional email only; mandatory transactional and security messages must not be suppressed by this preference.';
comment on column public.weekly_email_subscriptions.confirmed_at is
  'Double-opt-in confirmation time. Existing timestamps are legacy data and are not proof of confirmation unless double_opt_in_status is confirmed.';

create or replace function public.set_my_email_preference(
  p_category_key text,
  p_subscribed boolean,
  p_consent_source text default null,
  p_consent_version text default null
) returns public.email_preferences
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_profile_id uuid := auth.uid();
  v_role text;
  v_status text;
  v_category public.email_categories%rowtype;
  v_current public.email_preferences%rowtype;
  v_result public.email_preferences%rowtype;
  v_event text;
begin
  if v_profile_id is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;
  select role, status into v_role, v_status from public.profiles where id = v_profile_id;
  if not found or v_status <> 'active' then
    raise exception 'An active account is required' using errcode = '42501';
  end if;
  select * into v_category from public.email_categories where category_key = p_category_key;
  if not found or v_category.category_type <> 'optional' then
    raise exception 'This email category is not user-configurable' using errcode = '42501';
  end if;
  select * into v_current from public.email_preferences where profile_id = v_profile_id and category_key = p_category_key;

  if p_subscribed is null then
    raise exception 'A subscription choice is required' using errcode = '22023';
  elsif p_subscribed then
    if not v_category.enabled or not (v_role = any(v_category.eligible_roles)) then
      raise exception 'This category is not available to your account role' using errcode = '42501';
    end if;
    if p_consent_source is null or length(btrim(p_consent_source)) not between 1 and 80
      or p_consent_version is null or length(btrim(p_consent_version)) not between 1 and 80 then
      raise exception 'Consent source and version are required' using errcode = '22023';
    end if;
    v_event := 'subscribed';
    insert into public.email_preferences (profile_id, category_key, subscribed, consent_at, consent_source, consent_version, unsubscribed_at)
    values (v_profile_id, p_category_key, true, now(), left(btrim(p_consent_source), 80), left(btrim(p_consent_version), 80), null)
    on conflict (profile_id, category_key) do update set
      subscribed = true, consent_at = excluded.consent_at, consent_source = excluded.consent_source,
      consent_version = excluded.consent_version, unsubscribed_at = null, updated_at = now()
    returning * into v_result;
  else
    if not (v_role = any(v_category.eligible_roles)) and v_current.profile_id is null then
      raise exception 'This category is not available to your account role' using errcode = '42501';
    end if;
    v_event := 'unsubscribed';
    insert into public.email_preferences (profile_id, category_key, subscribed, consent_at, consent_source, consent_version, unsubscribed_at)
    values (v_profile_id, p_category_key, false, null, null, null, now())
    on conflict (profile_id, category_key) do update set subscribed = false, unsubscribed_at = now(), updated_at = now()
    returning * into v_result;
  end if;

  insert into public.email_preference_events (profile_id, category_key, event_type, consent_source, consent_version)
  values (v_profile_id, p_category_key, v_event, v_result.consent_source, v_result.consent_version);
  return v_result;
end;
$$;
revoke all on function public.set_my_email_preference(text, boolean, text, text) from public, anon;
grant execute on function public.set_my_email_preference(text, boolean, text, text) to authenticated;

create trigger email_categories_updated_at before update on public.email_categories for each row execute function public.set_updated_at();
create trigger email_preferences_updated_at before update on public.email_preferences for each row execute function public.set_updated_at();
create trigger email_templates_updated_at before update on public.email_templates for each row execute function public.set_updated_at();
create trigger email_campaigns_updated_at before update on public.email_campaigns for each row execute function public.set_updated_at();

alter table public.email_categories enable row level security;
alter table public.email_preferences enable row level security;
alter table public.email_preference_events enable row level security;
alter table public.weekly_email_subscriptions enable row level security;
alter table public.email_suppressions enable row level security;
alter table public.newsletter_subscription_events enable row level security;
alter table public.email_templates enable row level security;
alter table public.email_campaigns enable row level security;
alter table public.notification_deliveries enable row level security;

drop policy if exists subscriptions_public_insert on public.weekly_email_subscriptions;
revoke all privileges on public.weekly_email_subscriptions from public, anon, authenticated;
revoke all privileges on public.email_categories, public.email_preferences, public.email_preference_events,
  public.email_suppressions, public.newsletter_subscription_events, public.email_templates, public.email_campaigns
  from public, anon, authenticated;
grant select on public.email_categories, public.email_preferences to authenticated;
grant select on public.email_preference_events, public.email_templates, public.email_campaigns,
  public.email_suppressions, public.newsletter_subscription_events to authenticated;

create policy email_categories_eligible_select on public.email_categories for select to authenticated
  using (enabled and exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.status = 'active' and p.role = any(email_categories.eligible_roles)
  ));
create policy email_categories_admin_manage on public.email_categories for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy email_preferences_owner_select on public.email_preferences for select to authenticated
  using (profile_id = auth.uid());
create policy email_preference_events_owner_select on public.email_preference_events for select to authenticated
  using (profile_id = auth.uid());
create policy email_suppressions_admin_select on public.email_suppressions for select to authenticated
  using (public.is_platform_admin());
create policy newsletter_subscription_events_admin_select on public.newsletter_subscription_events for select to authenticated
  using (public.is_platform_admin());
create policy email_templates_admin_manage on public.email_templates for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy email_campaigns_admin_manage on public.email_campaigns for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

commit;
