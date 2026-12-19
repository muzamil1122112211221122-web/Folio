import React, { useCallback, useEffect, useState } from 'react';
import { useScrollLock } from '../hooks/useScrollLock';
import { UserAvatar } from './UserAvatar';

interface ProfileChoicePopupProps {
  uid?: string;
  name: string;
  handle?: string;
  avatarColor?: string;
  avatarUrl?: string;
  allowEmptyAvatar?: boolean;
  hasStatus: boolean;
  onViewDp: () => void;
  onViewStatus?: () => void;
  onViewProfile?: () => void;
  onClose: () => void;
}

export const ProfileChoicePopup: React.FC<ProfileChoicePopupProps> = ({
  uid,
  name,
  handle,
  avatarColor,
  avatarUrl,
  allowEmptyAvatar = false,
  hasStatus,
  onViewDp,
  onViewStatus,
  onViewProfile,
  onClose,
}) => {
  useScrollLock(true);
  const [closing, setClosing] = useState(false);

  const dismissWith = useCallback(
    (afterClose?: () => void) => {
      if (closing) return;
      setClosing(true);
      window.setTimeout(() => {
        onClose();
        afterClose?.();
      }, 150);
    },
    [closing, onClose]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismissWith();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dismissWith]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Options for ${name}`}
      onClick={(e) => {
        e.stopPropagation();
        dismissWith();
      }}
      onPointerDown={(e) => e.stopPropagation()}
      className={`fixed inset-0 z-[94] bg-black/30 dark:bg-black/60 backdrop-blur-md flex items-center justify-center p-4 touch-none overscroll-none select-none transition-opacity duration-150 ${
        closing ? 'opacity-0' : 'animate-folio-backdrop opacity-100'
      }`}
    >
      <div
        data-folio-modal-content="true"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        className={`folio-glass rounded-3xl w-full max-w-[296px] p-4 space-y-3.5 shadow-2xl transition-all duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          closing
            ? 'opacity-0 scale-95 translate-y-2'
            : 'animate-folio-popup opacity-100 scale-100 translate-y-0'
        }`}
      >
        <div className="flex items-center gap-3 px-1">
          <UserAvatar
            uid={uid}
            name={name}
            avatarColor={avatarColor}
            avatarUrl={avatarUrl}
            allowEmptyAvatar={allowEmptyAvatar}
            className="w-10 h-10 ring-2 ring-black/10 dark:ring-white/15 shrink-0"
            textClassName="text-sm font-semibold"
          />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-black dark:text-white truncate">{name}</p>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
              {handle ? `@${handle}` : 'View photo or status'}
            </p>
          </div>
        </div>

        <div className="space-y-1.5">
          <button
            type="button"
            onClick={() => dismissWith(onViewDp)}
            className="w-full folio-glass-pill px-4 py-2.5 rounded-2xl text-center text-xs font-medium text-black dark:text-white hover:bg-black/5 dark:hover:bg-white/10 active:scale-[0.97] transition-all"
          >
            View profile photo
          </button>

          <button
            type="button"
            disabled={!hasStatus || !onViewStatus}
            onClick={() => {
              if (!hasStatus || !onViewStatus) return;
              dismissWith(onViewStatus);
            }}
            className="w-full folio-glass-pill px-4 py-2.5 rounded-2xl text-center text-xs font-medium text-black dark:text-white hover:bg-black/5 dark:hover:bg-white/10 active:scale-[0.97] transition-all disabled:opacity-45 disabled:pointer-events-none"
          >
            <span>View status</span>
            {!hasStatus && (
              <span className="block text-[10px] font-normal text-neutral-500 dark:text-neutral-400 mt-0.5">
                No active status
              </span>
            )}
          </button>

          {onViewProfile && (
            <button
              type="button"
              onClick={() => dismissWith(onViewProfile)}
              className="w-full folio-glass-pill px-4 py-2.5 rounded-2xl text-center text-xs font-medium text-black dark:text-white hover:bg-black/5 dark:hover:bg-white/10 active:scale-[0.97] transition-all"
            >
              View profile
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
