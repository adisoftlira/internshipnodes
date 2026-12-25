import { useEffect, useState } from 'react';
import { InstitutionMark, OrgMark, StudentMark } from './marks';
import { cn } from '@/lib/utils';

export function EntityLogo({ name, logoUrl, kind, className }: { name: string; logoUrl?: string | null; kind: 'organisation' | 'institution'; className?: string }) {
  const [failed, setFailed] = useState(false);
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'IN';

  useEffect(() => { setFailed(false); }, [logoUrl]);

  if (logoUrl && !failed) {
    return <img src={logoUrl} alt="" loading="lazy" decoding="async" className={cn('shrink-0 rounded-md border bg-background object-contain p-1', className)} onError={() => setFailed(true)} />;
  }
  return kind === 'organisation'
    ? <OrgMark initials={initials} className={className} />
    : <InstitutionMark initials={initials} className={className} />;
}

export function StudentAvatar({ name, imageUrl, className }: { name: string; imageUrl?: string | null; className?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [imageUrl]);
  if (imageUrl && !failed) {
    return <img src={imageUrl} alt="" loading="lazy" decoding="async" className={cn('shrink-0 rounded-full border object-cover', className)} onError={() => setFailed(true)} />;
  }
  return <StudentMark initials={name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'IN'} className={className} />;
}
