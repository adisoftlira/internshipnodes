#!/usr/bin/env bash
set -euo pipefail

: "${SUPABASE_DB_URL:?SUPABASE_DB_URL must be configured for production schema verification}"
command -v psql >/dev/null 2>&1 || { echo "psql is required for production schema verification" >&2; exit 1; }

psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 <<'SQL'
create temporary table expected_migrations(version text primary key);
insert into expected_migrations(version) values
  ('20261209040000'),
  ('20261209130000'),
  ('20261213080000'),
  ('20261213140000'),
  ('20261213090000'),
  ('20261214090000'),
  ('20261214100000'),
  ('20261214110000'),
  ('20261214120000'),
  ('20261214150000'),
  ('20261214160000'),
  ('20261214170000'),
  ('20261214200000'),
  ('20261215090000'),
  ('20261215120000'),
  ('20261216180000'),
  ('20261216190000'),
  ('20261217090000'),
  ('20261217130000'),
  ('20261218100000'),
  ('20261218130000'),
  ('20261218150000'),
  ('20261218170000'),
  ('20261218200000'),
  ('20261218210000'),
  ('20261218220000'),
  ('20261218230000'),
  ('20261218240000'),
  ('20261218250000'),
  ('20261218260000'),
  ('20261219090000'),
  ('20261219093000'),
  ('20261219093500'),
  ('20261219100000'),
  ('20261219110000'),
  ('20261220133200'),
  ('20261220150000'),
  ('20261222100000'),
  ('20261224180000'),
  ('20261225120000'),
  ('20261216090000'),
  ('20261216120000'),
  ('20261216150000'),
  ('20261216170000'),
  ('20261217100000'),
  ('20261217110000'),
  ('20261217120000'),
  ('20261220110000'),
  ('20261220160000'),
  ('20270101120000'),
  ('20270102120000'),
  ('20270102130000');

do $$
declare missing text;
begin
  select string_agg(version, ', ' order by version) into missing
  from expected_migrations e
  where not exists (
    select 1 from supabase_migrations.schema_migrations m where m.version = e.version
  );
  if missing is not null then
    raise exception 'Required migration versions are missing: %', missing;
  end if;
end $$;

do $$
declare view_options text[];
begin
  select c.reloptions into view_options
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname = 'public_student_profiles' and c.relkind = 'v';

  if view_options is null then
    raise exception 'public_student_profiles view is missing';
  end if;
  if 'security_invoker=true' = any(view_options) then
    raise exception 'public_student_profiles must remain a security-definer projection';
  end if;
  if not has_table_privilege('anon', 'public.public_student_profiles', 'select') then
    raise exception 'anon cannot select the public student directory projection';
  end if;
  if has_table_privilege('anon', 'public.profiles', 'select') then
    raise exception 'anon can select public.profiles directly';
  end if;
end $$;

create temporary table expected_tables(name text primary key);
insert into expected_tables(name) values
  ('placement_history'),
  ('supervision_configurations'), ('competency_frameworks'), ('competencies'),
  ('placement_competencies'), ('competency_assessments'), ('assessment_rubrics'),
  ('assessment_criteria'), ('placement_assessments'), ('placement_assessment_scores'),
  ('notification_preferences'), ('notification_deliveries'), ('integration_endpoints'),
  ('integration_deliveries'), ('data_exchange_jobs'), ('api_rate_limit_events'),
  ('support_internal_notes'), ('media_assets'), ('website_image_assignments'), ('media_upload_intents'),
  ('student_skills'), ('skill_endorsements'), ('media_collections'),
  ('media_collection_assets'), ('website_image_collection_mappings'),
  ('student_cv_documents'), ('student_cv_evidence'), ('email_categories'), ('email_preferences'), ('email_preference_events'),
  ('email_suppressions'), ('newsletter_subscription_events'), ('email_templates'), ('email_campaigns'), ('email_provider_events'), ('email_one_off_messages'), ('legal_documents'), ('legal_document_versions'), ('student_saved_placements'),
  ('student_service_requests'), ('student_service_request_messages');

do $$
declare missing text;
begin
  select string_agg(name, ', ' order by name) into missing
  from expected_tables e
  where to_regclass('public.' || e.name) is null;
  if missing is not null then
    raise exception 'Required public tables are missing: %', missing;
  end if;
end $$;

do $$
declare missing text;
begin
  select string_agg(name, ', ' order by name) into missing
  from expected_tables e
  where not exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = e.name and c.relkind = 'r' and c.relrowsecurity
  );
  if missing is not null then
    raise exception 'RLS is not enabled on required public tables: %', missing;
  end if;
end $$;

