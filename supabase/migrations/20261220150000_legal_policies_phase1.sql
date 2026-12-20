begin;
create table if not exists public.legal_documents (
  id uuid primary key default gen_random_uuid(), title text not null check (length(title) between 2 and 240), slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'), description text not null check (length(description) <= 2000), blocks jsonb not null default '[]'::jsonb, status text not null default 'draft' check (status in ('draft','published','archived')), version integer not null default 0 check (version >= 0), created_at timestamptz not null default now(), updated_at timestamptz not null default now(), published_at timestamptz, updated_by uuid references public.profiles(id) on delete set null
);
create table if not exists public.legal_document_versions (
  id uuid primary key default gen_random_uuid(), document_id uuid not null references public.legal_documents(id) on delete cascade, version integer not null check (version > 0), title text not null, slug text not null, description text not null, blocks jsonb not null, published_at timestamptz not null default now(), published_by uuid references public.profiles(id) on delete set null, unique(document_id, version)
);
alter table public.legal_documents enable row level security;
alter table public.legal_document_versions enable row level security;
revoke all on public.legal_documents from anon, authenticated;
revoke all on public.legal_document_versions from anon, authenticated;
grant select on public.legal_document_versions to anon, authenticated;
create policy legal_documents_admin_select on public.legal_documents for select to authenticated using (public.is_platform_admin());
create policy legal_documents_admin_write on public.legal_documents for all to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy legal_versions_admin_select on public.legal_document_versions for select to authenticated using (public.is_platform_admin());
create policy legal_versions_public_published_select on public.legal_document_versions for select to anon, authenticated using (published_at is not null);
create or replace function public.validate_legal_blocks(value jsonb) returns boolean language plpgsql immutable as $$ declare item jsonb; begin if jsonb_typeof(value) <> 'array' or jsonb_array_length(value) > 200 then return false; end if; for item in select * from jsonb_array_elements(value) loop if jsonb_typeof(item) <> 'object' or not (item ? 'id') or not (item ? 'type') or not (item ? 'content') or item->>'type' not in ('DOCUMENT_TITLE','SECTION_HEADING','SUBHEADING','BODY_TEXT','BULLET_LIST','NUMBERED_LIST','IMPORTANT_NOTICE','FOOTER_TEXT','HYPERLINK') or jsonb_typeof(item->'content') <> 'string' or length(trim(item->>'content')) = 0 then return false; end if; if item->>'type' = 'HYPERLINK' and (item->>'href' !~* '^https://') then return false; end if; end loop; return true; end $$;
alter table public.legal_documents add constraint legal_documents_blocks_check check (public.validate_legal_blocks(blocks));
alter table public.legal_document_versions add constraint legal_versions_blocks_check check (public.validate_legal_blocks(blocks));
create index if not exists legal_documents_status_updated_idx on public.legal_documents(status, updated_at desc);
create index if not exists legal_document_versions_slug_published_idx on public.legal_document_versions(slug, published_at desc);
create or replace view public.public_legal_documents as select distinct on (slug) id, document_id, version, title, slug, description, blocks, published_at from public.legal_document_versions order by slug, version desc;
grant select on public.public_legal_documents to anon, authenticated;
insert into public.legal_documents(slug, title, description) values
('privacy-policy', 'Privacy Policy', 'Draft policy — content requires approval before publication.'),
('terms-of-service', 'Terms of Service', 'Draft policy — content requires approval before publication.'),
('cookie-policy', 'Cookie Policy / Notice', 'Draft policy — content requires approval before publication.'),
('academic-integrity-policy', 'Academic Integrity Policy', 'Draft policy — content requires approval before publication.'),
('academic-services-terms', 'Academic Services Terms', 'Draft policy — content requires approval before publication.'),
('refund-cancellation-policy', 'Refund and Cancellation Policy', 'Draft policy — content requires approval before publication.'),
('acceptable-use-policy', 'Acceptable Use Policy', 'Draft policy — content requires approval before publication.'),
('copyright-intellectual-property-policy', 'Copyright and Intellectual Property Policy', 'Draft policy — content requires approval before publication.'),
('complaints-dispute-resolution-policy', 'Complaints and Dispute Resolution Policy', 'Draft policy — content requires approval before publication.')
on conflict (slug) do nothing;
comment on table public.legal_documents is 'Mutable admin metadata and current draft state; public reads use immutable published versions.';
comment on table public.legal_document_versions is 'Immutable publication history for Legal & Policies documents.';
commit;
