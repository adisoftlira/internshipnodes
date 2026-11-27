import { assertEquals, assertThrows } from 'jsr:@std/assert@1';
import { isSitePageKey, SitePageValidationError, validateSitePagePayload, type SitePageKey } from '../supabase/functions/_shared/siteContentLogic.ts';

function pagePayload(key: SitePageKey) {
  return key === 'home'
    ? { eyebrow: 'Welcome', title: 'A title', description: 'A description', announcement: '', status: 'draft' }
    : { eyebrow: 'About', title: 'A title', description: 'A description', body: '## Heading\nPublic text', status: 'draft' };
}

Deno.test('site pages accept only the fixed public page keys', () => {
  assertEquals(isSitePageKey('home'), true);
  assertEquals(isSitePageKey('terms'), true);
  assertEquals(isSitePageKey('admin'), false);
  assertEquals(isSitePageKey('../users'), false);
});

Deno.test('valid page payloads are normalized and retain an explicit publication status', () => {
  const page = validateSitePagePayload('about', { ...pagePayload('about'), title: '  About InternshipNodes  ' });
  assertEquals(page.title, 'About InternshipNodes');
  assertEquals(page.status, 'draft');
  assertEquals(page.body, '## Heading\nPublic text');
});

Deno.test('the homepage supports only its fixed text fields and bounded optional announcement', () => {
  assertEquals(validateSitePagePayload('home', { ...pagePayload('home'), announcement: ' Site update ' }).announcement, 'Site update');
  assertThrows(() => validateSitePagePayload('home', { ...pagePayload('home'), announcement: 'x'.repeat(501) }), SitePageValidationError);
  assertThrows(() => validateSitePagePayload('home', { ...pagePayload('home'), script: '<script>' }), SitePageValidationError);
});

Deno.test('non-home pages require a body before publication and enforce status and length limits', () => {
  assertThrows(() => validateSitePagePayload('terms', { ...pagePayload('terms'), body: ' ' }), SitePageValidationError);
  assertThrows(() => validateSitePagePayload('privacy', { ...pagePayload('privacy'), status: 'public' }), SitePageValidationError);
  assertThrows(() => validateSitePagePayload('about', { ...pagePayload('about'), title: 'x'.repeat(181) }), SitePageValidationError);
});

Deno.test('CV checklist and report structure are editable only through their bounded fields', () => {
  const cv = validateSitePagePayload('cv', { ...pagePayload('cv'), checklist: 'Contact details\nEducation' });
  assertEquals(cv.checklist, 'Contact details\nEducation');
  const report = validateSitePagePayload('report', { ...pagePayload('report'), chapters: 'Introduction\nConclusion', chapterGuidance: 'Set context\nSummarise learning' });
  assertEquals(report.chapters, 'Introduction\nConclusion');
  assertThrows(() => validateSitePagePayload('report', { ...pagePayload('report'), chapters: 'x'.repeat(4001), chapterGuidance: '' }), SitePageValidationError);
});
