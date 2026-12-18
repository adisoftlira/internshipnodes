begin;

-- Phase 7 extends the existing subscriber and notification ledger. No competing
-- subscriber table, outbox, or delivery queue is introduced.
alter table public.weekly_email_subscriptions
  add column if not exists subscriber_name text check (subscriber_name is null or length(btrim(subscriber_name)) between 1 and 160);

alter table public.email_campaigns
  drop constraint if exists email_campaigns_status_check;
alter table public.email_campaigns
  add constraint email_campaigns_status_check
  check (status in ('draft', 'scheduled', 'approved', 'sending', 'completed', 'partially_failed', 'cancelled'));

alter table public.email_campaigns
  add column if not exists approved_by uuid references public.profiles(id) on delete set null,
  add column if not exists approved_at timestamptz,
  add column if not exists launched_by uuid references public.profiles(id) on delete set null,
  add column if not exists launched_at timestamptz,
  add column if not exists completed_at timestamptz;

alter table public.notification_deliveries
  add column if not exists email_context jsonb not null default '{}'::jsonb,
  add constraint notification_deliveries_email_context_check
    check (jsonb_typeof(email_context) = 'object');

create table if not exists public.email_provider_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('brevo')),
  provider_event_id text not null check (length(btrim(provider_event_id)) between 1 and 240),
  event_type text not null check (event_type in ('delivered', 'hard_bounce', 'soft_bounce', 'spam', 'blocked', 'invalid')),
  email text check (email is null or (email = lower(email) and length(email) between 3 and 320)),
  provider_message_id text,
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  unique (provider, provider_event_id)
);
create index if not exists email_provider_events_message_idx on public.email_provider_events (provider_message_id, received_at desc);

alter table public.email_provider_events enable row level security;
revoke all on public.email_provider_events from public, anon, authenticated;
grant select on public.email_provider_events to authenticated;
create policy email_provider_events_admin_select on public.email_provider_events for select to authenticated
  using (public.is_platform_admin());

-- Campaign delivery rows are immutable recipient identities once materialized;
-- the existing partial unique indexes provide campaign idempotency.
create index if not exists notification_deliveries_campaign_delivery_state_idx
  on public.notification_deliveries (email_campaign_id, status, queued_at desc)
  where email_campaign_id is not null;

commit;
