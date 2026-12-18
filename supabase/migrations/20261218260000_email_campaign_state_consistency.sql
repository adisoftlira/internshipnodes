begin;

-- Keep delivery state, approval evidence, and review metadata aligned for all
-- future writes. Existing legacy conflicts are reconciled explicitly through
-- the audited admin API action rather than silently promoted by a migration.
create or replace function public.validate_email_campaign_state()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  review_state text := coalesce(new.metadata ->> 'reviewState', 'draft');
begin
  if new.status in ('approved', 'scheduled', 'sending', 'completed', 'partially_failed') then
    if new.approved_by is null or new.approved_at is null or review_state not in ('approved', 'published') then
      raise exception using errcode = '23514', message = 'Email campaign approval evidence must match its delivery state.';
    end if;
  elsif new.status = 'draft' then
    if review_state not in ('draft', 'pending_approval') or new.approved_by is not null or new.approved_at is not null then
      raise exception using errcode = '23514', message = 'Draft email campaigns cannot retain approval evidence.';
    end if;
  elsif new.status = 'cancelled' then
    if new.approved_by is not null or new.approved_at is not null or new.launched_by is not null or new.launched_at is not null then
      raise exception using errcode = '23514', message = 'Cancelled email campaigns cannot retain active approval or launch evidence.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists validate_email_campaign_state_trigger on public.email_campaigns;
create trigger validate_email_campaign_state_trigger
before insert or update on public.email_campaigns
for each row execute function public.validate_email_campaign_state();

commit;
