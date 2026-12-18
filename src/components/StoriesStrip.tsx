import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  Globe,
  Heart,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  Palette,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Type,
  Video,
  X,
} from 'lucide-react';
import { getChatMediaLocal } from '../services/media';
import { normalizeHandle, searchHandlesByPrefix } from '../services/social';
import {
  deleteOwnStory,
  getStoryActivityForCreator,
  getStoryTheme,
  publishMediaStory,
  publishTextStory,
  recordStoryView,
  STORY_THEMES,
  subscribeStories,
  syncCreatorActivityForStory,
  syncStoriesFromCloud,
  toggleStoryLike,
  type StoryActivity,
  type StoryCanvasLayout,
  type StoryFontStyle,
  type StoryKind,
  type StoryOverlayTransform,
  type StoryRecord,
  type StoryTextBgMode,
  type StoryVisibility,
} from '../services/stories';
import type {
  ChatThread,
  FollowEdgeItem,
  HandleProfile,
  UserProfile,
} from '../types/social';

interface StoriesStripProps {
  profile: UserProfile;
  onlineUids: Set<string>;
  onOpenStory?: (authorUid: string) => void;
  onOpenComposer?: () => void;
}

export interface StoryOverlaysProps {
  profile: UserProfile;
  onlineUids: Set<string>;
  following: FollowEdgeItem[];
  followers: FollowEdgeItem[];
  threads: ChatThread[];
  composerOpen: boolean;
  viewerTarget: { authorUid: string; ts: number } | null;
  onCloseComposer: () => void;
  onCloseViewer: () => void;
  onOpenProfile?: (user: HandleProfile) => void;
}

interface StoryAuthorGroup {
  authorUid: string;
  authorHandle: string;
  authorDisplayName: string;
  authorAvatarColor: string;
  stories: StoryRecord[];
  hasUnviewed: boolean;
}

const FONT_OPTIONS: Array<{ id: StoryFontStyle; label: string; sampleClass: string }> = [
  { id: 'classic', label: 'Classic', sampleClass: 'font-sans font-bold tracking-tight' },
  { id: 'modern', label: 'Modern', sampleClass: 'font-sans font-extrabold uppercase tracking-wider' },
  { id: 'neon', label: 'Neon', sampleClass: 'font-sans font-bold tracking-wide' },
  { id: 'typewriter', label: 'Mono', sampleClass: 'font-mono font-semibold tracking-tight' },
  { id: 'editorial', label: 'Serif', sampleClass: 'font-serif italic font-semibold' },
];

const TEXT_COLORS = [
  '', // Auto-contrast matching theme
  '#FFFFFF',
  '#111111',
  '#FDE047',
  '#FB7185',
  '#60A5FA',
  '#34D399',
];

function getFontClass(style?: StoryFontStyle): string {
  switch (style) {
    case 'modern':
      return 'font-sans font-extrabold uppercase tracking-wider';
    case 'neon':
      return 'font-sans font-bold tracking-wide';
    case 'typewriter':
      return 'font-mono font-semibold tracking-tight';
    case 'editorial':
      return 'font-serif italic font-semibold';
    case 'classic':
    default:
      return 'font-sans font-bold tracking-tight';
  }
}

function getDefaultInkForTheme(themeId: string | undefined): 'auto' | '#FFFFFF' | '#111111' {
  if (!themeId || themeId === 'adaptive') return 'auto';
  if (themeId === 'paper' || themeId === 'amber') return '#111111';
  return '#FFFFFF';
}

function getTextBoxStyles(
  bgMode: StoryTextBgMode | undefined,
  textColor: string | undefined,
  fontStyle: StoryFontStyle | undefined,
  themeId: string | undefined,
  kind: StoryKind
): { style: React.CSSProperties; inkClass: string } {
  const resolvedInk =
    textColor && textColor.trim()
      ? textColor
      : kind === 'text'
        ? getDefaultInkForTheme(themeId)
        : '#FFFFFF';

  const isAuto = resolvedInk === 'auto';
  const isDarkInk = resolvedInk.toLowerCase() === '#111111';
  const neonGlow =
    fontStyle === 'neon'
      ? isAuto
        ? '0 0 12px currentColor'
        : `0 0 10px ${resolvedInk}, 0 0 22px ${resolvedInk}`
      : (bgMode === 'none' || !bgMode) && kind !== 'text'
        ? '0 2px 14px rgba(0,0,0,0.48)'
        : undefined;

  if (bgMode === 'solid') {
    return {
      inkClass: isAuto ? 'text-white dark:text-neutral-950' : '',
      style: {
        color: isAuto ? undefined : resolvedInk,
        backgroundColor: isAuto
          ? undefined
          : isDarkInk
            ? 'rgba(255,255,255,0.96)'
            : 'rgba(12,12,14,0.9)',
        boxShadow: '0 10px 26px rgba(0,0,0,0.22)',
        textShadow: neonGlow,
      },
    };
  }
  if (bgMode === 'translucent') {
    return {
      inkClass: isAuto ? 'text-neutral-950 dark:text-white' : '',
      style: {
        color: isAuto ? undefined : resolvedInk,
        backgroundColor: isAuto
          ? undefined
          : isDarkInk
            ? 'rgba(255,255,255,0.56)'
            : 'rgba(0,0,0,0.44)',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        border: isDarkInk
          ? '1px solid rgba(0,0,0,0.08)'
          : '1px solid rgba(255,255,255,0.18)',
        textShadow: neonGlow,
      },
    };
  }
  return {
    inkClass: isAuto ? 'text-neutral-950 dark:text-white' : '',
    style: {
      color: isAuto ? undefined : resolvedInk,
      textShadow: neonGlow,
    },
  };
}

