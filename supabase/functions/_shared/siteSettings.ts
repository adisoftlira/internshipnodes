export type SiteStatus = 'draft' | 'published' | 'archived';

export type SiteLink = {
  label: string;
  href: string;
  description: string;
};

export type SiteNavigationLink = {
  label: string;
  href: string;
};

export type SiteRegion = {
  towns: string;
  description: string;
};

export type SiteLegalPage = {
  eyebrow: string;
  title: string;
  description: string;
  sections: { heading: string; body: string }[];
};

export type SocialPlatform = 'facebook' | 'instagram' | 'linkedin' | 'x' | 'youtube' | 'tiktok' | 'whatsapp' | 'whatsappChannel' | 'telegramChannel' | 'telegramContact' | 'website';
export type SiteSocialLink = { platform: SocialPlatform; label: string; url: string };

export type SiteSettingsData = {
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
  legal: {
    terms: SiteLegalPage;
    privacy: SiteLegalPage;
  };
  footerCopyright: string;
  socialLinks: SiteSocialLink[];
  whatsappNumber: string;
  whatsappMessage: string;
};

export class SiteSettingsValidationError extends Error {
  readonly code = 'invalid-argument';
  constructor(message: string) {
    super(message);
    this.name = 'SiteSettingsValidationError';
  }
}

const regions = ['Central', 'Eastern', 'Northern', 'Western'] as const;
const internalHrefPattern = /^\/(?!\/)[^\s\u0000-\u001f]{0,240}$/;
const emailLikeExternalProtocol = /^(javascript|data|vbscript):/i;
const socialPlatforms = new Set<SocialPlatform>(['facebook', 'instagram', 'linkedin', 'x', 'youtube', 'tiktok', 'whatsapp', 'whatsappChannel', 'telegramChannel', 'telegramContact', 'website']);

function objectValue(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new SiteSettingsValidationError(`${field} must be an object.`);
  return value as Record<string, unknown>;
}

function text(value: unknown, field: string, maximum: number, required = true): string {
  if (typeof value !== 'string') throw new SiteSettingsValidationError(`${field} must be text.`);
  const clean = value.trim();
  if (required && !clean) throw new SiteSettingsValidationError(`${field} is required.`);
  if (clean.length > maximum) throw new SiteSettingsValidationError(`${field} must be ${maximum} characters or fewer.`);
  if (/\u0000/.test(clean)) throw new SiteSettingsValidationError(`${field} contains an invalid character.`);
  return clean;
}

function internalHref(value: unknown, field: string): string {
  const href = text(value, field, 240, true);
  if (!internalHrefPattern.test(href) || emailLikeExternalProtocol.test(href)) throw new SiteSettingsValidationError(`${field} must be a safe internal path beginning with /.`);
  return href;
}

function link(value: unknown, field: string): SiteLink {
  const source = objectValue(value, field);
  return {
    label: text(source.label, `${field}.label`, 80),
    href: internalHref(source.href, `${field}.href`),
    description: text(source.description, `${field}.description`, 240),
  };
}

function navigationLink(value: unknown, field: string): SiteNavigationLink {
  const source = objectValue(value, field);
  return { label: text(source.label, `${field}.label`, 80), href: internalHref(source.href, `${field}.href`) };
}

function socialLink(value: unknown, field: string): SiteSocialLink {
  const source = objectValue(value, field);
  const platform = text(source.platform, `${field}.platform`, 20) as SocialPlatform;
  if (!socialPlatforms.has(platform)) throw new SiteSettingsValidationError(`${field}.platform is not supported.`);
  const url = text(source.url, `${field}.url`, 500);
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') throw new Error('unsupported protocol');
  } catch {
    throw new SiteSettingsValidationError(`${field}.url must be a valid HTTPS URL.`);
  }
  return { platform, label: text(source.label, `${field}.label`, 60), url };
}

function legalPage(value: unknown, field: string): SiteLegalPage {
  const source = objectValue(value, field);
  if (!Array.isArray(source.sections) || source.sections.length < 1 || source.sections.length > 8) {
    throw new SiteSettingsValidationError(`${field}.sections must contain between 1 and 8 sections.`);
  }
  return {
    eyebrow: text(source.eyebrow, `${field}.eyebrow`, 80),
    title: text(source.title, `${field}.title`, 160),
    description: text(source.description, `${field}.description`, 500),
    sections: source.sections.map((section, index) => {
      const item = objectValue(section, `${field}.sections[${index}]`);
      return { heading: text(item.heading, `${field}.sections[${index}].heading`, 160), body: text(item.body, `${field}.sections[${index}].body`, 4000) };
    }),
  };
}

