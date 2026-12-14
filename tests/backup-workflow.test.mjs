import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const script = await readFile(new URL('scripts/backup-production-to-r2.sh', root), 'utf8');
const resetScript = await readFile(new URL('scripts/reset-restore-test-target.sh', root), 'utf8');
const targetValidator = await readFile(new URL('scripts/supabase_target_validation.py', root), 'utf8');
const targetValidatorTests = await readFile(new URL('tests/test_supabase_target_validation.py', root), 'utf8');
const promotionScript = await readFile(new URL('scripts/promote-r2-backup.sh', root), 'utf8');
const backupWorkflow = await readFile(new URL('.github/workflows/backup-production-to-r2.yml', root), 'utf8');
const migrationWorkflow = await readFile(new URL('.github/workflows/apply-supabase-migrations.yml', root), 'utf8');
const deploymentWorkflow = await readFile(new URL('.github/workflows/firebase-hosting-merge.yml', root), 'utf8');
const supabaseConfig = await readFile(new URL('supabase/config.toml', root), 'utf8');

const marker = 'backup_validation=download_checksum_decrypt_supabase_cli_dump_psql_restore_passed';

test('Supabase CLI dump major version matches production PostgreSQL 17', () => {
  assert.match(supabaseConfig, /^\[db\][\s\S]*?^major_version\s*=\s*17\s*$/m);
});

test('production workflows authenticate Supabase CLI latest-release resolution', () => {
  const setupWithAuthenticatedReleaseLookup = /uses: supabase\/setup-cli@v1\s*\n\s*with:\s*\n\s*version: latest\s*\n\s*github-token: \$\{\{\s*github\.token\s*\}\}/;
  for (const [name, workflow] of [
    ['backup', backupWorkflow],
    ['migration', migrationWorkflow],
    ['deployment', deploymentWorkflow],
  ]) {
    assert.match(workflow, setupWithAuthenticatedReleaseLookup, `${name} must avoid unauthenticated GitHub release API limits`);
  }
});

test('backup workflow installs the Supabase CLI and validates the non-production restore target', () => {
  assert.match(backupWorkflow, /supabase\/setup-cli@v1/, 'backup job must install Supabase CLI');
  assert.match(script, /docker info/, 'Supabase CLI dump must have Docker available');
  assert.match(backupWorkflow, /RESTORE_TEST_DB_URL/, 'restore test connection must be configured');
  assert.match(backupWorkflow, /python3 tests\/test_supabase_target_validation\.py/);
  assert.match(backupWorkflow, /python3 scripts\/supabase_target_validation\.py/);
  assert.match(script, /python3 scripts\/supabase_target_validation\.py/);
  assert.match(resetScript, /python3 scripts\/supabase_target_validation\.py/);
  assert.match(resetScript, /SUPABASE_PROJECT_REF/);
  assert.match(resetScript, /RESTORE_TEST_PROJECT_REF/);
  assert.doesNotMatch(resetScript, /SUPABASE_ACCESS_TOKEN|api\.supabase\.com|curl\b/, 'restore resets must not depend on a Management API PAT');
  assert.match(resetScript, /Production database connection preflight failed/);
  assert.match(resetScript, /Restore-test database connection preflight failed/);
  assert.match(resetScript, /SUPABASE_PROJECT_REF.*RESTORE_TEST_PROJECT_REF|RESTORE_TEST_PROJECT_REF.*SUPABASE_PROJECT_REF/s, 'reset must compare production and restore project identities');
  assert.match(resetScript, /DROP SCHEMA public CASCADE/);
  assert.match(resetScript, /DROP SCHEMA public CASCADE[\s\S]*remaining_state=/, 'verify the target is empty after reset, not before, so future rehearsals remain repeatable');
  assert.doesNotMatch(resetScript, /still contains application or Auth state before reset/);
  assert.match(resetScript, /--single-transaction --file=- <<'SQL'/, 'stdin reset SQL must be passed through -f so the transaction option applies');
  assert.match(resetScript, /pg_catalog\.pg_tables/);
  assert.match(resetScript, /schemaname = 'storage'[\s\S]*tablename IN \('buckets_vectors', 'vector_indexes'\)/, 'do not truncate provider tables excluded from the backup data dump');
  assert.match(script, /-x "storage\.buckets_vectors" -x "storage\.vector_indexes"/, 'reset exclusions must match provider-table exclusions in the backup');
  assert.doesNotMatch(resetScript, /DROP SCHEMA (auth|storage)/, 'provider schemas must never be dropped');
  assert.match(script, /to_regclass\('public\.profiles'\)/, 'verify an empty application schema after isolated reset');
  assert.match(script, /FROM auth\.users LIMIT 1/, 'verify an empty Auth data set after isolated reset');
  assert.match(script, /server_version_num.*10000/, 'compare PostgreSQL major versions before dumping');
  assert.match(script, /source_major.*restore_major/, 'fail closed when restore target major version differs');
  assert.match(script, /source_has_realtime/, 'verify production provider-managed publication before dumping');
  assert.match(script, /target_has_realtime/, 'prepare and recheck restore provider-managed publication before dumping');
  assert.match(script, /PGCONNECT_TIMEOUT/, 'bound database connection attempts');
  assert.match(script, /AWS_RETRY_MODE/, 'enable bounded AWS client retries');
  assert.match(script, /AWS_MAX_ATTEMPTS/, 'cap AWS client retry attempts');
});

