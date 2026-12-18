import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Bookmark,
  Check,
  Edit3,
  Loader2,
  LogOut,
  Plus,
  Users,
  X,
} from 'lucide-react';
import { fetchArticleSummary } from '../services/wikipedia';
import { useOnlineUsers } from '../services/presence';
import { useActiveStoryAuthorUids } from '../services/stories';
import { AVATAR_COLORS, updateAccountProfile } from '../services/social';
import type { FollowEdgeItem, UserProfile } from '../types/social';
import type { HistoryArticleItem, SavedArticleItem } from '../types/wiki';
import { DraggableSegmentedControl } from './DraggableSegmentedControl';

interface ProfileViewProps {
  profile: UserProfile;
  history: HistoryArticleItem[];
  saved: SavedArticleItem[];
  followers: FollowEdgeItem[];
  following: FollowEdgeItem[];
  soundEnabled: boolean;
  onOpenArticle: (title: string, lang?: string) => void;
  onRemoveHistory?: (title: string, lang: string) => void;
  onOpenPeople: () => void;
  onDiscover: () => void;
  onOpenStory?: () => void;
  onAddStory?: () => void;
  onProfileUpdated: (next: UserProfile) => void;
  onLogout: () => void;
}

type ProfileGridTab = 'read' | 'saved';

interface CoverEntry {
  title: string;
  language: string;
  description?: string;
  thumbnail?: string;
  timestamp: number;
}

const COVER_ACCENTS = [
  'from-neutral-900 via-neutral-800 to-stone-700',
  'from-slate-900 via-slate-800 to-zinc-700',
  'from-stone-800 via-neutral-800 to-neutral-900',
  'from-zinc-900 via-neutral-700 to-stone-600',
  'from-neutral-800 via-zinc-800 to-slate-700',
];

