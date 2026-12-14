#!/usr/bin/env bash
set -euo pipefail

: "${R2_ENDPOINT:?R2_ENDPOINT must be configured}"
: "${R2_BUCKET_NAME:?R2_BUCKET_NAME must be configured}"
: "${BACKUP_OBJECT_KEY:?BACKUP_OBJECT_KEY must be configured}"
: "${R2_LATEST_OBJECT_KEY:?R2_LATEST_OBJECT_KEY must be configured}"
: "${R2_PREVIOUS_OBJECT_KEY:?R2_PREVIOUS_OBJECT_KEY must be configured}"
: "${BACKUP_SHA256:?BACKUP_SHA256 must be configured}"

s3_args=(--endpoint-url "$R2_ENDPOINT")

# Never remove latest before the validated staged object is ready. Keep one
# rollback copy, then promote the staged object and verify its metadata.
if aws s3api head-object --bucket "$R2_BUCKET_NAME" --key "$R2_LATEST_OBJECT_KEY" "${s3_args[@]}" >/dev/null 2>&1; then
  aws s3api copy-object \
    --bucket "$R2_BUCKET_NAME" \
    --copy-source "$R2_BUCKET_NAME/$R2_LATEST_OBJECT_KEY" \
    --key "$R2_PREVIOUS_OBJECT_KEY" \
    --metadata-directive COPY \
    "${s3_args[@]}" >/dev/null
fi

aws s3api copy-object \
  --bucket "$R2_BUCKET_NAME" \
  --copy-source "$R2_BUCKET_NAME/$BACKUP_OBJECT_KEY" \
  --key "$R2_LATEST_OBJECT_KEY" \
  --metadata-directive COPY \
  "${s3_args[@]}" >/dev/null

promoted_sha256="$(aws s3api head-object \
  --bucket "$R2_BUCKET_NAME" \
  --key "$R2_LATEST_OBJECT_KEY" \
  "${s3_args[@]}" \
  --query 'Metadata.sha256' \
  --output text)"
[[ "$promoted_sha256" == "$BACKUP_SHA256" ]] || {
  echo "Promoted latest backup metadata checksum does not match the validated staged backup" >&2
  exit 1
}

echo "backup_promotion=passed latest=$R2_LATEST_OBJECT_KEY previous=$R2_PREVIOUS_OBJECT_KEY"
