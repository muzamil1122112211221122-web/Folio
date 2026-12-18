import React from 'react';
import { Home, Search, Send, Share2, User } from 'lucide-react';
import { useDraggablePill } from '../hooks/useDraggablePill';
import { useScrollCompact } from '../hooks/useScrollCompact';
import { useActiveStoryAuthorUids } from '../services/stories';
import type { ActiveTab } from './Header';
import type { UserProfile } from '../types/social';

interface BottomDockProps {
  activeTab: ActiveTab;
  chatOpen: boolean;
  accountOpen?: boolean;
  unreadCount: number;
  requestCount: number;
  hasActiveArticle: boolean;
  hidden?: boolean;
  profile: UserProfile | null;
  onNavigate: (tab: 'discover' | 'on-this-day' | 'saved' | 'people' | 'chat' | 'profile') => void;
  onToggleChat: () => void;
  onShareArticleToChat: () => void;
  onOpenAccount: () => void;
}

type DockSlot = 'discover' | 'share' | 'chat' | 'people' | 'account';
const BASE_DOCK_KEYS: readonly DockSlot[] = ['discover', 'chat', 'people', 'account'];
const ARTICLE_DOCK_KEYS: readonly DockSlot[] = [
  'discover',
  'chat',
  'share',
  'people',
  'account',
];

