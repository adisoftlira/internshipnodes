import { assertEquals, assertThrows } from 'jsr:@std/assert@1';
import { RegistrationValidationError, validateRegistrationMetadata } from '../supabase/functions/_shared/registrationValidation.ts';

const base = { display_name: 'Amina Student', phone: '+256700000000', town: 'Kampala', region: 'Central', terms_accepted: true, privacy_accepted: true };

Deno.test('student metadata validates with the required consent and Uganda location', () => {
  const student = validateRegistrationMetadata({ ...base, registration_role: 'student', institution_name: 'Example University', course: 'Information Systems', study_year: 'Year 3' });
  assertEquals(student.role, 'student');
  assertEquals(student.institutionName, 'Example University');
});

Deno.test('host and coordinator metadata require their role-specific affiliation fields', () => {
  const host = validateRegistrationMetadata({ ...base, registration_role: 'hostSupervisor', position: 'HR manager', contact_email: 'host@example.org', organization_name: 'Example Host', organization_type: 'NGO', organization_address: 'Kampala' });
  const coordinator = validateRegistrationMetadata({ ...base, registration_role: 'universityCoordinator', position: 'Placement officer', contact_email: 'placements@example.ac.ug', institution_name: 'Example University', institution_type: 'University', institution_address: 'Kampala', department: 'ICT' });
  assertEquals(host.organizationName, 'Example Host');
  assertEquals(coordinator.institutionName, 'Example University');
  assertThrows(() => validateRegistrationMetadata({ ...base, registration_role: 'hostSupervisor', position: 'Manager', organization_name: 'Example Host' }), RegistrationValidationError);
});

Deno.test('public metadata cannot select platform administrator and must accept both policies', () => {
  const adminAttempt = assertThrows(() => validateRegistrationMetadata({ ...base, registration_role: 'platformAdmin' }), RegistrationValidationError);
  assertEquals(adminAttempt.code, 'failed-precondition');
  const missingConsent = assertThrows(() => validateRegistrationMetadata({ ...base, registration_role: 'student', privacy_accepted: false }), RegistrationValidationError);
  assertEquals(missingConsent.code, 'failed-precondition');
});

Deno.test('registration rejects non-Uganda regions and malformed affiliation contact emails', () => {
  assertThrows(() => validateRegistrationMetadata({ ...base, registration_role: 'student', region: 'Nairobi' }), RegistrationValidationError);
  assertThrows(() => validateRegistrationMetadata({ ...base, registration_role: 'hostSupervisor', position: 'Manager', contact_email: 'not-an-email', organization_name: 'Example Host' }), RegistrationValidationError);
});
