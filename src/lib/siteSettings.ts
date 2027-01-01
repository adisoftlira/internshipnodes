import { normalizePublicBranding, PRODUCT_BRAND_NAME } from './branding';

export type SiteStatus = 'draft' | 'published' | 'archived';

export type SiteLink = { label: string; href: string; description: string };
export type SiteNavigationLink = { label: string; href: string };
export type SiteRegion = { towns: string; description: string };
export type SiteLegalPage = { eyebrow: string; title: string; description: string; sections: { heading: string; body: string }[] };
export type SocialPlatform = 'facebook' | 'instagram' | 'linkedin' | 'x' | 'youtube' | 'tiktok' | 'whatsapp' | 'whatsappChannel' | 'telegramChannel' | 'telegramContact' | 'github' | 'website';
export type SocialPlacement = 'header' | 'footer' | 'contact' | 'other';
export type SiteSocialLink = { platform: SocialPlatform; label?: string; url: string; enabled?: boolean; order?: number; placements?: SocialPlacement[] };
export type SiteFeature = { key: string; label: string; description: string; enabled: boolean; protected: boolean; config?: Record<string, unknown> };
export const socialPlatforms = ['facebook', 'instagram', 'linkedin', 'x', 'youtube', 'tiktok', 'whatsapp', 'whatsappChannel', 'telegramChannel', 'telegramContact', 'github', 'website'] as const satisfies readonly SocialPlatform[];
export const socialPlacements = ['header', 'footer', 'contact', 'other'] as const satisfies readonly SocialPlacement[];
export const socialPlatformLabels: Record<SocialPlatform, string> = {
  facebook: 'Facebook', instagram: 'Instagram', linkedin: 'LinkedIn', x: 'X', youtube: 'YouTube', tiktok: 'TikTok',
  whatsapp: 'WhatsApp', whatsappChannel: 'WhatsApp channel', telegramChannel: 'Telegram channel', telegramContact: 'Telegram contact', github: 'GitHub', website: 'Website',
};

export function isSupportedSocialPlatform(value: unknown): value is SocialPlatform {
  return typeof value === 'string' && (socialPlatforms as readonly string[]).includes(value);
}

export function isValidSocialUrl(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim()) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && Boolean(url.hostname);
  } catch {
    return false;
  }
}

/** Return an international WhatsApp phone number, or an empty string when it is invalid. */
export function normalizeWhatsAppNumber(value: unknown): string {
  if (typeof value !== 'string') return '';
  const input = value.trim();
  if (!input) return '';
  const withoutFormatting = input.replace(/[\s().-]/g, '');
  const digits = withoutFormatting.startsWith('+')
    ? withoutFormatting.slice(1)
    : withoutFormatting.startsWith('00')
      ? withoutFormatting.slice(2)
      : withoutFormatting;
  if (!/^\d{8,15}$/.test(digits) || digits.startsWith('0')) return '';
  return digits;
}

