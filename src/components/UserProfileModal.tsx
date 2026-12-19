import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Bookmark,
  Check,
  Clock,
  Loader2,
  MessageCircle,
  Phone,
  UserCheck,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import type { CallMode } from '../services/calls';
import {
  acceptFriendRequest,
  cancelFriendRequest,
  declineFriendRequest,
  fetchProfileMeta,
  fetchPublicReaderShelf,
  followUserDirect,
  getHandleProfile,
  readCachedPublicReaderShelf,
  unfollowUser,
  type PublicReaderShelf,
} from '../services/social';
import { useUnviewedStoryAuthorUids } from '../services/stories';
import { fetchArticleSummary } from '../services/wikipedia';
import type {
  FollowEdgeItem,
  FriendRequestItem,
  HandleProfile,
  UserProfile,
} from '../types/social';
import { DraggableSegmentedControl } from './DraggableSegmentedControl';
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

interface UserProfileModalProps {
  user: HandleProfile | null;
  me: UserProfile;
  onlineUids: Set<string>;
  activeStoryUids: Set<string>;
  followers: FollowEdgeItem[];
  following: FollowEdgeItem[];
  incomingRequests: FriendRequestItem[];
  outgoingRequests: FriendRequestItem[];
  soundEnabled?: boolean;
  onOpenArticle?: (title: string, lang?: string) => void;
  onClose: () => void;
  onStartChat: (peer: HandleProfile) => void;
  onStartCall?: (peer: HandleProfile, mode: CallMode) => void;
  onViewStory: (authorUid: string) => void;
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

export const UserProfileModal: React.FC<UserProfileModalProps> = ({
  user,
  me,
  onlineUids,
  activeStoryUids,
  followers,
  following,
  incomingRequests,
  outgoingRequests,
  soundEnabled = true,
  onOpenArticle,
  onClose,
  onStartChat,
  onStartCall,
  onViewStory,
}) => {
  const [hydratedUser, setHydratedUser] = useState<HandleProfile | null>(user);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [shelf, setShelf] = useState<PublicReaderShelf | null>(() =>
    user ? readCachedPublicReaderShelf(user.uid) : null
  );
  const [loadingShelf, setLoadingShelf] = useState(false);
  const [gridTab, setGridTab] = useState<ProfileGridTab>('read');
  const [coverCache, setCoverCache] = useState<Record<string, string>>({});
  const [busyAction, setBusyAction] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [viewingDp, setViewingDp] = useState(false);
  const [showDpChoice, setShowDpChoice] = useState(false);

  useEffect(() => {
    setHydratedUser(user);
    setFeedback(null);
    setGridTab('read');
    setViewingDp(false);
    setShowDpChoice(false);

    if (!user) {
      setShelf(null);
      return;
    }

    setShelf(readCachedPublicReaderShelf(user.uid));

    let cancelled = false;
    setLoadingProfile(true);
    setLoadingShelf(true);

    void Promise.all([
      getHandleProfile(user.handle).catch(() => null),
      fetchProfileMeta(user.uid, true).catch(() => null),
    ])
      .then(([fresh, meta]) => {
        if (cancelled) return;
        if (fresh || meta) {
          setHydratedUser({
            ...(fresh || user),
            avatarUrl: fresh?.avatarUrl || meta?.avatarUrl || user.avatarUrl,
            pronouns: fresh?.pronouns || meta?.pronouns || user.pronouns,
            gender: fresh?.gender || meta?.gender || user.gender,
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingProfile(false);
      });

    void fetchPublicReaderShelf(user.uid, me.uid)
      .then((loaded) => {
        if (!cancelled) {
          setShelf(loaded);
        }
      })
      .catch(() => {
        // Keep cached shelf
      })
      .finally(() => {
        if (!cancelled) setLoadingShelf(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user, me.uid]);

  useEffect(() => {
    if (!user) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user, onClose]);

  const target = hydratedUser || user;

  const relationship = useMemo(() => {
    if (!target) {
      return {
        isSelf: false,
        isFollowing: false,
        followsMe: false,
        incoming: undefined as FriendRequestItem | undefined,
        outgoing: undefined as FriendRequestItem | undefined,
      };
    }
    return {
      isSelf: target.uid === me.uid,
      isFollowing: following.some((f) => f.followingUid === target.uid),
      followsMe: followers.some((f) => f.followerUid === target.uid),
      incoming: incomingRequests.find((r) => r.fromUid === target.uid),
      outgoing: outgoingRequests.find((r) => r.toUid === target.uid),
    };
  }, [target, me.uid, following, followers, incomingRequests, outgoingRequests]);

  const readEntries: CoverEntry[] = useMemo(
    () =>
      (shelf?.read || []).map((h) => ({
        title: h.title,
        language: h.language || 'en',
        description: h.description,
        thumbnail: h.thumbnail,
        timestamp: h.visitedAt || 0,
      })),
    [shelf]
  );

  const savedEntries: CoverEntry[] = useMemo(
    () =>
      (shelf?.saved || []).map((s) => ({
        title: s.title,
        language: s.language || 'en',
        description: s.description,
        thumbnail: s.thumbnail,
        timestamp: s.savedAt || 0,
      })),
    [shelf]
  );

  const entries = gridTab === 'read' ? readEntries : savedEntries;

  // Backfill Wikipedia cover art for any read/saved items missing thumbnails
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

  const unviewedStoryUids = useUnviewedStoryAuthorUids(me.uid);

  if (!target) return null;

  const isOnline = !relationship.isSelf && onlineUids.has(target.uid);
  const hasStory = activeStoryUids.has(target.uid);
  const hasUnviewedStory = relationship.isSelf || unviewedStoryUids.has(target.uid);

  const displayFollowersCount = relationship.isSelf
    ? followers.length
    : Math.max(shelf?.followersCount ?? 0, relationship.isFollowing ? 1 : 0);
  const displayFollowingCount = relationship.isSelf
    ? following.length
    : Math.max(shelf?.followingCount ?? 0, relationship.followsMe ? 1 : 0);

  const runSocialAction = async (fn: () => Promise<void>, successMessage?: string) => {
    if (busyAction) return;
    setBusyAction(true);
    setFeedback(null);
    try {
      await fn();
      if (successMessage) setFeedback(successMessage);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Could not update connection.');
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${target.displayName} profile`}
      className="fixed inset-0 z-[75] bg-white dark:bg-[#0B0B0B] text-black dark:text-white overflow-y-auto animate-folio-enter"
    >
      {/* Top Sticky Glass Header matching Folio editorial aesthetic */}
      <header className="sticky top-0 z-20 backdrop-blur-xl bg-white/80 dark:bg-[#0B0B0B]/80">
        <div className="max-w-3xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-3">
          <LiquidGlassButton
            onClick={onClose}
            ariaLabel="Back"
            className="folio-glass-button h-9 px-3 rounded-full inline-flex items-center gap-1.5 text-xs font-medium text-neutral-700 dark:text-neutral-200 hover:text-black dark:hover:text-white"
          >
            <ArrowLeft className="w-4 h-4 pointer-events-none" />
            <span className="pointer-events-none">Back</span>
          </LiquidGlassButton>

          <div className="flex items-center justify-center min-w-0">
            {(loadingProfile || loadingShelf) && (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-neutral-400 shrink-0" />
            )}
          </div>

          <LiquidGlassButton
            onClick={onClose}
            ariaLabel="Close profile"
            className="folio-glass-button w-9 h-9 rounded-full flex items-center justify-center text-neutral-600 dark:text-neutral-300 hover:text-black dark:hover:text-white shrink-0"
          >
            <X className="w-4 h-4 pointer-events-none" />
          </LiquidGlassButton>
        </div>
      </header>

      {/* Main Profile Body — matches ProfileView.tsx */}
      <main className="max-w-3xl mx-auto px-3 sm:px-6 pt-4 pb-16 space-y-6">
        {/* Profile Header Card */}
        <section className="folio-glass rounded-3xl p-5 sm:p-7 space-y-5">
          <div className="flex items-center gap-5 sm:gap-8">
            {/* Large Avatar (Tap to view status if active) */}
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (hasStory) {
                    setShowDpChoice(true);
                  } else {
                    setViewingDp(true);
                  }
                }}
                aria-label={
                  hasStory
                    ? `View ${target.displayName}'s profile photo or status`
                    : `View ${target.displayName}'s profile photo`
                }
                className="block rounded-full transition-transform focus:outline-none active:scale-95 cursor-pointer"
              >
                <div
                  className={`rounded-full shadow-lg ${
                    hasStory
                      ? hasUnviewedStory
                        ? 'ring-[3px] ring-yellow-400 ring-offset-[3px] ring-offset-white dark:ring-offset-[#0B0B0B]'
                        : 'ring-[3px] ring-neutral-300 dark:ring-neutral-700 ring-offset-[3px] ring-offset-white dark:ring-offset-[#0B0B0B]'
                      : 'ring-4 ring-white/70 dark:ring-white/10'
                  }`}
                >
                  <UserAvatar
                    uid={target.uid}
                    name={target.displayName}
                    avatarColor={target.avatarColor}
                    avatarUrl={target.avatarUrl}
                    className="w-20 h-20 sm:w-24 sm:h-24"
                    textClassName="text-2xl sm:text-3xl font-semibold"
                  />
                </div>
              </button>
              {isOnline && (
                <span
                  aria-label="Online"
                  className="pointer-events-none absolute bottom-0.5 right-0.5 w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full bg-yellow-400 ring-[3px] ring-white dark:ring-[#0B0B0B]"
                />
              )}
            </div>

            {/* 3-Column Stats Row */}
            <div className="flex-1 grid grid-cols-3 gap-2 text-center sm:text-left">
              <button
                type="button"
                onClick={() => setGridTab('read')}
                className="rounded-2xl py-1.5 px-2 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
              >
                <div className="text-lg sm:text-xl font-semibold tracking-tight text-black dark:text-white tabular-nums">
                  {readEntries.length}
                </div>
                <div className="text-[11px] sm:text-xs text-neutral-500 dark:text-neutral-400">
                  Read
                </div>
              </button>

              <div className="rounded-2xl py-1.5 px-2">
                <div className="text-lg sm:text-xl font-semibold tracking-tight text-black dark:text-white tabular-nums">
                  {displayFollowersCount}
                </div>
                <div className="text-[11px] sm:text-xs text-neutral-500 dark:text-neutral-400">
                  Followers
                </div>
              </div>

              <div className="rounded-2xl py-1.5 px-2">
                <div className="text-lg sm:text-xl font-semibold tracking-tight text-black dark:text-white tabular-nums">
                  {displayFollowingCount}
                </div>
                <div className="text-[11px] sm:text-xs text-neutral-500 dark:text-neutral-400">
                  Following
                </div>
              </div>
            </div>
          </div>

          {/* Display Name, @handle pill, Relationship Pills & Bio */}
          <div className="space-y-1.5">
            <div className="flex items-baseline gap-2 flex-wrap">
              <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-black dark:text-white leading-tight">
                {target.displayName}
              </h1>
              {target.pronouns && (
                <span className="text-xs font-normal text-neutral-500 dark:text-neutral-400">
                  {target.pronouns}
                </span>
              )}
              {isOnline && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-yellow-400/20 text-amber-800 dark:text-yellow-300 self-center">
                  <span className="w-1.5 h-1.5 rounded-full bg-yellow-400" />
                  Online
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs sm:text-sm font-normal text-neutral-500 dark:text-neutral-400">
                @{target.handle}
              </span>
              {!relationship.isSelf && relationship.isFollowing && relationship.followsMe ? (
                <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                  · Mutual friends
                </span>
              ) : !relationship.isSelf ? (
                <>
                  {relationship.isFollowing && (
                    <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                      · Following
                    </span>
                  )}
                  {relationship.followsMe && (
                    <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                      · Follows you
                    </span>
                  )}
                </>
              ) : null}
            </div>

            {target.bio?.trim() ? (
              <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-300 leading-relaxed max-w-xl pt-0.5">
                {target.bio}
              </p>
            ) : (
              <p className="text-xs text-neutral-400 dark:text-neutral-500 pt-0.5">
                Curious reader on Blinga Pages.
              </p>
            )}
          </div>

          {feedback && (
            <p className="text-xs text-neutral-600 dark:text-neutral-300">{feedback}</p>
          )}

          {/* Action Buttons Row */}
          <div className="flex items-center gap-2 flex-wrap">
            {hasStory && (
              <LiquidGlassButton
                onClick={() => onViewStory(target.uid)}
                className="folio-glass-yellow py-2 px-4 rounded-full text-xs font-semibold flex items-center justify-center"
              >
                <span className="pointer-events-none">View Status</span>
              </LiquidGlassButton>
            )}

            {!relationship.isSelf && (
              <>
                {relationship.incoming ? (
                  <>
                    <LiquidGlassButton
                      disabled={busyAction}
                      onClick={() =>
                        void runSocialAction(
                          () => acceptFriendRequest(relationship.incoming!, me),
                          `Connected with @${target.handle}!`
                        )
                      }
                      className="folio-glass-yellow flex-1 min-w-[110px] py-2 px-4 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5"
                    >
                      <Check className="w-3.5 h-3.5 pointer-events-none" />
                      <span className="pointer-events-none">Accept</span>
                    </LiquidGlassButton>
                    <LiquidGlassButton
                      disabled={busyAction}
                      onClick={() =>
                        void runSocialAction(() => declineFriendRequest(relationship.incoming!, me))
                      }
                      className="folio-glass-button py-2 px-4 rounded-full text-xs font-medium text-neutral-700 dark:text-neutral-200 hover:text-black dark:hover:text-white"
                    >
                      <span className="pointer-events-none">Decline</span>
                    </LiquidGlassButton>
                  </>
                ) : relationship.isFollowing ? (
                  <LiquidGlassButton
                    disabled={busyAction}
                    onClick={() =>
                      void runSocialAction(
                        () => unfollowUser(me.uid, target.uid),
                        `Unfollowed @${target.handle}`
                      )
                    }
                    className="folio-glass-button flex-1 min-w-[115px] py-2 px-4 rounded-full text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:text-red-600 dark:hover:text-red-400 flex items-center justify-center gap-1.5"
                  >
                    <UserCheck className="w-3.5 h-3.5 pointer-events-none" />
                    <span className="pointer-events-none">Following</span>
                  </LiquidGlassButton>
                ) : relationship.outgoing ? (
                  <LiquidGlassButton
                    disabled={busyAction}
                    onClick={() =>
                      void runSocialAction(
                        () => cancelFriendRequest(me.uid, target.uid),
                        `Cancelled request to @${target.handle}`
                      )
                    }
                    className="folio-glass-button flex-1 min-w-[115px] py-2 px-4 rounded-full text-xs font-medium text-neutral-700 dark:text-neutral-200 flex items-center justify-center gap-1.5"
                  >
                    <Clock className="w-3.5 h-3.5 pointer-events-none" />
                    <span className="pointer-events-none">Requested</span>
                  </LiquidGlassButton>
                ) : (
                  <LiquidGlassButton
                    disabled={busyAction}
                    onClick={() =>
                      void runSocialAction(
                        () => followUserDirect(me, target),
                        `Following @${target.handle}`
                      )
                    }
                    className="folio-glass-yellow flex-1 min-w-[115px] py-2 px-4 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    <UserPlus className="w-3.5 h-3.5 pointer-events-none" />
                    <span className="pointer-events-none">Follow</span>
                  </LiquidGlassButton>
                )}

                <LiquidGlassButton
                  onClick={() => {
                    onClose();
                    onStartChat(target);
                  }}
                  className="folio-glass-button flex-1 min-w-[115px] py-2 px-4 rounded-full text-xs font-semibold text-black dark:text-white flex items-center justify-center gap-1.5"
                >
                  <MessageCircle className="w-3.5 h-3.5 pointer-events-none" />
                  <span className="pointer-events-none">Message</span>
                </LiquidGlassButton>

                {onStartCall && (
                  <>
                    <LiquidGlassButton
                      onClick={() => {
                        onClose();
                        onStartCall(target, 'audio');
                      }}
                      ariaLabel={`Audio call ${target.displayName}`}
                      className="folio-glass-button w-9 h-9 rounded-full flex items-center justify-center text-neutral-700 dark:text-neutral-200 hover:text-black dark:hover:text-white shrink-0"
                    >
                      <Phone className="w-4 h-4 pointer-events-none" />
                    </LiquidGlassButton>
                    <LiquidGlassButton
                      onClick={() => {
                        onClose();
                        onStartCall(target, 'video');
                      }}
                      ariaLabel={`Video call ${target.displayName}`}
                      className="folio-glass-button w-9 h-9 rounded-full flex items-center justify-center text-neutral-700 dark:text-neutral-200 hover:text-black dark:hover:text-white shrink-0"
                    >
                      <Video className="w-4 h-4 pointer-events-none" />
                    </LiquidGlassButton>
                  </>
                )}
              </>
            )}
          </div>
        </section>

        {/* Draggable Switcher: Read Articles Grid vs Saved */}
        <div className="flex items-center justify-center">
          <div className="w-full max-w-xs">
            <DraggableSegmentedControl<ProfileGridTab>
              ariaLabel={`${target.displayName} library sections`}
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
                      <span>Read ({readEntries.length})</span>
                    </span>
                  ),
                },
                {
                  id: 'saved',
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <Bookmark className="w-3.5 h-3.5" />
                      <span>Saved ({savedEntries.length})</span>
                    </span>
                  ),
                },
              ]}
            />
          </div>
        </div>

        {/* 3-Column Book / Article Cover Grid */}
        {loadingShelf && entries.length === 0 ? (
          <div className="folio-glass rounded-3xl p-10 flex flex-col items-center justify-center gap-2 text-neutral-500">
            <Loader2 className="w-5 h-5 animate-spin" />
            <span className="text-xs">Loading @{target.handle}&apos;s shelf…</span>
          </div>
        ) : entries.length === 0 ? (
          <div className="folio-glass rounded-3xl p-10 text-center space-y-2.5">
            <div className="folio-glass-pill w-12 h-12 rounded-full mx-auto flex items-center justify-center text-neutral-500">
              {gridTab === 'read' ? (
                <BookOpen className="w-5 h-5" />
              ) : (
                <Bookmark className="w-5 h-5" />
              )}
            </div>
            <h2 className="text-base font-semibold text-black dark:text-white">
              {gridTab === 'read'
                ? 'No read articles yet.'
                : 'No saved articles yet.'}
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-sm mx-auto">
              {gridTab === 'read'
                ? `Articles @${target.handle} reads or shares with you will appear here.`
                : `Bookmarks @${target.handle} saves will appear here once synced.`}
            </p>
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
                    onClick={() => onOpenArticle?.(item.title, item.language)}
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
                </div>
              );
            })}
          </section>
        )}
      </main>

      {showDpChoice && (
        <ProfileChoicePopup
          uid={target.uid}
          name={target.displayName}
          handle={target.handle}
          avatarColor={target.avatarColor}
          avatarUrl={target.avatarUrl}
          hasStatus={hasStory}
          onViewDp={() => setViewingDp(true)}
          onViewStatus={() => onViewStory(target.uid)}
          onClose={() => setShowDpChoice(false)}
        />
      )}

      {viewingDp && (
        <ProfilePhotoViewerModal
          uid={target.uid}
          name={target.displayName}
          handle={target.handle}
          avatarColor={target.avatarColor}
          avatarUrl={target.avatarUrl}
          onClose={() => setViewingDp(false)}
          onViewStatus={hasStory ? () => onViewStory(target.uid) : undefined}
        />
      )}
    </div>
  );
};
