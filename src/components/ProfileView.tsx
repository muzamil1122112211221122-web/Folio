import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AtSign,
  BookOpen,
  Bookmark,
  Camera,
  Check,
  Edit3,
  Loader2,
  LogOut,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { fetchArticleSummary } from '../services/wikipedia';
import { useOnlineUsers } from '../services/presence';
import { useActiveStoryAuthorUids } from '../services/stories';
import {
  AVATAR_COLORS,
  getHandleProfile,
  HANDLE_REGEX,
  MAX_DISPLAY_NAME_LENGTH,
  MAX_HANDLE_LENGTH,
  normalizeHandle,
  sanitizeHandleInput,
  updateAccountProfile,
  uploadProfileAvatar,
  validateHandleMessage,
} from '../services/social';
import type { FollowEdgeItem, UserProfile } from '../types/social';
import type { HistoryArticleItem, SavedArticleItem } from '../types/wiki';
import { DraggableSegmentedControl } from './DraggableSegmentedControl';
import { AvatarCropModal } from './AvatarCropModal';
import { ProfileChoicePopup } from './ProfileChoicePopup';
import { ProfilePhotoViewerModal } from './ProfilePhotoViewerModal';
import { useLiquidHoldPhysics } from '../hooks/useLiquidHoldPhysics';
import { UserAvatar } from './UserAvatar';

interface LiquidGlassButtonProps {
  type?: 'button' | 'submit';
  disabled?: boolean;
  ariaLabel?: string;
  className: string;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  children: React.ReactNode;
}

function LiquidGlassButton({
  type = 'button',
  disabled = false,
  ariaLabel,
  className,
  onClick,
  children,
}: LiquidGlassButtonProps) {
  const hold = useLiquidHoldPhysics({
    baseScaleX: 1.18,
    baseScaleY: 1.18,
    maxStretchX: 0.42,
    maxStretchY: 0.42,
    holdDelayMs: 120,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 6,
    captureOnHold: true,
    liftShadow: false,
  });

  return (
    <button
      type={type}
      disabled={disabled}
      aria-label={ariaLabel}
      {...hold.handlers}
      style={hold.style}
      onDragStart={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => {
        if (hold.shouldSuppressClick()) {
          e.preventDefault();
          return;
        }
        onClick?.(e);
      }}
      className={`${className} folio-no-select select-none touch-none relative disabled:opacity-50 ${
        hold.lifting ? 'z-30' : 'z-10'
      }`}
    >
      {children}
    </button>
  );
}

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

