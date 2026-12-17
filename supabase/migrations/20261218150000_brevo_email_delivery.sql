begin;

-- Phase 2 reuses notification_deliveries. processing is a short-lived claim state;
-- no competing outbox or email queue is introduced.
alter table public.notification_deliveries
  drop constraint if exists notification_deliveries_status_check;
alter table public.notification_deliveries
  add constraint notification_deliveries_status_check
  check (status in ('queued', 'processing', 'sent', 'delivered', 'failed', 'suppressed'));

alter table public.notification_deliveries
  add column if not exists next_attempt_at timestamptz,
  add column if not exists last_attempt_at timestamptz,
  add column if not exists failure_code text check (failure_code is null or failure_code ~ '^[a-z][a-z0-9_.-]{1,80}$');

create index if not exists notification_deliveries_email_retry_idx
  on public.notification_deliveries (channel, status, next_attempt_at, queued_at)
  where channel = 'email' and status in ('queued', 'failed');

create or replace function public.claim_notification_email_delivery(p_delivery_id uuid)
returns public.notification_deliveries
language plpgsql
security definer
set search_path = public
as $$
declare
  claimed public.notification_deliveries%rowtype;
begin
  update public.notification_deliveries
  set status = 'processing',
      attempt_count = attempt_count + 1,
      last_attempt_at = now(),
      last_error = null,
      failure_code = null,
      next_attempt_at = null,
      updated_at = now()
  where id = p_delivery_id
    and channel = 'email'
    and attempt_count < 5
    and (
      (status = 'queued' and (next_attempt_at is null or next_attempt_at <= now()))
      or (status = 'failed' and next_attempt_at is not null and next_attempt_at <= now())
    )
  returning * into claimed;
  return claimed;
end;
$$;

revoke all on function public.claim_notification_email_delivery(uuid) from public, anon, authenticated;
grant execute on function public.claim_notification_email_delivery(uuid) to service_role;

commit;