do $$
declare missing text;
begin
  select string_agg(required.policy_name, ', ' order by required.policy_name) into missing
  from (values
    ('student_cv_documents_select_own_active_student', 'SELECT'),
    ('student_cv_documents_insert_own_active_student', 'INSERT'),
    ('student_cv_documents_update_own_active_student', 'UPDATE'),
    ('student_cv_documents_delete_own_active_student', 'DELETE')
  ) as required(policy_name, command)
  where not exists (
    select 1 from pg_policies p
    where p.schemaname = 'public'
      and p.tablename = 'student_cv_documents'
      and p.policyname = required.policy_name
      and p.cmd = required.command
      and p.roles @> ARRAY['authenticated']::name[]
      and (coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) ilike '%student_id%'
      and (coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) ilike '%auth.uid%'
      and (coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) ilike '%student%'
      and (coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) ilike '%active%'
  );
  if missing is not null then
    raise exception 'Required owner-scoped student CV policies are missing or incomplete: %', missing;
  end if;
end $$;

do $$
declare missing text;
begin
  select string_agg(required.policy_name, ', ' order by required.policy_name) into missing
  from (values
    ('student_service_requests_select_owner_or_admin', 'student_service_requests'),
    ('student_service_messages_select_owner_or_admin', 'student_service_request_messages')
  ) as required(policy_name, table_name)
  where not exists (
    select 1 from pg_policies p
    where p.schemaname = 'public'
      and p.tablename = required.table_name
      and p.policyname = required.policy_name
      and p.cmd = 'SELECT'
      and p.roles @> ARRAY['authenticated']::name[]
      and coalesce(p.qual, '') ilike '%auth.uid%'
      and coalesce(p.qual, '') ilike '%student%'
      and coalesce(p.qual, '') ilike '%platformAdmin%'
      and coalesce(p.qual, '') ilike '%active%'
  );
  if missing is not null then
    raise exception 'Required owner/admin student service request policies are missing or incomplete: %', missing;
  end if;
end $$;

do $$
begin
  if has_table_privilege('anon', 'public.student_service_requests', 'SELECT')
    or has_table_privilege('anon', 'public.student_service_requests', 'INSERT')
    or has_table_privilege('anon', 'public.student_service_requests', 'UPDATE')
    or has_table_privilege('anon', 'public.student_service_requests', 'DELETE')
    or has_table_privilege('anon', 'public.student_service_request_messages', 'SELECT')
    or has_table_privilege('anon', 'public.student_service_request_messages', 'INSERT')
    or has_table_privilege('anon', 'public.student_service_request_messages', 'UPDATE')
    or has_table_privilege('anon', 'public.student_service_request_messages', 'DELETE') then
    raise exception 'Anonymous role has access to student service requests or messages';
  end if;
  if has_table_privilege('authenticated', 'public.student_service_requests', 'INSERT')
    or has_table_privilege('authenticated', 'public.student_service_requests', 'UPDATE')
    or has_table_privilege('authenticated', 'public.student_service_requests', 'DELETE')
    or has_table_privilege('authenticated', 'public.student_service_request_messages', 'INSERT')
    or has_table_privilege('authenticated', 'public.student_service_request_messages', 'UPDATE')
    or has_table_privilege('authenticated', 'public.student_service_request_messages', 'DELETE')
    or not has_column_privilege('authenticated', 'public.student_service_requests', 'id', 'SELECT')
    or not has_column_privilege('authenticated', 'public.student_service_requests', 'student_id', 'SELECT')
    or not has_column_privilege('authenticated', 'public.student_service_requests', 'status', 'SELECT')
    or not has_column_privilege('authenticated', 'public.student_service_request_messages', 'request_id', 'SELECT')
    or not has_column_privilege('authenticated', 'public.student_service_request_messages', 'body', 'SELECT') then
    raise exception 'Student service request grants do not match read-only client access expectations';
  end if;
  if not has_function_privilege('authenticated', 'public.create_student_service_request(text,text,text)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.reply_student_service_request(uuid,text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.create_student_service_request(text,text,text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.reply_student_service_request(uuid,text)', 'EXECUTE') then
    raise exception 'Student service request RPC grants are missing or exposed to anonymous clients';
  end if;
  if not exists (
    select 1 from pg_proc p
    where p.oid = to_regprocedure('public.create_student_service_request(text,text,text)')
      and p.prosecdef and exists (
        select 1 from unnest(p.proconfig) as cfg(setting)
        where replace(cfg.setting, ' ', '') = 'search_path=pg_catalog,public'
      )
  ) or not exists (
    select 1 from pg_proc p
    where p.oid = to_regprocedure('public.reply_student_service_request(uuid,text)')
      and p.prosecdef and exists (
        select 1 from unnest(p.proconfig) as cfg(setting)
        where replace(cfg.setting, ' ', '') = 'search_path=pg_catalog,public'
      )
  ) then
    raise exception 'Student service request RPCs are missing secure definer/search-path configuration';
  end if;
end $$;

