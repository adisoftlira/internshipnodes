import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');
const [component, websiteImage, admin, listing, detail, css] = await Promise.all([
  read('src/components/InternshipImage.tsx'),
  read('src/components/WebsiteImage.tsx'),
  read('src/pages/AdminInternshipImageField.tsx'),
  read('src/pages/InternshipsPage.tsx'),
  read('src/pages/PlacementExtensions.tsx'),
  read('src/styles.css'),
]);

const contains = (source, pattern, message) => assert.match(source, pattern, message);

test('admin image previews reuse the shared bounded presentation', () => {
  contains(component, /export type InternshipImageVariant = 'card' \| 'list' \| 'detail' \| 'admin'/, 'all internship presentation contexts must have explicit variants');
  contains(component, /<WebsiteImage[\s\S]*className="internship-image__media"/, 'previews must reuse the shared URL/media component inside the bounded frame');
  contains(component, /InternshipImagePreview/, 'admin previews must use the same presentation system');
  contains(admin, /<InternshipImagePreview[\s\S]*fallbackLabel=/, 'admin image previews must handle missing preview URLs');
  contains(css, /\.internship-image--admin \{ width: min\(100%, 480px\); max-height: 280px; aspect-ratio: 16 \/ 9; \}/, 'admin previews must stay compact inside their form column');
});

test('public placement surfaces stay image-free so tickets render predictably', () => {
  assert.doesNotMatch(listing, /InternshipImage/, 'placement cards must not render a placement image');
  assert.doesNotMatch(detail, /InternshipImage/, 'placement detail must not render a placement image');
  contains(listing, /<PlacementTicket/, 'placement cards must use the shared ticket component');
});

test('image loading and failure paths remain observable', () => {
  contains(websiteImage, /onLoad\?: \(\) => void/, 'shared images must expose load state to bounded presentation wrappers');
  contains(websiteImage, /onError\?: \(\) => void/, 'shared images must expose broken URL state to bounded presentation wrappers');
  contains(component, /internship-image--loading/, 'slow images must retain a visual loading state');
  contains(component, /Image preview unavailable/, 'broken admin previews must have an accessible fallback');
  contains(css, /\.internship-image \{[^}]*width: 100%;[^}]*min-width: 0;[^}]*overflow: hidden;/, 'the frame must clip media and remain shrinkable in grid/flex layouts');
  contains(css, /\.internship-image__media \{[^}]*width: 100%; height: 100%;[^}]*object-fit: contain;/, 'media must stay inside its explicit frame without aggressive cropping');
});
