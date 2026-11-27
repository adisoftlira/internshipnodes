export const sitePageKeys = ['home', 'about', 'contact', 'terms', 'privacy', 'cv', 'report'] as const;
export type SitePageKey = (typeof sitePageKeys)[number];
export type SitePageStatus = 'draft' | 'published' | 'archived';

const pageFields: Record<SitePageKey, Record<string, number>> = {
  home: { eyebrow: 80, title: 180, description: 1000, announcement: 500 },
  about: { eyebrow: 80, title: 180, description: 1000, body: 10000 },
  contact: { eyebrow: 80, title: 180, description: 1000, body: 6000 },
  terms: { eyebrow: 80, title: 180, description: 1000, body: 10000 },
  privacy: { eyebrow: 80, title: 180, description: 1000, body: 10000 },
  cv: { eyebrow: 80, title: 180, description: 1000, body: 10000, checklist: 3000 },
  report: { eyebrow: 80, title: 180, description: 1000, body: 10000, chapters: 4000, chapterGuidance: 7000 },
};

export class SitePageValidationError extends Error {
  readonly code = 'invalid-argument';
  constructor(message: string) { super(message); this.name = 'SitePageValidationError'; }
}

export function isSitePageKey(value: unknown): value is SitePageKey {
  return typeof value === 'string' && (sitePageKeys as readonly string[]).includes(value);
}

export function validateSitePagePayload(key: SitePageKey, input: Record<string, unknown>) {
  const schema = pageFields[key];
  const allowed = new Set([...Object.keys(schema), 'status']);
  for (const field of Object.keys(input)) {
    if (!allowed.has(field)) throw new SitePageValidationError(`The ${field} field cannot be changed for this page.`);
  }
  const status = input.status;
  if (status !== 'draft' && status !== 'published' && status !== 'archived') {
    throw new SitePageValidationError('Choose draft, published, or archived.');
  }

  const result: Record<string, string> = { status };
  for (const [field, maxLength] of Object.entries(schema)) {
    const value = input[field];
    if (typeof value !== 'string') throw new SitePageValidationError(`${field} must be text.`);
    const clean = value.trim();
    if (clean.length > maxLength) throw new SitePageValidationError(`${field} must be ${maxLength} characters or fewer.`);
    if (['eyebrow', 'title', 'description'].includes(field) && !clean) {
      throw new SitePageValidationError(`${field} is required.`);
    }
    if (['body', 'checklist', 'chapters'].includes(field) && !clean) throw new SitePageValidationError(`${field} is required before saving.`);
    result[field] = clean;
  }
  return result as Record<string, string> & { status: SitePageStatus };
}
