begin;

-- Audit records are append-only even for privileged API roles.
create or replace function public.prevent_audit_log_mutation()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE'
     and (to_jsonb(new) - 'actor_id' - 'institution_id') = (to_jsonb(old) - 'actor_id' - 'institution_id')
     and (new.actor_id is not distinct from old.actor_id or new.actor_id is null)
     and (new.institution_id is not distinct from old.institution_id or new.institution_id is null) then
    -- Preserve existing ON DELETE SET NULL foreign-key behavior without allowing
    -- callers to change any audit event or restore a deleted reference.
    return new;
  end if;
  raise exception 'Audit log records are immutable';
end;
$$;
drop trigger if exists audit_logs_immutable on public.audit_logs;
create trigger audit_logs_immutable
  before update or delete on public.audit_logs
  for each row execute function public.prevent_audit_log_mutation();
revoke update, delete on public.audit_logs from anon, authenticated, service_role;

-- Administrative support workflow metadata. Existing participant messaging remains intact.
alter table public.support_conversations
  add column if not exists priority text not null default 'normal',
  add column if not exists assignee_id uuid references public.profiles(id) on delete set null,
  add column if not exists escalated boolean not null default false,
  add column if not exists escalated_at timestamptz,
  add column if not exists resolved_by uuid references auth.users(id) on delete set null,
  add column if not exists resolved_at timestamptz,
  add column if not exists closed_by uuid references auth.users(id) on delete set null,
  add column if not exists closed_at timestamptz;

alter table public.support_conversations drop constraint if exists support_conversations_status_check;
alter table public.support_conversations
  add constraint support_conversations_status_check
  check (status in ('open', 'inProgress', 'waitingForHost', 'waitingForAdmin', 'resolved', 'closed'));
alter table public.support_conversations drop constraint if exists support_conversations_priority_check;
alter table public.support_conversations
  add constraint support_conversations_priority_check
  check (priority in ('low', 'normal', 'high', 'urgent'));

create index if not exists support_conversations_admin_queue_idx
  on public.support_conversations (status, priority, escalated desc, updated_at desc);
create index if not exists support_conversations_assignee_idx
  on public.support_conversations (assignee_id, status, updated_at desc);

create table if not exists public.support_internal_notes (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.support_conversations(id) on delete restrict,
  author_id uuid not null references public.profiles(id) on delete restrict,
  note text not null check (length(btrim(note)) between 1 and 5000),
  created_at timestamptz not null default now()
);
create index if not exists support_internal_notes_conversation_idx
  on public.support_internal_notes (conversation_id, created_at);
alter table public.support_internal_notes enable row level security;
revoke all on public.support_internal_notes from anon;
grant select on public.support_internal_notes to authenticated, service_role;
revoke insert, update, delete on public.support_internal_notes from anon, authenticated, service_role;
create policy support_internal_notes_admin_select on public.support_internal_notes
  for select to authenticated using (public.is_platform_admin());

create or replace function public.prevent_support_internal_note_mutation()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  raise exception 'Support internal notes are immutable';
end;
$$;
create trigger support_internal_notes_immutable
  before update or delete on public.support_internal_notes
  for each row execute function public.prevent_support_internal_note_mutation();

