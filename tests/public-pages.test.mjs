import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const app = await readFile(new URL('src/App.tsx', root), 'utf8');
const support = await readFile(new URL('src/pages/PublicSupportPages.tsx', root), 'utf8');
const contact = await readFile(new URL('src/pages/AboutContactPages.tsx', root), 'utf8');
const shell = await readFile(new URL('src/components/AppShell.tsx', root), 'utf8');
const home = await readFile(new URL('src/pages/HomePage.tsx', root), 'utf8');
const placementExtensions = await readFile(new URL('src/pages/PlacementExtensions.tsx', root), 'utf8');

test('public support inventory has dedicated routes without replacing the existing resources page', () => {
  for (const path of ['/career-support', '/support/coursework', '/support/research-proposal', '/support/dissertation', '/support/internship-report', '/help']) assert.match(app, new RegExp(`path=\\"${path.replaceAll('/', '\\/')}\\"`));
  assert.match(app, /path="\/resources"/);
  assert.match(support, /SupportServicePage/);
  assert.match(support, /HelpCentrePage/);
});

test('support pages state legitimate scope and link enquiries through the existing contact flow', () => {
  assert.match(support, /We do not ghostwrite, fabricate research or evidence, or submit assessed work/);
  assert.match(support, /resources\?service=/);
  assert.match(support, /usePublishedRecords<Faq>/);
  assert.match(support, /type=\"search\"/);
});

test('contact page submits validated enquiries through submitEnquiry', () => {
  assert.match(contact, /callApi\('submitEnquiry'/);
  assert.match(contact, /type=\"email\"/);
  assert.match(contact, /minLength=\{10\}/);
  assert.match(contact, /Only authorised programme administrators/);
});

test('public navigation and homepage expose the dedicated support destinations', () => {
  assert.match(shell, /href: '\/career-support'/);
  assert.match(shell, /href: '\/help'/);
  assert.match(shell, /href: '\/support\/coursework'/);
  assert.match(home, /to="\/career-support"/);
  assert.match(home, /to="\/support\/coursework"/);
});

test('placement detail uses live account and listing state instead of interactive mock previews', () => {
  const detail = placementExtensions.slice(placementExtensions.indexOf('export function PlacementDetailPage'), placementExtensions.indexOf('export function DeadlineCalendarPage'));
  assert.match(detail, /getPublicInternshipDetail/);
  assert.match(detail, /getMyDashboard/);
  assert.match(detail, /submitApplication/);
  assert.doesNotMatch(detail, /Preview as|previewState|Previewing the|Design preview/);
});
