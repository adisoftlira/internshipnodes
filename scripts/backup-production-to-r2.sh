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

for command in pg_dump pg_restore openssl aws; do
  command -v "$command" >/dev/null 2>&1 || { echo "$command is required" >&2; exit 1; }
done

work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT
umask 077

dump_file="$work_dir/internshipnodes.dump"
encrypted_file="$work_dir/internshipnodes.dump.enc"
downloaded_file="$work_dir/internshipnodes.downloaded.dump.enc"
restored_file="$work_dir/internshipnodes.restored.dump"
restore_list="$work_dir/restore-manifest.filtered.txt"

pg_dump --format=custom --no-owner --no-acl "$SUPABASE_DB_URL" > "$dump_file"
openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:BACKUP_ENCRYPTION_KEY -in "$dump_file" -out "$encrypted_file"

sha256="$(sha256sum "$encrypted_file" | cut -d' ' -f1)"
aws s3 cp "$encrypted_file" "s3://${R2_BUCKET_NAME}/${BACKUP_OBJECT_KEY}" \
  --endpoint-url "$R2_ENDPOINT" \
  --only-show-errors \
  --metadata "sha256=${sha256},source=internshipnodes,format=pg_dump-custom"

aws s3 cp "s3://${R2_BUCKET_NAME}/${BACKUP_OBJECT_KEY}" "$downloaded_file" \
  --endpoint-url "$R2_ENDPOINT" \
  --only-show-errors

downloaded_sha256="$(sha256sum "$downloaded_file" | cut -d' ' -f1)"
test "$downloaded_sha256" = "$sha256" || { echo "Downloaded backup checksum does not match uploaded backup" >&2; exit 1; }

openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BACKUP_ENCRYPTION_KEY -in "$downloaded_file" -out "$restored_file"
pg_restore --list "$restored_file" > "$work_dir/restore-manifest.txt"
grep -v 'EVENT TRIGGER' "$work_dir/restore-manifest.txt" > "$restore_list" || true
test -s "$restore_list"

pg_restore --exit-on-error --clean --if-exists --no-owner --no-acl --use-list="$restore_list" --dbname="$RESTORE_TEST_DB_URL" "$restored_file"
echo "restore_test=passed"

echo "backup_object=s3://${R2_BUCKET_NAME}/${BACKUP_OBJECT_KEY}"
echo "backup_sha256=${sha256}"
echo "backup_validation=download_checksum_decrypt_pg_restore_list_and_restore_passed"
