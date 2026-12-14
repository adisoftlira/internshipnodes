#!/usr/bin/env bash
set -euo pipefail

: "${SUPABASE_PROJECT_REF:?SUPABASE_PROJECT_REF must be configured}"
: "${RESTORE_TEST_PROJECT_REF:?RESTORE_TEST_PROJECT_REF must be configured}"
: "${SUPABASE_DB_URL:?SUPABASE_DB_URL must be configured}"
: "${R2_ENDPOINT:?R2_ENDPOINT must be configured}"
: "${R2_ACCESS_KEY_ID:?R2_ACCESS_KEY_ID must be configured}"
: "${R2_SECRET_ACCESS_KEY:?R2_SECRET_ACCESS_KEY must be configured}"
: "${R2_BUCKET_NAME:?R2_BUCKET_NAME must be configured}"
: "${BACKUP_ENCRYPTION_KEY:?BACKUP_ENCRYPTION_KEY must be configured}"
: "${BACKUP_OBJECT_KEY:?BACKUP_OBJECT_KEY must be configured}"
: "${RESTORE_TEST_DB_URL:?RESTORE_TEST_DB_URL must be configured for recovery validation}"

# Keep provider and database calls from hanging indefinitely, while allowing
# the workflow to override these bounded defaults when operationally needed.
export PGCONNECT_TIMEOUT="${PGCONNECT_TIMEOUT:-30}"
export AWS_RETRY_MODE="${AWS_RETRY_MODE:-standard}"
export AWS_MAX_ATTEMPTS="${AWS_MAX_ATTEMPTS:-5}"
export AWS_CLI_AUTO_PROMPT=off

# migration_control contains legacy/provider import bookkeeping that is not
# part of the application recovery contract. Its firestore_import_ledger
# schema can be emitted with duplicate constraints by a hosted Supabase dump.
# Keep the recovery archive focused on the application, Auth, and Storage
# data instead of attempting to restore provider-control relations. Auth and
# Storage schemas are provider-managed on a fresh Supabase target, so replay
# only application DDL and load their data into the target's existing schemas.
data_backup_schemas="public,auth,storage"
schema_backup_schemas="public"

for command in supabase psql openssl aws tar sha256sum; do
  command -v "$command" >/dev/null 2>&1 || { echo "$command is required" >&2; exit 1; }
done
command -v python3 >/dev/null 2>&1 || { echo "python3 is required" >&2; exit 1; }
command -v docker >/dev/null 2>&1 || { echo "docker is required by supabase db dump" >&2; exit 1; }
docker info >/dev/null 2>&1 || { echo "Docker must be available to create Supabase CLI dumps" >&2; exit 1; }
python3 scripts/supabase_target_validation.py

work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT
umask 077

dump_dir="$work_dir/dump"
encrypted_file="$work_dir/internshipnodes.dump.enc"
downloaded_file="$work_dir/internshipnodes.downloaded.dump.enc"
restore_dir="$work_dir/restored"
mkdir -m 700 "$dump_dir" "$restore_dir"

critical_tables=(
  organizations institutions profiles internship_listings applications placements
  logbook_entries notifications audit_logs support_conversations
  supervision_configurations competency_frameworks placement_assessments
  notification_deliveries integration_endpoints data_exchange_jobs
  api_rate_limit_events support_internal_notes
)

source_major="$(psql "$SUPABASE_DB_URL" --no-psqlrc --tuples-only --no-align --set ON_ERROR_STOP=1 \
  --command "SELECT current_setting('server_version_num')::integer / 10000;" | tr -d '[:space:]')"
restore_major="$(psql "$RESTORE_TEST_DB_URL" --no-psqlrc --tuples-only --no-align --set ON_ERROR_STOP=1 \
  --command "SELECT current_setting('server_version_num')::integer / 10000;" | tr -d '[:space:]')"