function getCoverGradient(title: string): string {
  let hash = 0;
  for (let i = 0; i < title.length; i++) {
    hash = (hash * 31 + title.charCodeAt(i)) | 0;
  }
  return COVER_ACCENTS[Math.abs(hash) % COVER_ACCENTS.length];
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  profile,
  history,
  saved,
  followers,
  following,
  soundEnabled,
  onOpenArticle,
  onRemoveHistory,
  onOpenPeople,
  onDiscover,
  onOpenStory,
  onAddStory,
  onProfileUpdated,
  onLogout,
}) => {
  const onlineUids = useOnlineUsers();
  const activeStoryUids = useActiveStoryAuthorUids(profile.uid);
  const [gridTab, setGridTab] = useState<ProfileGridTab>('read');
  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [bio, setBio] = useState(profile.bio || '');
  const [avatarColor, setAvatarColor] = useState(profile.avatarColor || AVATAR_COLORS[0]);
  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Automatic cover art backfill cache for any read/saved items missing thumbnails
  const [coverCache, setCoverCache] = useState<Record<string, string>>({});

  useEffect(() => {
    setDisplayName(profile.displayName);
    setBio(profile.bio || '');
    setAvatarColor(profile.avatarColor || AVATAR_COLORS[0]);
  }, [profile]);

  const entries: CoverEntry[] = useMemo(() => {
    if (gridTab === 'read') {
      return history.map((h) => ({
        title: h.title,
        language: h.language,
        description: h.description,
        thumbnail: h.thumbnail,
        timestamp: h.visitedAt,
      }));
    }
    return saved.map((s) => ({
      title: s.title,
      language: s.language,
      description: s.description,
      thumbnail: s.thumbnail,
      timestamp: s.savedAt,
    }));
  }, [gridTab, history, saved]);

  // Automatically fetch Wikipedia cover thumbnails for any read/saved articles missing one
  useEffect(() => {
    const missing = entries
      .filter((e) => !e.thumbnail && !coverCache[`${e.language}:${e.title}`])
      .slice(0, 18);

    if (missing.length === 0) return;

    let cancelled = false;
    void Promise.all(
      missing.map(async (item) => {
        const key = `${item.language}:${item.title}`;
        try {
          const summary = await fetchArticleSummary(item.title, item.language);
          const src = summary?.thumbnail?.source || summary?.originalimage?.source || '';
          if (src && !cancelled) {
            setCoverCache((prev) => (prev[key] === src ? prev : { ...prev, [key]: src }));
          }
        } catch {
          // Typographic cover fallback renders cleanly
        }
      })
    );

    return () => {
      cancelled = true;
    };
  }, [entries, coverCache]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveError(null);
    setSaveNotice(null);

    try {
      await updateAccountProfile({
        uid: profile.uid,
        handle: profile.handle,
        displayName,
        bio,
        avatarColor,
      });
      onProfileUpdated({
        ...profile,
        displayName: displayName.trim() || profile.displayName,
        bio: bio.trim(),
        avatarColor,
        updatedAt: Date.now(),
      });
      setSaveNotice('Saved!');
      window.setTimeout(() => {
        setEditing(false);
        setSaveNotice(null);
      }, 500);
    } catch {
      setSaveError('Could not update profile right now.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="max-w-3xl mx-auto px-3 sm:px-6 pt-4 pb-16 space-y-6 animate-folio-enter">
      {/* Instagram-style Full Page Profile Header */}
      <section className="folio-glass rounded-3xl p-5 sm:p-7 space-y-5">
        <div className="flex items-center gap-5 sm:gap-8">
          {/* Large Avatar (Tap to view status or add one) */}
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => {
                if (activeStoryUids.has(profile.uid)) {
                  onOpenStory?.();
                } else {
                  onAddStory?.();
                }
              }}
              aria-label={
                activeStoryUids.has(profile.uid) ? 'View your status' : 'Add status'
              }
              className="block rounded-full active:scale-95 transition-transform focus:outline-none"
            >
              <div
                className={`w-20 h-20 sm:w-24 sm:h-24 rounded-full flex items-center justify-center text-white text-2xl sm:text-3xl font-semibold shadow-lg ${
                  activeStoryUids.has(profile.uid)
                    ? 'ring-[3px] ring-yellow-400 ring-offset-[3px] ring-offset-white dark:ring-offset-[#0B0B0B]'
                    : 'ring-4 ring-white/70 dark:ring-white/10'
                }`}
                style={{ backgroundColor: avatarColor }}
              >
                {profile.displayName.slice(0, 1).toUpperCase()}
              </div>
            </button>
            {onAddStory && (
              <button
                type="button"
                onClick={onAddStory}
                aria-label="Create new status"
                className="absolute -top-0.5 -right-0.5 w-6 h-6 rounded-full bg-yellow-400 text-[#1A1604] ring-2 ring-white dark:ring-[#0B0B0B] flex items-center justify-center shadow-sm active:scale-90 transition-transform"
              >
                <Plus className="w-3.5 h-3.5 stroke-[2.75]" />
              </button>
            )}
            {onlineUids.has(profile.uid) && (
              <span
                aria-label="Online"
                className="pointer-events-none absolute bottom-0.5 right-0.5 w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full bg-yellow-400 ring-[3px] ring-white dark:ring-[#0B0B0B]"
              />
            )}
          </div>

          {/* Instagram-style Stats Row */}
          <div className="flex-1 grid grid-cols-3 gap-2 text-center sm:text-left">
            <button
              type="button"
              onClick={() => setGridTab('read')}
              className="rounded-2xl py-1.5 px-2 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
            >
              <div className="text-lg sm:text-xl font-semibold tracking-tight text-black dark:text-white tabular-nums">
                {history.length}
              </div>
              <div className="text-[11px] sm:text-xs text-neutral-500 dark:text-neutral-400">
                Read
              </div>
            </button>

            <button
              type="button"
              onClick={onOpenPeople}
              className="rounded-2xl py-1.5 px-2 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
            >
              <div className="text-lg sm:text-xl font-semibold tracking-tight text-black dark:text-white tabular-nums">
                {followers.length}
              </div>
              <div className="text-[11px] sm:text-xs text-neutral-500 dark:text-neutral-400">
                Followers
              </div>
            </button>

            <button
              type="button"
              onClick={onOpenPeople}
              className="rounded-2xl py-1.5 px-2 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
            >
              <div className="text-lg sm:text-xl font-semibold tracking-tight text-black dark:text-white tabular-nums">
                {following.length}
              </div>
              <div className="text-[11px] sm:text-xs text-neutral-500 dark:text-neutral-400">
                Following
              </div>
            </button>
          </div>
        </div>

        {/* Display Name, @handle underneath & Bio */}
        <div className="space-y-1.5">
          <div className="flex flex-col items-start gap-1">
            <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-black dark:text-white leading-tight">
              {profile.displayName}
            </h1>
            <span className="folio-glass-pill inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-mono text-neutral-600 dark:text-neutral-300">
              @{profile.handle}
            </span>
          </div>
          {profile.bio ? (
            <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-300 leading-relaxed max-w-xl">
              {profile.bio}
            </p>
          ) : (
            <p className="text-xs text-neutral-400 dark:text-neutral-500">
              Curious reader on Folio.
            </p>
          )}
        </div>

        {/* Instagram-style Action Buttons Row */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => {
              setEditing((v) => !v);
              setSaveError(null);
            }}
            className={`flex-1 min-w-[120px] py-2 px-4 rounded-full text-xs font-medium flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all ${
              editing
                ? 'bg-black text-white dark:bg-white dark:text-black'
                : 'folio-glass-pill text-black dark:text-white'
            }`}
          >
            {editing ? <X className="w-3.5 h-3.5" /> : <Edit3 className="w-3.5 h-3.5" />}
            <span>{editing ? 'Close editor' : 'Edit profile'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenPeople}
            className="flex-1 min-w-[120px] folio-glass-pill py-2 px-4 rounded-full text-xs font-medium text-black dark:text-white flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all"
          >
            <Users className="w-3.5 h-3.5" />
            <span>Friends</span>
          </button>

          <button
            type="button"
            onClick={onLogout}
            aria-label="Log out"
            className="folio-glass-pill py-2 px-3.5 rounded-full text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:text-black dark:hover:text-white flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Log out</span>
          </button>
        </div>

        {/* Inline Edit Profile Drawer (smooth inside page, no modal) */}
        {editing && (
          <form
            onSubmit={handleSaveProfile}
            className="pt-4 border-t border-black/8 dark:border-white/10 space-y-3 animate-folio-enter"
          >
            <div>
              <label className="block text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-1">
                Display name
              </label>
              <input
                type="text"
                required
                maxLength={60}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="folio-glass-subtle w-full rounded-2xl px-3.5 py-2 text-sm text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-1">
                Bio
              </label>
              <textarea
                rows={2}
                maxLength={160}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="What do you love reading about?"
                className="folio-glass-subtle w-full rounded-2xl px-3.5 py-2 text-sm text-black dark:text-white resize-none focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
              />
            </div>

            <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
              <div className="flex items-center gap-2 flex-wrap">
                {AVATAR_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => setAvatarColor(color)}
                    aria-label={`Select color ${color}`}
                    className={`w-6 h-6 rounded-full transition-transform active:scale-95 ${
                      avatarColor === color
                        ? 'ring-2 ring-offset-2 ring-black dark:ring-white dark:ring-offset-neutral-900 scale-110'
                        : 'opacity-75 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: color }}
                  />
                ))}
              </div>

              <button
                type="submit"
                disabled={saving || !displayName.trim()}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full text-xs font-semibold bg-black text-white dark:bg-white dark:text-black active:scale-95 transition-all disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : saveNotice ? (
                  <Check className="w-3.5 h-3.5" />
                ) : null}
                <span>{saveNotice || 'Save changes'}</span>
              </button>
            </div>

            {saveError && <p className="text-xs text-red-600 dark:text-red-400">{saveError}</p>}
          </form>
        )}
      </section>

      {/* Draggable Switcher: Read Books / Articles Grid vs Saved */}
      <div className="flex items-center justify-center">
        <div className="w-full max-w-xs">
          <DraggableSegmentedControl<ProfileGridTab>
            ariaLabel="Profile library sections"
            equalWidth
            soundEnabled={soundEnabled}
            value={gridTab}
            onChange={setGridTab}
            buttonClassName="py-2 px-4 text-xs"
            options={[
              {
                id: 'read',
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>Read ({history.length})</span>
                  </span>
                ),
              },
              {
                id: 'saved',
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <Bookmark className="w-3.5 h-3.5" />
                    <span>Saved ({saved.length})</span>
                  </span>
                ),
              },
            ]}
          />
        </div>
      </div>

      {/* Instagram-style 3-Column Book / Article Cover Grid */}
      {entries.length === 0 ? (
        <div className="folio-glass rounded-3xl p-10 text-center space-y-3">
          <div className="folio-glass-pill w-12 h-12 rounded-full mx-auto flex items-center justify-center text-neutral-500">
            {gridTab === 'read' ? (
              <BookOpen className="w-5 h-5" />
            ) : (
              <Bookmark className="w-5 h-5" />
            )}
          </div>
          <h2 className="text-base font-semibold text-black dark:text-white">
            {gridTab === 'read' ? 'No read books or articles yet!' : 'No saved articles yet.'}
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-sm mx-auto">
            {gridTab === 'read'
              ? 'Every article you open automatically adds its cover here, like an Instagram shelf.'
              : 'Bookmark articles while reading to keep their covers pinned here.'}
          </p>
          <button
            type="button"
            onClick={onDiscover}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full text-xs font-semibold bg-black text-white dark:bg-white dark:text-black active:scale-95 transition-all"
          >
            Explore Discover
          </button>
        </div>
      ) : (
        <section
          aria-label={gridTab === 'read' ? 'Read articles grid' : 'Saved articles grid'}
          className="grid grid-cols-3 gap-1.5 sm:gap-3"
        >
          {entries.map((item) => {
            const cacheKey = `${item.language}:${item.title}`;
            const coverSrc = item.thumbnail || coverCache[cacheKey];
            const gradientClass = getCoverGradient(item.title);

            return (
              <div
                key={`${gridTab}-${item.language}-${item.title}`}
                className="group relative aspect-[3/4] rounded-xl sm:rounded-2xl overflow-hidden bg-neutral-100 dark:bg-neutral-900 ring-1 ring-black/8 dark:ring-white/10"
              >
                <button
                  type="button"
                  onClick={() => onOpenArticle(item.title, item.language)}
                  aria-label={`Open ${item.title}`}
                  className="w-full h-full text-left active:scale-[0.97] transition-transform duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black dark:focus-visible:ring-white"
                >
                  {coverSrc ? (
                    <>
                      <img
                        src={coverSrc}
                        alt={item.title}
                        loading="lazy"
                        className="w-full h-full object-cover transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-105"
                      />
                      <div
                        aria-hidden="true"
                        className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent"
                      />
                    </>
                  ) : (
                    <div
                      className={`w-full h-full bg-gradient-to-br ${gradientClass} p-2.5 sm:p-4 flex flex-col justify-between relative`}
                    >
                      {/* Minimalist Book Spine Accent */}
                      <div
                        aria-hidden="true"
                        className="absolute inset-y-0 left-1.5 sm:left-2.5 w-px bg-white/15"
                      />
                      <div className="flex items-center justify-between pl-1.5 sm:pl-2">
                        <span className="text-[9px] sm:text-[10px] font-mono uppercase tracking-widest text-white/60">
                          {item.language}
                        </span>
                      </div>
                      <div className="pl-1.5 sm:pl-2">
                        <span className="text-2xl sm:text-3xl font-semibold text-white/20 select-none">
                          {item.title.slice(0, 1).toUpperCase()}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Cover Title Caption */}
                  <div className="absolute inset-x-0 bottom-0 p-2 sm:p-3">
                    <p className="text-[11px] sm:text-xs font-semibold leading-snug text-white line-clamp-2 drop-shadow-sm">
                      {item.title}
                    </p>
                    {item.description && (
                      <p className="hidden sm:block text-[10px] text-white/75 line-clamp-1 mt-0.5">
                        {item.description}
                      </p>
                    )}
                  </div>
                </button>

                {gridTab === 'read' && onRemoveHistory && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveHistory(item.title, item.language);
                    }}
                    aria-label={`Remove ${item.title} from Read`}
                    title="Remove from Read"
                    className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/55 text-white/90 hover:bg-black hover:text-white flex items-center justify-center opacity-75 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
        </section>
      )}
    </main>
  );
};
