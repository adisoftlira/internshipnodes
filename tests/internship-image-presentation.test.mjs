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

test('internship image presentation is shared across public cards, list rows, details, and admin previews', () => {
  contains(component, /export type InternshipImageVariant = 'card' \| 'list' \| 'detail' \| 'admin'/, 'all internship presentation contexts must have explicit variants');
  contains(component, /<WebsiteImage[\s\S]*className="internship-image__media"/, 'public images must reuse the shared URL/media component inside the bounded frame');
  contains(component, /InternshipImagePreview/, 'admin previews must use the same presentation system');
  contains(listing, /<InternshipImage[\s\S]*variant=\{layout === 'list' \? 'list' : 'card'\}/, 'public listing cards and list rows must select the matching bounded variant');
  contains(detail, /<InternshipImage[\s\S]*variant="detail"/, 'public detail images must use the bounded detail variant');
  contains(admin, /<InternshipImagePreview[\s\S]*fallbackLabel=/, 'admin image previews must handle missing preview URLs');
});

test('image loading and failure paths are observable and do not allow intrinsic dimensions to control layout', () => {
  contains(websiteImage, /onLoad\?: \(\) => void/, 'shared images must expose load state to bounded presentation wrappers');
  contains(websiteImage, /onError\?: \(\) => void/, 'shared images must expose broken URL state to bounded presentation wrappers');
  contains(component, /internship-image--loading/, 'slow images must retain a visual loading state');
  contains(component, /Image preview unavailable/, 'broken admin previews must have an accessible fallback');
  contains(css, /\.internship-image \{[^}]*width: 100%;[^}]*min-width: 0;[^}]*overflow: hidden;/, 'the frame must clip media and remain shrinkable in grid/flex layouts');
  contains(css, /\.internship-image__media \{[^}]*width: 100%; height: 100%;[^}]*object-fit: contain;/, 'media must stay inside its explicit frame without aggressive cropping');
  contains(css, /\.internship-image--card \{ aspect-ratio: 16 \/ 9; \}/, 'card images must have an explicit stable aspect ratio');
  contains(css, /\.internship-image--list \{ aspect-ratio: 4 \/ 3; \}/, 'list images must have an explicit stable aspect ratio');
  contains(css, /\.internship-image--detail \{ aspect-ratio: 16 \/ 9; max-height: 300px; \}/, 'detail images must have a bounded desktop height');
  contains(css, /\.internship-image--admin \{ width: min\(100%, 480px\); max-height: 280px; aspect-ratio: 16 \/ 9; \}/, 'admin previews must stay compact inside their form column');
  assert.doesNotMatch(css, /\.placement-card__image \.public-content-image/);
  assert.doesNotMatch(css, /\.placement-detail__image \{[^}]*min-height/);
});

test('responsive internship image rules collapse without horizontal overflow', () => {
  contains(css, /@media \(max-width:520px\)[\s\S]*\.placement-card--list \.placement-card__image \.internship-image \{ aspect-ratio:16 \/ 9; \}/, 'narrow list cards must use a single-column image frame');
  contains(css, /@media \(max-width:820px\)[\s\S]*\.placement-detail__header \{ grid-template-columns:1fr;/, 'detail headers must collapse before image width becomes unsafe');
  contains(css, /@media \(max-width:700px\)[\s\S]*\.placement-card--list \{ grid-template-columns:110px minmax\(0, 1fr\);/, 'tablet list cards must keep both columns shrinkable');
});