if [[ "$source_major" != "$restore_major" ]]; then
  echo "RESTORE_TEST_DB_URL PostgreSQL major version $restore_major does not match production major version $source_major; provision a compatible restore target before retrying" >&2
  exit 1
fi

source_has_realtime="$(psql "$SUPABASE_DB_URL" --no-psqlrc --tuples-only --no-align --set ON_ERROR_STOP=1 \
  --command "SELECT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime');" | tr -d '[:space:]')"
if [[ "$source_has_realtime" != "t" ]]; then
  echo "Production database does not expose the expected supabase_realtime publication; refusing to validate an incomplete provider-managed restore" >&2
  exit 1
fi

target_has_app_state="$(psql "$RESTORE_TEST_DB_URL" --no-psqlrc --tuples-only --no-align --set ON_ERROR_STOP=1 \
  --command "SELECT (to_regclass('public.profiles') IS NOT NULL) OR EXISTS (SELECT 1 FROM auth.users LIMIT 1);")"
if [[ "$target_has_app_state" != "f" ]]; then
  echo "RESTORE_TEST_DB_URL must point to a fresh, separate Supabase test project with no public.profiles table or Auth users; provision a new target before retrying" >&2
  exit 1
fi

target_has_realtime="$(psql "$RESTORE_TEST_DB_URL" --no-psqlrc --tuples-only --no-align --set ON_ERROR_STOP=1 \
  --command "SELECT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime');" | tr -d '[:space:]')"
if [[ "$target_has_realtime" != "t" ]]; then
  psql "$RESTORE_TEST_DB_URL" --no-psqlrc --set ON_ERROR_STOP=1 \
    --command="CREATE PUBLICATION supabase_realtime;"
fi
target_has_realtime="$(psql "$RESTORE_TEST_DB_URL" --no-psqlrc --tuples-only --no-align --set ON_ERROR_STOP=1 \
  --command "SELECT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime');" | tr -d '[:space:]')"
[[ "$target_has_realtime" == "t" ]] || { echo "Restore target could not provide the supabase_realtime publication" >&2; exit 1; }
echo "restore_target_compatibility=passed postgres_major=$source_major supabase_realtime=present"

# Supabase's CLI applies platform-specific filtering for managed roles. Keep
# the schema scope explicit so legacy migration-control relations are not
# copied into the recovery archive.
supabase db dump --remote="$SUPABASE_DB_URL" -f "$dump_dir/roles.sql" --role-only
supabase db dump --remote="$SUPABASE_DB_URL" -f "$dump_dir/schema.sql" --schema="$schema_backup_schemas"
supabase db dump --remote="$SUPABASE_DB_URL" -f "$dump_dir/data.sql" --schema="$data_backup_schemas" --use-copy --data-only \
  -x "storage.buckets_vectors" -x "storage.vector_indexes"
for file in roles.sql schema.sql data.sql; do
  test -s "$dump_dir/$file" || { echo "Supabase CLI produced an empty $file" >&2; exit 1; }
done

counts_file="$work_dir/source-counts.tsv"
: > "$counts_file"
for table in "${critical_tables[@]}"; do
  count="$(psql "$SUPABASE_DB_URL" --no-psqlrc --tuples-only --no-align --set ON_ERROR_STOP=1 \
    --command "SELECT count(*) FROM public.\"$table\";" | tr -d '[:space:]')"
  [[ "$count" =~ ^[0-9]+$ ]] || { echo "Could not fingerprint production row count for public.$table" >&2; exit 1; }
  printf '%s\t%s\n' "$table" "$count" >> "$counts_file"
done

echo "Temporary storage before archive creation:"
df -h "$work_dir"
du -sh "$dump_dir"
tar -czf - -C "$dump_dir" roles.sql schema.sql data.sql |
  openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:BACKUP_ENCRYPTION_KEY -out "$encrypted_file"
