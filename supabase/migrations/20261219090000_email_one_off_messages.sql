begin;

-- One-off administrator messages are intentionally separate from automated
-- notification deliveries. Historical deliveries are not rewritten.
create table if not exists public.email_one_off_messages (
  id uuid primary key default gen_random_uuid(),
  idempotency_key text not null unique check (idempotency_key ~ '^[A-Za-z0-9._:-]{8,160}$'),
  recipient_email text not null check (recipient_email = lower(recipient_email) and length(recipient_email) between 3 and 320),
  recipient_mask text not null check (length(recipient_mask) between 3 and 320),
  subject text not null check (length(btrim(subject)) between 1 and 180),
  message_body text not null check (length(btrim(message_body)) between 1 and 100000),
  template_id uuid references public.email_templates(id) on delete restrict,
  status text not null default 'sending' check (status in ('sending', 'sent', 'delivered', 'failed', 'suppressed')),
  failure_code text check (failure_code is null or failure_code ~ '^[a-z][a-z0-9_.-]{1,80}$'),
  safe_failure_message text,
  provider_message_id text,
  requested_by uuid not null references public.profiles(id) on delete restrict,
  requested_at timestamptz not null default now(),
  sent_at timestamptz,
  delivered_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint email_one_off_message_no_hidden_copy check (recipient_email is not null)
);
create index if not exists email_one_off_messages_activity_idx on public.email_one_off_messages (requested_at desc, id desc);
create index if not exists email_one_off_messages_status_idx on public.email_one_off_messages (status, requested_at desc);

create trigger email_one_off_messages_updated_at before update on public.email_one_off_messages for each row execute function public.set_updated_at();

alter table public.email_one_off_messages enable row level security;
revoke all privileges on public.email_one_off_messages from public, anon, authenticated;

-- Reads and writes are performed only by the server-side app API after the
-- platform-admin check; no browser role receives direct table access.
comment on table public.email_one_off_messages is 'Administrator one-off email activity. Recipient and body are never exposed by activity reads.';

commit;