do $$
begin
  if has_table_privilege('anon', 'public.student_cv_documents', 'SELECT')
    or has_table_privilege('anon', 'public.student_cv_documents', 'INSERT')
    or has_table_privilege('anon', 'public.student_cv_documents', 'UPDATE')
    or has_table_privilege('anon', 'public.student_cv_documents', 'DELETE')
    or has_column_privilege('anon', 'public.student_cv_documents', 'content', 'SELECT') then
    raise exception 'Anonymous role has access to student CV documents';
  end if;
  if not has_column_privilege('authenticated', 'public.student_cv_documents', 'id', 'SELECT')
    or not has_column_privilege('authenticated', 'public.student_cv_documents', 'content', 'SELECT')
    or not has_column_privilege('authenticated', 'public.student_cv_documents', 'title', 'INSERT')
    or not has_column_privilege('authenticated', 'public.student_cv_documents', 'content', 'INSERT')
    or not has_column_privilege('authenticated', 'public.student_cv_documents', 'title', 'UPDATE')
    or not has_column_privilege('authenticated', 'public.student_cv_documents', 'content', 'UPDATE')
    or not has_table_privilege('authenticated', 'public.student_cv_documents', 'DELETE')
    or has_column_privilege('authenticated', 'public.student_cv_documents', 'student_id', 'INSERT')
    or has_column_privilege('authenticated', 'public.student_cv_documents', 'student_id', 'UPDATE')
    or has_column_privilege('authenticated', 'public.student_cv_documents', 'status', 'UPDATE') then
    raise exception 'Student CV grants do not match owner-only, title-and-content update expectations';
  end if;
end $$;

do $$
begin
  if not has_column_privilege('authenticated', 'public.profiles', 'biography', 'UPDATE')
    or not has_column_privilege('authenticated', 'public.profiles', 'education', 'UPDATE')
    or not has_column_privilege('authenticated', 'public.profiles', 'experience', 'UPDATE')
    or not has_column_privilege('authenticated', 'public.profiles', 'linkedin_url', 'UPDATE')
    or not has_column_privilege('authenticated', 'public.profiles', 'portfolio_url', 'UPDATE')
    or not has_column_privilege('authenticated', 'public.profiles', 'github_url', 'UPDATE')
    or not has_column_privilege('authenticated', 'public.profiles', 'directory_visibility', 'UPDATE') then
    raise exception 'Profile editor grants are incomplete';
  end if;
  if has_column_privilege('authenticated', 'public.profiles', 'role', 'UPDATE')
    or has_column_privilege('authenticated', 'public.profiles', 'status', 'UPDATE')
    or has_column_privilege('authenticated', 'public.profiles', 'protected_admin', 'UPDATE') then
    raise exception 'Protected profile fields are writable by authenticated users';
  end if;
end $$;

do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'profile_revision' and data_type = 'bigint') then
    raise exception 'Profile revision column is missing';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'profiles_profile_revision_before_update' and tgrelid = 'public.profiles'::regclass and not tgisinternal) then
    raise exception 'Profile revision trigger is missing';
  end if;
  if not exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'profile_files_one_active_picture_per_profile_idx') then
    raise exception 'Active profile picture uniqueness index is missing';
  end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'replace_profile_picture_metadata' and p.prosecdef and pg_get_functiondef(p.oid) ilike '%search_path%') then
    raise exception 'Atomic profile picture replacement RPC is missing or insecure';
  end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'remove_profile_picture_metadata' and p.prosecdef and pg_get_functiondef(p.oid) ilike '%search_path%') then
    raise exception 'Atomic profile picture removal RPC is missing or insecure';
  end if;
  if not has_function_privilege('service_role', 'public.replace_profile_picture_metadata(uuid,text,text,text,bigint)', 'EXECUTE')
    or not has_function_privilege('service_role', 'public.remove_profile_picture_metadata(uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.replace_profile_picture_metadata(uuid,text,text,text,bigint)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.remove_profile_picture_metadata(uuid)', 'EXECUTE') then
    raise exception 'Profile picture RPC privileges are not service-only';
  end if;
end $$;

create temporary table expected_skill_columns(column_name text primary key, data_type text not null);
insert into expected_skill_columns values
  ('category', 'text'), ('description', 'text'), ('evidence_url', 'text'), ('status', 'text'),
  ('submitted_placement_id', 'uuid'), ('submitted_at', 'timestamp with time zone'),
  ('review_feedback', 'text'), ('reviewed_by', 'uuid'), ('reviewed_at', 'timestamp with time zone');
do $$
declare missing text;
begin
  select string_agg(e.column_name, ', ' order by e.column_name) into missing
  from expected_skill_columns e
  where not exists (
    select 1 from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = 'student_skills'
      and c.column_name = e.column_name and c.data_type = e.data_type
  );
  if missing is not null then
    raise exception 'Required student skill columns are missing or have incorrect types: %', missing;
  end if;
end $$;