test -s "$encrypted_file" || { echo "Encrypted backup archive is empty" >&2; exit 1; }
du -sh "$encrypted_file"
rm -f "$dump_dir/roles.sql" "$dump_dir/schema.sql" "$dump_dir/data.sql"

sha256="$(sha256sum "$encrypted_file" | cut -d' ' -f1)"
aws s3 cp "$encrypted_file" "s3://${R2_BUCKET_NAME}/${BACKUP_OBJECT_KEY}" \
  --endpoint-url "$R2_ENDPOINT" \
  --only-show-errors \
  --metadata "sha256=${sha256},source=internshipnodes,format=supabase-cli-sql-tar-gz"
rm -f "$encrypted_file"

remote_sha256="$(aws s3api head-object \
  --bucket "$R2_BUCKET_NAME" \
  --key "$BACKUP_OBJECT_KEY" \
  --endpoint-url "$R2_ENDPOINT" \
  --query 'Metadata.sha256' \
  --output text)"
[[ "$remote_sha256" == "$sha256" ]] || {
  echo "Uploaded backup metadata checksum does not match the local checksum" >&2
  exit 1
}

aws s3 cp "s3://${R2_BUCKET_NAME}/${BACKUP_OBJECT_KEY}" "$downloaded_file" \
  --endpoint-url "$R2_ENDPOINT" \
  --only-show-errors

downloaded_sha256="$(sha256sum "$downloaded_file" | cut -d' ' -f1)"
test "$downloaded_sha256" = "$sha256" || { echo "Downloaded backup checksum does not match uploaded backup" >&2; exit 1; }

openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BACKUP_ENCRYPTION_KEY -in "$downloaded_file" |
  tar -xzf - -C "$restore_dir"
rm -f "$downloaded_file"
for file in roles.sql schema.sql data.sql; do
  test -s "$restore_dir/$file" || { echo "Encrypted backup is missing $file" >&2; exit 1; }
done

psql "$RESTORE_TEST_DB_URL" --no-psqlrc --single-transaction --set ON_ERROR_STOP=1 \
  --file="$restore_dir/roles.sql" \
  --file="$restore_dir/schema.sql" \
  --command='SET session_replication_role = replica' \
  --file="$restore_dir/data.sql"

while IFS=$'\t' read -r table expected_count; do
  actual_count="$(psql "$RESTORE_TEST_DB_URL" --no-psqlrc --tuples-only --no-align --set ON_ERROR_STOP=1 \
    --command "SELECT count(*) FROM public.\"$table\";" | tr -d '[:space:]')"
  [[ "$actual_count" == "$expected_count" ]] || {
    echo "Restored row-count fingerprint mismatch for public.$table: production=$expected_count restore=$actual_count; refusing to mark backup valid" >&2
    exit 1
  }
done < "$counts_file"
for table in "${critical_tables[@]}"; do
  restored_relation="$(psql "$RESTORE_TEST_DB_URL" --no-psqlrc --tuples-only --no-align --set ON_ERROR_STOP=1 \
    --command "SELECT to_regclass('public.$table') IS NOT NULL;" | tr -d '[:space:]')"
  [[ "$restored_relation" == "t" ]] || { echo "Restored catalog is missing public.$table" >&2; exit 1; }
done
echo "restore_catalog=passed critical_tables=${#critical_tables[@]}"
echo "restore_row_counts=passed critical_tables=${#critical_tables[@]}"
echo "restore_test=passed"

echo "backup_object=s3://${R2_BUCKET_NAME}/${BACKUP_OBJECT_KEY}"
echo "backup_sha256=${sha256}"
echo "backup_validation=download_checksum_decrypt_supabase_cli_dump_psql_restore_passed"
if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
  {
    printf 'backup_sha256=%s\n' "$sha256"
    printf 'backup_object_key=%s\n' "$BACKUP_OBJECT_KEY"
  } >> "$GITHUB_OUTPUT"
fi