export function whatsappChatUrl(number: unknown, message: unknown): string | null {
  const normalized = normalizeWhatsAppNumber(number);
  if (!normalized) return null;
  const text = typeof message === 'string' ? message.trim() : '';
  return `https://wa.me/${normalized}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

export function validateSocialLinks(value: unknown): string | null {
  if (!Array.isArray(value)) return 'Social links must be a list.';
  if (value.length > 12) return 'Add no more than twelve social links.';
  const platforms = new Set<string>();
  for (const [index, item] of value.entries()) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return `Social link ${index + 1} is invalid.`;
    const link = item as Record<string, unknown>;
    if (!isSupportedSocialPlatform(link.platform)) return `Social link ${index + 1} uses an unsupported platform.`;
    if (platforms.has(link.platform)) return `Add each social platform only once (${socialPlatformLabels[link.platform]} is duplicated).`;
    platforms.add(link.platform);
    if (!isValidSocialUrl(link.url)) return `Enter a valid HTTPS URL for ${socialPlatformLabels[link.platform]}.`;
    if (link.enabled !== undefined && typeof link.enabled !== 'boolean') return `Enabled must be true or false for ${socialPlatformLabels[link.platform]}.`;
    if (link.order !== undefined && (!Number.isInteger(link.order) || Number(link.order) < 0 || Number(link.order) > 999)) return `Order must be a whole number from 0 to 999 for ${socialPlatformLabels[link.platform]}.`;
    if (link.placements !== undefined && (!Array.isArray(link.placements) || link.placements.some((placement) => !socialPlacements.includes(placement as SocialPlacement)))) return `Choose valid placements for ${socialPlatformLabels[link.platform]}.`;
  }
  return null;
}

export type SiteSettings = {
  status: SiteStatus;
  brandName: string;
  brandSubtitle: string;
  navigation: SiteNavigationLink[];
  home: {
    eyebrow: string;
    title: string;
    description: string;
    primaryCtaLabel: string;
    primaryCtaHref: string;
    secondaryCtaLabel: string;
    secondaryCtaHref: string;
    tertiaryCtaLabel: string;
    tertiaryCtaHref: string;
    toolsEyebrow: string;
    toolsTitle: string;
    toolsDescription: string;
    quickLinks: SiteLink[];
    regionsEyebrow: string;
    regionsTitle: string;
    regionsDescription: string;
    regions: Record<'Central' | 'Eastern' | 'Northern' | 'Western', SiteRegion>;
  };
  resources: {
    eyebrow: string;
    title: string;
    description: string;
    faqEyebrow: string;
    faqTitle: string;
    templatesEyebrow: string;
    templatesTitle: string;
    templatesDescription: string;
    directoryEyebrow: string;
    directoryTitle: string;
    directoryDescription: string;
    directoryBadge: string;
  };
  legal: { terms: SiteLegalPage; privacy: SiteLegalPage };
  footerCopyright: string;
  socialLinks: SiteSocialLink[];
  features: SiteFeature[];
  whatsappNumber: string;
  whatsappMessage: string;
};

export const siteRegions = ['Central', 'Eastern', 'Northern', 'Western'] as const;

export const defaultSiteSettings: SiteSettings = {
  status: 'published',
  brandName: 'InternshipNode',
  brandSubtitle: 'by Adisoft Investments Limited',
  navigation: [
    { label: 'Internships', href: '/internships' },
    { label: 'Dashboard', href: '/dashboard' },
    { label: 'Notifications', href: '/notifications' },
    { label: 'Logbook', href: '/logbook' },
    { label: 'Skills', href: '/skills' },
    { label: 'CV Builder', href: '/cv' },
    { label: 'Report help', href: '/report' },
    { label: 'Calendar', href: '/events' },
    { label: 'Resources', href: '/resources' },
  ],
  home: {
    eyebrow: 'Practical experience, within reach',
    title: 'Attachment that builds careers across Uganda.',
    description: 'Explore field attachment opportunities, find useful student resources, and make each week of practical experience count—from Kampala to Gulu, Jinja to Mbarara.',
    primaryCtaLabel: 'Explore internships',
    primaryCtaHref: '/internships',
    secondaryCtaLabel: 'Join as a student or organization',
    secondaryCtaHref: '/signup',
    tertiaryCtaLabel: 'Browse resources',
    tertiaryCtaHref: '/resources',
    toolsEyebrow: 'Prepare for the whole experience',
    toolsTitle: 'Tools for your attachment journey',
    toolsDescription: 'Quick access to planning, progress, and career resources.',
    quickLinks: [
      { label: 'Digital logbook', href: '/logbook', description: 'Record weekly learning, tasks and supervisor sign-off.' },
      { label: 'Dashboard', href: '/dashboard', description: 'A snapshot of placement progress and tools.' },
      { label: 'Skills', href: '/skills', description: 'Reflect on the skills you are building.' },
      { label: 'CV Builder', href: '/cv', description: 'Create and organise private CV drafts.' },
      { label: 'Report help', href: '/report', description: 'Explore a practical internship report outline.' },
    ],
    regionsEyebrow: 'Four regions, one starting point',
    regionsTitle: 'Opportunities across Uganda',
    regionsDescription: 'Current published placement listings.',
    regions: {
      Central: { towns: 'Kampala, Wakiso, Masaka, Mukono', description: 'Connect with opportunities in Uganda’s central business and learning communities.' },
      Eastern: { towns: 'Jinja, Mbale, Soroti, Tororo', description: 'Explore field experience across the east, from industry to community work.' },
      Northern: { towns: 'Gulu, Lira, Arua, Kitgum', description: 'Find practical learning opportunities serving northern communities.' },
      Western: { towns: 'Mbarara, Fort Portal, Kabale, Hoima', description: 'Build experience with hosts and institutions across western Uganda.' },
    },
  },
  resources: {
    eyebrow: 'Student and partner resources',
    title: 'Useful answers, templates, and connections',
    description: 'Explore practical internship resources and published programme information. Contact and partnership enquiries are routed securely to the programme team.',
    faqEyebrow: 'Common questions',
    faqTitle: 'Frequently asked questions',
    templatesEyebrow: 'Ready-to-use starting points',
    templatesTitle: 'Resource templates',
    templatesDescription: 'Expand a published template to read and adapt it for your situation.',
    directoryEyebrow: 'Verified network',
    directoryTitle: 'Partner institutions',
    directoryDescription: 'Institutions that have been reviewed and verified by the InternshipNode programme team.',
    directoryBadge: 'Verified',
  },
  legal: {
    terms: {
      eyebrow: 'Legal',
      title: 'Terms of Service',
      description: 'The basic rules for using InternshipNode Uganda.',
      sections: [
        { heading: 'Use of the platform', body: 'InternshipNode connects students, host organisations, and universities for field attachment and internship coordination. Provide accurate information and use only the account assigned to you.' },
        { heading: 'Account responsibility', body: 'Keep your password private, sign out on shared devices, and tell the platform team if you suspect unauthorized access. Staff and coordinator tools are subject to affiliation review and may be suspended when information is inaccurate or access is misused.' },
        { heading: 'Acceptable use', body: 'Do not impersonate another person, submit misleading placement information, interfere with the service, or use records for an unlawful purpose. Platform administrators may review and remove content that violates these terms.' },
        { heading: 'Changes and contact', body: 'We may update these terms as the service changes. Questions about your account or access should be directed to the InternshipNode platform team.' },
      ],
    },
    privacy: {
      eyebrow: 'Legal',
      title: 'Privacy Policy',
      description: 'How InternshipNode uses information needed to coordinate placements.',
      sections: [
        { heading: 'Information we collect', body: 'We store the registration details you provide, including your name, email, phone number, location, role, and verified organisation or institution information. We also store account status, placement activity, and security or audit events needed to operate the platform.' },
        { heading: 'How information is used', body: 'Information is used to authenticate your account, match students with opportunities, support approved supervisors and coordinators, prevent duplicate or unauthorized access, and maintain reliable records of administrative decisions.' },
        { heading: 'Sharing and retention', body: 'Profile and placement information is shared only with the platform participants and trusted administrators who need it for the relevant workflow. We retain records while they are needed for account security, placement coordination, reporting, and legal or operational obligations.' },
        { heading: 'Your choices', body: 'You may ask the platform team about the information linked to your account or request help correcting it. We may need to verify your identity before changing account records.' },
      ],
    },
  },
  footerCopyright: '© 2026 Adisoft Investments Limited, Uganda',
  socialLinks: [],
  features: [
    { key: 'publicSocialLinks', label: 'Public social links', description: 'Show enabled social icons in selected public placements.', enabled: true, protected: false },
    { key: 'whatsappContact', label: 'WhatsApp contact', description: 'Show the floating WhatsApp contact button when a number is configured.', enabled: true, protected: false },
    { key: 'newsletterSignup', label: 'Newsletter signup', description: 'Allow visitors to subscribe to weekly placement updates.', enabled: true, protected: false },
    { key: 'homeAnnouncements', label: 'Homepage announcements', description: 'Show published announcements above the homepage.', enabled: true, protected: false },
    { key: 'authentication', label: 'Authentication and account security', description: 'Required for sign-in, registration and protected workspaces.', enabled: true, protected: true },
    { key: 'privacyAndCompliance', label: 'Privacy and compliance controls', description: 'Required legal, privacy and audit protections.', enabled: true, protected: true },
  ],
  whatsappNumber: '',
  whatsappMessage: 'Hello InternshipNode, I would like to learn more.',
};

function isRecord(value: unknown): value is Record<string, unknown> { return Boolean(value) && typeof value === 'object' && !Array.isArray(value); }
function mergeObject<T extends Record<string, unknown>>(fallback: T, value: unknown): T {
  if (!isRecord(value)) return fallback;
  return { ...fallback, ...value } as T;
}

export function mergeSiteSettings(value: unknown): SiteSettings {
  if (!isRecord(value)) return structuredClone(defaultSiteSettings);
  const home = mergeObject(defaultSiteSettings.home, value.home);
  const resources = mergeObject(defaultSiteSettings.resources, value.resources);
  const legal = mergeObject(defaultSiteSettings.legal, value.legal);
  const regions = mergeObject(defaultSiteSettings.home.regions, home.regions);
  const quickLinks = Array.isArray(home.quickLinks) ? home.quickLinks.filter(isRecord).map((item, index) => mergeObject(defaultSiteSettings.home.quickLinks[index] ?? defaultSiteSettings.home.quickLinks[0], item)) : defaultSiteSettings.home.quickLinks;
  const navigation = Array.isArray(value.navigation) ? value.navigation.filter(isRecord).map((item, index) => mergeObject(defaultSiteSettings.navigation[index] ?? defaultSiteSettings.navigation[0], item)) : defaultSiteSettings.navigation;
  const socialLinks = Array.isArray(value.socialLinks) ? value.socialLinks.filter(isRecord).map((item, index) => ({ platform: isSupportedSocialPlatform(item.platform) ? item.platform : 'website', url: typeof item.url === 'string' ? item.url : '', enabled: item.enabled !== false, order: Number.isInteger(item.order) ? Number(item.order) : index, placements: Array.isArray(item.placements) ? item.placements.filter((placement): placement is SocialPlacement => socialPlacements.includes(placement as SocialPlacement)) : ['footer'] })).filter((item, index, links) => isSupportedSocialPlatform(item.platform) && isValidSocialUrl(item.url) && links.findIndex((candidate) => candidate.platform === item.platform) === index).sort((a, b) => (a.order ?? 0) - (b.order ?? 0)) as SiteSocialLink[] : defaultSiteSettings.socialLinks;
  const features = Array.isArray(value.features) ? value.features.filter(isRecord).map((item) => { const fallback = defaultSiteSettings.features.find((feature) => feature.key === item.key); return fallback ? { ...fallback, ...item, enabled: fallback.protected ? true : item.enabled !== false } : null; }).filter((item): item is SiteFeature => Boolean(item)) : defaultSiteSettings.features;
  const mergeLegalPage = (page: unknown, fallback: SiteLegalPage) => {
    const result = mergeObject(fallback, page);
    const sections = isRecord(page) && Array.isArray(page.sections) ? page.sections.filter(isRecord).map((item, index) => mergeObject(fallback.sections[index] ?? fallback.sections[0], item)) : fallback.sections;
    return { ...result, sections };
  };
  return normalizePublicBranding({
    ...defaultSiteSettings,
    ...value,
    status: value.status === 'draft' || value.status === 'archived' || value.status === 'published' ? value.status : defaultSiteSettings.status,
    brandName: PRODUCT_BRAND_NAME,
    brandSubtitle: typeof value.brandSubtitle === 'string' ? value.brandSubtitle : defaultSiteSettings.brandSubtitle,
    navigation,
    home: { ...defaultSiteSettings.home, ...home, quickLinks, regions },
    resources: { ...defaultSiteSettings.resources, ...resources },
    legal: { terms: mergeLegalPage(legal.terms, defaultSiteSettings.legal.terms), privacy: mergeLegalPage(legal.privacy, defaultSiteSettings.legal.privacy) },
    footerCopyright: typeof value.footerCopyright === 'string' ? value.footerCopyright : defaultSiteSettings.footerCopyright,
    socialLinks,
    features,
    whatsappNumber: normalizeWhatsAppNumber(value.whatsappNumber) || defaultSiteSettings.whatsappNumber,
    whatsappMessage: typeof value.whatsappMessage === 'string' ? value.whatsappMessage : defaultSiteSettings.whatsappMessage,
  }) as SiteSettings;
}

export function isSiteFeatureEnabled(settings: Pick<SiteSettings, 'features'>, key: string): boolean {
  const feature = settings.features.find((item) => item.key === key);
  return feature ? feature.enabled : true;
}