do $$
declare missing text;
begin
  select string_agg(required.column_name, ', ' order by required.column_name) into missing
  from (values ('width_px'), ('height_px'), ('storage_state'), ('media_kind'), ('duration_seconds'), ('poster_asset_id')) as required(column_name)
  where not exists (
    select 1 from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = 'media_assets' and c.column_name = required.column_name
  );
  if missing is not null then
    raise exception 'Required media lifecycle columns are missing: %', missing;
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = 'media_assets'
      and c.column_name = 'media_kind' and c.data_type = 'text'
      and c.is_nullable = 'NO' and c.column_default ilike '%image%'
  ) then
    raise exception 'media_kind must be non-null text defaulting to image';
  end if;
  if not exists (
    select 1 from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = 'media_assets'
      and c.column_name = 'duration_seconds' and c.data_type = 'numeric'
      and c.numeric_precision = 6 and c.numeric_scale = 2 and c.is_nullable = 'YES'
  ) then
    raise exception 'duration_seconds must be nullable numeric(6,2)';
  end if;
  if not exists (
    select 1 from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = 'media_assets'
      and c.column_name = 'poster_asset_id' and c.data_type = 'uuid' and c.is_nullable = 'YES'
  ) then
    raise exception 'poster_asset_id must be a nullable UUID';
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint c
    where c.conrelid = 'public.media_upload_intents'::regclass
      and c.conname = 'media_upload_intents_replace_asset_id_fkey'
      and c.contype = 'f'
      and c.confdeltype = 'n'
  ) then
    raise exception 'Media replacement history must use ON DELETE SET NULL';
  end if;
  if exists (
    select 1 from pg_trigger t
    where t.tgname = 'website_image_assignments_require_active_asset'
      and t.tgenabled = 'D'
      and not t.tgisinternal
  ) then
    raise exception 'The active-media assignment guard trigger is disabled';
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint c
    where c.conrelid = 'public.media_assets'::regclass
      and c.conname = 'media_assets_media_kind_check'
      and c.contype = 'c' and c.convalidated
      and pg_get_constraintdef(c.oid) ilike '%image%'
      and pg_get_constraintdef(c.oid) ilike '%video%'
  ) then
    raise exception 'Media kind must be constrained to image and video';
  end if;
  if not exists (
    select 1 from pg_constraint c
    where c.conrelid = 'public.media_assets'::regclass
      and c.conname = 'media_assets_content_type_check'
      and c.contype = 'c' and c.convalidated
      and pg_get_constraintdef(c.oid) ilike '%image/jpeg%'
      and pg_get_constraintdef(c.oid) ilike '%image/png%'
      and pg_get_constraintdef(c.oid) ilike '%image/webp%'
      and pg_get_constraintdef(c.oid) ilike '%image/gif%'
      and pg_get_constraintdef(c.oid) ilike '%image/avif%'
      and pg_get_constraintdef(c.oid) ilike '%video/mp4%'
      and pg_get_constraintdef(c.oid) ilike '%video/webm%'
  ) then
    raise exception 'Media content types must include the approved video formats';
  end if;
  if not exists (
    select 1 from pg_constraint c
    where c.conrelid = 'public.media_assets'::regclass
      and c.conname = 'media_assets_size_bytes_check'
      and c.contype = 'c' and c.convalidated
      and pg_get_constraintdef(c.oid) ilike '%52428800%'
  ) then
    raise exception 'Media asset size limit must match the approved 50 MiB ceiling';
  end if;
  if not exists (
    select 1 from pg_constraint c
    where c.conrelid = 'public.media_assets'::regclass
      and c.conname = 'media_assets_duration_seconds_check'
      and c.contype = 'c' and c.convalidated
      and pg_get_constraintdef(c.oid) ilike '%duration_seconds%'
      and pg_get_constraintdef(c.oid) ilike '%10%'
  ) then
    raise exception 'Media duration must remain nullable or bounded to 10 seconds';
  end if;
  if not exists (
    select 1 from pg_constraint c
    where c.conrelid = 'public.media_assets'::regclass
      and c.conname = 'media_assets_poster_asset_id_fkey'
      and c.contype = 'f' and c.confdeltype = 'n' and c.convalidated
  ) then
    raise exception 'Media poster references must use ON DELETE SET NULL';
  end if;
end $$;

do $$
declare missing text;
begin
  select string_agg(required.policy_name, ', ' order by required.policy_name) into missing
  from (values
    ('student_saved_placements_select_own_active_student', 'SELECT'),
    ('student_saved_placements_insert_own_active_student', 'INSERT'),
    ('student_saved_placements_delete_own_active_student', 'DELETE')
  ) as required(policy_name, command)
  where not exists (
    select 1 from pg_policies p
    where p.schemaname = 'public' and p.tablename = 'student_saved_placements'
      and p.policyname = required.policy_name and p.cmd = required.command
      and p.roles @> ARRAY['authenticated']::name[]
      and (coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) ilike '%student_id%'
      and (coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) ilike '%auth.uid%'
      and (coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) ilike '%student%'
      and (coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) ilike '%active%'
  );
  if missing is not null then raise exception 'Saved-placement owner policies are missing or incomplete: %', missing; end if;
  if has_table_privilege('anon', 'public.student_saved_placements', 'SELECT')
    or has_table_privilege('anon', 'public.student_saved_placements', 'INSERT')
    or has_table_privilege('anon', 'public.student_saved_placements', 'DELETE')
    or has_column_privilege('authenticated', 'public.student_saved_placements', 'student_id', 'INSERT')
    or has_column_privilege('authenticated', 'public.student_saved_placements', 'student_id', 'UPDATE')
    or has_table_privilege('authenticated', 'public.student_saved_placements', 'UPDATE') then
    raise exception 'Saved-placement grants do not match owner-only insert/delete expectations';
  end if;
