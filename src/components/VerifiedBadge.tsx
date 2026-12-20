import type { ReactNode } from 'react';

type VerifiedBadgeKind = 'organization' | 'institution';

const badgeCopy: Record<VerifiedBadgeKind, { label: string; title: string }> = {
  organization: { label: 'Verified host organisation', title: 'Verified host organisation' },
  institution: { label: 'Verified educational institution', title: 'Verified educational institution' },
};

export function VerifiedBadge({ kind, verified, children }: { kind: VerifiedBadgeKind; verified: boolean; children?: ReactNode }) {
  if (verified !== true) return null;
  const copy = badgeCopy[kind];
  return <span className={`verified-badge verified-badge--${kind}`} role="img" aria-label={copy.label} title={copy.title}>
    <span className="verified-badge__mark" aria-hidden="true">✓</span>
    {children && <span className="verified-badge__label">{children}</span>}
  </span>;
}
