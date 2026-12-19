import React from 'react';
import { Globe, LogOut, Moon, Sun, Type, Volume2 } from 'lucide-react';
import {
  ReaderFont,
  ReaderPreferences,
  ReaderSize,
  SUPPORTED_LANGUAGES,
} from '../types/wiki';
import type { UserProfile } from '../types/social';
import { DraggableSegmentedControl } from './DraggableSegmentedControl';
import { playPaperClick } from '../utils/sound';

interface ReaderSettingsPopoverProps {
  preferences: ReaderPreferences;
  profile?: UserProfile | null;
  onUpdate: (next: Partial<ReaderPreferences>) => void;
  onLogout?: () => void;
  className?: string;
}

export const ReaderSettingsPopover: React.FC<ReaderSettingsPopoverProps> = ({
  preferences,
  profile,
  onUpdate,
  onLogout,
  className = '',
}) => {
  const applyUpdate = (next: Partial<ReaderPreferences>) => {
    const willPlaySound = next.soundEnabled !== undefined ? next.soundEnabled : preferences.soundEnabled;
    if (willPlaySound) {
      playPaperClick(true);
    }
    onUpdate(next);
  };

  return (
    <div className={`folio-glass w-[min(18rem,calc(100vw-1rem))] p-4 rounded-3xl space-y-4 text-sm shadow-[0_20px_50px_-14px_rgba(0,0,0,0.22)] dark:shadow-[0_22px_54px_-12px_rgba(0,0,0,0.68)] ${className}`}>
      {/* Theme Toggle */}
      <div>
        <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-2">
          Theme
        </div>
        <DraggableSegmentedControl<'light' | 'dark'>
          ariaLabel="Theme"
          equalWidth
          soundEnabled={preferences.soundEnabled}
          surfaceClassName="bg-black/[0.06] dark:bg-white/[0.08]"
          pillClassName="bg-black dark:bg-white shadow-sm"
          activeTextClassName="text-white dark:text-black font-semibold"
          buttonClassName="py-1.5 px-3 text-xs"
          value={preferences.theme}
          deps={[preferences.theme, preferences.font, preferences.size]}
          onChange={(theme) => applyUpdate({ theme })}
          options={[
            {
              id: 'light',
              label: (
                <>
                  <Sun className="w-3.5 h-3.5" />
                  <span>White</span>
                </>
              ),
            },
            {
              id: 'dark',
              label: (
                <>
                  <Moon className="w-3.5 h-3.5" />
                  <span>Dark</span>
                </>
              ),
            },
          ]}
        />
      </div>

      {/* Font Style */}
      <div>
        <div className="flex items-center gap-1.5 text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-2">
          <Type className="w-3.5 h-3.5" />
          <span>Font Style</span>
        </div>
        <DraggableSegmentedControl<ReaderFont>
          ariaLabel="Font style"
          equalWidth
          soundEnabled={preferences.soundEnabled}
          surfaceClassName="bg-black/[0.06] dark:bg-white/[0.08]"
          pillClassName="bg-black dark:bg-white shadow-sm"
          activeTextClassName="text-white dark:text-black font-semibold"
          buttonClassName="py-1.5 px-3 text-xs"
          value={preferences.font}
          deps={[preferences.font, preferences.size]}
          onChange={(font) => applyUpdate({ font })}
          options={[
            { id: 'jakarta', label: 'Jakarta Sans' },
            { id: 'dm', label: 'DM Sans' },
          ]}
        />
      </div>

      {/* Text Size */}
      <div>
        <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-2">
          Text Size
        </div>
        <DraggableSegmentedControl<ReaderSize>
          ariaLabel="Text size"
          equalWidth
          soundEnabled={preferences.soundEnabled}
          surfaceClassName="bg-black/[0.06] dark:bg-white/[0.08]"
          pillClassName="bg-black dark:bg-white shadow-sm"
          activeTextClassName="text-white dark:text-black font-semibold"
          buttonClassName="py-1.5 px-2 text-xs"
          value={preferences.size}
          deps={[preferences.font, preferences.size]}
          onChange={(size) => applyUpdate({ size })}
          options={[
            { id: 'sm', label: 'Small' },
            { id: 'md', label: 'Medium' },
            { id: 'lg', label: 'Large' },
          ]}
        />
      </div>

      {/* Paper Click Sound */}
      <div className="flex items-center justify-between pt-1">
        <span className="flex items-center gap-1.5 text-xs font-medium text-neutral-600 dark:text-neutral-300">
          <Volume2 className="w-3.5 h-3.5" />
          <span>Paper click sound</span>
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={preferences.soundEnabled}
          onClick={() => applyUpdate({ soundEnabled: !preferences.soundEnabled })}
          className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer ${
            preferences.soundEnabled
              ? 'bg-black dark:bg-white'
              : 'bg-neutral-300 dark:bg-neutral-700'
          }`}
        >
          <span
            className={`inline-block h-3.5 w-3.5 transform rounded-full transition-transform ${
              preferences.soundEnabled
                ? 'translate-x-4.5 bg-white dark:bg-black'
                : 'translate-x-1 bg-white dark:bg-neutral-300'
            }`}
          />
        </button>
      </div>

      {/* Encyclopedia Edition Language */}
      <div>
        <label
          htmlFor="blinga-global-lang"
          className="flex items-center gap-1.5 text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-2"
        >
          <Globe className="w-3.5 h-3.5" />
          <span>Edition</span>
        </label>
        <select
          id="blinga-global-lang"
          value={preferences.language}
          onChange={(e) => applyUpdate({ language: e.target.value })}
          className="w-full px-3 py-2 rounded-xl text-xs font-medium bg-black/[0.05] dark:bg-white/[0.08] border border-black/[0.08] dark:border-white/[0.1] text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-black/20 dark:focus:ring-white/20"
        >
          {SUPPORTED_LANGUAGES.map((l) => (
            <option key={l.code} value={l.code}>
              {l.nativeName} ({l.name})
            </option>
          ))}
        </select>
      </div>

      {/* Account & Log out */}
      {profile && onLogout && (
        <div className="pt-2 border-t border-black/10 dark:border-white/10 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-black dark:text-white truncate">
              {profile.displayName}
            </p>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
              @{profile.handle}
            </p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="folio-glass-pill inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium text-neutral-700 dark:text-neutral-200 hover:text-red-600 dark:hover:text-red-400 active:scale-95 transition-all shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Log out</span>
          </button>
        </div>
      )}
    </div>
  );
};