end $$;

create temporary table expected_functions(name text primary key);
insert into expected_functions(name) values
  ('set_updated_at'), ('is_platform_admin'), ('set_my_email_preference'), ('claim_notification_email_delivery'),
  ('admin_change_placement_status'), ('admin_change_placement_supervisor'), ('admin_dashboard_metrics'),
  ('prevent_finalised_assessment_mutation'), ('prevent_approved_logbook_mutation'),
  ('prevent_audit_log_mutation'),
  ('prevent_support_internal_note_mutation'), ('post_support_ticket_message'),
  ('admin_update_support_ticket'), ('admin_add_support_internal_note'),
  ('admin_set_integration_endpoint_status'), ('finalize_media_asset_upload'),
  ('mark_media_asset_delete_pending'), ('purge_media_asset_after_storage_cleanup'),
  ('enforce_active_media_assignment'), ('guard_student_skill_mutation'), ('host_review_student_skill'),
  ('phase6_queue_email_notification'), ('launch_email_campaign_with_deliveries'), ('request_email_delivery_retry_atomic'), ('finalize_email_campaign_if_settled');
do $$
declare missing text;
begin
  select string_agg(name, ', ' order by name) into missing
  from expected_functions e
  where not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = e.name
  );
  if missing is not null then
    raise exception 'Required public functions are missing: %', missing;
  end if;
end $$;

do $$
declare
  signature text;
  function_oid oid;
  signatures text[] := array[
    'public.admin_change_placement_status(uuid,uuid,text,text,text)',
    'public.admin_change_placement_supervisor(uuid,uuid,uuid,text,text)',
    'public.admin_dashboard_metrics(uuid)',
    'public.finalize_media_asset_upload(uuid,text,text,text,text,text,integer,integer)',
    'public.mark_media_asset_delete_pending(uuid)',
    'public.purge_media_asset_after_storage_cleanup(uuid)',
    'public.host_review_student_skill(uuid,uuid,uuid,text,text)'
  ];
begin
  foreach signature in array signatures loop
    function_oid := to_regprocedure(signature)::oid;
    if function_oid is null then
      raise exception 'Required protected RPC is missing: %', signature;
    end if;
    if has_function_privilege('anon', function_oid, 'EXECUTE')
      or has_function_privilege('authenticated', function_oid, 'EXECUTE') then
      raise exception 'Administrative RPC is executable by anon or authenticated: %', signature;
    end if;
    if not has_function_privilege('service_role', function_oid, 'EXECUTE') then
      raise exception 'service_role lost required administrative RPC execution: %', signature;
    end if;
    if exists (
      select 1
      from pg_proc p
      cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) as acl
      where p.oid = function_oid and acl.grantee = 0 and acl.privilege_type = 'EXECUTE'
    ) then
      raise exception 'Administrative RPC still grants EXECUTE to PUBLIC: %', signature;
    end if;
  end loop;
end $$;

