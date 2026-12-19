import React, { useEffect, useState } from 'react';
import {
  AVATAR_COLORS,
  fetchProfileMeta,
  getCachedProfileMeta,
} from '../services/social';

interface UserAvatarProps {
  uid?: string;
  name: string;
  avatarColor?: string;
  avatarUrl?: string;
  allowEmptyAvatar?: boolean;
  className?: string;
  textClassName?: string;
  alt?: string;
}

export const UserAvatar: React.FC<UserAvatarProps> = ({
  uid,
  name,
  avatarColor,
  avatarUrl,
  allowEmptyAvatar = false,
  className = 'w-10 h-10',
  textClassName = 'text-sm font-semibold',
  alt,
}) => {
  const [metaVersion, setMetaVersion] = useState(0);
  const [imgFailed, setImgFailed] = useState(false);

  const cachedMeta = uid ? getCachedProfileMeta(uid) : null;
  const resolvedUrl = (
    allowEmptyAvatar && avatarUrl !== undefined
      ? avatarUrl
      : avatarUrl || cachedMeta?.avatarUrl || ''
  ).trim();
  const resolvedColor = avatarColor || cachedMeta?.avatarColor || AVATAR_COLORS[0];

  useEffect(() => {
    setImgFailed(false);
  }, [resolvedUrl]);

  useEffect(() => {
    if (!uid) return;
    if (!avatarUrl && !getCachedProfileMeta(uid)?.avatarUrl) {
      void fetchProfileMeta(uid);
    }
    const onSync = (e: Event) => {
      const detail = (e as CustomEvent<{ uid?: string }>).detail;
      if (!detail?.uid || detail.uid === uid) {
        setMetaVersion((v) => v + 1);
      }
    };
    window.addEventListener('folio-profile-meta-sync', onSync);
    return () => window.removeEventListener('folio-profile-meta-sync', onSync);
  }, [uid, avatarUrl, metaVersion]);

  const initial = (name || 'F').trim().slice(0, 1).toUpperCase() || 'F';

  return (
    <div
      className={`relative rounded-full overflow-hidden flex items-center justify-center text-white shrink-0 select-none ${className}`}
      style={{ backgroundColor: resolvedColor }}
    >
      {resolvedUrl && !imgFailed ? (
        <img
          src={resolvedUrl}
          alt={alt || name}
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <span className={textClassName}>{initial}</span>
      )}
    </div>
  );
};
