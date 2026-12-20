import type { ReactNode } from 'react';

export const LEGAL_BLOCK_TYPES = ['DOCUMENT_TITLE', 'SECTION_HEADING', 'SUBHEADING', 'BODY_TEXT', 'BULLET_LIST', 'NUMBERED_LIST', 'IMPORTANT_NOTICE', 'FOOTER_TEXT', 'HYPERLINK'] as const;
export type LegalBlockType = typeof LEGAL_BLOCK_TYPES[number];
export type LegalBlock = { id: string; type: LegalBlockType; content: string; href?: string };
export type LegalDocument = { id: string; title: string; slug: string; description: string; blocks: LegalBlock[]; status: 'draft' | 'published' | 'archived'; version: number; createdAt: string; updatedAt: string; publishedAt: string | null };
export const LEGAL_DOCUMENT_CATALOG = [
  ['privacy-policy', 'Privacy Policy'], ['terms-of-service', 'Terms of Service'], ['cookie-policy', 'Cookie Policy / Notice'], ['academic-integrity-policy', 'Academic Integrity Policy'], ['academic-services-terms', 'Academic Services Terms'], ['refund-cancellation-policy', 'Refund and Cancellation Policy'], ['acceptable-use-policy', 'Acceptable Use Policy'], ['copyright-intellectual-property-policy', 'Copyright and Intellectual Property Policy'], ['complaints-dispute-resolution-policy', 'Complaints and Dispute Resolution Policy'],
] as const;
export function newLegalBlock(type: LegalBlockType = 'BODY_TEXT'): LegalBlock { return { id: crypto.randomUUID(), type, content: '', ...(type === 'HYPERLINK' ? { href: '' } : {}) }; }
export function validateLegalBlocks(value: unknown): LegalBlock[] {
  if (!Array.isArray(value) || value.length > 200) throw new Error('Blocks must be a list of no more than 200 items.');
  return value.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error(`Block ${index + 1} is invalid.`);
    const row = item as Record<string, unknown>; const type = row.type;
    if (!LEGAL_BLOCK_TYPES.includes(type as LegalBlockType)) throw new Error(`Block ${index + 1} has an unsupported type.`);
    if (typeof row.content !== 'string' || !row.content.trim() || row.content.length > 20000) throw new Error(`Block ${index + 1} needs text content under 20,000 characters.`);
    const id = typeof row.id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(row.id) ? row.id : crypto.randomUUID();
    const block: LegalBlock = { id, type: type as LegalBlockType, content: row.content.trim() };
    if (type === 'HYPERLINK') { if (typeof row.href !== 'string' || !/^https:\/\//i.test(row.href.trim()) || row.href.length > 1000) throw new Error(`Block ${index + 1} needs an HTTPS link.`); block.href = row.href.trim(); }
    return block;
  });
}
export function renderLegalBlock(block: LegalBlock): ReactNode {
  const lines = block.content.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (block.type === 'DOCUMENT_TITLE') return <h1>{block.content}</h1>;
  if (block.type === 'SECTION_HEADING') return <h2>{block.content}</h2>;
  if (block.type === 'SUBHEADING') return <h3>{block.content}</h3>;
  if (block.type === 'IMPORTANT_NOTICE') return <aside className="legal-important" role="note">{block.content}</aside>;
  if (block.type === 'FOOTER_TEXT') return <p className="legal-footer-text">{block.content}</p>;
  if (block.type === 'HYPERLINK') return <p><a href={block.href} target="_blank" rel="noopener noreferrer">{block.content}</a></p>;
  if (block.type === 'BULLET_LIST') return <ul>{lines.map((line) => <li key={line}>{line}</li>)}</ul>;
  if (block.type === 'NUMBERED_LIST') return <ol>{lines.map((line) => <li key={line}>{line}</li>)}</ol>;
  return <p>{block.content}</p>;
}