create temporary table expected_objects(object_type text, object_name text, primary key(object_type, object_name));
insert into expected_objects values
  ('trigger','placement_history_append_only_guard'),
  ('trigger','profiles_institution_admin_affiliation_guard'),
  ('trigger','institutions_institution_admin_status_guard'),
  ('trigger','supervision_configurations_updated_at'),
  ('trigger','competency_frameworks_updated_at'),
  ('trigger','competency_assessments_updated_at'),
  ('trigger','assessment_rubrics_updated_at'),
  ('trigger','placement_assessments_updated_at'),
  ('trigger','competency_assessments_finalised_guard'),
  ('trigger','placement_assessments_finalised_guard'),
  ('trigger','logbook_daily_approved_guard'),
  ('trigger','logbook_weekly_approved_guard'),
  ('trigger','notification_preferences_updated_at'),
  ('trigger','notification_deliveries_updated_at'),
  ('trigger','email_categories_updated_at'),
  ('trigger','email_preferences_updated_at'),
  ('trigger','email_templates_updated_at'),
  ('trigger','email_campaigns_updated_at'),
  ('trigger','validate_email_campaign_state_trigger'),
  ('trigger','integration_endpoints_updated_at'),
  ('trigger','integration_deliveries_updated_at'),
  ('trigger','data_exchange_jobs_updated_at'),
  ('trigger','audit_logs_immutable'),
  ('trigger','support_internal_notes_immutable'),
  ('trigger','phase6_skip_legacy_notification_duplicate'),
  ('trigger','phase6_application_email_events'),
  ('trigger','phase6_placement_email_events'),
  ('trigger','phase6_logbook_email_events'),
  ('trigger','phase6_assessment_email_events'),
  ('trigger','phase6_placement_request_email_events'),
  ('trigger','phase6_supervision_email_events'),
  ('trigger','website_image_assignments_require_active_asset'),
  ('index','supervision_configurations_scope_idx'),
  ('index','supervision_visits_follow_up_idx'),
  ('index','competency_assessments_status_idx'),
  ('index','placement_assessments_scope_idx'),
  ('index','notification_deliveries_notification_channel_idx'),
  ('index','notification_deliveries_recipient_status_idx'),
  ('index','notification_deliveries_email_retry_idx'),
  ('index','notification_deliveries_newsletter_status_idx'),
  ('index','notification_deliveries_campaign_status_idx'),
  ('index','notification_deliveries_campaign_newsletter_dedupe_idx'),
  ('index','notification_deliveries_campaign_account_dedupe_idx'),
  ('index','notification_deliveries_template_key_idx'),
  ('index','notifications_recipient_dedupe_idx'),
  ('index','email_preferences_category_subscribed_idx'),
  ('index','email_preference_events_profile_idx'),
  ('index','weekly_email_subscriptions_confirmation_token_idx'),
  ('index','weekly_email_subscriptions_unsubscribe_token_idx'),
  ('index','weekly_email_subscriptions_status_optin_idx'),
  ('index','email_suppressions_active_email_idx'),
  ('index','email_suppressions_subscription_idx'),
  ('index','newsletter_subscription_events_email_idx'),
  ('index','email_templates_category_status_idx'),
  ('index','email_campaigns_status_schedule_idx'),
  ('index','email_campaigns_category_created_idx'),
  ('index','email_provider_events_message_idx'),
  ('index','email_templates_one_active_version_idx'),
  ('index','notification_deliveries_email_processing_lease_idx'),
  ('index','notification_deliveries_campaign_delivery_state_idx'),
  ('index','integration_endpoints_scope_idx'),
  ('index','integration_delivery_dedupe_idx'),
  ('index','integration_deliveries_retry_idx'),
  ('index','data_exchange_jobs_scope_idx'),
  ('index','api_rate_limit_window_idx'),
  ('index','api_rate_limit_cleanup_idx'),
  ('index','placements_institution_status_dates_idx'),
  ('index','placement_history_placement_occurred_idx'),
  ('index','profiles_institution_role_status_created_idx'),
  ('index','logbook_entries_placement_status_submitted_idx'),
  ('index','assessments_due_status_idx'),
  ('index','support_conversations_admin_queue_idx'),
  ('index','support_conversations_assignee_idx'),
  ('index','support_internal_notes_conversation_idx'),
  ('policy','supervision_configuration_institution_select'),
  ('policy','competency_framework_institution_select'),
  ('policy','competency_related_select'),
  ('policy','placement_competency_related_select'),
  ('policy','competency_assessment_related_select'),
  ('policy','assessment_rubric_institution_select'),
  ('policy','assessment_criteria_related_select'),
  ('policy','placement_assessment_related_select'),
  ('policy','placement_assessment_scores_related_select'),
  ('policy','notification_preferences_owner_select'),
  ('policy','notification_preferences_owner_insert'),
  ('policy','notification_preferences_owner_update'),
  ('policy','notification_deliveries_owner_select'),
  ('policy','email_categories_eligible_select'),
  ('policy','email_categories_admin_manage'),
  ('policy','email_preferences_owner_select'),
  ('policy','email_preference_events_owner_select'),
  ('policy','email_suppressions_admin_select'),
  ('policy','newsletter_subscription_events_admin_select'),
  ('policy','email_templates_admin_manage'),
  ('policy','email_campaigns_admin_manage'),
  ('policy','integration_endpoints_manager_select'),
  ('policy','integration_deliveries_manager_select'),
  ('policy','data_exchange_jobs_owner_select'),
  ('policy','support_internal_notes_admin_select'),
  ('index','media_assets_status_category_idx'),
  ('index','media_assets_folder_idx'),
  ('index','media_assets_owner_idx'),
  ('index','media_assets_institution_idx'),
  ('index','media_assets_kind_idx'),
  ('constraint','media_assets_media_kind_check'),
  ('constraint','media_assets_content_type_check'),
  ('constraint','media_assets_size_bytes_check'),
  ('constraint','media_assets_duration_seconds_check'),
  ('constraint','media_assets_poster_asset_id_fkey'),
  ('policy','media_assets_admin_select'),
  ('policy','media_assets_admin_insert'),
  ('policy','media_assets_admin_update'),
  ('index','media_upload_intents_expiry_idx'),
  ('index','website_image_assignments_asset_idx'),
  ('index','website_image_assignments_status_idx'),
  ('policy','website_image_assignments_admin_select'),
  ('policy','website_image_assignments_admin_insert'),
  ('policy','website_image_assignments_admin_update'),
  ('policy','website_image_assignments_admin_delete'),
  ('policy','organization_media_owner_update'),
  ('policy','institution_media_manager_update'),
  ('policy','files_owner_select'),
  ('policy','files_owner_insert'),
  ('policy','attachments_student_insert'),
  ('trigger','student_skills_field_guard'),
  ('index','student_skills_submission_idx'),
  ('constraint','student_skills_category_length_check'),
  ('constraint','student_skills_description_length_check'),
  ('constraint','student_skills_status_check'),
  ('constraint','student_skills_evidence_url_check'),
  ('policy','skills_student_insert'),
  ('policy','skills_student_update'),
  ('policy','skills_student_select'),
  ('policy','skills_student_delete'),
  ('policy','endorsements_supervisor_insert'),
  ('policy','endorsements_related_select');

