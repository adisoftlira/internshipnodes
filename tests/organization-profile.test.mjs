import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const migration = fs.readFileSync('supabase/migrations/20261216120000_host_organization_profiles.sql', 'utf8');
const api = fs.readFileSync('supabase/functions/app-api/index.ts', 'utf8');
const dashboard = fs.readFileSync('src/pages/OrganizationDashboardPage.tsx', 'utf8');
const pages = fs.readFileSync('src/pages/PlacementExtensions.tsx', 'utf8');

test('organisation media has one active asset per kind but supports replacement history', () => {
  assert.match(migration, /create unique index if not exists organization_media_one_active_idx[\s\S]*where active = true/);
  assert.doesNotMatch(migration, /unique \(organization_id, kind, active\)/);
});

test('host profile writes are explicitly allowlisted and never accept protected fields', () => {
  assert.match(api, /case 'updateMyOrganizationProfile'/);
  assert.match(api, /const allowed: Record<string, string> =/);
  const block = api.match(/case 'updateMyOrganizationProfile'[\s\S]*?const lengths:/)?.[0] ?? '';
  assert.doesNotMatch(block, /status|verification|role|created_by/);
});

test('public organisation projection is verified-only and listings are published-only', () => {
  assert.match(migration, /from public\.organizations[\s\S]*where status = 'verified'/);
  assert.match(migration, /where l\.status = 'published' and o\.status = 'verified'/);
});

test('dashboard and public pages expose profile/media and organisation-linked internships', () => {
  assert.match(dashboard, /getMyOrganizationProfile/);
  assert.match(dashboard, /createOrganizationImageUpload/);
  assert.match(dashboard, /removeOrganizationImage/);
  assert.match(dashboard, /getMyNotifications/);
  assert.match(dashboard, /Profile readiness/);
  assert.match(dashboard, /Placement requests/);
  assert.match(dashboard, /href="#host-placement-request-form"/);
  assert.match(pages, /export function OrganizationsPage/);
  assert.match(pages, /export function OrganizationProfilePage/);
  assert.match(pages, /getPublicOrganizationDetail/);
});
