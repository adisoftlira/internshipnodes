begin;

-- Recover deliveries abandoned after a worker claimed them. The existing ledger
-- remains the single queue; this only adds a bounded claim lease.
alter table public.notification_deliveries
  add column if not exists processing_started_at timestamptz;
alter table public.notification_deliveries
  add column if not exists processing_lease_id uuid;

create index if not exists notification_deliveries_email_processing_lease_idx
  on public.notification_deliveries (processing_started_at)
  where channel = 'email' and status = 'processing';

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
      processing_lease_id = gen_random_uuid(),
      attempt_count = attempt_count + 1,
      last_attempt_at = now(),
      processing_started_at = now(),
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
      or (status = 'processing' and processing_started_at < now() - interval '15 minutes')
    )
  returning * into claimed;
  return claimed;
end;
$$;

-- At most one active version can be selected for a template and locale.
create unique index if not exists email_templates_one_active_version_idx
  on public.email_templates (template_key, locale)
  where status = 'active';

commit;