test('database URL identity checks bind both credentials to their configured Supabase projects', () => {
  assert.match(targetValidator, /db\.\{project_ref\}\.supabase\.co/);
  assert.match(targetValidator, /pooler\.supabase\.com/);
  assert.match(targetValidator, /username\.rsplit\("\."/);
  assert.match(targetValidator, /SUPABASE_PROJECT_REF/);
  assert.match(targetValidator, /RESTORE_TEST_PROJECT_REF/);
  assert.match(targetValidator, /sslmode/);
  assert.match(targetValidator, /URI-encode reserved characters/);
  assert.match(targetValidatorTests, /test_direct_database_hosts_must_match/);
  assert.match(targetValidatorTests, /test_pooler_username_must_match/);
  assert.match(targetValidatorTests, /test_restore_target_must_be_a_different_project/);
  assert.match(targetValidatorTests, /test_malformed_percent_encoding_is_rejected_without_echoing_url/);
});

test('only Edge Function deployment retains a scoped Supabase PAT with safe failure diagnostics', () => {
  assert.doesNotMatch(backupWorkflow, /secrets\.SUPABASE_ACCESS_TOKEN/);
  assert.doesNotMatch(migrationWorkflow, /secrets\.SUPABASE_ACCESS_TOKEN/);
  assert.match(deploymentWorkflow, /SUPABASE_ACCESS_TOKEN/);
  assert.match(deploymentWorkflow, /supabase functions deploy app-api/);
  assert.match(deploymentWorkflow, /Edge Functions Read and Write/);
  assert.match(deploymentWorkflow, /HTTP 401/);
  assert.match(deploymentWorkflow, /missing_permissions/);
  assert.match(deploymentWorkflow, /response body intentionally omitted/);
});

test('backup uses Supabase-aware role, schema, and data dumps instead of raw pg_dump archives', () => {
  assert.match(script, /supabase db dump --remote="\$SUPABASE_DB_URL" -f .*roles\.sql" --role-only/);
  assert.match(script, /data_backup_schemas="public,auth,storage"/);
  assert.match(script, /schema_backup_schemas="public"/);
  assert.match(script, /supabase db dump --remote="\$SUPABASE_DB_URL" -f .*schema\.sql" --schema="\$schema_backup_schemas"/);
  assert.match(script, /supabase db dump --remote="\$SUPABASE_DB_URL" -f .*data\.sql" --schema="\$data_backup_schemas" --use-copy --data-only/);
  assert.match(script, /migration_control[\s\S]*firestore_import_ledger/);
  assert.doesNotMatch(script, /(^|\s)pg_dump\b|\bpg_restore\b/m, 'raw pg_dump/pg_restore path must not return');
  assert.match(script, /tar -czf - -C "\$dump_dir" roles\.sql schema\.sql data\.sql\s*\|\s*openssl enc/s, 'compressed SQL stream must go directly into encryption');
  assert.doesNotMatch(script, /archive_file|restored_archive/, 'avoid duplicate plaintext archive files on the runner');
});

test('backup minimizes temporary storage and streams decryption into restore extraction', () => {
  assert.match(script, /df -h "\$work_dir"/);
  assert.match(script, /du -sh "\$dump_dir"/);
  assert.match(script, /openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BACKUP_ENCRYPTION_KEY -in "\$downloaded_file"\s*\|\s*tar -xzf - -C "\$restore_dir"/);
  assert.match(script, /rm -f "\$encrypted_file"/);
  assert.match(script, /rm -f "\$downloaded_file"/);
});

test('encrypted backup is downloaded, checksum-verified, decrypted, and fully restored atomically', () => {
  assert.match(script, /aws s3 cp .*BACKUP_OBJECT_KEY/);
  assert.match(script, /downloaded_sha256.*sha256/);
  assert.match(script, /openssl enc -d .*BACKUP_ENCRYPTION_KEY/);
  assert.match(script, /--single-transaction --set ON_ERROR_STOP=1/);
  assert.match(script, /session_replication_role = replica/);
  assert.match(script, /restore_test=passed/);
  assert.match(script, new RegExp(marker));
  assert.doesNotMatch(script, /\bDROP\s+SCHEMA\b|\bTRUNCATE\b/i, 'backup restore must not destructively clear a shared target');
  assert.match(script, /pg_publication[\s\S]*supabase_realtime[\s\S]*CREATE PUBLICATION supabase_realtime/, 'restore target must provide the provider-managed realtime publication expected by the schema dump');
  assert.match(script, /critical_tables=\(/, 'keep the completeness fingerprint table set explicit and reviewable');
  assert.match(script, /source-counts\.tsv/, 'persist bounded source row-count fingerprints for post-restore comparison');
  assert.match(script, /row-count fingerprint mismatch/, 'fail closed on a restored row-count mismatch');
  assert.match(script, /restore_catalog=passed/, 'emit a catalog completeness marker');
  assert.match(script, /restore_row_counts=passed/, 'emit a row-count completeness marker');
  assert.match(script, /aws s3api head-object/, 'verify uploaded object metadata before downloading');
  assert.match(script, /remote_sha256.*sha256/, 'fail closed when remote checksum metadata differs');
  assert.match(script, /GITHUB_OUTPUT/, 'expose the validated checksum only to the promotion step');
  assert.match(promotionScript, /R2_LATEST_OBJECT_KEY/);
  assert.match(promotionScript, /R2_PREVIOUS_OBJECT_KEY/);
  assert.match(promotionScript, /copy-object/);
  assert.match(promotionScript, /promoted_sha256.*BACKUP_SHA256/s);
});

test('production DDL gate requires successful main-branch recovery evidence with the new exact marker', () => {
  assert.match(migrationWorkflow, /branch" == "main"/);
  assert.match(migrationWorkflow, /conclusion" == "success"/);
  assert.match(migrationWorkflow, /restore_test=passed/);
  assert.match(migrationWorkflow, /restore_catalog=passed/);
  assert.match(migrationWorkflow, /restore_row_counts=passed/);
  assert.match(migrationWorkflow, new RegExp(marker));
  assert.match(migrationWorkflow, /restore_test_run_id/);
  assert.match(migrationWorkflow, /head_sha/);
  assert.match(migrationWorkflow, /backup_sha.*GITHUB_SHA/, 'recovery evidence must match the exact migration commit');
});

test('backup workflow serializes runs, bounds execution, and promotes only validated staging objects', () => {
  assert.match(backupWorkflow, /concurrency:\s+group: production-backup[\s\S]*cancel-in-progress: false/);
  assert.match(backupWorkflow, /timeout-minutes:\s+120/);
  assert.match(backupWorkflow, /RESTORE_TEST_PROJECT_REF/);
  assert.match(backupWorkflow, /production\/staging\/\$\{GITHUB_RUN_ID\}/);
  assert.match(backupWorkflow, /production\/latest\/internshipnodes\.dump\.enc/);
  assert.match(backupWorkflow, /production\/previous\/internshipnodes\.dump\.enc/);
  assert.match(backupWorkflow, /if: always\(\)/);
  assert.match(backupWorkflow, /promote-r2-backup\.sh/);
  assert.match(backupWorkflow, /aws configure set aws_access_key_id "\$R2_ACCESS_KEY_ID"/);
});
