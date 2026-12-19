begin;

-- Campaign state transition and materialized recipient creation must commit or
-- roll back together. This prevents cancelled or conflicted campaigns leaving
-- queued rows that a worker could later deliver.
create or replace function public.launch_email_campaign_with_deliveries(
  p_campaign_id uuid,
  p_actor_id uuid,
  p_deliveries jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  campaign_row public.email_campaigns%rowtype;
  recipient_count integer;
  inserted_count integer;
  next_status text;
  v_launched_at timestamptz := now();
begin
  if p_actor_id is null then
    raise exception 'campaign actor is required';
  end if;
  if p_deliveries is null or jsonb_typeof(p_deliveries) <> 'array' then
    raise exception 'campaign deliveries must be a JSON array';
  end if;

  recipient_count := jsonb_array_length(p_deliveries);
  if recipient_count > 5000 then
    raise exception 'campaign audience exceeds the safe 5000-recipient limit';
  end if;

  select * into campaign_row
  from public.email_campaigns
  where id = p_campaign_id
  for update;

  if not found
     or campaign_row.status not in ('approved', 'scheduled')
     or campaign_row.approved_by is null
     or campaign_row.approved_at is null
     or coalesce(campaign_row.metadata ->> 'reviewState', '') not in ('approved', 'published') then
    raise exception 'campaign is not approved and launchable';
  end if;

  next_status := case when recipient_count = 0 then 'completed' else 'sending' end;
  update public.email_campaigns
  set status = next_status,
      launched_by = p_actor_id,
      launched_at = v_launched_at,
      completed_at = case when recipient_count = 0 then v_launched_at else null end
  where id = p_campaign_id;

  insert into public.notification_deliveries (
    recipient_id,
    newsletter_subscription_email,
    channel,
    status,
    attempt_count,
    email_category_key,
    email_template_id,
    email_campaign_id
  )
  select
    nullif(item ->> 'recipient_id', '')::uuid,
    nullif(item ->> 'newsletter_subscription_email', ''),
    'email',
    'queued',
    0,
    campaign_row.category_key,
    campaign_row.template_id,
    campaign_row.id
  from jsonb_array_elements(p_deliveries) as item
  on conflict do nothing;

  get diagnostics inserted_count = row_count;
  if inserted_count <> recipient_count then
    raise exception 'campaign audience changed while launch rows were being created';
  end if;

  return jsonb_build_object(
    'id', p_campaign_id,
    'status', next_status,
    'recipient_count', recipient_count
  );
end;
$$;

-- Settlement and explicit retry both lock the campaign row. This makes the
-- final status decision serialize with retries, so a campaign cannot become
-- completed while a retry is simultaneously returning a delivery to queued.
create or replace function public.finalize_email_campaign_if_settled(p_campaign_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  campaign_row public.email_campaigns%rowtype;
  has_deliveries boolean;
  has_outstanding boolean;
  has_failure boolean;
  next_status text;
begin
  select * into campaign_row
  from public.email_campaigns
  where id = p_campaign_id
  for update;

  if not found then
    return jsonb_build_object('status', 'missing', 'settled', false);
  end if;
  if campaign_row.status <> 'sending' then
    return jsonb_build_object('status', campaign_row.status, 'settled', false);
  end if;

  select exists (
    select 1 from public.notification_deliveries
    where email_campaign_id = p_campaign_id
  ) into has_deliveries;
  if not has_deliveries then
    return jsonb_build_object('status', 'sending', 'settled', false);
  end if;

  select exists (
    select 1 from public.notification_deliveries
    where email_campaign_id = p_campaign_id
      and (status in ('queued', 'processing') or (status = 'failed' and next_attempt_at is not null))
  ) into has_outstanding;
  if has_outstanding then
    return jsonb_build_object('status', 'sending', 'settled', false);
  end if;

  select exists (
    select 1 from public.notification_deliveries
    where email_campaign_id = p_campaign_id and status in ('failed', 'suppressed')
  ) into has_failure;
  next_status := case when has_failure then 'partially_failed' else 'completed' end;

  update public.email_campaigns
  set status = next_status, completed_at = now()
  where id = p_campaign_id and status = 'sending';

  return jsonb_build_object('status', next_status, 'settled', true);
end;
$$;

-- Reopen a partially failed campaign and enqueue an explicitly approved retry
-- in one transaction; cancelled campaigns can never be revived this way.
create or replace function public.request_email_delivery_retry_atomic(
  p_delivery_id uuid,
  p_actor_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  delivery_row public.notification_deliveries%rowtype;
  campaign_row public.email_campaigns%rowtype;
  retry_at timestamptz := now();
begin
  if p_actor_id is null then
    raise exception 'retry actor is required';
  end if;

  select * into delivery_row
  from public.notification_deliveries
  where id = p_delivery_id and channel = 'email'
  for update;

  if not found or delivery_row.status <> 'failed' or delivery_row.attempt_count >= 5 then
    raise exception 'delivery is not eligible for retry';
  end if;

  if delivery_row.email_campaign_id is not null then
    select * into campaign_row
    from public.email_campaigns
    where id = delivery_row.email_campaign_id
    for update;

    if not found or campaign_row.status not in ('sending', 'partially_failed') then
      raise exception 'campaign is not eligible for delivery retry';
    end if;

    if campaign_row.status = 'partially_failed' then
      update public.email_campaigns
      set status = 'sending', completed_at = null, updated_by = p_actor_id
      where id = campaign_row.id;
    end if;
  end if;

  update public.notification_deliveries
  set status = 'queued',
      next_attempt_at = retry_at,
      last_error = null,
      failure_code = null,
      updated_at = retry_at
  where id = p_delivery_id
  returning * into delivery_row;

  return jsonb_build_object(
    'id', delivery_row.id,
    'status', delivery_row.status,
    'attempt_count', delivery_row.attempt_count,
    'next_attempt_at', delivery_row.next_attempt_at
  );
end;
$$;

revoke all on function public.launch_email_campaign_with_deliveries(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.launch_email_campaign_with_deliveries(uuid, uuid, jsonb) to service_role;
revoke all on function public.request_email_delivery_retry_atomic(uuid, uuid) from public, anon, authenticated;
grant execute on function public.request_email_delivery_retry_atomic(uuid, uuid) to service_role;
revoke all on function public.finalize_email_campaign_if_settled(uuid) from public, anon, authenticated;
grant execute on function public.finalize_email_campaign_if_settled(uuid) to service_role;

commit;
