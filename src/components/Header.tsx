import React, { useEffect, useRef, useState } from 'react';
import { Search, Settings } from 'lucide-react';
import { useDraggablePill } from '../hooks/useDraggablePill';
import { useScrollCompact } from '../hooks/useScrollCompact';
import { ReaderPreferences } from '../types/wiki';
import type { UserProfile } from '../types/social';
import { ReaderSettingsPopover } from './ReaderSettingsPopover';

export type ActiveTab =
  | 'discover'
  | 'on-this-day'
  | 'saved'
  | 'people'
  | 'chat'
  | 'profile'
  | 'article';

interface HeaderProps {
  activeTab: ActiveTab;
  preferences: ReaderPreferences;
  profile?: UserProfile | null;
  onUpdatePreferences: (next: Partial<ReaderPreferences>) => void;
  onNavigate: (tab: 'discover' | 'on-this-day' | 'saved' | 'people' | 'chat' | 'profile') => void;
  onRandomArticle: () => void;
  onOpenSearch: () => void;
  onLogout?: () => void;
  isRandomLoading?: boolean;
}

type TopNavTab = 'discover' | 'on-this-day' | 'saved' | 'random';
const TOP_NAV_KEYS: readonly TopNavTab[] = ['discover', 'on-this-day', 'saved', 'random'];

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  preferences,
  profile,
  onUpdatePreferences,
  onNavigate,
  onRandomArticle,
  onOpenSearch,
  onLogout,
  isRandomLoading = false,
}) => {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsMounted, setSettingsMounted] = useState(false);
  const [settingsVisible, setSettingsVisible] = useState(false);

  const scrollCompact = useScrollCompact({ paused: settingsOpen });
  const headerPillRef = useRef<HTMLDivElement>(null);

  const activeNavTab: TopNavTab | null = isRandomLoading
    ? 'random'
    : activeTab === 'discover' || activeTab === 'on-this-day' || activeTab === 'saved'
    ? activeTab
    : null;

  const showTopSearch = activeTab === 'article';

  const handleSelectTopNav = (tab: TopNavTab) => {
    if (tab === 'random') {
      onRandomArticle();
    } else {
      onNavigate(tab);
    }
  };

  const {
    trackRef,
    setItemRef,
    visualKey,
    pillIndicatorStyle,
    trackHandlers,
    trackStyle,
  } = useDraggablePill<TopNavTab>({
    keys: TOP_NAV_KEYS,
    activeKey: activeNavTab,
    onSelect: handleSelectTopNav,
    soundEnabled: preferences.soundEnabled,
    deps: [activeTab, showTopSearch, isRandomLoading],
  });

  // Smooth open & close mount/visibility lifecycle for Settings popover
  useEffect(() => {
    if (settingsOpen) {
      setSettingsMounted(true);
      const raf = window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          setSettingsVisible(true);
        });
      });
      return () => window.cancelAnimationFrame(raf);
    }

    setSettingsVisible(false);
    const timer = window.setTimeout(() => {
      setSettingsMounted(false);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [settingsOpen]);

  // Close Settings on outside click or Escape
  useEffect(() => {
    if (!settingsOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (headerPillRef.current && !headerPillRef.current.contains(e.target as Node)) {
        setSettingsOpen(false);
      }
    };
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSettingsOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onEscape);
    };
  }, [settingsOpen]);

  return (
    <header className="sticky top-0 z-40 pointer-events-none">
      {/* Gentle edge scrim without washing out background content behind glass */}
      <div
        aria-hidden="true"
        className="folio-header-fade absolute inset-x-0 top-0 h-14 sm:h-16 pointer-events-none"
      />

      <div className="relative flex justify-center px-2 sm:px-6 pt-2.5 sm:pt-3.5 pb-1">
        <div ref={headerPillRef} className="relative max-w-full pointer-events-auto">
          {/* Single GPU-only transform wrapper: zero layout recalculation or ResizeObserver churn on scroll */}
          <div
            className="origin-top will-change-transform transition-transform duration-[480ms] ease-[cubic-bezier(0.22,1,0.36,1)] max-w-full"
            style={{
              transform: scrollCompact
                ? 'translate3d(0, -3px, 0) scale(0.91)'
                : 'translate3d(0, 0, 0) scale(1)',
            }}
          >
            <div className="folio-glass rounded-full flex items-center max-w-full px-2 sm:px-3 py-1.5 gap-1 sm:gap-1.5">
              {/* Brand Logo */}
              <button
                type="button"
                onClick={() => onNavigate('discover')}
                className="flex items-center text-black dark:text-white whitespace-nowrap shrink-0 focus-visible:outline-none rounded-full active:scale-95 pl-1.5 pr-1 sm:px-2.5 py-1 transition-transform duration-150"
                aria-label="Folio home"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  className="text-black dark:text-white shrink-0"
                >
                  <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H12v18H6.5a2.5 2.5 0 0 0-2.5 2.5Z" />
                  <path d="M20 19.5v-15A2.5 2.5 0 0 0 17.5 2H12v18h5.5a2.5 2.5 0 0 1 2.5 2.5Z" />
                </svg>
                <span className="hidden min-[520px]:inline-block ml-1.5 text-xs sm:text-sm font-semibold tracking-tight">
                  Folio
                </span>
              </button>

              <span className="h-3.5 w-px bg-black/10 dark:bg-white/15 shrink-0" aria-hidden="true" />

              {/* Navigation Links with iPhone-style Draggable Sliding Pill */}
              <nav
                aria-label="Primary navigation"
                className="flex items-center text-[11px] sm:text-xs font-medium text-neutral-600 dark:text-neutral-300 min-w-0 gap-0.5 sm:gap-1"
              >
                <div
                  ref={trackRef}
                  style={trackStyle}
                  {...trackHandlers}
                  className="relative flex items-center gap-0.5 sm:gap-1"
                >
                  {/* Draggable Sliding Active Pill Indicator */}
                  <div
                    aria-hidden="true"
                    className="absolute top-0 bottom-0 rounded-full bg-white dark:bg-white/15 shadow-xs pointer-events-none"
                    style={pillIndicatorStyle}
                  />

                  <button
                    ref={setItemRef('discover')}
                    type="button"
                    onClick={() => onNavigate('discover')}
                    className={`relative z-10 whitespace-nowrap shrink-0 rounded-full px-2 sm:px-3 py-1.5 transition-colors duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-95 ${
                      visualKey === 'discover'
                        ? 'text-black dark:text-white font-semibold'
                        : 'hover:text-black dark:hover:text-white'
                    }`}
                  >
                    Discover
                  </button>
                  <button
                    ref={setItemRef('on-this-day')}
                    type="button"
                    onClick={() => onNavigate('on-this-day')}
                    className={`relative z-10 whitespace-nowrap shrink-0 rounded-full px-2 sm:px-3 py-1.5 transition-colors duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-95 ${
                      visualKey === 'on-this-day'
                        ? 'text-black dark:text-white font-semibold'
                        : 'hover:text-black dark:hover:text-white'
                    }`}
                  >
                    On This Day
                  </button>
                  <button
                    ref={setItemRef('saved')}
                    type="button"
                    onClick={() => onNavigate('saved')}
                    className={`relative z-10 whitespace-nowrap shrink-0 rounded-full px-2 sm:px-3 py-1.5 transition-colors duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-95 ${
                      visualKey === 'saved'
                        ? 'text-black dark:text-white font-semibold'
                        : 'hover:text-black dark:hover:text-white'
                    }`}
                  >
                    Saved
                  </button>
                  <button
                    ref={setItemRef('random')}
                    type="button"
                    onClick={onRandomArticle}
                    disabled={isRandomLoading}
                    className={`relative z-10 whitespace-nowrap shrink-0 rounded-full px-2 sm:px-3 py-1.5 transition-colors duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-95 ${
                      visualKey === 'random'
                        ? 'text-black dark:text-white font-semibold'
                        : 'hover:text-black dark:hover:text-white'
                    } ${isRandomLoading ? 'opacity-65 animate-pulse' : ''}`}
                  >
                    Random
                  </button>
                </div>
              </nav>

              <span className="h-3.5 w-px bg-black/10 dark:bg-white/15 shrink-0" aria-hidden="true" />

              {/* Search (only when article open) + Settings */}
              <div className="flex items-center gap-1 shrink-0">
                {showTopSearch && (
                  <button
                    type="button"
                    onClick={onOpenSearch}
                    aria-label="Search articles"
                    className="folio-glass-pill flex items-center gap-1.5 text-[11px] sm:text-xs rounded-full text-neutral-700 hover:text-black dark:text-neutral-200 dark:hover:text-white px-2 sm:px-3 py-1.5 transition-colors duration-200 active:scale-95 whitespace-nowrap"
                  >
                    <Search className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="hidden sm:inline-block">Search</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setSettingsOpen((v) => !v)}
                  aria-label="App settings and theme"
                  aria-expanded={settingsOpen}
                  className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center transition-colors duration-200 active:scale-95 shrink-0 ${
                    settingsOpen
                      ? 'bg-black text-white dark:bg-white dark:text-black'
                      : 'folio-glass-pill text-neutral-700 hover:text-black dark:text-neutral-200 dark:hover:text-white'
                  }`}
                >
                  <Settings
                    className={`w-3.5 h-3.5 sm:w-4 sm:h-4 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      settingsOpen ? 'rotate-90' : 'rotate-0'
                    }`}
                  />
                </button>
              </div>
            </div>
          </div>

          {/* Animated Settings Popover (Smooth Open AND Close) */}
          {settingsMounted && (
            <div
              className={`absolute right-0 mt-2 z-50 origin-top-right transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                settingsVisible
                  ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto'
                  : 'opacity-0 -translate-y-2 scale-95 pointer-events-none'
              }`}
              aria-hidden={!settingsVisible}
            >
              <ReaderSettingsPopover
                preferences={preferences}
                profile={profile}
                onUpdate={onUpdatePreferences}
                onLogout={
                  onLogout
                    ? () => {
                        setSettingsOpen(false);
                        onLogout();
                      }
                    : undefined
                }
              />
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
