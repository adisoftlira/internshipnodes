#!/usr/bin/env bash
set -euo pipefail

repo="${GITHUB_REPOSITORY:-adisoftlira/internshipnodes}"
if ! command -v gh >/dev/null 2>&1; then
  echo "gh CLI unavailable; verify SUPABASE_PHASE3_MIGRATION_APPLIED in repository Actions variables manually." >&2
  exit 2
fi
if ! gh auth status >/dev/null 2>&1; then
  echo "GitHub CLI is not authenticated; verify the repository variable manually." >&2
  exit 2
fi

value="$(gh variable list --repo "$repo" --json name,value --jq '.[] | select(.name == "SUPABASE_PHASE3_MIGRATION_APPLIED") | .value')"
if [[ "$value" != "false" ]]; then
  echo "STOP: SUPABASE_PHASE3_MIGRATION_APPLIED must be exactly false; current value: ${value:-<unset>}" >&2
  exit 1
fi

echo "PASS: $repo SUPABASE_PHASE3_MIGRATION_APPLIED=false"