function formatStoryAgo(ms: number): string {
  const diff = Math.max(0, Date.now() - ms);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ago`;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function buildAuthorGroups(
  stories: StoryRecord[],
  profile: UserProfile,
  seenIds: Set<string>
): { myStories: StoryRecord[]; authorGroups: StoryAuthorGroup[] } {
  const byAuthor = new Map<string, StoryRecord[]>();
  for (const st of stories) {
    const arr = byAuthor.get(st.authorUid) || [];
    arr.push(st);
    byAuthor.set(st.authorUid, arr);
  }

  const mine = (byAuthor.get(profile.uid) || []).sort((a, b) => a.createdAt - b.createdAt);
  const groups: StoryAuthorGroup[] = [];
  if (mine.length > 0) {
    groups.push({
      authorUid: profile.uid,
      authorHandle: profile.handle,
      authorDisplayName: 'Your Status',
      authorAvatarColor: profile.avatarColor,
      stories: mine,
      hasUnviewed: false,
    });
  }

  const others: StoryAuthorGroup[] = [];
  for (const [uid, list] of byAuthor.entries()) {
    if (uid === profile.uid) continue;
    const sorted = [...list].sort((a, b) => a.createdAt - b.createdAt);
    const latest = sorted[sorted.length - 1];
    others.push({
      authorUid: uid,
      authorHandle: latest.authorHandle,
      authorDisplayName: latest.authorDisplayName,
      authorAvatarColor: latest.authorAvatarColor,
      stories: sorted,
      hasUnviewed: sorted.some((s) => !seenIds.has(s.id)),
    });
  }
  others.sort((a, b) => {
    if (a.hasUnviewed !== b.hasUnviewed) return a.hasUnviewed ? -1 : 1;
    const aLast = a.stories[a.stories.length - 1]?.createdAt || 0;
    const bLast = b.stories[b.stories.length - 1]?.createdAt || 0;
    return bLast - aLast;
  });

  return { myStories: mine, authorGroups: [...groups, ...others] };
}

export const StoriesStrip: React.FC<StoriesStripProps> = ({
  profile,
  onlineUids,
  onOpenStory,
  onOpenComposer,
}) => {
  const [stories, setStories] = useState<StoryRecord[]>([]);
  const [seenIds, setSeenIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    return subscribeStories(profile.uid, setStories, undefined, ({ seen }) => {
      setSeenIds(seen);
    });
  }, [profile.uid]);

  const { myStories, authorGroups } = useMemo(
    () => buildAuthorGroups(stories, profile, seenIds),
    [stories, profile, seenIds]
  );

  return (
    <div className="px-3.5 pt-2.5 pb-1">
      <div className="flex items-center gap-3 overflow-x-auto no-scrollbar pb-1">
        {/* Your Status */}
        <div className="flex flex-col items-center gap-1 shrink-0 w-14">
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                if (myStories.length > 0) {
                  onOpenStory?.(profile.uid);
                } else {
                  onOpenComposer?.();
                }
              }}
              aria-label={myStories.length > 0 ? 'View your status' : 'Add status'}
              className={`p-[2.5px] rounded-full transition-transform active:scale-95 ${
                myStories.length > 0
                  ? 'bg-gradient-to-tr from-yellow-400 via-amber-400 to-yellow-500 shadow-[0_0_12px_rgba(250,204,21,0.35)]'
                  : 'bg-black/10 dark:bg-white/15'
              }`}
            >
              <div
                className="w-11 h-11 rounded-full flex items-center justify-center text-white text-sm font-semibold ring-2 ring-white dark:ring-[#0B0B0B]"
                style={{ backgroundColor: profile.avatarColor }}
              >
                {profile.displayName.slice(0, 1).toUpperCase()}
              </div>
            </button>
            <button
              type="button"
              onClick={() => onOpenComposer?.()}
              aria-label="Create new status"
              className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-yellow-400 text-[#1A1604] ring-2 ring-white dark:ring-[#0B0B0B] flex items-center justify-center shadow-sm active:scale-90 transition-transform"
            >
              <Plus className="w-3 h-3 stroke-[2.75]" />
            </button>
          </div>
          <span className="text-[10px] font-medium text-neutral-600 dark:text-neutral-300 truncate max-w-full">
            {myStories.length > 0 ? 'Your status' : 'Add status'}
          </span>
        </div>

        {/* Contacts / Readers Stories */}
        {authorGroups
          .filter((g) => g.authorUid !== profile.uid)
          .map((group) => {
            const isOnline = onlineUids.has(group.authorUid);
            return (
              <button
                key={group.authorUid}
                type="button"
                onClick={() => onOpenStory?.(group.authorUid)}
                className="flex flex-col items-center gap-1 shrink-0 w-14 group active:scale-95 transition-transform"
              >
                <div
                  className={`relative p-[2.5px] rounded-full ${
                    group.hasUnviewed
                      ? 'bg-gradient-to-tr from-yellow-400 via-amber-400 to-yellow-500 shadow-[0_0_12px_rgba(250,204,21,0.3)]'
                      : 'bg-yellow-400/55 dark:bg-yellow-400/45'
                  }`}
                >
                  <div
                    className="w-11 h-11 rounded-full flex items-center justify-center text-white text-sm font-semibold ring-2 ring-white dark:ring-[#0B0B0B]"
                    style={{ backgroundColor: group.authorAvatarColor }}
                  >
                    {group.authorDisplayName.slice(0, 1).toUpperCase()}
                  </div>
                  {isOnline && (
                    <span
                      aria-label="Online"
                      className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-yellow-400 ring-2 ring-white dark:ring-[#0B0B0B]"
                    />
                  )}
                </div>
                <span className="text-[10px] font-medium text-black dark:text-white truncate max-w-full">
                  {group.authorDisplayName.split(' ')[0]}
                </span>
              </button>
            );
          })}
      </div>
    </div>
  );
};

export const StoryOverlays: React.FC<StoryOverlaysProps> = ({
  profile,
  onlineUids,
  following,
  followers,
  threads,
  composerOpen,
  viewerTarget,
  onCloseComposer,
  onCloseViewer,
  onOpenProfile,
}) => {
  const [stories, setStories] = useState<StoryRecord[]>([]);
  const [creatorActivityMap, setCreatorActivityMap] = useState<Record<string, StoryActivity>>({});
  const [seenIds, setSeenIds] = useState<Set<string>>(() => new Set());
  const [likedIds, setLikedIds] = useState<Set<string>>(() => new Set());

  // Fullscreen Story Studio State
  const [composerKind, setComposerKind] = useState<StoryKind>('text');
  const [storyText, setStoryText] = useState('');
  const [showTextOnMedia, setShowTextOnMedia] = useState(false);
  const [themeId, setThemeId] = useState<string>('adaptive');
  const [themePickerOpen, setThemePickerOpen] = useState(false);
  const [fontStyle, setFontStyle] = useState<StoryFontStyle>('classic');
  const [textColor, setTextColor] = useState<string>('');
  const [textBgMode, setTextBgMode] = useState<StoryTextBgMode>('none');
  const [canvasLayout, setCanvasLayout] = useState<StoryCanvasLayout>('full');
  const [textTransform, setTextTransform] = useState<StoryOverlayTransform>({ x: 0, y: 0, scale: 1 });
  const [mediaTransform, setMediaTransform] = useState<StoryOverlayTransform>({ x: 0, y: 0, scale: 1 });
  const [activeLayer, setActiveLayer] = useState<'text' | 'media'>('text');
  const [editingTextBox, setEditingTextBox] = useState(false);
  const [isGesturing, setIsGesturing] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedPreviewUrl, setSelectedPreviewUrl] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [composerError, setComposerError] = useState<string | null>(null);

  // Pre-post Audience Selector State (Everyone vs Friends Only selected @handles)
  const [audienceSheetOpen, setAudienceSheetOpen] = useState(false);
  const [storyVisibility, setStoryVisibility] = useState<StoryVisibility>('everyone');
  const [selectedAllowedUids, setSelectedAllowedUids] = useState<Set<string>>(() => new Set());
  const [audienceSearch, setAudienceSearch] = useState('');
  const [remoteAudienceProfiles, setRemoteAudienceProfiles] = useState<HandleProfile[]>([]);
  const [searchingAudience, setSearchingAudience] = useState(false);

  // Fullscreen Story Viewer State
  const [viewerPos, setViewerPos] = useState<{ authorUid: string; index: number } | null>(null);
  const [viewerSyncing, setViewerSyncing] = useState(false);
  const [viewerMediaSrc, setViewerMediaSrc] = useState<string | null>(null);
  const [insightsOpen, setInsightsOpen] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const textTransformRef = useRef(textTransform);
  textTransformRef.current = textTransform;
  const mediaTransformRef = useRef(mediaTransform);
  mediaTransformRef.current = mediaTransform;

  const gestureRef = useRef<{
    target: 'text' | 'media';
    pointers: Map<number, { x: number; y: number }>;
    mode: 'drag' | 'pinch' | null;
    startCenter: { x: number; y: number };
    startDist: number;
    orig: StoryOverlayTransform;
    moved: boolean;
  }>({
    target: 'text',
    pointers: new Map(),
    mode: null,
    startCenter: { x: 0, y: 0 },
    startDist: 1,
    orig: { x: 0, y: 0, scale: 1 },
    moved: false,
  });

  const viewerSwipeRef = useRef<{ x: number; y: number } | null>(null);
  const imageFileInputRef = useRef<HTMLInputElement>(null);
  const videoFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return subscribeStories(
      profile.uid,
      setStories,
      setCreatorActivityMap,
      ({ seen, liked }) => {
        setSeenIds(seen);
        setLikedIds(liked);
      }
    );
  }, [profile.uid]);

  useEffect(() => {
    return () => {
      if (selectedPreviewUrl) URL.revokeObjectURL(selectedPreviewUrl);
    };
  }, [selectedPreviewUrl]);

  // Reset composer fields when Story Studio opens
  useEffect(() => {
    if (!composerOpen) {
      setAudienceSheetOpen(false);
      return;
    }
    setComposerKind('text');
    setComposerError(null);
    setStoryText('');
    setShowTextOnMedia(false);
    setThemeId('adaptive');
    setThemePickerOpen(false);
    setFontStyle('classic');
    setTextColor('');
    setTextBgMode('none');
    setCanvasLayout('full');
    setTextTransform({ x: 0, y: 0, scale: 1 });
    setMediaTransform({ x: 0, y: 0, scale: 1 });
    setActiveLayer('text');
    setEditingTextBox(true);
    setSelectedFile(null);
    setSelectedPreviewUrl(null);
    setAudienceSheetOpen(false);
    setStoryVisibility('everyone');
    setSelectedAllowedUids(new Set());
    setAudienceSearch('');
  }, [composerOpen]);

  // Live @handle search for Friends Only picker
  useEffect(() => {
    if (!audienceSheetOpen || storyVisibility !== 'selected') return;
    let cancelled = false;
    setSearchingAudience(true);
    const timer = window.setTimeout(async () => {
      try {
        const list = await searchHandlesByPrefix(audienceSearch);
        if (!cancelled) {
          setRemoteAudienceProfiles(list.filter((u) => u.uid !== profile.uid));
        }
      } catch {
        if (!cancelled) setRemoteAudienceProfiles([]);
      } finally {
        if (!cancelled) setSearchingAudience(false);
      }
    }, 200);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [audienceSheetOpen, storyVisibility, audienceSearch, profile.uid]);

  const { authorGroups } = useMemo(
    () => buildAuthorGroups(stories, profile, seenIds),
    [stories, profile, seenIds]
  );

  // Sync viewerTarget -> viewerPos + trigger fresh cloud sync
  useEffect(() => {
    if (!viewerTarget) {
      setViewerPos(null);
      setViewerSyncing(false);
      return;
    }
    let cancelled = false;
    setViewerSyncing(true);
    void syncStoriesFromCloud(profile.uid).finally(() => {
      if (!cancelled) setViewerSyncing(false);
    });
    const group = authorGroups.find((g) => g.authorUid === viewerTarget.authorUid);
    const firstUnviewed = group ? group.stories.findIndex((s) => !seenIds.has(s.id)) : 0;
    setViewerPos({
      authorUid: viewerTarget.authorUid,
      index: firstUnviewed >= 0 ? firstUnviewed : 0,
    });
    return () => {
      cancelled = true;
    };
    // Only reset position when caller issues a new viewerTarget
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewerTarget]);

  const activeGroupIndex = useMemo(() => {
    if (!viewerPos) return -1;
    return authorGroups.findIndex((g) => g.authorUid === viewerPos.authorUid);
  }, [authorGroups, viewerPos]);

  const activeGroup = activeGroupIndex >= 0 ? authorGroups[activeGroupIndex] : null;
  const currentStory =
    activeGroup && viewerPos
      ? activeGroup.stories[Math.min(viewerPos.index, activeGroup.stories.length - 1)] || null
      : null;

  useEffect(() => {
    if (!currentStory) {
      setViewerMediaSrc(null);
      setInsightsOpen(false);
      return;
    }

    if (currentStory.authorUid === profile.uid) {
      void syncCreatorActivityForStory(currentStory.id, profile.uid);
    } else {
      void recordStoryView(currentStory, profile);
    }

    if (currentStory.kind === 'text') {
      setViewerMediaSrc(null);
      return;
    }

    let cancelled = false;
    setViewerMediaSrc(currentStory.remoteUrl || null);

    const loadMedia = async () => {
      if (currentStory.mediaId) {
        const local = await getChatMediaLocal(currentStory.mediaId);
        if (!cancelled && local?.dataUrl) {
          setViewerMediaSrc(local.dataUrl);
          return;
        }
      }
      if (!cancelled && currentStory.remoteUrl) {
        setViewerMediaSrc(currentStory.remoteUrl);
      }
    };
    void loadMedia();

    return () => {
      cancelled = true;
    };
  }, [currentStory?.id, profile]);

  const closeViewer = () => {
    setViewerPos(null);
    onCloseViewer();
  };

  const goNextSlide = () => {
    if (!activeGroup || !viewerPos) {
      closeViewer();
      return;
    }
    if (viewerPos.index + 1 < activeGroup.stories.length) {
      setViewerPos({ authorUid: activeGroup.authorUid, index: viewerPos.index + 1 });
      return;
    }
    const nextGroup = authorGroups[activeGroupIndex + 1];
    if (nextGroup) {
      setViewerPos({ authorUid: nextGroup.authorUid, index: 0 });
    }
  };

  const goPrevSlide = () => {
    if (!activeGroup || !viewerPos) return;
    if (viewerPos.index > 0) {
      setViewerPos({ authorUid: activeGroup.authorUid, index: viewerPos.index - 1 });
      return;
    }
    const prevGroup = authorGroups[activeGroupIndex - 1];
    if (prevGroup) {
      setViewerPos({
        authorUid: prevGroup.authorUid,
        index: Math.max(0, prevGroup.stories.length - 1),
      });
    }
  };

  const audienceCandidates = useMemo(() => {
    const map = new Map<string, HandleProfile & { tag?: string }>();
    const followingSet = new Set(following.map((f) => f.followingUid));

    for (const f of following) {
      if (f.followingUid === profile.uid) continue;
      map.set(f.followingUid, {
        uid: f.followingUid,
        handle: f.followingHandle,
        displayName: f.followingDisplayName,
        avatarColor: f.followingAvatarColor,
        bio: '',
        tag: 'Following',
      });
    }
    for (const f of followers) {
      if (f.followerUid === profile.uid) continue;
      const existing = map.get(f.followerUid);
      if (existing) {
        existing.tag = followingSet.has(f.followerUid) ? 'Mutual friend' : 'Follower';
      } else {
        map.set(f.followerUid, {
          uid: f.followerUid,
          handle: f.followerHandle,
          displayName: f.followerDisplayName,
          avatarColor: f.followerAvatarColor,
          bio: '',
          tag: 'Follower',
        });
      }
    }
    for (const t of threads) {
      if (t.uidA === t.uidB) continue;
      const isMeA = t.uidA === profile.uid;
      const uid = isMeA ? t.uidB : t.uidA;
      if (!uid || uid === profile.uid || map.has(uid)) continue;
      map.set(uid, {
        uid,
        handle: isMeA ? t.handleB : t.handleA,
        displayName: isMeA ? t.displayNameB : t.displayNameA,
        avatarColor: isMeA ? t.avatarColorB : t.avatarColorA,
        bio: '',
        tag: 'Chat',
      });
    }
    for (const u of remoteAudienceProfiles) {
      if (!u.uid || u.uid === profile.uid || map.has(u.uid)) continue;
      map.set(u.uid, u);
    }

    const q = normalizeHandle(audienceSearch);
    const list = Array.from(map.values());
    if (!q) return list;
    return list.filter(
      (u) => u.handle.toLowerCase().includes(q) || u.displayName.toLowerCase().includes(q)
    );
  }, [following, followers, threads, remoteAudienceProfiles, audienceSearch, profile.uid]);

  const toggleAllowedUid = (uid: string) => {
    setSelectedAllowedUids((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  };

  const handleFileChosen = (e: React.ChangeEvent<HTMLInputElement>, kind: 'image' | 'video') => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (selectedPreviewUrl) URL.revokeObjectURL(selectedPreviewUrl);
    setComposerKind(kind);
    setSelectedFile(file);
    setSelectedPreviewUrl(URL.createObjectURL(file));
    setMediaTransform({ x: 0, y: 0, scale: 1 });
    setActiveLayer('media');
    setTextColor('#FFFFFF');
    setEditingTextBox(false);
    setThemePickerOpen(false);
    setComposerError(null);
  };

  const getPointerMetrics = (pts: Map<number, { x: number; y: number }>) => {
    const arr = Array.from(pts.values());
    if (arr.length === 1) {
      return { center: arr[0], dist: 1 };
    }
    const cx = (arr[0].x + arr[1].x) / 2;
    const cy = (arr[0].y + arr[1].y) / 2;
    const dist = Math.max(12, Math.hypot(arr[1].x - arr[0].x, arr[1].y - arr[0].y));
    return { center: { x: cx, y: cy }, dist };
  };

  const handleStagePointerDown = (
    target: 'text' | 'media',
    e: React.PointerEvent<HTMLElement>
  ) => {
    e.stopPropagation();
    setThemePickerOpen(false);
    const g = gestureRef.current;

    if (g.pointers.size === 0) {
      g.target = target;
      g.moved = false;
      setActiveLayer(target);
    }
    g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore unsupported capture
    }

    const { center, dist } = getPointerMetrics(g.pointers);
    g.mode = g.pointers.size >= 2 ? 'pinch' : 'drag';
    g.startCenter = center;
    g.startDist = dist;
    g.orig =
      g.target === 'text'
        ? { ...textTransformRef.current }
        : { ...mediaTransformRef.current };
    setIsGesturing(true);
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const g = gestureRef.current;
    const stage = stageRef.current;
    if (!g.pointers.has(e.pointerId) || !stage) return;

    g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const rect = stage.getBoundingClientRect();
    const { center, dist } = getPointerMetrics(g.pointers);
    const dx = center.x - g.startCenter.x;
    const dy = center.y - g.startCenter.y;

    if (Math.hypot(dx, dy) > 4 || Math.abs(dist - g.startDist) > 4) {
      g.moved = true;
    }

    const dxPct = (dx / Math.max(240, rect.width)) * 100;
    const dyPct = (dy / Math.max(320, rect.height)) * 100;
    let nx = clamp(g.orig.x + dxPct, -46, 46);
    let ny = clamp(g.orig.y + dyPct, -46, 46);

    if (Math.abs(nx) < 1.6) nx = 0;
    if (Math.abs(ny) < 1.6) ny = 0;

    let nextScale = g.orig.scale;
    if (g.pointers.size >= 2 && g.startDist > 0) {
      nextScale = clamp(g.orig.scale * (dist / g.startDist), 0.4, 3.5);
    }

    const nextTransform: StoryOverlayTransform = { x: nx, y: ny, scale: nextScale };
    if (g.target === 'text') {
      setTextTransform(nextTransform);
    } else {
      setMediaTransform(nextTransform);
    }
  };

  const handleStagePointerUp = (
    target: 'text' | 'media',
    e: React.PointerEvent<HTMLElement>
  ) => {
    const g = gestureRef.current;
    g.pointers.delete(e.pointerId);

    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }

    if (g.pointers.size === 1) {
      const { center, dist } = getPointerMetrics(g.pointers);
      g.mode = 'drag';
      g.startCenter = center;
      g.startDist = dist;
      g.orig =
        g.target === 'text'
          ? { ...textTransformRef.current }
          : { ...mediaTransformRef.current };
      return;
    }

    setIsGesturing(false);
    g.mode = null;

    if (!g.moved) {
      if (target === 'text') {
        setEditingTextBox(true);
      } else {
        setEditingTextBox(false);
      }
    }
  };

  const handleStageWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (editingTextBox || audienceSheetOpen) return;
    const factor = clamp(1 - e.deltaY * 0.0022, 0.85, 1.15);
    if (activeLayer === 'text' && (composerKind === 'text' || showTextOnMedia)) {
      setTextTransform((prev) => ({
        ...prev,
        scale: clamp(prev.scale * factor, 0.4, 3.5),
      }));
    } else if (composerKind !== 'text' && selectedPreviewUrl) {
      setMediaTransform((prev) => ({
        ...prev,
        scale: clamp(prev.scale * factor, 0.4, 3.5),
      }));
    }
  };

  const cycleTextBgMode = () => {
    setTextBgMode((prev) =>
      prev === 'none' ? 'solid' : prev === 'solid' ? 'translucent' : 'none'
    );
  };

  const cycleLayout = () => {
    setCanvasLayout((prev) =>
      prev === 'full' ? 'framed' : prev === 'framed' ? 'polaroid' : 'full'
    );
  };

  const hasCustomTransform =
    Math.abs(textTransform.x) > 0.5 ||
    Math.abs(textTransform.y - (composerKind === 'text' ? 0 : 22)) > 0.5 ||
    Math.abs(textTransform.scale - 1) > 0.02 ||
    Math.abs(mediaTransform.x) > 0.5 ||
    Math.abs(mediaTransform.y) > 0.5 ||
    Math.abs(mediaTransform.scale - 1) > 0.02;

  const handleRequestShare = () => {
    setComposerError(null);
    if (composerKind === 'text' && !storyText.trim()) {
      setComposerError('Write something for your status.');
      return;
    }
    if (composerKind !== 'text' && !selectedFile) {
      setComposerError(`Please pick a ${composerKind} first.`);
      return;
    }
    setEditingTextBox(false);
    setThemePickerOpen(false);
    setAudienceSheetOpen(true);
  };

  const handlePublishStory = async () => {
    if (publishing) return;
    if (storyVisibility === 'selected' && selectedAllowedUids.size === 0) {
      setComposerError('Select at least one @handle for Friends Only.');
      return;
    }

    setComposerError(null);
    setPublishing(true);
    try {
      const allowedUids =
        storyVisibility === 'selected' ? Array.from(selectedAllowedUids) : undefined;

      if (composerKind === 'text') {
        await publishTextStory({
          profile,
          text: storyText,
          themeId,
          fontStyle,
          textColor: textColor || undefined,
          textBgMode,
          canvasLayout,
          textTransform,
          visibility: storyVisibility,
          allowedUids,
        });
      } else {
        if (!selectedFile) {
          setComposerError(`Please pick a ${composerKind} first.`);
          setPublishing(false);
          return;
        }
        await publishMediaStory({
          profile,
          file: selectedFile,
          kind: composerKind,
          caption: showTextOnMedia ? storyText : undefined,
          themeId,
          fontStyle,
          textColor: textColor || undefined,
          textBgMode,
          canvasLayout,
          textTransform,
          mediaTransform,
          visibility: storyVisibility,
          allowedUids,
        });
      }
      setAudienceSheetOpen(false);
      if (selectedPreviewUrl) URL.revokeObjectURL(selectedPreviewUrl);
      setSelectedFile(null);
      setSelectedPreviewUrl(null);
      setStoryText('');
      onCloseComposer();
    } catch (err) {
      setComposerError(err instanceof Error ? err.message : 'Could not publish status.');
    } finally {
      setPublishing(false);
    }
  };

  const isCreator = Boolean(currentStory && currentStory.authorUid === profile.uid);
  const creatorActivity = useMemo(() => {
    if (!currentStory || !isCreator) return null;
    return (
      creatorActivityMap[currentStory.id] ||
      getStoryActivityForCreator(currentStory, profile.uid) || {
        views: [],
        likes: [],
      }
    );
  }, [currentStory, isCreator, creatorActivityMap, profile.uid]);

  const likedByMe = currentStory ? likedIds.has(currentStory.id) : false;

  const composerTheme = getStoryTheme(themeId);
  const studioTextVisual = getTextBoxStyles(
    textBgMode,
    textColor,
    fontStyle,
    themeId,
    composerKind
  );
  const controlPillClass =
    composerKind === 'text' && themeId === 'adaptive'
      ? 'bg-black/8 dark:bg-white/15 text-black dark:text-white border-black/10 dark:border-white/15'
      : composerKind === 'text' && (themeId === 'paper' || themeId === 'amber')
        ? 'bg-black/10 text-black border-black/15'
        : 'bg-black/45 text-white border-white/20';

  return (
    <>
      {/* FULLSCREEN STORY STUDIO (GESTURE-FIRST + PRE-POST AUDIENCE PICKER) */}
      {composerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create full screen status"
          className={`fixed inset-0 h-[100dvh] z-[80] flex flex-col justify-between overflow-hidden select-none animate-folio-enter ${
            composerKind === 'text' ? composerTheme.gradientClass : 'bg-black'
          }`}
        >
          <input
            ref={imageFileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => handleFileChosen(e, 'image')}
          />
          <input
            ref={videoFileInputRef}
            type="file"
            accept="video/*"
            className="hidden"
            onChange={(e) => handleFileChosen(e, 'video')}
          />

          {/* Interactive Gesture Stage */}
          <div
            ref={stageRef}
            onWheel={handleStageWheel}
            onPointerDown={(e) => {
              if (gestureRef.current.pointers.size > 0) {
                handleStagePointerDown(gestureRef.current.target, e);
              } else if (composerKind !== 'text' && selectedPreviewUrl) {
                handleStagePointerDown('media', e);
              } else {
                setThemePickerOpen(false);
                setEditingTextBox(false);
              }
            }}
            onPointerMove={handleStagePointerMove}
            onPointerUp={(e) => handleStagePointerUp('media', e)}
            onPointerCancel={(e) => handleStagePointerUp('media', e)}
            className={`absolute inset-0 overflow-hidden touch-none flex items-center justify-center ${
              composerKind === 'text' || canvasLayout === 'full' ? '' : composerTheme.gradientClass
            }`}
          >
            {/* Center Snap Guides */}
            {isGesturing && (
              <>
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-y-0 left-1/2 w-px transition-opacity ${
                    Math.abs((activeLayer === 'text' ? textTransform : mediaTransform).x) < 1.5
                      ? 'bg-yellow-400/70 opacity-100'
                      : 'opacity-0'
                  }`}
                />
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-x-0 top-1/2 h-px transition-opacity ${
                    Math.abs((activeLayer === 'text' ? textTransform : mediaTransform).y) < 1.5
                      ? 'bg-yellow-400/70 opacity-100'
                      : 'opacity-0'
                  }`}
                />
              </>
            )}

            {/* Photo / Video Layer */}
            {composerKind !== 'text' && (
              <div
                style={{
                  transform: `translate3d(${mediaTransform.x}%, ${mediaTransform.y}%, 0) scale(${mediaTransform.scale})`,
                }}
                className={`relative flex items-center justify-center ${
                  selectedPreviewUrl ? 'cursor-grab active:cursor-grabbing' : ''
                } ${
                  canvasLayout === 'full'
                    ? 'w-full h-full'
                    : canvasLayout === 'framed'
                      ? 'w-[86%] max-w-md aspect-[9/14] rounded-3xl overflow-hidden shadow-2xl border border-white/25 bg-black'
                      : 'w-[80%] max-w-sm bg-white p-3 pb-10 rounded-2xl shadow-2xl'
                }`}
              >
                {!selectedPreviewUrl ? (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (composerKind === 'image') imageFileInputRef.current?.click();
                      else videoFileInputRef.current?.click();
                    }}
                    className="px-5 py-3 rounded-full bg-white/15 backdrop-blur-md border border-white/25 text-xs font-semibold text-white flex items-center gap-2 shadow-xl active:scale-95 transition-transform"
                  >
                    {composerKind === 'image' ? (
                      <ImageIcon className="w-4 h-4" />
                    ) : (
                      <Video className="w-4 h-4" />
                    )}
                    <span>Choose {composerKind}</span>
                  </button>
                ) : composerKind === 'image' ? (
                  <img
                    src={selectedPreviewUrl}
                    alt="Story preview"
                    draggable={false}
                    className={`pointer-events-none select-none ${
                      canvasLayout === 'full'
                        ? 'w-full h-full object-contain'
                        : 'w-full h-full object-cover rounded-xl'
                    }`}
                  />
                ) : (
                  <video
                    src={selectedPreviewUrl}
                    autoPlay
                    loop
                    muted
                    playsInline
                    className={`pointer-events-none select-none ${
                      canvasLayout === 'full'
                        ? 'w-full h-full object-contain'
                        : 'w-full h-full object-cover rounded-xl'
                    }`}
                  />
                )}
              </div>
            )}

            {/* Draggable & Pinchable Text Layer */}
            {(composerKind === 'text' || showTextOnMedia) && (
              <div
                onPointerDown={(e) => handleStagePointerDown('text', e)}
                onPointerMove={handleStagePointerMove}
                onPointerUp={(e) => handleStagePointerUp('text', e)}
                onPointerCancel={(e) => handleStagePointerUp('text', e)}
                style={{
                  transform: `translate3d(${textTransform.x}%, ${textTransform.y}%, 0) scale(${textTransform.scale})`,
                }}
                className="absolute z-20 max-w-[84%] touch-none cursor-grab active:cursor-grabbing"
              >
                <div
                  style={studioTextVisual.style}
                  className={`px-4 py-2.5 rounded-2xl text-center transition-colors ${getFontClass(
                    fontStyle
                  )} ${studioTextVisual.inkClass} ${
                    textBgMode === 'solid' && studioTextVisual.inkClass
                      ? 'bg-neutral-950 dark:bg-white'
                      : textBgMode === 'translucent' && studioTextVisual.inkClass
                        ? 'bg-black/10 dark:bg-white/15 backdrop-blur-md'
                        : ''
                  }`}
                >
                  {editingTextBox ? (
                    <textarea
                      autoFocus
                      value={storyText}
                      onChange={(e) => setStoryText(e.target.value)}
                      onPointerDown={(e) => e.stopPropagation()}
                      maxLength={280}
                      rows={3}
                      placeholder="Type something…"
                      className="w-64 sm:w-80 bg-transparent resize-none text-center text-2xl sm:text-3xl leading-snug focus:outline-none placeholder:opacity-45"
                    />
                  ) : (
                    <p className="text-2xl sm:text-3xl leading-snug break-words whitespace-pre-wrap min-w-[120px]">
                      {storyText.trim() || 'Tap to type'}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Minimal Top Controls */}
          <div className="relative z-30 px-3.5 pt-[max(0.85rem,env(safe-area-inset-top))] flex items-center justify-between gap-2 pointer-events-none">
            <button
              type="button"
              onClick={onCloseComposer}
              aria-label="Close status studio"
              className={`pointer-events-auto w-9 h-9 rounded-full backdrop-blur-md border flex items-center justify-center active:scale-95 transition-transform ${controlPillClass}`}
            >
              <X className="w-4 h-4" />
            </button>

            <div className="pointer-events-auto flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  if (composerKind === 'text') {
                    setEditingTextBox((v) => !v);
                    setActiveLayer('text');
                  } else {
                    setShowTextOnMedia((v) => {
                      const next = !v;
                      setEditingTextBox(next);
                      setActiveLayer(next ? 'text' : 'media');
                      return next;
                    });
                  }
                }}
                aria-label="Text tool"
                className={`h-9 px-3 rounded-full backdrop-blur-md border text-xs font-bold flex items-center justify-center active:scale-95 transition-all ${
                  (composerKind === 'text' && editingTextBox) || showTextOnMedia
                    ? 'bg-yellow-400 border-yellow-300 text-black'
                    : controlPillClass
                }`}
              >
                Aa
              </button>

              {composerKind !== 'text' && (
                <button
                  type="button"
                  onClick={cycleLayout}
                  aria-label="Switch layout"
                  className={`h-9 w-9 rounded-full backdrop-blur-md border flex items-center justify-center active:scale-95 transition-transform ${controlPillClass}`}
                >
                  <Layers className="w-4 h-4" />
                </button>
              )}

              {(composerKind === 'text' || canvasLayout !== 'full') && (
                <button
                  type="button"
                  onClick={() => setThemePickerOpen((v) => !v)}
                  aria-label="Background theme"
                  className={`h-9 w-9 rounded-full backdrop-blur-md border flex items-center justify-center active:scale-95 transition-transform ${controlPillClass}`}
                >
                  <Palette className="w-4 h-4" />
                </button>
              )}

              {hasCustomTransform && (
                <button
                  type="button"
                  onClick={() => {
                    setTextTransform({ x: 0, y: composerKind === 'text' ? 0 : 22, scale: 1 });
                    setMediaTransform({ x: 0, y: 0, scale: 1 });
                  }}
                  aria-label="Reset position"
                  className={`h-9 w-9 rounded-full backdrop-blur-md border flex items-center justify-center active:scale-95 transition-transform ${controlPillClass}`}
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}

              {editingTextBox && (
                <button
                  type="button"
                  onClick={() => setEditingTextBox(false)}
                  aria-label="Done typing"
                  className="h-9 px-3 rounded-full bg-yellow-400 text-black text-xs font-semibold flex items-center gap-1 shadow-md active:scale-95 transition-transform"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Done</span>
                </button>
              )}
            </div>
          </div>

          {/* Popover Theme Swatches */}
          {themePickerOpen && (
            <div className="relative z-30 mx-auto mt-2 px-3 py-2 rounded-full bg-black/65 backdrop-blur-md border border-white/15 flex items-center gap-2 pointer-events-auto animate-folio-enter">
              {STORY_THEMES.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setThemeId(preset.id);
                    if (composerKind === 'text' && preset.id === 'adaptive') {
                      setTextColor('');
                    }
                    setThemePickerOpen(false);
                  }}
                  aria-label={`${preset.label} background`}
                  className={`w-6 h-6 rounded-full border border-white/40 transition-transform ${
                    themeId === preset.id ? 'scale-125 ring-2 ring-yellow-400' : ''
                  }`}
                  style={{
                    background:
                      preset.id === 'adaptive'
                        ? 'linear-gradient(135deg, #ffffff 50%, #0b0b0b 50%)'
                        : preset.swatchHex,
                  }}
                />
              ))}
            </div>
          )}

          {/* Minimal Bottom Dock */}
          <div className="relative z-30 px-3.5 pb-[max(0.95rem,env(safe-area-inset-bottom))] space-y-2.5 pointer-events-none mt-auto">
            {composerError && !audienceSheetOpen && (
              <div className="mx-auto w-fit px-3.5 py-1.5 rounded-full bg-red-500/90 text-white text-xs font-medium pointer-events-auto">
                {composerError}
              </div>
            )}

            {editingTextBox && (composerKind === 'text' || showTextOnMedia) && (
              <div className="pointer-events-auto max-w-md mx-auto bg-black/55 backdrop-blur-md border border-white/15 rounded-2xl px-2.5 py-2 space-y-2 animate-folio-enter">
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  <button
                    type="button"
                    onClick={cycleTextBgMode}
                    aria-label="Toggle text highlight"
                    className={`h-7 px-2.5 rounded-full text-[11px] font-bold shrink-0 border transition-colors ${
                      textBgMode !== 'none'
                        ? 'bg-white text-black border-white'
                        : 'bg-white/10 text-white border-white/25'
                    }`}
                  >
                    {textBgMode === 'none' ? 'A' : textBgMode === 'solid' ? 'A■' : 'A▒'}
                  </button>

                  {FONT_OPTIONS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFontStyle(f.id)}
                      className={`h-7 px-2.5 rounded-full text-[11px] shrink-0 transition-colors ${f.sampleClass} ${
                        fontStyle === f.id
                          ? 'bg-yellow-400 text-black'
                          : 'bg-white/12 text-white/90 hover:bg-white/20'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2 px-0.5 overflow-x-auto no-scrollbar">
                  {TEXT_COLORS.map((c) => (
                    <button
                      key={c || 'auto'}
                      type="button"
                      onClick={() => setTextColor(c)}
                      aria-label={c ? `Text color ${c}` : 'Theme contrast color'}
                      className={`w-5 h-5 rounded-full border border-white/40 shrink-0 transition-transform ${
                        textColor === c ? 'scale-125 ring-2 ring-yellow-400' : ''
                      }`}
                      style={{
                        background: c || 'linear-gradient(135deg, #111111 50%, #ffffff 50%)',
                      }}
                    />
                  ))}
                </div>
              </div>
            )}

            <div className="pointer-events-auto max-w-md mx-auto flex items-center justify-between gap-2">
              <div
                className={`flex items-center gap-1 backdrop-blur-md border rounded-full p-1 ${controlPillClass}`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setComposerKind('text');
                    setActiveLayer('text');
                    setEditingTextBox(true);
                    if (!textColor) setTextColor('');
                  }}
                  aria-label="Text story"
                  className={`h-8 px-2.5 rounded-full text-[11px] font-semibold flex items-center gap-1 transition-colors ${
                    composerKind === 'text' ? 'bg-yellow-400 text-black' : ''
                  }`}
                >
                  <Type className="w-3.5 h-3.5" />
                  <span>Text</span>
                </button>
                <button
                  type="button"
                  onClick={() => imageFileInputRef.current?.click()}
                  aria-label="Photo story"
                  className={`h-8 px-2.5 rounded-full text-[11px] font-semibold flex items-center gap-1 transition-colors ${
                    composerKind === 'image' ? 'bg-yellow-400 text-black' : ''
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Photo</span>
                </button>
                <button
                  type="button"
                  onClick={() => videoFileInputRef.current?.click()}
                  aria-label="Video story"
                  className={`h-8 px-2.5 rounded-full text-[11px] font-semibold flex items-center gap-1 transition-colors ${
                    composerKind === 'video' ? 'bg-yellow-400 text-black' : ''
                  }`}
                >
                  <Video className="w-3.5 h-3.5" />
                  <span>Video</span>
                </button>
              </div>

              <button
                type="button"
                disabled={publishing}
                onClick={handleRequestShare}
                className="folio-glass-yellow h-10 px-5 rounded-full text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 shadow-xl active:scale-95 transition-transform disabled:opacity-50"
              >
                <span>Share</span>
              </button>
            </div>
          </div>

          {/* Pre-Post Audience Picker Sheet (Everyone vs Friends Only Selected @handles) */}
          {audienceSheetOpen && (
            <div
              onClick={() => {
                if (!publishing) setAudienceSheetOpen(false);
              }}
              className="fixed inset-0 z-40 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 animate-folio-enter"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="folio-glass w-full max-w-md rounded-3xl max-h-[82dvh] flex flex-col overflow-hidden text-black dark:text-white shadow-2xl"
              >
                <div className="px-4 py-3.5 flex items-center justify-between border-b border-black/5 dark:border-white/10">
                  <div>
                    <h3 className="text-sm font-semibold">Who can see this status?</h3>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Choose everyone or specific @handles
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={publishing}
                    onClick={() => setAudienceSheetOpen(false)}
                    aria-label="Close audience selector"
                    className="w-8 h-8 rounded-full flex items-center justify-center text-neutral-500 hover:text-black dark:hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-3.5 space-y-2.5 overflow-y-auto flex-1">
                  {/* Everyone Option */}
                  <button
                    type="button"
                    onClick={() => {
                      setStoryVisibility('everyone');
                      setComposerError(null);
                    }}
                    className={`w-full text-left p-3 rounded-2xl border transition-all flex items-center gap-3 active:scale-[0.99] ${
                      storyVisibility === 'everyone'
                        ? 'border-yellow-400 bg-yellow-400/12 dark:bg-yellow-400/10'
                        : 'border-black/8 dark:border-white/10 hover:bg-black/5 dark:hover:bg-white/5'
                    }`}
                  >
                    <div className="w-9 h-9 rounded-full bg-black/8 dark:bg-white/10 flex items-center justify-center shrink-0">
                      <Globe className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs sm:text-sm font-semibold">Everyone</p>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                        Visible to anyone on Folio
                      </p>
                    </div>
                    <span
                      className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                        storyVisibility === 'everyone'
                          ? 'bg-yellow-400 border-yellow-400 text-black'
                          : 'border-neutral-400/50'
                      }`}
                    >
                      {storyVisibility === 'everyone' && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
                  </button>

                  {/* Friends Only Option */}
                  <button
                    type="button"
                    onClick={() => {
                      setStoryVisibility('selected');
                      setComposerError(null);
                    }}
                    className={`w-full text-left p-3 rounded-2xl border transition-all flex items-center gap-3 active:scale-[0.99] ${
                      storyVisibility === 'selected'
                        ? 'border-yellow-400 bg-yellow-400/12 dark:bg-yellow-400/10'
                        : 'border-black/8 dark:border-white/10 hover:bg-black/5 dark:hover:bg-white/5'
                    }`}
                  >
                    <div className="w-9 h-9 rounded-full bg-black/8 dark:bg-white/10 flex items-center justify-center shrink-0">
                      <Lock className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs sm:text-sm font-semibold">Friends Only</p>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                        {selectedAllowedUids.size > 0
                          ? `Only ${selectedAllowedUids.size} selected @handle${
                              selectedAllowedUids.size === 1 ? '' : 's'
                            } can view`
                          : 'Select @handles who can view'}
                      </p>
                    </div>
                    <span
                      className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                        storyVisibility === 'selected'
                          ? 'bg-yellow-400 border-yellow-400 text-black'
                          : 'border-neutral-400/50'
                      }`}
                    >
                      {storyVisibility === 'selected' && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
                  </button>

                  {/* @handle Selector List */}
                  {storyVisibility === 'selected' && (
                    <div className="pt-1 space-y-2">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={audienceSearch}
                          onChange={(e) => setAudienceSearch(e.target.value)}
                          placeholder="Search @handle to select…"
                          className="folio-glass-subtle w-full rounded-full pl-9 pr-8 py-2 text-xs text-black dark:text-white placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-yellow-400/60"
                        />
                        {searchingAudience && (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-neutral-400 absolute right-3 top-1/2 -translate-y-1/2" />
                        )}
                      </div>

                      <div className="max-h-52 overflow-y-auto space-y-1 pr-0.5">
                        {audienceCandidates.length === 0 ? (
                          <p className="text-xs text-neutral-500 dark:text-neutral-400 text-center py-5">
                            No matching @handles found.
                          </p>
                        ) : (
                          audienceCandidates.map((person) => {
                            const checked = selectedAllowedUids.has(person.uid);
                            return (
                              <button
                                key={person.uid}
                                type="button"
                                onClick={() => toggleAllowedUid(person.uid)}
                                className={`w-full text-left px-2.5 py-2 rounded-2xl flex items-center justify-between gap-2.5 transition-colors ${
                                  checked
                                    ? 'bg-yellow-400/15 dark:bg-yellow-400/12'
                                    : 'hover:bg-black/5 dark:hover:bg-white/10'
                                }`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div
                                    className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-semibold shrink-0"
                                    style={{ backgroundColor: person.avatarColor }}
                                  >
                                    {person.displayName.slice(0, 1).toUpperCase()}
                                  </div>
                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold truncate">
                                      {person.displayName}
                                    </p>
                                    <p className="text-[10px] font-mono text-neutral-500 dark:text-neutral-400 truncate">
                                      @{person.handle}
                                      {person.tag ? ` · ${person.tag}` : ''}
                                    </p>
                                  </div>
                                </div>
                                <span
                                  className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                                    checked
                                      ? 'bg-yellow-400 border-yellow-400 text-black'
                                      : 'border-neutral-400/50'
                                  }`}
                                >
                                  {checked && <Check className="w-3 h-3 stroke-[3]" />}
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}

                  {composerError && (
                    <p className="text-xs text-red-600 dark:text-red-400 text-center">
                      {composerError}
                    </p>
                  )}
                </div>

                <div className="px-4 py-3 border-t border-black/5 dark:border-white/10 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={publishing}
                    onClick={() => setAudienceSheetOpen(false)}
                    className="folio-glass-pill px-4 py-2.5 rounded-full text-xs font-medium text-neutral-700 dark:text-neutral-200 active:scale-95 transition-transform"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={
                      publishing ||
                      (storyVisibility === 'selected' && selectedAllowedUids.size === 0)
                    }
                    onClick={() => void handlePublishStory()}
                    className="folio-glass-yellow px-5 py-2.5 rounded-full text-xs font-semibold flex items-center gap-1.5 shadow-lg active:scale-95 transition-transform disabled:opacity-45"
                  >
                    {publishing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {storyVisibility === 'selected'
                        ? `Post (${selectedAllowedUids.size})`
                        : 'Post to Everyone'}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Fullscreen Story Viewer (Stays open until user navigates/closes) */}
      {currentStory && activeGroup && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Status viewer"
          className={`fixed inset-0 h-[100dvh] z-[80] flex flex-col overflow-hidden select-none animate-folio-enter ${
            currentStory.kind === 'text'
              ? getStoryTheme(currentStory.themeId).gradientClass
              : 'bg-black'
          }`}
        >
          {/* Top Segments & Header */}
          <div className="relative z-20 shrink-0 px-3.5 pt-[max(0.75rem,env(safe-area-inset-top))] space-y-2.5">
            <div className="flex items-center gap-1">
              {activeGroup.stories.map((st, idx) => {
                const filled = idx <= (viewerPos?.index ?? 0);
                return (
                  <div
                    key={st.id}
                    className={`flex-1 h-[3px] rounded-full overflow-hidden ${
                      currentStory.kind === 'text' &&
                      (currentStory.themeId === 'adaptive' ||
                        currentStory.themeId === 'paper' ||
                        currentStory.themeId === 'amber')
                        ? 'bg-black/15 dark:bg-white/25'
                        : 'bg-white/25'
                    }`}
                  >
                    <div
                      className={`h-full ${
                        currentStory.kind === 'text' &&
                        (currentStory.themeId === 'adaptive' ||
                          currentStory.themeId === 'paper' ||
                          currentStory.themeId === 'amber')
                          ? 'bg-black dark:bg-white'
                          : 'bg-white'
                      }`}
                      style={{ width: filled ? '100%' : '0%' }}
                    />
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={isCreator || !onOpenProfile}
                onClick={() => {
                  if (isCreator || !onOpenProfile) return;
                  const targetProfile: HandleProfile = {
                    uid: currentStory.authorUid,
                    handle: currentStory.authorHandle,
                    displayName: currentStory.authorDisplayName,
                    avatarColor: currentStory.authorAvatarColor,
                    bio: '',
                  };
                  closeViewer();
                  onOpenProfile(targetProfile);
                }}
                className={`flex items-center gap-2.5 min-w-0 text-left ${
                  !isCreator && onOpenProfile ? 'active:opacity-75 cursor-pointer' : 'cursor-default'
                }`}
              >
                <div className="relative shrink-0 p-[2px] rounded-full bg-yellow-400">
                  <div
                    className="w-9 h-9 rounded-full flex items-center justify-center text-white text-xs font-semibold ring-2 ring-white dark:ring-black"
                    style={{ backgroundColor: currentStory.authorAvatarColor }}
                  >
                    {currentStory.authorDisplayName.slice(0, 1).toUpperCase()}
                  </div>
                  {onlineUids.has(currentStory.authorUid) && (
                    <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-yellow-400 ring-2 ring-white dark:ring-black" />
                  )}
                </div>
                <div
                  className={`min-w-0 ${
                    currentStory.kind === 'text' && currentStory.themeId === 'adaptive'
                      ? 'text-neutral-950 dark:text-white'
                      : currentStory.kind === 'text' &&
                          (currentStory.themeId === 'paper' || currentStory.themeId === 'amber')
                        ? 'text-neutral-950'
                        : 'text-white'
                  }`}
                >
                  <p className="text-xs font-semibold truncate">
                    {isCreator ? 'Your Status' : currentStory.authorDisplayName}
                  </p>
                  <p className="text-[10px] opacity-70 truncate flex items-center gap-1">
                    <span>
                      @{currentStory.authorHandle} · {formatStoryAgo(currentStory.createdAt)}
                    </span>
                    {isCreator && currentStory.visibility === 'selected' && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-black/20 text-[9px] font-medium">
                        <Lock className="w-2.5 h-2.5" />
                        {currentStory.allowedUids?.length || 0}
                      </span>
                    )}
                  </p>
                </div>
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                {isCreator && (
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteOwnStory(currentStory.id, profile.uid);
                      if (activeGroup.stories.length <= 1) {
                        closeViewer();
                      } else {
                        setViewerPos({
                          authorUid: activeGroup.authorUid,
                          index: Math.max(0, (viewerPos?.index || 0) - 1),
                        });
                      }
                    }}
                    aria-label="Delete status"
                    className="w-8 h-8 rounded-full bg-black/35 hover:bg-red-500/85 text-white flex items-center justify-center transition-colors backdrop-blur-md"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={closeViewer}
                  aria-label="Close status"
                  className="w-8 h-8 rounded-full bg-black/35 hover:bg-black/55 text-white flex items-center justify-center transition-colors backdrop-blur-md"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Story Stage */}
          <div
            onPointerDown={(e) => {
              viewerSwipeRef.current = { x: e.clientX, y: e.clientY };
            }}
            onPointerUp={(e) => {
              const start = viewerSwipeRef.current;
              viewerSwipeRef.current = null;
              if (!start) return;
              const dy = e.clientY - start.y;
              const dx = e.clientX - start.x;
              if (dy > 80 && Math.abs(dy) > Math.abs(dx)) {
                closeViewer();
              }
            }}
            className={`relative flex-1 min-h-0 flex items-center justify-center overflow-hidden ${
              currentStory.kind !== 'text' && (currentStory.canvasLayout || 'full') !== 'full'
                ? getStoryTheme(currentStory.themeId).gradientClass
                : ''
            }`}
          >
            {currentStory.kind !== 'text' && (
              <div
                style={{
                  transform: currentStory.mediaTransform
                    ? `translate3d(${currentStory.mediaTransform.x}%, ${currentStory.mediaTransform.y}%, 0) scale(${currentStory.mediaTransform.scale})`
                    : undefined,
                }}
                className={`relative flex items-center justify-center ${
                  (currentStory.canvasLayout || 'full') === 'full'
                    ? 'w-full h-full'
                    : currentStory.canvasLayout === 'framed'
                      ? 'w-[86%] max-w-md aspect-[9/14] rounded-3xl overflow-hidden shadow-2xl border border-white/25 bg-black'
                      : 'w-[80%] max-w-sm bg-white p-3 pb-10 rounded-2xl shadow-2xl'
                }`}
              >
                {!viewerMediaSrc ? (
                  <div className="flex flex-col items-center gap-2 text-white/75 text-xs">
                    <Loader2 className="w-6 h-6 animate-spin" />
                    <span>Loading status…</span>
                  </div>
                ) : currentStory.kind === 'image' ? (
                  <img
                    src={viewerMediaSrc}
                    alt={currentStory.text || 'Status photo'}
                    className={
                      (currentStory.canvasLayout || 'full') === 'full'
                        ? 'w-full h-full object-contain'
                        : 'w-full h-full object-cover rounded-xl'
                    }
                  />
                ) : (
                  <video
                    key={currentStory.id}
                    src={viewerMediaSrc}
                    autoPlay
                    loop
                    playsInline
                    className={
                      (currentStory.canvasLayout || 'full') === 'full'
                        ? 'w-full h-full object-contain'
                        : 'w-full h-full object-cover rounded-xl'
                    }
                  />
                )}
              </div>
            )}

            {/* Positioned Text Layer */}
            {currentStory.text &&
              (() => {
                const viewerTextVisual = getTextBoxStyles(
                  currentStory.textBgMode ??
                    (currentStory.kind === 'text' ? 'none' : 'translucent'),
                  currentStory.textColor,
                  currentStory.fontStyle,
                  currentStory.themeId,
                  currentStory.kind
                );
                return (
                  <div
                    style={{
                      transform: currentStory.textTransform
                        ? `translate3d(${currentStory.textTransform.x}%, ${currentStory.textTransform.y}%, 0) scale(${currentStory.textTransform.scale})`
                        : undefined,
                    }}
                    className="pointer-events-none absolute z-10 max-w-[84%]"
                  >
                    <div
                      style={viewerTextVisual.style}
                      className={`px-4 py-2.5 rounded-2xl text-center ${getFontClass(
                        currentStory.fontStyle
                      )} ${viewerTextVisual.inkClass} ${
                        currentStory.textBgMode === 'solid' && viewerTextVisual.inkClass
                          ? 'bg-neutral-950 dark:bg-white'
                          : currentStory.textBgMode === 'translucent' && viewerTextVisual.inkClass
                            ? 'bg-black/10 dark:bg-white/15 backdrop-blur-md'
                            : ''
                      }`}
                    >
                      <p className="text-2xl sm:text-3xl leading-snug break-words whitespace-pre-wrap">
                        {currentStory.text}
                      </p>
                    </div>
                  </div>
                );
              })()}

            {/* Tap Zones for Manual Slide Navigation */}
            <button
              type="button"
              onClick={goPrevSlide}
              aria-label="Previous status"
              className="absolute inset-y-0 left-0 w-[30%] z-10 focus:outline-none"
            />
            <button
              type="button"
              onClick={goNextSlide}
              aria-label="Next status"
              className="absolute inset-y-0 right-0 w-[30%] z-10 focus:outline-none"
            />

            <button
              type="button"
              onClick={goPrevSlide}
              aria-label="Previous"
              className="hidden sm:flex absolute left-4 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/30 hover:bg-black/50 text-white items-center justify-center backdrop-blur-md"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={goNextSlide}
              aria-label="Next"
              className="hidden sm:flex absolute right-4 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/30 hover:bg-black/50 text-white items-center justify-center backdrop-blur-md"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>

          {/* Bottom Bar: Always Shows Like Button; Creator Also Sees Private Views & Likes Pill */}
          <div className="relative z-20 shrink-0 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2 flex items-center justify-center gap-2.5">
            {isCreator && creatorActivity && (
              <button
                type="button"
                onClick={() => setInsightsOpen(true)}
                className="folio-glass-pill px-4 py-2 rounded-full flex items-center gap-4 text-xs font-semibold text-black dark:text-white active:scale-95 transition-transform"
              >
                <span className="flex items-center gap-1.5 tabular-nums">
                  <Eye className="w-4 h-4" />
                  <span>{creatorActivity.views.length} views</span>
                </span>
                <span className="flex items-center gap-1.5 tabular-nums">
                  <Heart className="w-4 h-4 text-rose-500 fill-rose-500" />
                  <span>{creatorActivity.likes.length} likes</span>
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void toggleStoryLike(currentStory, profile)}
              aria-label={likedByMe ? 'Unlike status' : 'Like status'}
              className={`px-5 py-2.5 rounded-full flex items-center gap-2 text-xs font-semibold backdrop-blur-md border transition-all active:scale-90 ${
                likedByMe
                  ? 'bg-rose-500 border-rose-400 text-white shadow-lg'
                  : 'bg-black/45 border-white/25 text-white hover:bg-black/60'
              }`}
            >
              <Heart className={`w-4 h-4 ${likedByMe ? 'fill-white' : ''}`} />
              <span>{likedByMe ? 'Liked' : 'Like'}</span>
            </button>
          </div>

          {/* Creator-Only Views & Likes Sheet */}
          {isCreator && creatorActivity && insightsOpen && (
            <div
              onClick={() => setInsightsOpen(false)}
              className="fixed inset-0 z-30 bg-black/55 backdrop-blur-sm flex items-end justify-center p-3 animate-folio-enter"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="folio-glass w-full max-w-md rounded-3xl max-h-[65vh] flex flex-col overflow-hidden text-black dark:text-white"
              >
                <div className="px-4 py-3 flex items-center justify-between border-b border-black/5 dark:border-white/10">
                  <div className="flex items-center gap-3 text-xs font-semibold">
                    <span className="flex items-center gap-1.5">
                      <Eye className="w-4 h-4" />
                      {creatorActivity.views.length} views
                    </span>
                    <span className="flex items-center gap-1.5">
                      <Heart className="w-4 h-4 text-rose-500 fill-rose-500" />
                      {creatorActivity.likes.length} likes
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setInsightsOpen(false)}
                    aria-label="Close insights"
                    className="w-7 h-7 rounded-full flex items-center justify-center text-neutral-500 hover:text-black dark:hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
                  {creatorActivity.views.length === 0 ? (
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 text-center py-8">
                      No views yet. Only you can see who viewed or liked your status.
                    </p>
                  ) : (
                    creatorActivity.views.map((viewer) => {
                      const alsoLiked = creatorActivity.likes.some((l) => l.uid === viewer.uid);
                      return (
                        <button
                          key={viewer.uid}
                          type="button"
                          onClick={() => {
                            if (!onOpenProfile) return;
                            closeViewer();
                            onOpenProfile({
                              uid: viewer.uid,
                              handle: viewer.handle,
                              displayName: viewer.displayName,
                              avatarColor: viewer.avatarColor,
                              bio: '',
                            });
                          }}
                          className="w-full text-left px-2.5 py-2 rounded-2xl hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-between gap-2 transition-colors"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="relative shrink-0">
                              <div
                                className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-semibold"
                                style={{ backgroundColor: viewer.avatarColor }}
                              >
                                {viewer.displayName.slice(0, 1).toUpperCase()}
                              </div>
                              {onlineUids.has(viewer.uid) && (
                                <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-yellow-400 ring-2 ring-white dark:ring-[#0B0B0B]" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-semibold truncate">{viewer.displayName}</p>
                              <p className="text-[10px] font-mono text-neutral-500 dark:text-neutral-400 truncate">
                                @{viewer.handle} · {formatStoryAgo(viewer.at)}
                              </p>
                            </div>
                          </div>
                          {alsoLiked && (
                            <Heart className="w-4 h-4 text-rose-500 fill-rose-500 shrink-0" />
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Safe Fallback if Viewer is Opening or Story Was Removed */}
      {viewerPos && !(currentStory && activeGroup) && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Loading status"
          className="fixed inset-0 h-[100dvh] z-[80] bg-black text-white flex flex-col items-center justify-center p-6 animate-folio-enter"
        >
          <button
            type="button"
            onClick={closeViewer}
            aria-label="Close status"
            className="absolute top-[max(0.85rem,env(safe-area-inset-top))] right-3.5 w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
          {viewerSyncing ? (
            <div className="flex flex-col items-center gap-3 text-xs text-white/75">
              <Loader2 className="w-6 h-6 animate-spin" />
              <span>Loading status…</span>
            </div>
          ) : (
            <div className="text-center space-y-3">
              <p className="text-sm font-semibold">Status unavailable</p>
              <p className="text-xs text-white/60">This status may have been deleted or expired.</p>
              <button
                type="button"
                onClick={closeViewer}
                className="px-5 py-2 rounded-full bg-white/15 hover:bg-white/25 text-xs font-semibold transition-colors"
              >
                Close
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
};
