import { assert, assertEquals, assertThrows } from 'jsr:@std/assert@1';
import { SiteSettingsValidationError, toPublicSiteSettings, validateSiteSettings } from '../supabase/functions/_shared/siteSettings.ts';

const valid = {
  status: 'published',
  brandName: 'Example', brandSubtitle: 'Subtitle',
  navigation: [{ label: 'Home', href: '/' }],
  home: {
    eyebrow: 'Eyebrow', title: 'Title', description: 'Description',
    primaryCtaLabel: 'Primary', primaryCtaHref: '/internships',
    secondaryCtaLabel: 'Secondary', secondaryCtaHref: '/signup',
    tertiaryCtaLabel: 'Tertiary', tertiaryCtaHref: '/resources',
    toolsEyebrow: 'Tools', toolsTitle: 'Tools title', toolsDescription: 'Tools description',
    quickLinks: [{ label: 'Logbook', href: '/logbook', description: 'Keep notes.' }],
    regionsEyebrow: 'Regions', regionsTitle: 'Regions title', regionsDescription: 'Regions description',
    regions: {
      Central: { towns: 'Kampala', description: 'Central description' },
      Eastern: { towns: 'Jinja', description: 'Eastern description' },
      Northern: { towns: 'Gulu', description: 'Northern description' },
      Western: { towns: 'Mbarara', description: 'Western description' },
    },
  },
  resources: { eyebrow: 'Resources', title: 'Resources title', description: 'Resources description', faqEyebrow: 'FAQ', faqTitle: 'Questions', templatesEyebrow: 'Templates', templatesTitle: 'Templates title', templatesDescription: 'Templates description', directoryEyebrow: 'Directory', directoryTitle: 'Directory title', directoryDescription: 'Directory description', directoryBadge: 'Verified' },
  legal: { terms: { eyebrow: 'Legal', title: 'Terms', description: 'Terms description', sections: [{ heading: 'Use', body: 'Use the platform responsibly.' }] }, privacy: { eyebrow: 'Legal', title: 'Privacy', description: 'Privacy description', sections: [{ heading: 'Data', body: 'Data is handled carefully.' }] } },
  footerCopyright: 'Copyright',
};

Deno.test('valid settings are normalized and public projection omits status', () => {
  const result = validateSiteSettings(valid);
  assertEquals(result.status, 'published');
  assertEquals(result.home.primaryCtaHref, '/internships');
  const publicValue = toPublicSiteSettings(result) as Record<string, unknown>;
  assert(!('status' in publicValue));
  assertEquals(publicValue.brandName, 'Example');
});

Deno.test('unsafe internal links are rejected', () => {
  assertThrows(() => validateSiteSettings({ ...valid, navigation: [{ label: 'Bad', href: 'javascript:alert(1)' }] }), SiteSettingsValidationError);
  assertThrows(() => validateSiteSettings({ ...valid, home: { ...valid.home, primaryCtaHref: 'https://evil.example' } }), SiteSettingsValidationError);
});

Deno.test('legal sections and all four regions are required', () => {
  const missingRegion = structuredClone(valid) as typeof valid;
  delete (missingRegion.home.regions as Record<string, unknown>).Western;
  assertThrows(() => validateSiteSettings(missingRegion), SiteSettingsValidationError);
});
