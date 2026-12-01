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
  whatsappNumber: '',
  whatsappMessage: 'Hello InternshipNodes.',
};

Deno.test('valid settings are normalized and public projection omits status', () => {
  const result = validateSiteSettings(valid);
  assertEquals(result.status, 'published');
  assertEquals(result.home.primaryCtaHref, '/internships');
  const publicValue = toPublicSiteSettings(result) as Record<string, unknown>;
  assert(!('status' in publicValue));
  assertEquals(publicValue.brandName, 'Example');
  assertEquals(publicValue.whatsappNumber, '');
  assertEquals(publicValue.whatsappMessage, 'Hello InternshipNodes.');
  assertEquals(publicValue.socialLinks, []);
});

Deno.test('social links accept supported HTTPS platforms and remain public', () => {
  const result = validateSiteSettings({ ...valid, socialLinks: [{ platform: 'instagram', label: 'Instagram', url: 'https://instagram.com/internshipnodes' }, { platform: 'whatsappChannel', label: 'WhatsApp channel', url: 'https://wa.me/channel/example' }, { platform: 'telegramChannel', label: 'Telegram channel', url: 'https://t.me/example' }, { platform: 'telegramContact', label: 'Telegram contact', url: 'https://t.me/example_contact' }] });
  assertEquals(result.socialLinks[0].platform, 'instagram');
  assertEquals(result.socialLinks[1].platform, 'whatsappChannel');
  assertEquals(result.socialLinks[2].platform, 'telegramChannel');
  assertEquals(result.socialLinks[3].platform, 'telegramContact');
  assertEquals((toPublicSiteSettings(result) as Record<string, unknown>).socialLinks, result.socialLinks);
});

Deno.test('social links reject unsupported platforms, insecure URLs, and oversized lists', () => {
  assertThrows(() => validateSiteSettings({ ...valid, socialLinks: [{ platform: 'myspace', label: 'Social', url: 'https://example.com' }] }), SiteSettingsValidationError);
  assertThrows(() => validateSiteSettings({ ...valid, socialLinks: [{ platform: 'website', label: 'Website', url: 'http://example.com' }] }), SiteSettingsValidationError);
  assertThrows(() => validateSiteSettings({ ...valid, socialLinks: Array.from({ length: 9 }, (_, index) => ({ platform: 'website', label: `Link ${index}`, url: `https://example.com/${index}` })) }), SiteSettingsValidationError);
});

Deno.test('WhatsApp target accepts an international digits-only number and leaves an empty target disabled', () => {
  assertEquals(validateSiteSettings({ ...valid, whatsappNumber: '256701234567' }).whatsappNumber, '256701234567');
  assertEquals(validateSiteSettings({ ...valid, whatsappNumber: '' }).whatsappNumber, '');
});

Deno.test('WhatsApp target rejects punctuation, non-digits, and out-of-range lengths', () => {
  for (const whatsappNumber of ['+256701234567', '256 701234567', '1234567', '1234567890123456', 'abcdefgh']) {
    assertThrows(() => validateSiteSettings({ ...valid, whatsappNumber }), SiteSettingsValidationError);
  }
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
