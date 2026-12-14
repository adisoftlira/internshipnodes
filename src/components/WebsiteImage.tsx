import { useEffect, useState } from 'react';
import { callApi } from '../lib/api';

export type PublicImageAssignment = { src: string; altText: string; contentType: string };
type PublicImageMap = Record<string, PublicImageAssignment>;

export function usePublicImageAssignments(keys: string[]): PublicImageMap {
  const signature = [...new Set(keys)].sort().join('|');
  const [images, setImages] = useState<PublicImageMap>({});

  useEffect(() => {
    const requested = signature ? signature.split('|') : [];
    if (!requested.length) { setImages({}); return; }
    const controller = new AbortController();
    setImages({});
    void callApi<{ images: PublicImageMap }>('getPublicSiteImages', { keys: requested }, undefined, { signal: controller.signal })
      .then((result) => setImages(result.images ?? {}))
      .catch(() => { if (!controller.signal.aborted) setImages({}); });
    return () => controller.abort();
  }, [signature]);

  return images;
}

export function WebsiteImage({
  assignment,
  className = '',
  fallbackLabel,
  loading = 'lazy',
}: {
  assignment?: PublicImageAssignment;
  className?: string;
  fallbackLabel: string;
  loading?: 'eager' | 'lazy';
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [assignment?.src]);
  const classes = `website-image ${className}`.trim();
  if (!assignment || failed) return <div className={`${classes} website-image--fallback`} role="img" aria-label={fallbackLabel}><span aria-hidden="true" /><span aria-hidden="true" /><span aria-hidden="true" /></div>;
  return <img className={classes} src={assignment.src} alt={assignment.altText} loading={loading} decoding="async" onError={() => setFailed(true)} />;
}
