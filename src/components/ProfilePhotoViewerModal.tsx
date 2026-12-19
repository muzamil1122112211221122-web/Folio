import React, { useEffect } from 'react';
import { Camera, Sparkles, X } from 'lucide-react';
import { useScrollLock } from '../hooks/useScrollLock';
import { getCachedProfileMeta } from '../services/social';
import { UserAvatar } from './UserAvatar';

interface ProfilePhotoViewerModalProps {
  uid?: string;
  name: string;
  handle?: string;
  avatarColor?: string;
  avatarUrl?: string;
  allowEmptyAvatar?: boolean;
  onClose: () => void;
  onViewStatus?: () => void;
  onChangePhoto?: () => void;
}

export const ProfilePhotoViewerModal: React.FC<ProfilePhotoViewerModalProps> = ({
  uid,
  name,
  handle,
  avatarColor,
  avatarUrl,
  allowEmptyAvatar = false,
  onClose,
  onViewStatus,
  onChangePhoto,
}) => {
  useScrollLock(true);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const cachedMeta = uid ? getCachedProfileMeta(uid) : null;
  const resolvedUrl = (
    allowEmptyAvatar && avatarUrl !== undefined
      ? avatarUrl
      : avatarUrl || cachedMeta?.avatarUrl || ''
  ).trim();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${name}'s profile photo`}
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed inset-0 z-[95] bg-black/80 backdrop-blur-2xl flex flex-col items-center justify-center p-5 touch-none overscroll-none select-none animate-folio-backdrop"
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        aria-label="Close profile photo"
        className="fixed top-4 right-4 sm:top-6 sm:right-6 z-10 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-xl text-white flex items-center justify-center active:scale-95 transition-all"
      >
        <X className="w-5 h-5" />
      </button>

      <div
        data-folio-modal-content="true"
        onClick={(e) => e.stopPropagation()}
        className="flex flex-col items-center gap-5 max-w-sm w-full animate-folio-popup"
      >
        <div className="relative rounded-full ring-2 ring-white/25 shadow-2xl overflow-hidden folio-protected-media">
          {resolvedUrl ? (
            <img
              src={resolvedUrl}
              alt={name}
              draggable={false}
              className="w-64 h-64 sm:w-80 sm:h-80 object-cover select-none"
            />
          ) : (
            <UserAvatar
              uid={uid}
              name={name}
              avatarColor={avatarColor}
              avatarUrl={avatarUrl}
              allowEmptyAvatar={allowEmptyAvatar}
              className="w-64 h-64 sm:w-80 sm:h-80"
              textClassName="text-7xl sm:text-8xl font-semibold"
            />
          )}
        </div>

        <div className="text-center space-y-0.5">
          <h2 className="text-lg font-semibold text-white tracking-tight">{name}</h2>
          {handle && <p className="text-xs text-white/60">@{handle}</p>}
        </div>

        {(onViewStatus || onChangePhoto) && (
          <div className="flex items-center justify-center gap-2.5 flex-wrap">
            {onViewStatus && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onViewStatus();
                }}
                className="px-4 py-2 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-xl text-xs font-medium text-white inline-flex items-center gap-1.5 active:scale-95 transition-all"
              >
                <Sparkles className="w-3.5 h-3.5 text-yellow-300" />
                <span>View status</span>
              </button>
            )}
            {onChangePhoto && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onChangePhoto();
                }}
                className="px-4 py-2 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-xl text-xs font-medium text-white inline-flex items-center gap-1.5 active:scale-95 transition-all"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>{resolvedUrl ? 'Change DP' : 'Upload DP'}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