export function validateSiteSettings(value: unknown): SiteSettingsData {
  const source = objectValue(value, 'siteSettings');
  const status = text(source.status, 'status', 20) as SiteStatus;
  if (!['draft', 'published', 'archived'].includes(status)) throw new SiteSettingsValidationError('Choose draft, published, or archived.');

  const navigationSource = source.navigation;
  if (!Array.isArray(navigationSource) || navigationSource.length < 1 || navigationSource.length > 12) throw new SiteSettingsValidationError('navigation must contain between 1 and 12 links.');
  const navigation = navigationSource.map((item, index) => navigationLink(item, `navigation[${index}]`));

  const home = objectValue(source.home, 'home');
  const quickLinksSource = home.quickLinks;
  if (!Array.isArray(quickLinksSource) || quickLinksSource.length < 1 || quickLinksSource.length > 12) throw new SiteSettingsValidationError('home.quickLinks must contain between 1 and 12 links.');
  const regionsSource = objectValue(home.regions, 'home.regions');
  const regionDetails = Object.fromEntries(regions.map((region) => {
    const item = objectValue(regionsSource[region], `home.regions.${region}`);
    return [region, { towns: text(item.towns, `home.regions.${region}.towns`, 300), description: text(item.description, `home.regions.${region}.description`, 500) }];
  })) as SiteSettingsData['home']['regions'];

  return {
    status,
    brandName: text(source.brandName, 'brandName', 80),
    brandSubtitle: text(source.brandSubtitle, 'brandSubtitle', 140),
    navigation,
    home: {
      eyebrow: text(home.eyebrow, 'home.eyebrow', 120),
      title: text(home.title, 'home.title', 220),
      description: text(home.description, 'home.description', 1000),
      primaryCtaLabel: text(home.primaryCtaLabel, 'home.primaryCtaLabel', 80),
      primaryCtaHref: internalHref(home.primaryCtaHref, 'home.primaryCtaHref'),
      secondaryCtaLabel: text(home.secondaryCtaLabel, 'home.secondaryCtaLabel', 80),
      secondaryCtaHref: internalHref(home.secondaryCtaHref, 'home.secondaryCtaHref'),
      tertiaryCtaLabel: text(home.tertiaryCtaLabel, 'home.tertiaryCtaLabel', 80),
      tertiaryCtaHref: internalHref(home.tertiaryCtaHref, 'home.tertiaryCtaHref'),
      toolsEyebrow: text(home.toolsEyebrow, 'home.toolsEyebrow', 120),
      toolsTitle: text(home.toolsTitle, 'home.toolsTitle', 180),
      toolsDescription: text(home.toolsDescription, 'home.toolsDescription', 500),
      quickLinks: quickLinksSource.map((item, index) => link(item, `home.quickLinks[${index}]`)),
      regionsEyebrow: text(home.regionsEyebrow, 'home.regionsEyebrow', 120),
      regionsTitle: text(home.regionsTitle, 'home.regionsTitle', 180),
      regionsDescription: text(home.regionsDescription, 'home.regionsDescription', 500),
      regions: regionDetails,
    },
    resources: {
      eyebrow: text(objectValue(source.resources, 'resources').eyebrow, 'resources.eyebrow', 120),
      title: text(objectValue(source.resources, 'resources').title, 'resources.title', 180),
      description: text(objectValue(source.resources, 'resources').description, 'resources.description', 700),
      faqEyebrow: text(objectValue(source.resources, 'resources').faqEyebrow, 'resources.faqEyebrow', 120),
      faqTitle: text(objectValue(source.resources, 'resources').faqTitle, 'resources.faqTitle', 180),
      templatesEyebrow: text(objectValue(source.resources, 'resources').templatesEyebrow, 'resources.templatesEyebrow', 120),
      templatesTitle: text(objectValue(source.resources, 'resources').templatesTitle, 'resources.templatesTitle', 180),
      templatesDescription: text(objectValue(source.resources, 'resources').templatesDescription, 'resources.templatesDescription', 500),
      directoryEyebrow: text(objectValue(source.resources, 'resources').directoryEyebrow, 'resources.directoryEyebrow', 120),
      directoryTitle: text(objectValue(source.resources, 'resources').directoryTitle, 'resources.directoryTitle', 180),
      directoryDescription: text(objectValue(source.resources, 'resources').directoryDescription, 'resources.directoryDescription', 700),
      directoryBadge: text(objectValue(source.resources, 'resources').directoryBadge, 'resources.directoryBadge', 80),
    },
    legal: {
      terms: legalPage(objectValue(source.legal, 'legal').terms, 'legal.terms'),
      privacy: legalPage(objectValue(source.legal, 'legal').privacy, 'legal.privacy'),
    },
    footerCopyright: text(source.footerCopyright, 'footerCopyright', 240),
    socialLinks: (() => {
      if (source.socialLinks === undefined) return [];
      if (!Array.isArray(source.socialLinks) || source.socialLinks.length > 8) throw new SiteSettingsValidationError('socialLinks must contain between 0 and 8 links.');
      return source.socialLinks.map((item, index) => socialLink(item, `socialLinks[${index}]`));
    })(),
    whatsappNumber: validateWhatsAppNumber(source.whatsappNumber),
    whatsappMessage: text(source.whatsappMessage ?? 'Hello InternshipNodes, I would like to learn more.', 'whatsappMessage', 500, false),
  };
}

function validateWhatsAppNumber(value: unknown): string {
  const number = text(value ?? '', 'whatsappNumber', 15, false);
  if (number && !/^\d{8,15}$/.test(number)) {
    throw new SiteSettingsValidationError('whatsappNumber must contain 8 to 15 digits in international format, without +, spaces, or punctuation.');
  }
  return number;
}

export function toPublicSiteSettings(value: SiteSettingsData) {
  return {
    brandName: value.brandName,
    brandSubtitle: value.brandSubtitle,
    navigation: value.navigation,
    home: value.home,
    resources: value.resources,
    legal: value.legal,
    footerCopyright: value.footerCopyright,
    socialLinks: value.socialLinks,
    whatsappNumber: value.whatsappNumber,
    whatsappMessage: value.whatsappMessage,
  };
}