do $$
declare missing text;
begin
  select string_agg(object_type || ':' || object_name, ', ' order by object_type, object_name) into missing
  from expected_objects e
  where not exists (
    select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    where e.object_type = 'trigger' and n.nspname = 'public' and t.tgname = e.object_name and not t.tgisinternal
    union all
    select 1 from pg_indexes i
    where e.object_type = 'index' and i.schemaname = 'public' and i.indexname = e.object_name
    union all
    select 1 from pg_constraint c
    where e.object_type = 'constraint' and c.conname = e.object_name and c.convalidated
      and ((e.object_name like 'media_assets_%' and c.conrelid = 'public.media_assets'::regclass)
        or (e.object_name like 'student_skills_%' and c.conrelid = 'public.student_skills'::regclass))
    union all
    select 1 from pg_policies p
    where e.object_type = 'policy' and p.schemaname = 'public' and p.policyname = e.object_name
  );
  if missing is not null then
    raise exception 'Required schema objects are missing: %', missing;
  end if;
end $$;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'public.organization_media', 'public.institution_media', 'public.profile_files',
    'public.logbook_attachments', 'public.media_assets'
  ] loop
    if has_table_privilege('anon', table_name, 'INSERT')
      or has_table_privilege('anon', table_name, 'UPDATE')
      or has_table_privilege('anon', table_name, 'DELETE')
      or has_table_privilege('anon', table_name, 'TRUNCATE')
      or has_table_privilege('authenticated', table_name, 'INSERT')
      or has_table_privilege('authenticated', table_name, 'UPDATE')
      or has_table_privilege('authenticated', table_name, 'DELETE')
      or has_table_privilege('authenticated', table_name, 'TRUNCATE') then
      raise exception 'Direct client write privilege remains on audited media table: %', table_name;
    end if;
  end loop;
end $$;

do $$
declare
  preference_rpc oid := to_regprocedure('public.set_my_email_preference(text,boolean,text,text)')::oid;