export const BottomDock: React.FC<BottomDockProps> = ({
  activeTab,
  chatOpen,
  accountOpen = false,
  unreadCount,
  requestCount,
  hasActiveArticle,
  hidden = false,
  profile,
  onNavigate,
  onToggleChat,
  onShareArticleToChat,
  onOpenAccount,
}) => {
  const scrollCompact = useScrollCompact();
  const activeStoryUids = useActiveStoryAuthorUids(profile?.uid);

  const dockKeys = hasActiveArticle ? ARTICLE_DOCK_KEYS : BASE_DOCK_KEYS;

  const activeSlot: DockSlot | null =
    accountOpen || activeTab === 'profile'
      ? 'account'
      : chatOpen
      ? 'chat'
      : activeTab === 'discover'
      ? 'discover'
      : activeTab === 'people'
      ? 'people'
      : null;

  const handleSelectSlot = (slot: DockSlot) => {
    if (slot === 'chat') {
      if (!chatOpen) onToggleChat();
    } else if (slot === 'share') {
      onShareArticleToChat();
    } else if (slot === 'account') {
      onOpenAccount();
    } else {
      onNavigate(slot);
    }
  };

  const {
    trackRef,
    setItemRef,
    isDragging,
    visualKey,
    pillIndicatorStyle,
    trackHandlers,
    trackStyle,
  } = useDraggablePill<DockSlot>({
    keys: dockKeys,
    activeKey: activeSlot,
    onSelect: handleSelectSlot,
    deps: [unreadCount, requestCount, hasActiveArticle, chatOpen, accountOpen, activeTab, Boolean(profile)],
  });

  const barTransform = isDragging
    ? 'translate3d(0, -3px, 0) scale(1.065)'
    : scrollCompact
    ? 'translate3d(0, 4px, 0) scale(0.91)'
    : 'translate3d(0, 0, 0) scale(1)';

  return (
    <div
      aria-hidden={hidden}
      className={`fixed bottom-0 inset-x-0 z-40 pointer-events-none flex justify-center px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] transition-[opacity,transform] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
        hidden ? 'opacity-0 translate-y-12' : 'opacity-100 translate-y-0'
      }`}
    >
      {/* Single GPU-only transform wrapper: Apple-style scale-up when dragging + smooth scroll-compact */}
      <div
        className={`origin-bottom will-change-transform transition-transform duration-[320ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
          hidden ? 'pointer-events-none' : 'pointer-events-auto'
        }`}
        style={{
          transform: hidden ? 'translate3d(0, 14px, 0) scale(0.9)' : barTransform,
        }}
      >
        <nav
          aria-label="Bottom dock"
          className="folio-glass relative rounded-full flex items-center shadow-xl px-2 py-1.5"
        >
          {/* Unified Draggable Liquid Pill Track: Home · Chat · [Send article] · Search | Profile */}
          <div
            ref={trackRef}
            style={trackStyle}
            {...trackHandlers}
            className="relative flex items-center gap-1 sm:gap-1.5"
          >
            {/* Sliding Draggable Pill Backdrop */}
            <div
              aria-hidden="true"
              className="absolute top-0 bottom-0 rounded-full bg-black dark:bg-white shadow-sm pointer-events-none"
              style={pillIndicatorStyle}
            />

            {/* 1. Home / Discover */}
            <button
              ref={setItemRef('discover')}
              type="button"
              onClick={() => onNavigate('discover')}
              aria-label="Home Discover"
              title="Discover"
              className={`relative z-10 w-10 h-10 rounded-full flex items-center justify-center transition-colors duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-95 ${
                visualKey === 'discover'
                  ? 'text-white dark:text-black'
                  : 'text-neutral-700 dark:text-neutral-200 hover:bg-black/5 dark:hover:bg-white/10'
              }`}
            >
              <Home className="w-[18px] h-[18px]" strokeWidth={2.1} />
            </button>

            {/* 2. Message / Chat Button */}
            <button
              ref={setItemRef('chat')}
              type="button"
              onClick={onToggleChat}
              aria-label="Direct messages and shared articles"
              title="Chats"
              className={`relative z-10 h-10 px-3.5 gap-1.5 rounded-full flex items-center transition-colors duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-95 ${
                visualKey === 'chat'
                  ? 'text-white dark:text-black'
                  : 'text-neutral-700 dark:text-neutral-200 hover:bg-black/5 dark:hover:bg-white/10'
              }`}
            >
              <span className="relative inline-flex shrink-0">
                <Send className="w-[17px] h-[17px]" strokeWidth={2.1} />
                {unreadCount > 0 && (
                  <span
                    aria-label="Unread messages"
                    className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-yellow-400 ring-[1.5px] ring-white/90 dark:ring-neutral-900/90"
                  />
                )}
              </span>
              <span className="hidden sm:inline-block whitespace-nowrap text-xs font-medium">
                Chat
              </span>
            </button>

            {/* Quick Send Current Article when reading */}
            {hasActiveArticle && (
              <button
                ref={setItemRef('share')}
                type="button"
                onClick={onShareArticleToChat}
                aria-label="Send current article in chat"
                title="Send this article to a friend"
                className={`relative z-10 h-10 px-3 gap-1.5 rounded-full flex items-center text-xs font-medium transition-colors duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-95 ${
                  visualKey === 'share'
                    ? 'text-white dark:text-black'
                    : 'text-neutral-800 dark:text-neutral-100 hover:bg-black/5 dark:hover:bg-white/10'
                }`}
              >
                <Share2 className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden min-[400px]:inline-block whitespace-nowrap">
                  Send article
                </span>
              </button>
            )}

            {/* 3. Search Accounts */}
            <button
              ref={setItemRef('people')}
              type="button"
              onClick={() => onNavigate('people')}
              aria-label="Search accounts, friend requests and followers"
              title="Accounts & Friends"
              className={`relative z-10 w-10 h-10 rounded-full flex items-center justify-center transition-colors duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-95 ${
                visualKey === 'people'
                  ? 'text-white dark:text-black'
                  : 'text-neutral-700 dark:text-neutral-200 hover:bg-black/5 dark:hover:bg-white/10'
              }`}
            >
              <Search className="w-[18px] h-[18px]" strokeWidth={2.1} />
              {requestCount > 0 && (
                <span className="absolute top-0.5 right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-black text-white dark:bg-white dark:text-black text-[9px] font-semibold flex items-center justify-center tabular-nums ring-2 ring-white dark:ring-neutral-900">
                  {requestCount > 9 ? '9+' : requestCount}
                </span>
              )}
            </button>

            {/* Divider between Search & Profile */}
            <span
              className="h-4 w-px bg-black/15 dark:bg-white/20 mx-0.5 shrink-0"
              aria-hidden="true"
            />

            {/* 4. @handle Account / Profile Button */}
            <button
              ref={setItemRef('account')}
              type="button"
              onClick={onOpenAccount}
              aria-label={profile ? `Account @${profile.handle}` : 'Sign in or create account'}
              title={profile ? `@${profile.handle}` : 'Sign in / Create account'}
              className={`relative z-10 h-10 px-1.5 md:pl-1.5 md:pr-3 md:gap-1.5 rounded-full flex items-center justify-center transition-colors duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-95 ${
                visualKey === 'account'
                  ? 'text-white dark:text-black'
                  : 'text-neutral-800 dark:text-neutral-100 hover:bg-black/5 dark:hover:bg-white/10'
              }`}
            >
              {profile ? (
                <>
                  <span
                    className={`w-7 h-7 rounded-full flex items-center justify-center text-white text-xs font-semibold shrink-0 ${
                      activeStoryUids.has(profile.uid)
                        ? 'ring-2 ring-yellow-400 ring-offset-1 ring-offset-white dark:ring-offset-[#0B0B0B]'
                        : 'ring-1 ring-white/30'
                    }`}
                    style={{ backgroundColor: profile.avatarColor }}
                  >
                    {profile.displayName.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="hidden md:inline-block whitespace-nowrap text-xs font-mono max-w-[96px] truncate">
                    @{profile.handle}
                  </span>
                </>
              ) : (
                <>
                  <span className="w-7 h-7 rounded-full flex items-center justify-center">
                    <User className="w-4 h-4" />
                  </span>
                  <span className="hidden sm:inline-block whitespace-nowrap text-xs font-medium">
                    Sign in
                  </span>
                </>
              )}
            </button>
          </div>
        </nav>
      </div>
    </div>
  );
};
