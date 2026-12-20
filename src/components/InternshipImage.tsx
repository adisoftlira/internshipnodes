import { useEffect, useState } from 'react';
import { WebsiteImage, type PublicImageAssignment } from './WebsiteImage';

export type InternshipImageVariant = 'card' | 'list' | 'detail' | 'admin';

type InternshipImageProps = {
  assignment?: PublicImageAssignment;
  fallbackLabel: string;
  variant?: InternshipImageVariant;
  loading?: 'eager' | 'lazy';
  fetchPriority?: 'high' | 'low' | 'auto';
};

function frameClass(variant: InternshipImageVariant) {
  return `internship-image internship-image--${variant}`;
}

export function InternshipImage({
  assignment,
  fallbackLabel,
  variant = 'card',
  loading = 'lazy',
  fetchPriority = 'auto',
}: InternshipImageProps) {
  const [loadingImage, setLoadingImage] = useState(Boolean(assignment?.src));

  useEffect(() => {
    setLoadingImage(Boolean(assignment?.src));
  }, [assignment?.src]);

  return (
    <div className={`${frameClass(variant)}${loadingImage ? ' internship-image--loading' : ''}`} aria-busy={loadingImage}>
      <WebsiteImage
        assignment={assignment}
        className="internship-image__media"
        fallbackLabel={fallbackLabel}
        loading={loading}
        fetchPriority={fetchPriority}
        onLoad={() => setLoadingImage(false)}
        onError={() => setLoadingImage(false)}
      />
    </div>
  );
}

type InternshipImagePreviewProps = {
  src?: string;
  alt?: string;
  fallbackLabel: string;
  variant?: InternshipImageVariant;
};

export function InternshipImagePreview({ src, alt = '', fallbackLabel, variant = 'admin' }: InternshipImagePreviewProps) {
  const [failed, setFailed] = useState(false);
  const [loadingImage, setLoadingImage] = useState(Boolean(src));

  useEffect(() => {
    setFailed(false);
    setLoadingImage(Boolean(src));
  }, [src]);

  const frame = `${frameClass(variant)}${loadingImage ? ' internship-image--loading' : ''}`;
  if (!src || failed) {
    return <div className={`${frame} internship-image--empty`} role="img" aria-label={fallbackLabel}><span>{src ? 'Image preview unavailable' : fallbackLabel}</span></div>;
  }

  return (
    <div className={frame} aria-busy={loadingImage}>
      <img
        className="internship-image__media"
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        onLoad={() => setLoadingImage(false)}
        onError={() => { setFailed(true); setLoadingImage(false); }}
      />
    </div>
  );
}
