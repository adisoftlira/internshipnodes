import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');
const [api, home, marquee, marqueeCss, directories, internships, ticket, organizationView, studentView, listingView, entityLogo] = await Promise.all([
  read('supabase/functions/app-api/index.ts'),
  read('src/pages/HomePage.tsx'),
  read('src/components/home/PartnerMarquee.tsx'),
  read('src/redesign.css'),
  read('src/pages/PublicDirectories.tsx'),
  read('src/pages/InternshipsPage.tsx'),
  read('src/components/placements/placement-ticket.tsx'),
  read('supabase/migrations/20261216170000_verified_account_badges.sql'),
  read('supabase/migrations/20261225120000_sec005_public_student_directory_view.sql'),
  read('supabase/migrations/20261216170000_verified_account_badges.sql'),
  read('src/components/shared/entity-logo.tsx'),
]);

function actionCase(action) {
  const start = api.indexOf(`case '${action}':`);
  assert.notEqual(start, -1, `missing API action ${action}`);
  const end = api.indexOf("case '", start + 6);
  return api.slice(start, end === -1 ? api.length : end);
}

test('public organisation and institution lists only project verified live records', () => {
  const organizations = actionCase('getPublicOrganizations');
  assert.match(organizations, /from\('organizations'\)/);
  assert.match(organizations, /\.eq\('status', 'verified'\)/);
  assert.match(organizations, /verified: true/);
  assert.match(organizations, /placementCount/);
  assert.match(organizations, /organization_media/);
  assert.match(organizations, /logoUrl/);

  const institutions = actionCase('getPublicInstitutions');
  assert.match(institutions, /from\('institutions'\)/);
  assert.match(institutions, /\.eq\('status', 'verified'\)/);
  assert.match(institutions, /verified: true/);
  assert.match(institutions, /placementCount/);
  assert.match(institutions, /institution_media/);
  assert.match(institutions, /logoUrl/);
});

test('public detail reads use the server projection instead of anon base-table grants', () => {
  for (const action of ['getPublicOrganizationDetail', 'getPublicInstitutionDetail']) {
    const source = actionCase(action);
    assert.match(source, /const pub = service\(\)/, `${action} must read the public projection with the server role`);
    assert.doesNotMatch(source, /SUPABASE_ANON_KEY|client\(env\('SUPABASE_URL'\)/, `${action} must not depend on anon grants`);
    assert.match(source, /public_internship_listings/);
    assert.match(source, /signedDownloadUrl/);
  }
});

test('public projections do not expose private contact, CV or account fields', () => {
  assert.doesNotMatch(organizationView, /contact_email|official_phone|contact_phone|owner_id|created_by/i);
  assert.doesNotMatch(studentView, /contact_email|official_phone|phone|email|profile_files|cv|document/i);
  assert.match(studentView, /directory_visible = true/);
  assert.match(studentView, /directory_visibility/);
  assert.match(studentView, /security_invoker = false/);
  assert.match(listingView, /o\.status = 'verified'/);
  assert.match(listingView, /l\.status = 'published'/);
});

test('the homepage marquee reads real eligible public partners and never invents names or logos', () => {
  assert.match(marquee, /getPublicOrganizations/);
  assert.match(marquee, /getPublicInstitutions/);
  assert.match(marquee, /record\.verified === true/);
  assert.match(marquee, /MAX_PARTNERS = 48/);
  assert.match(marquee, /interleave\(organisations, institutions\)/);
  assert.match(marquee, /placementCount/);
  assert.match(marquee, /logoUrl/);
  assert.match(marquee, /onError=\{\(\) => setFailed\(true\)\}/);
  assert.match(marquee, /Pause partner marquee/);
  assert.match(marquee, /Play partner marquee/);
  assert.match(marquee, /inert=\{hidden \|\| undefined\}/);
  assert.match(marquee, /Verified partners will appear here as they join/);
  assert.match(marquee, /Verified partner records could not be loaded/);
  assert.doesNotMatch(marquee, /Adisoft|ViçionX|VicionX|Makerere|demo|placeholder partner/i);
  assert.match(marqueeCss, /@keyframes partner-marquee-scroll/);
  assert.match(marqueeCss, /prefers-reduced-motion: reduce/);
  assert.match(marqueeCss, /partner-marquee:hover \.partner-marquee__track/);
  assert.match(marqueeCss, /partner-marquee\[data-paused='true'\]/);
});

test('homepage listing cards render the fields the public API actually returns', () => {
  assert.match(home, /durationWeeks\?: number \| null/);
  assert.match(home, /description\?: string/);
  assert.match(home, /item\.summary \|\| item\.description/);
  assert.match(home, /item\.durationWeeks \?\? item\.weeks/);
  assert.match(home, /<PartnerMarquee \/>/);
  assert.match(ticket, /durationWeeks/);
  assert.match(ticket, /description/);
  assert.doesNotMatch(ticket, /item\.weeks|\.summary/);
});

test('public directories render real media with safe initials fallbacks', () => {
  assert.match(directories, /EntityLogo/);
  assert.match(directories, /logoUrl=\{item\.logoUrl\}/);
  assert.match(directories, /logoUrl=\{org\.logoUrl\}/);
  assert.match(directories, /logoUrl=\{inst\.logoUrl\}/);
  assert.match(directories, /StudentAvatar/);
  assert.match(directories, /imageUrl=\{student\.profilePictureUrl\}/);
  assert.match(entityLogo, /onError=\{\(\) => setFailed\(true\)\}/);
  assert.match(entityLogo, /OrgMark/);
  assert.match(entityLogo, /InstitutionMark/);
  assert.match(entityLogo, /StudentMark/);
  assert.match(api, /logoUrl: images\.get/);
  assert.match(api, /profilePictureUrl/);
});

test('previously applied placements are restored from the student dashboard before offering Apply', () => {
  assert.match(internships, /getMyDashboard/);
  assert.match(internships, /setAppliedIds\(new Set\(\(result\.applications \?\? \[\]\)\.map\(\(item\) => item\.internshipId\)\)\)/);
  assert.match(internships, /setApplicationStatuses\(new Map\(\(result\.applications \?\? \[\]\)\.map\(\(item\) => \[item\.internshipId, item\.status\]\)\)\)/);
  assert.match(internships, /const applicationStatus = applicationStatuses\.get\(item\.id\)/);
  assert.ok(internships.indexOf('if (applicationStatus)') < internships.indexOf('if (item.slots === 0)'), 'application state must take precedence over a full listing');
  assert.match(internships, /applicationStatus === 'applied' \? 'Applied' : applicationStatusLabel\(applicationStatus\)/);
  assert.match(internships, /submitApplication/);
  assert.match(internships, /setApplicationStatuses\(\(current\) => new Map\(current\)\.set\(listing\.id, 'applied'\)\)/);
});