create or replace function public.post_support_ticket_message(
  p_actor_id uuid,
  p_conversation_id uuid,
  p_message text
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_actor public.profiles%rowtype;
  v_ticket public.support_conversations%rowtype;
  v_sender_role text;
  v_next_status text;
  v_message_id uuid;
begin
  select * into v_actor from public.profiles where id = p_actor_id and status = 'active';
  if not found or v_actor.role not in ('platformAdmin', 'hostSupervisor') then
    raise exception 'Not authorized to reply to this support ticket' using errcode = '42501';
  end if;
  if p_message is null or length(btrim(p_message)) not between 1 and 5000 then
    raise exception 'Support message must contain 1 to 5000 characters' using errcode = '22023';
  end if;
  select * into v_ticket from public.support_conversations where id = p_conversation_id for update;
  if not found then raise exception 'Support ticket not found' using errcode = 'P0002'; end if;
  if v_actor.role = 'hostSupervisor' and v_ticket.host_id <> p_actor_id then
    raise exception 'This support ticket is outside your account' using errcode = '42501';
  end if;
  v_sender_role := v_actor.role;
  v_next_status := case when v_sender_role = 'platformAdmin' then 'waitingForHost' else 'waitingForAdmin' end;
  insert into public.support_messages (conversation_id, sender_id, sender_role, message)
    values (p_conversation_id, p_actor_id, v_sender_role, btrim(p_message)) returning id into v_message_id;
  update public.support_conversations
    set status = v_next_status,
        resolved_by = null,
        resolved_at = null,
        closed_by = null,
        closed_at = null
    where id = p_conversation_id;
  insert into public.audit_logs (actor_id, action, target_type, target_id, before_data, after_data)
    values (p_actor_id, 'support_reply_sent', 'support_conversation', p_conversation_id,
      jsonb_build_object('status', v_ticket.status), jsonb_build_object('status', v_next_status, 'messageId', v_message_id));
  return jsonb_build_object('id', v_message_id, 'status', v_next_status);
end;
$$;

create or replace function public.admin_update_support_ticket(
  p_actor_id uuid,
  p_conversation_id uuid,
  p_updates jsonb
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_ticket public.support_conversations%rowtype;
  v_actor public.profiles%rowtype;
  v_status text;
  v_priority text;
  v_assignee uuid;
  v_escalated boolean;
  v_before jsonb;
  v_after jsonb;
  v_changed text[] := array[]::text[];
begin
  select * into v_actor from public.profiles where id = p_actor_id and role = 'platformAdmin' and status = 'active';
  if not found then raise exception 'Active platform administrator required' using errcode = '42501'; end if;
  if p_updates is null or jsonb_typeof(p_updates) is distinct from 'object' or p_updates = '{}'::jsonb then
    raise exception 'Ticket updates must be a non-empty object' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_object_keys(p_updates) as keys(key) where key not in ('status', 'priority', 'assigneeId', 'escalated')) then
    raise exception 'Unsupported support ticket field' using errcode = '22023';
  end if;
  select * into v_ticket from public.support_conversations where id = p_conversation_id for update;
  if not found then raise exception 'Support ticket not found' using errcode = 'P0002'; end if;

  v_status := v_ticket.status;
  v_priority := v_ticket.priority;
  v_assignee := v_ticket.assignee_id;
  v_escalated := v_ticket.escalated;
  v_before := jsonb_build_object('status', v_ticket.status, 'priority', v_ticket.priority, 'assigneeId', v_ticket.assignee_id, 'escalated', v_ticket.escalated);

  if p_updates ? 'status' then
    if jsonb_typeof(p_updates->'status') <> 'string' then raise exception 'Invalid ticket status' using errcode = '22023'; end if;
    v_status := p_updates->>'status';
    if v_status not in ('open', 'inProgress', 'waitingForHost', 'waitingForAdmin', 'resolved', 'closed') then
      raise exception 'Invalid ticket status' using errcode = '22023';
    end if;
    if v_status <> v_ticket.status and (
      (v_ticket.status = 'closed' and v_status <> 'inProgress') or
      (v_ticket.status = 'resolved' and v_status not in ('inProgress', 'closed')) or
      (v_ticket.status not in ('closed', 'resolved') and v_status = 'open')
    ) then raise exception 'Invalid support ticket status transition' using errcode = '23514'; end if;
  end if;
  if p_updates ? 'priority' then
    if jsonb_typeof(p_updates->'priority') <> 'string' then raise exception 'Invalid ticket priority' using errcode = '22023'; end if;
    v_priority := p_updates->>'priority';
    if v_priority not in ('low', 'normal', 'high', 'urgent') then raise exception 'Invalid ticket priority' using errcode = '22023'; end if;
  end if;
  if p_updates ? 'assigneeId' then
    if p_updates->'assigneeId' = 'null'::jsonb then
      v_assignee := null;
    else
      begin v_assignee := (p_updates->>'assigneeId')::uuid;
      exception when invalid_text_representation then raise exception 'Invalid support assignee' using errcode = '22023'; end;
      if not exists (select 1 from public.profiles where id = v_assignee and role = 'platformAdmin' and status = 'active') then
        raise exception 'Assignee must be an active platform administrator' using errcode = '23514';
      end if;
    end if;
  end if;
  if p_updates ? 'escalated' then
    if jsonb_typeof(p_updates->'escalated') <> 'boolean' then raise exception 'Invalid escalation flag' using errcode = '22023'; end if;
    v_escalated := (p_updates->>'escalated')::boolean;
  end if;

  if v_ticket.status is distinct from v_status then v_changed := array_append(v_changed, 'status'); end if;
  if v_ticket.priority is distinct from v_priority then v_changed := array_append(v_changed, 'priority'); end if;
  if v_ticket.assignee_id is distinct from v_assignee then v_changed := array_append(v_changed, 'assigneeId'); end if;
  if v_ticket.escalated is distinct from v_escalated then v_changed := array_append(v_changed, 'escalated'); end if;
  if cardinality(v_changed) = 0 then return to_jsonb(v_ticket); end if;

  update public.support_conversations set
    status = v_status,
    priority = v_priority,
    assignee_id = v_assignee,
    escalated = v_escalated,
    escalated_at = case when v_escalated and not v_ticket.escalated then now() when not v_escalated then null else v_ticket.escalated_at end,
    resolved_by = case when v_status = 'resolved' and v_ticket.status <> 'resolved' then p_actor_id when v_status not in ('resolved', 'closed') then null else v_ticket.resolved_by end,
    resolved_at = case when v_status = 'resolved' and v_ticket.status <> 'resolved' then now() when v_status not in ('resolved', 'closed') then null else v_ticket.resolved_at end,
    closed_by = case when v_status = 'closed' and v_ticket.status <> 'closed' then p_actor_id when v_status <> 'closed' then null else v_ticket.closed_by end,
    closed_at = case when v_status = 'closed' and v_ticket.status <> 'closed' then now() when v_status <> 'closed' then null else v_ticket.closed_at end
    where id = p_conversation_id returning * into v_ticket;
  v_after := jsonb_build_object('status', v_ticket.status, 'priority', v_ticket.priority, 'assigneeId', v_ticket.assignee_id, 'escalated', v_ticket.escalated);
  insert into public.audit_logs (actor_id, action, target_type, target_id, before_data, after_data, metadata)
    values (p_actor_id, 'support_ticket_updated', 'support_conversation', p_conversation_id, v_before, v_after, jsonb_build_object('changedFields', to_jsonb(v_changed)));
  return to_jsonb(v_ticket);
end;
$$;

create or replace function public.admin_add_support_internal_note(
  p_actor_id uuid,
  p_conversation_id uuid,
  p_note text
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_note_id uuid;
  v_count integer;
begin
  if not exists (select 1 from public.profiles where id = p_actor_id and role = 'platformAdmin' and status = 'active') then
    raise exception 'Active platform administrator required' using errcode = '42501';
  end if;
  if p_note is null or length(btrim(p_note)) not between 1 and 5000 then
    raise exception 'Internal note must contain 1 to 5000 characters' using errcode = '22023';
  end if;
  perform 1 from public.support_conversations where id = p_conversation_id for update;
  if not found then raise exception 'Support ticket not found' using errcode = 'P0002'; end if;
  insert into public.support_internal_notes (conversation_id, author_id, note)
    values (p_conversation_id, p_actor_id, btrim(p_note)) returning id into v_note_id;
  get diagnostics v_count = row_count;
  insert into public.audit_logs (actor_id, action, target_type, target_id, after_data)
    values (p_actor_id, 'support_internal_note_added', 'support_conversation', p_conversation_id,
      jsonb_build_object('noteId', v_note_id, 'characterCount', length(btrim(p_note))));
  return jsonb_build_object('id', v_note_id, 'conversationId', p_conversation_id, 'created', v_count = 1);
end;
$$;

create or replace function public.admin_set_integration_endpoint_status(
  p_actor_id uuid,
  p_endpoint_id uuid,
  p_status text
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_endpoint public.integration_endpoints%rowtype;
  v_previous text;
begin
  if not exists (select 1 from public.profiles where id = p_actor_id and role = 'platformAdmin' and status = 'active') then
    raise exception 'Active platform administrator required' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('active', 'paused', 'revoked') then raise exception 'Invalid integration endpoint status' using errcode = '22023'; end if;
  select * into v_endpoint from public.integration_endpoints where id = p_endpoint_id for update;
  if not found then raise exception 'Integration endpoint not found' using errcode = 'P0002'; end if;
  v_previous := v_endpoint.status;
  if v_previous = 'revoked' and p_status <> 'revoked' then raise exception 'Revoked integration endpoints cannot be reactivated' using errcode = '23514'; end if;
  if v_previous = p_status then return jsonb_build_object('id', p_endpoint_id, 'status', v_previous, 'unchanged', true); end if;
  update public.integration_endpoints set status = p_status where id = p_endpoint_id returning * into v_endpoint;
  insert into public.audit_logs (actor_id, action, target_type, target_id, before_data, after_data, institution_id)
    values (p_actor_id, 'integration_endpoint_status_changed', 'integration_endpoint', p_endpoint_id,
      jsonb_build_object('status', v_previous), jsonb_build_object('status', p_status), v_endpoint.institution_id);
  return jsonb_build_object('id', v_endpoint.id, 'status', v_endpoint.status);
end;
$$;

revoke all on function public.post_support_ticket_message(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.admin_update_support_ticket(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.admin_add_support_internal_note(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.admin_set_integration_endpoint_status(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.post_support_ticket_message(uuid, uuid, text) to service_role;
grant execute on function public.admin_update_support_ticket(uuid, uuid, jsonb) to service_role;
grant execute on function public.admin_add_support_internal_note(uuid, uuid, text) to service_role;
grant execute on function public.admin_set_integration_endpoint_status(uuid, uuid, text) to service_role;

commit;
