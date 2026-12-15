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
  fallbackAltText,
  fallbackSrc,
  fallbackSrcSet,
  fallbackPictureClassName = '',
  sizes,
  loading = 'lazy',
  fetchPriority = 'auto',
}: {
  assignment?: PublicImageAssignment;
  className?: string;
  fallbackLabel: string;
  fallbackAltText?: string;
  fallbackSrc?: string;
  fallbackSrcSet?: string;
  fallbackPictureClassName?: string;
  sizes?: string;
  loading?: 'eager' | 'lazy';
  fetchPriority?: 'high' | 'low' | 'auto';
}) {
  const [failedAssignment, setFailedAssignment] = useState(false);
  const [failedFallback, setFailedFallback] = useState(false);
  useEffect(() => {
    setFailedAssignment(false);
    setFailedFallback(false);
  }, [assignment?.src, fallbackSrc]);

  const classes = `website-image ${className}`.trim();
  const useAssignment = Boolean(assignment && !failedAssignment);
  if (useAssignment && assignment) {
    return <img className={classes} src={assignment.src} alt={assignment.altText} loading={loading} decoding="async" fetchPriority={fetchPriority} onError={() => setFailedAssignment(true)} />;
  }
  if (fallbackSrc && !failedFallback) {
    return <picture className={fallbackPictureClassName || undefined}>
      {fallbackSrcSet && <source type="image/webp" srcSet={fallbackSrcSet} sizes={sizes} />}
      <img className={classes} src={fallbackSrc} alt={fallbackAltText || fallbackLabel} loading={loading} decoding="async" fetchPriority={fetchPriority} onError={() => setFailedFallback(true)} />
    </picture>;
  }
  return <div className={`${classes} website-image--fallback`} role="img" aria-label={fallbackLabel}><span aria-hidden="true" /><span aria-hidden="true" /><span aria-hidden="true" /></div>;
}
