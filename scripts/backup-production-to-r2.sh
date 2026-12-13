#!/usr/bin/env bash
set -euo pipefail

: "${SUPABASE_DB_URL:?SUPABASE_DB_URL must be configured}"
: "${R2_ENDPOINT:?R2_ENDPOINT must be configured}"
: "${R2_ACCESS_KEY_ID:?R2_ACCESS_KEY_ID must be configured}"
: "${R2_SECRET_ACCESS_KEY:?R2_SECRET_ACCESS_KEY must be configured}"
: "${R2_BUCKET_NAME:?R2_BUCKET_NAME must be configured}"
: "${BACKUP_ENCRYPTION_KEY:?BACKUP_ENCRYPTION_KEY must be configured}"
: "${BACKUP_OBJECT_KEY:?BACKUP_OBJECT_KEY must be configured}"
: "${RESTORE_TEST_DB_URL:?RESTORE_TEST_DB_URL must be configured for recovery validation}"

for command in supabase psql openssl aws tar sha256sum; do
  command -v "$command" >/dev/null 2>&1 || { echo "$command is required" >&2; exit 1; }
done
command -v docker >/dev/null 2>&1 || { echo "docker is required by supabase db dump" >&2; exit 1; }
docker info >/dev/null 2>&1 || { echo "Docker must be available to create Supabase CLI dumps" >&2; exit 1; }

work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT
umask 077

dump_dir="$work_dir/dump"
encrypted_file="$work_dir/internshipnodes.dump.enc"
downloaded_file="$work_dir/internshipnodes.downloaded.dump.enc"
restore_dir="$work_dir/restored"
mkdir -m 700 "$dump_dir" "$restore_dir"

target_has_app_state="$(psql "$RESTORE_TEST_DB_URL" --no-psqlrc --tuples-only --no-align --set ON_ERROR_STOP=1 \
  --command "SELECT (to_regclass('public.profiles') IS NOT NULL) OR EXISTS (SELECT 1 FROM auth.users LIMIT 1);")"
if [[ "$target_has_app_state" != "f" ]]; then
  echo "RESTORE_TEST_DB_URL must point to a fresh, separate Supabase test project with no public.profiles table or Auth users; provision a new target before retrying" >&2
  exit 1
fi

# Supabase's CLI applies platform-specific filtering for managed schemas and roles.
supabase db dump --remote="$SUPABASE_DB_URL" -f "$dump_dir/roles.sql" --role-only
supabase db dump --remote="$SUPABASE_DB_URL" -f "$dump_dir/schema.sql"
supabase db dump --remote="$SUPABASE_DB_URL" -f "$dump_dir/data.sql" --use-copy --data-only \
  -x "storage.buckets_vectors" -x "storage.vector_indexes"
for file in roles.sql schema.sql data.sql; do
  test -s "$dump_dir/$file" || { echo "Supabase CLI produced an empty $file" >&2; exit 1; }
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
  --command="DO \$\$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN EXECUTE 'CREATE PUBLICATION supabase_realtime'; END IF; END \$\$;" \
  --file="$restore_dir/roles.sql" \
  --file="$restore_dir/schema.sql" \
  --command='SET session_replication_role = replica' \
  --file="$restore_dir/data.sql"
echo "restore_test=passed"

echo "backup_object=s3://${R2_BUCKET_NAME}/${BACKUP_OBJECT_KEY}"
echo "backup_sha256=${sha256}"
echo "backup_validation=download_checksum_decrypt_supabase_cli_dump_psql_restore_passed"
