import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const migration=readFileSync('supabase/migrations/20261224180000_student_service_requests.sql','utf8');
const api=readFileSync('supabase/functions/app-api/index.ts','utf8');
test('student requests are private and scoped by active student or administrator RLS',()=>{
 assert.match(migration,/alter table public\.student_service_requests enable row level security/);
 assert.match(migration,/student_id=\(select auth\.uid\(\)\)/);
 assert.match(migration,/role='platformAdmin' and p\.status='active'/);
 assert.match(migration,/from anon,authenticated/);
 assert.match(migration,/create_student_service_request/); assert.match(migration,/reply_student_service_request/);
});
test('Edge actions require roles and persist requests through transactional RPCs',()=>{
 for(const name of ['getMyStudentServiceRequests','getStudentServiceRequest','createStudentServiceRequest','replyStudentServiceRequest','getAdminStudentServiceRequests','updateStudentServiceRequestStatus']) assert.ok(api.includes(`case '${name}'`),`Missing ${name}`);
 assert.match(api,/active\('student'\)/); assert.match(api,/active\('platformAdmin'\)/);
 assert.match(api,/create_student_service_request/); assert.match(api,/reply_student_service_request/);
});

test('unfinished evidence uploads can only be cleaned inside the active student’s private storage scope',()=>{
 assert.match(api,/case 'cleanupIncompleteCvEvidenceUpload'/);
 const start=api.indexOf("case 'cleanupIncompleteCvEvidenceUpload'");
 const end=api.indexOf("case 'createProfileDownload'",start);
 const cleanup=api.slice(start,end);
 assert.match(cleanup,/active\('student'\)/); assert.match(cleanup,/assertR2Key\(payload\.path, `profiles\/\$\{actor!\.id\}`/);
 assert.doesNotMatch(cleanup,/from\('student_service_request_messages'\)/);
 assert.match(cleanup,/from\('student_cv_evidence'\).*profile_file_id/);
});
test('document UI uses authenticated short-lived download and cleanup operations, not permanent file URLs',()=>{
 const ui=readFileSync('src/pages/StudentDocumentsPage.tsx','utf8');
 assert.match(ui,/createProfileDownload/); assert.match(ui,/cleanupIncompleteCvEvidenceUpload/);
 assert.match(ui,/No permanent public URL is created/); assert.doesNotMatch(ui,/downloadUrl\s*\}/);
});
test('host request wizard refuses an organisation mismatch and validates submission fields',()=>{
 const ui=readFileSync('src/pages/HostPlacementRequestPage.tsx','utf8');
 assert.match(ui,/r\.organization\.id!==profile\.organizationId/); assert.match(ui,/org\.id!==profile\.organizationId/);
 assert.match(ui,/application deadline must be before the expected start date/); assert.match(ui,/internsRequired/);
});
test('student service request migration is part of the guarded release and live-schema gates',()=>{
 const workflow=readFileSync('.github/workflows/apply-supabase-migrations.yml','utf8');
 const verifier=readFileSync('scripts/verify-production-schema.sh','utf8');
 assert.match(workflow,/test -f supabase\/migrations\/20261224180000_student_service_requests\.sql/);
 assert.match(workflow,/cp supabase\/migrations\/20261224180000_student_service_requests\.sql \/tmp\/release-migrations\//);
 assert.match(verifier,/20261224180000/);
 for(const table of ['student_service_requests','student_service_request_messages']) assert.ok(verifier.includes(`('${table}')`),`Missing live table check: ${table}`);
 for(const policy of ['student_service_requests_select_owner_or_admin','student_service_messages_select_owner_or_admin']) assert.ok(verifier.includes(policy),`Missing policy verifier: ${policy}`);
 for(const rpc of ['create_student_service_request','reply_student_service_request']) assert.ok(verifier.includes(rpc),`Missing RPC verifier: ${rpc}`);
 assert.equal(verifier.split("replace(cfg.setting, ' ', '') = 'search_path=pg_catalog,public'").length-1,2,'both request RPCs must have a pinned search_path');
});
