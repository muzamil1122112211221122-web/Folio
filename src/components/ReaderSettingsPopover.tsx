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

interface ReaderSettingsPopoverProps {
  preferences: ReaderPreferences;
  profile?: UserProfile | null;
  onUpdate: (next: Partial<ReaderPreferences>) => void;
  onLogout?: () => void;
}

export const ReaderSettingsPopover: React.FC<ReaderSettingsPopoverProps> = ({
  preferences,
  profile,
  onUpdate,
  onLogout,
}) => {
  return (
    <div className="folio-glass w-72 p-4 rounded-2xl space-y-4 text-sm">
      {/* Theme Toggle */}
      <div>
        <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-2">
          Theme
        </div>
        <DraggableSegmentedControl<'light' | 'dark'>
          ariaLabel="Theme"
          equalWidth
          soundEnabled={preferences.soundEnabled}
          surfaceClassName="bg-neutral-100 dark:bg-neutral-900"
          pillClassName="bg-black dark:bg-white shadow-sm"
          activeTextClassName="text-white dark:text-black font-semibold"
          buttonClassName="py-1.5 px-3 text-xs"
          value={preferences.theme}
          onChange={(theme) => onUpdate({ theme })}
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

      {/* Minimal Font */}
      <div>
        <div className="flex items-center gap-1.5 text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-2">
          <Type className="w-3.5 h-3.5" />
          <span>Font Style</span>
        </div>
        <DraggableSegmentedControl<ReaderFont>
          ariaLabel="Font style"
          equalWidth
          soundEnabled={preferences.soundEnabled}
          surfaceClassName="bg-neutral-100 dark:bg-neutral-900"
          pillClassName="bg-black dark:bg-white shadow-sm"
          activeTextClassName="text-white dark:text-black font-semibold"
          buttonClassName="py-1.5 px-3 text-xs"
          value={preferences.font}
          onChange={(font) => onUpdate({ font })}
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
          surfaceClassName="bg-neutral-100 dark:bg-neutral-900"
          pillClassName="bg-black dark:bg-white shadow-sm"
          activeTextClassName="text-white dark:text-black font-semibold"
          buttonClassName="py-1.5 px-2 text-xs"
          value={preferences.size}
          onChange={(size) => onUpdate({ size })}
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
          onClick={() => onUpdate({ soundEnabled: !preferences.soundEnabled })}
          className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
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
          htmlFor="folio-global-lang"
          className="flex items-center gap-1.5 text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-2"
        >
          <Globe className="w-3.5 h-3.5" />
          <span>Edition</span>
        </label>
        <select
          id="folio-global-lang"
          value={preferences.language}
          onChange={(e) => onUpdate({ language: e.target.value })}
          className="w-full px-3 py-2 rounded-xl text-xs font-medium bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-black/20 dark:focus:ring-white/20"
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