begin
  if preference_rpc is null or not has_function_privilege('authenticated', preference_rpc, 'EXECUTE') then
    raise exception 'Authenticated email preference RPC is missing or unavailable';
  end if;
  if has_function_privilege('anon', preference_rpc, 'EXECUTE') or exists (
    select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) as acl
    where p.oid = preference_rpc and acl.grantee = 0 and acl.privilege_type = 'EXECUTE'
  ) then
    raise exception 'Email preference RPC must not be executable by anon or PUBLIC';
  end if;
  if not (select prosecdef from pg_proc where oid = preference_rpc) then
    raise exception 'Email preference RPC must enforce auth.uid() in its security-definer body';
  end if;
  if to_regprocedure('public.claim_notification_email_delivery(uuid)') is null then
    raise exception 'Email delivery claim RPC is missing';
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'notification_deliveries'
      and column_name = 'processing_started_at'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'notification_deliveries'
      and column_name = 'processing_lease_id'
  ) then
    raise exception 'Email delivery processing lease columns are missing';
  end if;
  if not has_function_privilege('service_role', 'public.claim_notification_email_delivery(uuid)', 'EXECUTE') then
    raise exception 'Email delivery claim RPC is not service-role executable';
  end if;
  if has_function_privilege('anon', 'public.claim_notification_email_delivery(uuid)', 'EXECUTE') or has_function_privilege('authenticated', 'public.claim_notification_email_delivery(uuid)', 'EXECUTE') then
    raise exception 'Email delivery claim RPC is exposed to clients';
  end if;
  if to_regprocedure('public.launch_email_campaign_with_deliveries(uuid,uuid,jsonb)') is null
    or to_regprocedure('public.request_email_delivery_retry_atomic(uuid,uuid)') is null
    or to_regprocedure('public.finalize_email_campaign_if_settled(uuid)') is null then
    raise exception 'Atomic campaign launch, retry, or finalization RPC is missing';
  end if;
  if not has_function_privilege('service_role', 'public.launch_email_campaign_with_deliveries(uuid,uuid,jsonb)', 'EXECUTE')
    or not has_function_privilege('service_role', 'public.request_email_delivery_retry_atomic(uuid,uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.launch_email_campaign_with_deliveries(uuid,uuid,jsonb)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.launch_email_campaign_with_deliveries(uuid,uuid,jsonb)', 'EXECUTE')
    or has_function_privilege('anon', 'public.request_email_delivery_retry_atomic(uuid,uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.request_email_delivery_retry_atomic(uuid,uuid)', 'EXECUTE')
    or not has_function_privilege('service_role', 'public.finalize_email_campaign_if_settled(uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.finalize_email_campaign_if_settled(uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.finalize_email_campaign_if_settled(uuid)', 'EXECUTE') then
    raise exception 'Campaign launch/retry/finalization RPCs must be service-role-only';
  end if;
  if not (select prosecdef from pg_proc where oid = to_regprocedure('public.launch_email_campaign_with_deliveries(uuid,uuid,jsonb)'))
    or not (select prosecdef from pg_proc where oid = to_regprocedure('public.request_email_delivery_retry_atomic(uuid,uuid)'))
    or not (select prosecdef from pg_proc where oid = to_regprocedure('public.finalize_email_campaign_if_settled(uuid)')) then
    raise exception 'Campaign launch/retry/finalization RPCs must use security-definer authorization';
  end if;
  if to_regclass('public.email_outbox') is not null then
    raise exception 'A competing email_outbox queue must not be introduced';
  end if;
  if not exists (select 1 from public.email_categories where category_key = 'account_transactional' and category_type = 'transactional')
    or not exists (select 1 from public.email_categories where category_key = 'account_security' and category_type = 'security') then
    raise exception 'Mandatory transactional and security categories are missing';
  end if;
  if not exists (
    select 1 from pg_constraint c where c.conrelid = 'public.notification_deliveries'::regclass
      and c.conname = 'notification_deliveries_recipient_identity_check' and c.contype = 'c' and c.convalidated
  ) then
    raise exception 'Shared notification delivery recipient linkage is missing';
  end if;
  if exists (
    select 1 from pg_policies p
    where p.schemaname = 'public' and p.tablename = 'weekly_email_subscriptions'
      and (p.roles && array['anon','authenticated']::name[])
  ) then
    raise exception 'Newsletter subscriber rows must not have anonymous or authenticated RLS policies';
  end if;
  if has_table_privilege('anon', 'public.weekly_email_subscriptions', 'SELECT')
    or has_table_privilege('anon', 'public.weekly_email_subscriptions', 'INSERT')
    or has_table_privilege('authenticated', 'public.weekly_email_subscriptions', 'SELECT')
    or has_table_privilege('authenticated', 'public.weekly_email_subscriptions', 'INSERT')
    or has_table_privilege('authenticated', 'public.weekly_email_subscriptions', 'UPDATE')
    or has_table_privilege('authenticated', 'public.weekly_email_subscriptions', 'DELETE') then
    raise exception 'Newsletter subscriptions must be writable only through server-side routes';
  end if;
  if has_table_privilege('anon', 'public.email_categories', 'SELECT')
    or has_table_privilege('authenticated', 'public.email_categories', 'INSERT')
    or has_table_privilege('authenticated', 'public.email_categories', 'UPDATE')
    or has_table_privilege('authenticated', 'public.email_preferences', 'INSERT')
    or has_table_privilege('authenticated', 'public.email_preferences', 'UPDATE')
    or has_table_privilege('authenticated', 'public.email_preference_events', 'INSERT') then
    raise exception 'Email configuration and preference writes must use authorized server/RPC paths';
  end if;
  if has_table_privilege('anon', 'public.email_suppressions', 'SELECT')
    or has_table_privilege('anon', 'public.newsletter_subscription_events', 'SELECT') then
    raise exception 'Newsletter suppression and event data must not be public';
  end if;
  if to_regclass('public.public_legal_documents') is null
    or not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'legal_documents' and policyname = 'legal_documents_admin_write' and cmd = 'ALL')
    or not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'legal_document_versions' and policyname = 'legal_versions_admin_select' and cmd = 'SELECT')
    or not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'legal_document_publications' and policyname = 'legal_publication_admin_read' and cmd = 'SELECT') then
    raise exception 'Legal policy public projection or RLS protections are missing';
  end if;
  if not has_table_privilege('anon', 'public.public_legal_documents', 'SELECT')
    or has_table_privilege('anon', 'public.legal_document_versions', 'SELECT')
    or has_table_privilege('anon', 'public.legal_document_publications', 'SELECT')
    or exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'legal_document_versions' and policyname = 'legal_versions_public_published_select')
    or position('legal_document_publications' in pg_get_viewdef('public.public_legal_documents'::regclass, true)) = 0 then
    raise exception 'Public policy reads must use the active-publication view without exposing draft or historical tables';
  end if;
  if has_table_privilege('anon', 'public.legal_documents', 'SELECT')
    or has_table_privilege('authenticated', 'public.legal_documents', 'INSERT')
    or has_table_privilege('authenticated', 'public.legal_documents', 'UPDATE')
    or has_table_privilege('authenticated', 'public.legal_document_versions', 'INSERT') then
    raise exception 'Legal policy writes must remain server-side and admin-authorized';
  end if;
end $$;

select 'production schema verification passed' as status;
SQL