const PRONOUN_PRESETS = ['he/him', 'she/her', 'they/them', 'he/they', 'she/they'] as const;
const GENDER_PRESETS = ['Male', 'Female', 'Non-binary', 'Prefer not to say'] as const;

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
  onProfileUpdated,
  onLogout,
}) => {
  const onlineUids = useOnlineUsers();
  const activeStoryUids = useActiveStoryAuthorUids(profile.uid);
  const dpInputRef = useRef<HTMLInputElement>(null);

  const [gridTab, setGridTab] = useState<ProfileGridTab>('read');
  const [editing, setEditing] = useState(false);

  const [displayName, setDisplayName] = useState(profile.displayName);
  const [handleInput, setHandleInput] = useState(profile.handle);
  const [handleInputWarn, setHandleInputWarn] = useState<string | null>(null);
  const [checkingHandle, setCheckingHandle] = useState(false);
  const [handleAvailable, setHandleAvailable] = useState<boolean | null>(null);

  const [bio, setBio] = useState(profile.bio || '');
  const [avatarColor, setAvatarColor] = useState(profile.avatarColor || AVATAR_COLORS[0]);
  const [avatarUrl, setAvatarUrl] = useState(profile.avatarUrl || '');
  const [uploadingDp, setUploadingDp] = useState(false);
  const [cropImageSrc, setCropImageSrc] = useState<string | null>(null);
  const [viewingDp, setViewingDp] = useState(false);
  const [showDpChoice, setShowDpChoice] = useState(false);

  const [pronouns, setPronouns] = useState(profile.pronouns || '');
  const [gender, setGender] = useState(profile.gender || '');
  const [customGenderMode, setCustomGenderMode] = useState(false);

  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Automatic cover art backfill cache for any read/saved items missing thumbnails
  const [coverCache, setCoverCache] = useState<Record<string, string>>({});

  useEffect(() => {
    setDisplayName(profile.displayName);
    setHandleInput(profile.handle);
    setBio(profile.bio || '');
    setAvatarColor(profile.avatarColor || AVATAR_COLORS[0]);
    setAvatarUrl(profile.avatarUrl || '');
    setPronouns(profile.pronouns || '');
    const g = profile.gender || '';
    setGender(g);
    setCustomGenderMode(
      Boolean(g) && !(GENDER_PRESETS as readonly string[]).includes(g)
    );
    setHandleInputWarn(null);
  }, [profile]);

  useEffect(() => {
    return () => {
      if (cropImageSrc) {
        URL.revokeObjectURL(cropImageSrc);
      }
    };
  }, [cropImageSrc]);

  // Live @username availability check when user edits their handle
  useEffect(() => {
    const clean = normalizeHandle(handleInput);
    if (!editing || clean === normalizeHandle(profile.handle)) {
      setHandleAvailable(null);
      setCheckingHandle(false);
      return;
    }
    if (!HANDLE_REGEX.test(clean)) {
      setHandleAvailable(null);
      setCheckingHandle(false);
      return;
    }

    let cancelled = false;
    setCheckingHandle(true);
    const timer = window.setTimeout(async () => {
      try {
        const existing = await getHandleProfile(clean);
        if (!cancelled) {
          setHandleAvailable(!existing || existing.uid === profile.uid);
        }
      } catch {
        if (!cancelled) setHandleAvailable(null);
      } finally {
        if (!cancelled) setCheckingHandle(false);
      }
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [handleInput, editing, profile.handle, profile.uid]);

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

  const closeCropModal = () => {
    setCropImageSrc(null);
  };

  const persistDpChange = async (nextAvatarUrl: string, noticeText: string) => {
    const canUseEditedHandle =
      editing &&
      !validateHandleMessage(normalizeHandle(handleInput)) &&
      (normalizeHandle(handleInput) === normalizeHandle(profile.handle) ||
        handleAvailable !== false);

    const updated = await updateAccountProfile({
      uid: profile.uid,
      handle: canUseEditedHandle ? normalizeHandle(handleInput) : profile.handle,
      previousHandle: profile.handle,
      displayName: editing && displayName.trim() ? displayName : profile.displayName,
      bio: editing ? bio : profile.bio || '',
      avatarColor: editing ? avatarColor : profile.avatarColor,
      avatarUrl: nextAvatarUrl,
      pronouns: editing ? pronouns : profile.pronouns || '',
      gender: editing ? gender : profile.gender || '',
      email: profile.email,
      createdAt: profile.createdAt,
    });
    setAvatarUrl(nextAvatarUrl);
    onProfileUpdated(updated);
    setSaveNotice(noticeText);
    window.setTimeout(() => setSaveNotice(null), 1600);
  };

  const handleDpFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) {
      e.target.value = '';
      return;
    }
    const looksLikeImage =
      file.type.startsWith('image/') ||
      (!file.type && /\.(png|jpe?g|webp|gif)$/i.test(file.name || ''));
    if (!looksLikeImage) {
      setSaveError('Please choose an image file.');
      e.target.value = '';
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setSaveError('Image must be under 10 MB.');
      e.target.value = '';
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    e.target.value = '';
    setSaveError(null);
    setCropImageSrc(objectUrl);
  };

  const handleConfirmCroppedDp = async (croppedFile: File) => {
    setUploadingDp(true);
    setSaveError(null);
    try {
      const uploadedUrl = await uploadProfileAvatar(profile.uid, croppedFile);
      await persistDpChange(uploadedUrl, 'Photo saved');
      closeCropModal();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not upload profile photo.');
      closeCropModal();
    } finally {
      setUploadingDp(false);
    }
  };

  const handleRemoveDp = async () => {
    setUploadingDp(true);
    setSaveError(null);
    try {
      await persistDpChange('', 'Photo removed');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not remove profile photo.');
    } finally {
      setUploadingDp(false);
    }
  };

  const handleHandleTextChange = (rawVal: string) => {
    const stripped = rawVal.replace(/^@+/, '').toLowerCase();
    const hasDisallowed = /\s|[^a-z0-9_.]/.test(stripped);
    if (hasDisallowed) {
      setHandleInputWarn('Only letters, numbers, underscores (_), and dots (.) allowed — no spaces.');
    } else {
      setHandleInputWarn(null);
    }
    setHandleInput(sanitizeHandleInput(rawVal));
  };

  const cleanHandle = normalizeHandle(handleInput);
  const handleError = validateHandleMessage(cleanHandle);
  const handleChanged = cleanHandle !== normalizeHandle(profile.handle);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (handleError) {
      setSaveError(handleError);
      return;
    }
    if (handleChanged && handleAvailable === false) {
      setSaveError(`@${cleanHandle} is already taken.`);
      return;
    }

    setSaving(true);
    setSaveError(null);
    setSaveNotice(null);

    try {
      const updated = await updateAccountProfile({
        uid: profile.uid,
        handle: cleanHandle,
        previousHandle: profile.handle,
        displayName,
        bio,
        avatarColor,
        avatarUrl,
        pronouns: pronouns.trim(),
        gender: gender.trim(),
        email: profile.email,
        createdAt: profile.createdAt,
      });
      onProfileUpdated(updated);
      setSaveNotice('Saved!');
      window.setTimeout(() => {
        setEditing(false);
        setSaveNotice(null);
      }, 550);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not update profile right now.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="max-w-3xl mx-auto px-3 sm:px-6 pt-[max(1rem,env(safe-area-inset-top))] sm:pt-6 pb-16 space-y-6 animate-folio-enter">
      <input
        ref={dpInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleDpFileChange}
      />

      {/* Instagram-style Full Page Profile Header */}
      <section className="folio-glass rounded-3xl p-5 sm:p-7 space-y-5">
        <div className="flex items-center gap-5 sm:gap-8">
          {/* Large Avatar (Tap to view DP, choose DP/status if active, or pick photo while editing) */}
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => {
                if (editing) {
                  dpInputRef.current?.click();
                } else if (activeStoryUids.has(profile.uid)) {
                  setShowDpChoice(true);
                } else {
                  setViewingDp(true);
                }
              }}
              aria-label={
                editing
                  ? 'Change profile photo'
                  : activeStoryUids.has(profile.uid)
                    ? 'View profile photo or status'
                    : 'View profile photo'
              }
              className="block rounded-full active:scale-95 transition-transform focus:outline-none cursor-pointer"
            >
              <div
                className={`rounded-full shadow-lg ${
                  activeStoryUids.has(profile.uid)
                    ? 'ring-[3px] ring-yellow-400 ring-offset-[3px] ring-offset-white dark:ring-offset-[#0B0B0B]'
                    : 'ring-4 ring-white/70 dark:ring-white/10'
                }`}
              >
                <UserAvatar
                  uid={profile.uid}
                  name={profile.displayName}
                  avatarColor={avatarColor}
                  avatarUrl={editing ? avatarUrl : profile.avatarUrl || ''}
                  allowEmptyAvatar
                  className="w-20 h-20 sm:w-24 sm:h-24"
                  textClassName="text-2xl sm:text-3xl font-semibold"
                />
              </div>
            </button>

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

        {/* Display Name + Instagram-style Pronouns, @handle underneath & Bio */}
        <div className="space-y-1.5">
          <div className="flex flex-col items-start gap-0.5">
            <div className="flex items-baseline gap-2 flex-wrap">
              <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-black dark:text-white leading-tight">
                {profile.displayName}
              </h1>
              {profile.pronouns && (
                <span className="text-xs font-normal text-neutral-500 dark:text-neutral-400">
                  {profile.pronouns}
                </span>
              )}
            </div>
            <span className="text-xs sm:text-sm font-normal text-neutral-500 dark:text-neutral-400">
              @{profile.handle}
            </span>
          </div>
          {profile.bio ? (
            <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-300 leading-relaxed max-w-xl">
              {profile.bio}
            </p>
          ) : (
            <p className="text-xs text-neutral-400 dark:text-neutral-500">
              Curious reader on Blinga Pages.
            </p>
          )}
        </div>

        {/* Instagram-style Frosted Glass Action Buttons Row */}
        <div className="flex items-center gap-2 flex-wrap">
          <LiquidGlassButton
            onClick={() => {
              setEditing((v) => !v);
              setSaveError(null);
            }}
            className={`flex-1 min-w-[120px] py-2 px-4 rounded-full text-xs font-medium flex items-center justify-center gap-1.5 ${
              editing
                ? 'folio-glass-yellow font-semibold'
                : 'folio-glass-button text-black dark:text-white'
            }`}
          >
            {editing ? (
              <X className="w-3.5 h-3.5 pointer-events-none" />
            ) : (
              <Edit3 className="w-3.5 h-3.5 pointer-events-none" />
            )}
            <span className="pointer-events-none">
              {editing ? 'Close editor' : 'Edit profile'}
            </span>
          </LiquidGlassButton>

          <LiquidGlassButton
            onClick={onOpenPeople}
            className="flex-1 min-w-[120px] folio-glass-button py-2 px-4 rounded-full text-xs font-medium text-black dark:text-white flex items-center justify-center gap-1.5"
          >
            <Users className="w-3.5 h-3.5 pointer-events-none" />
            <span className="pointer-events-none">Friends</span>
          </LiquidGlassButton>

          <LiquidGlassButton
            onClick={onLogout}
            ariaLabel="Log out"
            className="folio-glass-button py-2 px-3.5 rounded-full text-xs font-medium text-neutral-700 dark:text-neutral-200 hover:text-black dark:hover:text-white flex items-center justify-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5 pointer-events-none" />
            <span className="hidden sm:inline pointer-events-none">Log out</span>
          </LiquidGlassButton>
        </div>

        {/* Inline Edit Profile Drawer */}
        {editing && (
          <form
            onSubmit={handleSaveProfile}
            className="pt-4 border-t border-black/8 dark:border-white/10 space-y-4 animate-folio-enter"
          >
            {/* Profile Photo (DP) Controls */}
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <button
                type="button"
                disabled={uploadingDp}
                onClick={() => dpInputRef.current?.click()}
                className="flex items-center gap-3 text-left group disabled:opacity-60"
              >
                <UserAvatar
                  uid={profile.uid}
                  name={displayName || profile.displayName}
                  avatarColor={avatarColor}
                  avatarUrl={avatarUrl}
                  allowEmptyAvatar
                  className="w-12 h-12 ring-2 ring-black/10 dark:ring-white/15 group-hover:opacity-85 transition-opacity"
                  textClassName="text-base font-semibold"
                />
                <div>
                  <p className="text-xs font-semibold text-black dark:text-white">
                    Profile photo
                  </p>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    Synced across profile, chats &amp; calls
                  </p>
                </div>
              </button>
              <div className="flex items-center gap-2">
                <LiquidGlassButton
                  disabled={uploadingDp}
                  onClick={() => dpInputRef.current?.click()}
                  className="folio-glass-button px-3.5 py-1.5 rounded-full text-xs font-medium text-black dark:text-white inline-flex items-center gap-1.5"
                >
                  {uploadingDp ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin pointer-events-none" />
                  ) : (
                    <Camera className="w-3.5 h-3.5 pointer-events-none" />
                  )}
                  <span className="pointer-events-none">
                    {avatarUrl ? 'Change DP' : 'Upload DP'}
                  </span>
                </LiquidGlassButton>
                {avatarUrl && (
                  <LiquidGlassButton
                    disabled={uploadingDp}
                    onClick={() => void handleRemoveDp()}
                    ariaLabel="Remove profile photo"
                    className="folio-glass-button px-2.5 py-1.5 rounded-full text-xs font-medium text-red-600 dark:text-red-400 inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5 pointer-events-none" />
                    <span className="pointer-events-none">Remove</span>
                  </LiquidGlassButton>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Custom Name */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                    Name
                  </label>
                  <span className="text-[11px] tabular-nums text-neutral-400">
                    {displayName.length}/{MAX_DISPLAY_NAME_LENGTH}
                  </span>
                </div>
                <input
                  type="text"
                  required
                  maxLength={MAX_DISPLAY_NAME_LENGTH}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value.slice(0, MAX_DISPLAY_NAME_LENGTH))}
                  placeholder="Your custom name"
                  className="folio-glass-subtle w-full rounded-2xl px-3.5 py-2 text-sm text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
                />
              </div>

              {/* Editable @username (underscores & dots only, no spaces) */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                    Username
                  </label>
                  <span className="text-[11px] tabular-nums text-neutral-400">
                    {handleInput.length}/{MAX_HANDLE_LENGTH}
                  </span>
                </div>
                <div className="relative">
                  <AtSign className="w-3.5 h-3.5 text-neutral-500 dark:text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 z-10 pointer-events-none" />
                  <input
                    type="text"
                    required
                    maxLength={MAX_HANDLE_LENGTH}
                    value={handleInput}
                    onChange={(e) => handleHandleTextChange(e.target.value)}
                    placeholder="alex.reads_1"
                    className="folio-glass-subtle w-full rounded-2xl pl-8 pr-8 py-2 text-sm text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
                  />
                  {checkingHandle && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-neutral-500 dark:text-neutral-400 absolute right-3 top-1/2 -translate-y-1/2 z-10 pointer-events-none" />
                  )}
                </div>
                <p className="mt-1 text-[11px] text-neutral-500 dark:text-neutral-400">
                  {handleInputWarn ? (
                    <span className="text-amber-600 dark:text-amber-400">{handleInputWarn}</span>
                  ) : handleError ? (
                    <span className="text-red-600 dark:text-red-400">{handleError}</span>
                  ) : handleChanged && handleAvailable === true ? (
                    <span className="text-emerald-600 dark:text-emerald-400">
                      @{cleanHandle} is available
                    </span>
                  ) : handleChanged && handleAvailable === false ? (
                    <span className="text-red-600 dark:text-red-400">
                      @{cleanHandle} is already taken
                    </span>
                  ) : (
                    'Letters, numbers, underscores (_) & dots (.) · no spaces'
                  )}
                </p>
              </div>
            </div>

            {/* Bio */}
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

            {/* Instagram-style Pronouns / Tags */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="block text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                  Pronouns / Tag
                </label>
                {pronouns && (
                  <button
                    type="button"
                    onClick={() => setPronouns('')}
                    className="text-[11px] text-neutral-500 hover:text-black dark:hover:text-white"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                {PRONOUN_PRESETS.map((tag) => {
                  const selected = pronouns.trim().toLowerCase() === tag;
                  return (
                    <LiquidGlassButton
                      key={tag}
                      onClick={() => setPronouns(selected ? '' : tag)}
                      className={`px-3 py-1 rounded-full text-xs font-medium ${
                        selected
                          ? 'folio-glass-yellow font-semibold'
                          : 'folio-glass-button text-neutral-700 dark:text-neutral-300'
                      }`}
                    >
                      <span className="pointer-events-none">{tag}</span>
                    </LiquidGlassButton>
                  );
                })}
                <input
                  type="text"
                  maxLength={32}
                  value={pronouns}
                  onChange={(e) => setPronouns(e.target.value)}
                  placeholder="Custom (e.g. ze/zir)"
                  className="folio-glass-subtle rounded-full px-3 py-1 text-xs text-black dark:text-white w-36 focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
                />
              </div>
            </div>

            {/* Gender Selection */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="block text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                  Gender
                </label>
                {(gender || customGenderMode) && (
                  <button
                    type="button"
                    onClick={() => {
                      setGender('');
                      setCustomGenderMode(false);
                    }}
                    className="text-[11px] text-neutral-500 hover:text-black dark:hover:text-white"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                {GENDER_PRESETS.map((opt) => {
                  const selected = !customGenderMode && gender === opt;
                  return (
                    <LiquidGlassButton
                      key={opt}
                      onClick={() => {
                        setCustomGenderMode(false);
                        setGender(selected ? '' : opt);
                      }}
                      className={`px-3 py-1 rounded-full text-xs font-medium ${
                        selected
                          ? 'folio-glass-yellow font-semibold'
                          : 'folio-glass-button text-neutral-700 dark:text-neutral-300'
                      }`}
                    >
                      <span className="pointer-events-none">{opt}</span>
                    </LiquidGlassButton>
                  );
                })}
                <LiquidGlassButton
                  onClick={() => {
                    setCustomGenderMode(true);
                    if ((GENDER_PRESETS as readonly string[]).includes(gender)) {
                      setGender('');
                    }
                  }}
                  className={`px-3 py-1 rounded-full text-xs font-medium ${
                    customGenderMode
                      ? 'folio-glass-yellow font-semibold'
                      : 'folio-glass-button text-neutral-700 dark:text-neutral-300'
                  }`}
                >
                  <span className="pointer-events-none">Custom</span>
                </LiquidGlassButton>
              </div>
              {customGenderMode && (
                <input
                  type="text"
                  maxLength={32}
                  value={gender}
                  onChange={(e) => setGender(e.target.value)}
                  placeholder="Enter your gender"
                  className="folio-glass-subtle w-full sm:w-64 rounded-2xl px-3.5 py-1.5 text-xs text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
                />
              )}
            </div>

            {/* Avatar Accent Color + Save Button */}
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

              <LiquidGlassButton
                type="submit"
                disabled={
                  saving ||
                  uploadingDp ||
                  !displayName.trim() ||
                  Boolean(handleError) ||
                  (handleChanged && handleAvailable === false)
                }
                className="folio-glass-yellow inline-flex items-center gap-1.5 px-5 py-2 rounded-full text-xs font-semibold"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin pointer-events-none" />
                ) : saveNotice ? (
                  <Check className="w-3.5 h-3.5 pointer-events-none" />
                ) : null}
                <span className="pointer-events-none">{saveNotice || 'Save changes'}</span>
              </LiquidGlassButton>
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
          <LiquidGlassButton
            onClick={onDiscover}
            className="folio-glass-yellow inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full text-xs font-semibold"
          >
            <span className="pointer-events-none">Explore</span>
          </LiquidGlassButton>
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
                        referrerPolicy="no-referrer"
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
      {showDpChoice && (
        <ProfileChoicePopup
          uid={profile.uid}
          name={profile.displayName}
          handle={profile.handle}
          avatarColor={avatarColor}
          avatarUrl={profile.avatarUrl || ''}
          allowEmptyAvatar
          hasStatus={activeStoryUids.has(profile.uid)}
          onViewDp={() => setViewingDp(true)}
          onViewStatus={onOpenStory}
          onClose={() => setShowDpChoice(false)}
        />
      )}
      {viewingDp && (
        <ProfilePhotoViewerModal
          uid={profile.uid}
          name={profile.displayName}
          handle={profile.handle}
          avatarColor={avatarColor}
          avatarUrl={editing ? avatarUrl : profile.avatarUrl || ''}
          allowEmptyAvatar
          onClose={() => setViewingDp(false)}
          onViewStatus={activeStoryUids.has(profile.uid) ? onOpenStory : undefined}
          onChangePhoto={() => dpInputRef.current?.click()}
        />
      )}
      {cropImageSrc && (
        <AvatarCropModal
          imageSrc={cropImageSrc}
          onCancel={closeCropModal}
          onConfirm={handleConfirmCroppedDp}
        />
      )}
    </main>
  );
};
