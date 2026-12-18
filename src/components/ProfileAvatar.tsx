import { useEffect, useState } from 'react';
import { callApi } from '../lib/api';

type Props = {
  userId?: string;
  name?: string | null;
  pictureUrl?: string | null;
  refreshToken?: number;
  className?: string;
  alt?: string;
};

export function ProfileAvatar({ userId, name, pictureUrl, refreshToken = 0, className = '', alt = '' }: Props) {
  const [url, setUrl] = useState<string | null>(pictureUrl ?? null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    if (pictureUrl) {
      setUrl(pictureUrl);
      return () => { active = false; };
    }
    setUrl(null);
    if (!userId) return () => { active = false; };
    void callApi<{ url: string }>('createProfileDownload', { uid: userId, kind: 'profilePicture' })
      .then((result) => { if (active) setUrl(`${result.url}${result.url.includes('?') ? '&' : '?'}refresh=${refreshToken}`); })
      .catch(() => { if (active) setUrl(null); });
    return () => { active = false; };
  }, [pictureUrl, refreshToken, userId]);

  const initial = (name || 'A').trim().slice(0, 1).toUpperCase() || 'A';
  if (!url || failed) return <span className={`${className} profile-avatar-fallback`.trim()} aria-label={alt || name || 'Profile'}>{initial}</span>;
  return <img className={`${className} profile-avatar-image`.trim()} src={url} alt={alt} onError={() => { setFailed(true); setUrl(null); }} />;
}
