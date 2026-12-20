export const PRODUCT_BRAND_NAME = 'InternshipNode';

/** Normalize legacy public copy without changing technical identifiers such as storage keys or API names. */
export function normalizeBrandText(value: string): string {
  const legacyBrand = ['Internship', 'Nodes'].join('');
  return value.replace(new RegExp(`\\b${legacyBrand}\\b`, 'g'), PRODUCT_BRAND_NAME);
}

export function normalizePublicBranding<T>(value: T): T {
  if (typeof value === 'string') return normalizeBrandText(value) as T;
  if (Array.isArray(value)) return value.map((item) => normalizePublicBranding(item)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, normalizePublicBranding(item)])) as T;
  }
  return value;
}
