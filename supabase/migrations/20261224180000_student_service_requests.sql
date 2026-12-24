begin;
create table public.student_service_requests (
 id uuid primary key default gen_random_uuid(), student_id uuid not null references public.profiles(id) on delete cascade,
 service_key text not null check (service_key in ('career','coursework','research-proposal','dissertation','internship-report')),
 subject text not null check (length(btrim(subject)) between 1 and 140),
 status text not null default 'open' check (status in ('open','in_progress','resolved','closed')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index student_service_requests_student_updated_idx on public.student_service_requests(student_id,updated_at desc);
create index student_service_requests_status_created_idx on public.student_service_requests(status,created_at desc);
create trigger student_service_requests_set_updated_at before update on public.student_service_requests for each row execute function public.set_updated_at();
create table public.student_service_request_messages (
 id uuid primary key default gen_random_uuid(), request_id uuid not null references public.student_service_requests(id) on delete cascade,
 sender_id uuid not null references public.profiles(id) on delete restrict,
 sender_role text not null check (sender_role in ('student','platformAdmin')),
 body text not null check (length(btrim(body)) between 1 and 4000), created_at timestamptz not null default now()
);
create index student_service_request_messages_request_created_idx on public.student_service_request_messages(request_id,created_at,id);
alter table public.student_service_requests enable row level security;
alter table public.student_service_request_messages enable row level security;
create policy student_service_requests_select_owner_or_admin on public.student_service_requests for select to authenticated using (
 (student_id=(select auth.uid()) and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='student' and p.status='active'))
 or exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='platformAdmin' and p.status='active')
);
create policy student_service_messages_select_owner_or_admin on public.student_service_request_messages for select to authenticated using (
 exists(select 1 from public.student_service_requests r where r.id=request_id and (
  (r.student_id=(select auth.uid()) and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='student' and p.status='active'))
  or exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='platformAdmin' and p.status='active')
 ))
);
revoke all privileges on public.student_service_requests,public.student_service_request_messages from anon,authenticated;
grant select(id,student_id,service_key,subject,status,created_at,updated_at) on public.student_service_requests to authenticated;
grant select(id,request_id,sender_id,sender_role,body,created_at) on public.student_service_request_messages to authenticated;
create or replace function public.create_student_service_request(p_service_key text,p_subject text,p_message text) returns uuid
language plpgsql security definer set search_path=pg_catalog,public as $$ declare v_id uuid; begin
 if not exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='student' and p.status='active') then raise exception 'Active student access required' using errcode='42501'; end if;
 if p_service_key not in ('career','coursework','research-proposal','dissertation','internship-report') then raise exception 'Service is invalid' using errcode='22023'; end if;
 if p_subject is null or length(btrim(p_subject)) not between 1 and 140 then raise exception 'Subject is invalid' using errcode='22023'; end if;
 if p_message is null or length(btrim(p_message)) not between 1 and 4000 then raise exception 'Message is invalid' using errcode='22023'; end if;
 insert into public.student_service_requests(student_id,service_key,subject) values(auth.uid(),p_service_key,btrim(p_subject)) returning id into v_id;
 insert into public.student_service_request_messages(request_id,sender_id,sender_role,body) values(v_id,auth.uid(),'student',btrim(p_message)); return v_id;
end $$;
create or replace function public.reply_student_service_request(p_request_id uuid,p_message text) returns uuid
language plpgsql security definer set search_path=pg_catalog,public as $$ declare v_student_id uuid; v_status text; v_role text; v_id uuid; begin
 select role into v_role from public.profiles where id=auth.uid() and status='active';
 if v_role not in ('student','platformAdmin') then raise exception 'Request access denied' using errcode='42501'; end if;
 select student_id,status into v_student_id,v_status from public.student_service_requests where id=p_request_id;
 if not found then raise exception 'Request not found' using errcode='P0002'; end if;
 if v_role='student' and v_student_id<>auth.uid() then raise exception 'Request access denied' using errcode='42501'; end if;
 if v_status='closed' then raise exception 'This request is closed' using errcode='22023'; end if;
 if p_message is null or length(btrim(p_message)) not between 1 and 4000 then raise exception 'Message is invalid' using errcode='22023'; end if;
 insert into public.student_service_request_messages(request_id,sender_id,sender_role,body) values(p_request_id,auth.uid(),v_role,btrim(p_message)) returning id into v_id;
 update public.student_service_requests set updated_at=now(),status=case when v_role='platformAdmin' and v_status='open' then 'in_progress' when v_role='student' and v_status='resolved' then 'open' else v_status end where id=p_request_id;
 return v_id;
end $$;
revoke all on function public.create_student_service_request(text,text,text) from public,anon;
revoke all on function public.reply_student_service_request(uuid,text) from public,anon;
grant execute on function public.create_student_service_request(text,text,text) to authenticated;
grant execute on function public.reply_student_service_request(uuid,text) to authenticated;
commit;
