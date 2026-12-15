import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const migration = fs.readFileSync(new URL('../supabase/migrations/20261216090000_student_profile_directory_consent.sql', import.meta.url), 'utf8');
const api = fs.readFileSync(new URL('../supabase/functions/app-api/index.ts', import.meta.url), 'utf8');
const profile = fs.readFileSync(new URL('../src/pages/ProfilePage.tsx', import.meta.url), 'utf8');
const directory = fs.readFileSync(new URL('../src/pages/PlacementExtensions.tsx', import.meta.url), 'utf8');

test('student directory schema requires explicit consent and field-level projection', () => {
  assert.match(migration, /directory_visible = true/i);
  assert.match(migration, /directory_visibility\s+jsonb/i);
  assert.match(migration, /create or replace view public\.public_student_profiles/i);
  assert.match(migration, /directory_visible = true/i);
  assert.doesNotMatch(migration, /select[\s\S]*\b(email|phone|verification_document|logbook)\b/i);
});

test('public API uses the consented projection and hides disabled pictures', () => {
  assert.match(api, /from\('public_student_profiles'\)/);
  assert.match(api, /directory_visibility/);
  assert.match(api, /profilePicture.*!== false/);
  assert.match(api, /getPublicStudentProfile/);
  assert.match(api, /profilePictureFileTarget/);
});

test('profile editor exposes explicit consent, field controls, and secure picture lifecycle', () => {
  assert.match(profile, /Show my profile in the public student directory/);
  assert.match(profile, /directoryVisibility/);
  assert.match(profile, /createProfileUpload/);
  assert.match(profile, /removeProfilePicture/);
  assert.match(profile, /accept="\.jpg/);
});

test('directory links to a public detail route without private contact fields', () => {
  assert.match(directory, /to=\{`\/students\/\$\{item\.id\}`\}/);
  assert.match(directory, /StudentProfilePage/);
  assert.doesNotMatch(directory, /item\.phone|item\.email|item\.cv/);
});
