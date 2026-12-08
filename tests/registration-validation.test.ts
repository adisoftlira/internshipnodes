import { assertEquals, assertThrows } from 'jsr:@std/assert@1';
import { RegistrationValidationError, validateRegistrationMetadata } from '../supabase/functions/_shared/registrationValidation.ts';

const base = { display_name: 'Amina Student', phone: '+256700000000', town: 'Kampala', region: 'Central', terms_accepted: true, privacy_accepted: true };

Deno.test('student metadata validates with the required consent, Uganda location, and interests', () => {
  const student = validateRegistrationMetadata({ ...base, registration_role: 'student', institution_name: 'Example University', course: 'Information Systems', study_year: 'Year 3', skills_and_interests: 'ICT, Engineering' });
  assertEquals(student.role, 'student');
  assertEquals(student.institutionName, 'Example University');
  assertEquals(student.skillsAndInterests, 'ICT, Engineering');
});

Deno.test('host and coordinator metadata require their role-specific affiliation fields', () => {
  const host = validateRegistrationMetadata({ ...base, registration_role: 'hostSupervisor', position: 'HR manager', contact_email: 'host@example.org', organization_name: 'Example Host', organization_type: 'NGO', organization_address: 'Kampala', organization_registration_number: '80020001234567', interns_per_cycle: '3-5', named_supervisors_available: '2', placement_areas: 'ICT, Engineering' });
  const coordinator = validateRegistrationMetadata({ ...base, registration_role: 'universityCoordinator', position: 'Placement officer', contact_email: 'placements@example.ac.ug', institution_name: 'Example University', institution_type: 'University', institution_address: 'Kampala', department: 'ICT', accreditation_details: 'NCHE-12345', faculties_participating: 'ICT, Engineering', students_expected_on_placement: '50-200' });
  assertEquals(host.organizationName, 'Example Host');
  assertEquals(host.internsPerCycle, '3-5');
  assertEquals(host.organizationRegistrationNumber, '80020001234567');
  assertEquals(coordinator.institutionName, 'Example University');
  assertEquals(coordinator.accreditationDetails, 'NCHE-12345');
  assertEquals(coordinator.studentsExpectedOnPlacement, '50-200');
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
  assertThrows(() => validateRegistrationMetadata({ ...base, registration_role: 'hostSupervisor', position: 'Manager', contact_email: 'host@example.org', organization_name: 'Example Host', interns_per_cycle: 'Many', named_supervisors_available: '2', placement_areas: 'ICT' }), RegistrationValidationError);
  const legacyStudent = validateRegistrationMetadata({ ...base, registration_role: 'student', institution_name: 'Example University', course: 'ICT', study_year: 'Year 2' });
  assertEquals(legacyStudent.skillsAndInterests, '');
});
