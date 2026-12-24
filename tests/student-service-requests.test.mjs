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
