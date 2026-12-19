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
  LayoutGrid,
  Loader2,
  Lock,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Timer,
  Trash2,
  Type,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { getChatMediaLocal } from '../services/media';
import { normalizeHandle, searchHandlesByPrefix } from '../services/social';
import { UserAvatar } from './UserAvatar';
import {
  deleteOwnStory,
  getStoryActivityForCreator,
  getStoryTheme,
  publishMediaStory,
  publishTextStory,
  recordStoryView,
  STORY_DURATION_OPTIONS,
  STORY_THEMES,
  subscribeStories,
  syncCreatorActivityForStory,
  syncStoriesFromCloud,
  toggleStoryLike,
  type StoryActivity,
  type StoryCanvasLayout,
  type StoryDurationSec,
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
  '#FFFFFF',
  '#111111',
  '#FDE047',
  '#FB7185',
  '#60A5FA',
  '#34D399',
];

interface CollageSlot {
  file: File;
  url: string;
}

function isCollageLayout(layout: StoryCanvasLayout): boolean {
  return layout === 'split-2' || layout === 'split-3' || layout === 'grid-4';
}

function getCollageSlotCount(layout: StoryCanvasLayout): number {
  if (layout === 'split-2') return 2;
  if (layout === 'split-3') return 3;
  if (layout === 'grid-4') return 4;
  return 1;
}

function getCollageSlotLabel(layout: StoryCanvasLayout, index: number): string {
  if (layout === 'split-2') return index === 0 ? 'Left' : 'Right';
  if (layout === 'split-3') return index === 0 ? 'Top left' : index === 1 ? 'Top right' : 'Bottom';
  if (layout === 'grid-4') {
    return ['Top left', 'Top right', 'Bottom left', 'Bottom right'][index] || `Photo ${index + 1}`;
  }
  return `Photo ${index + 1}`;
}

function getInitialStudioThemeId(): string {
  if (typeof document !== 'undefined' && document.documentElement.classList.contains('dark')) {
    return 'obsidian';
  }
  return 'paper';
}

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
  if (themeId === 'adaptive') return 'auto';
  if (!themeId || themeId === 'paper' || themeId === 'amber') return '#111111';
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
  const isLightTextCanvas = kind === 'text' && (themeId === 'paper' || themeId === 'amber');
  const neonGlow =
    fontStyle === 'neon'
      ? isAuto
        ? '0 0 12px currentColor'
        : `0 0 10px ${resolvedInk}, 0 0 22px ${resolvedInk}`
      : (bgMode === 'none' || !bgMode) && kind !== 'text'
        ? '0 2px 14px rgba(0,0,0,0.48)'
        : undefined;

  if (bgMode === 'solid') {
    if (isAuto) {
      return {
        inkClass: 'text-white dark:text-neutral-950 bg-neutral-950 dark:bg-white',
        style: {
          boxShadow: '0 10px 26px rgba(0,0,0,0.22)',
          textShadow: neonGlow,
        },
      };
    }
    const useDarkPill = !isDarkInk || isLightTextCanvas;
    return {
      inkClass: '',
      style: {
        color: isDarkInk && isLightTextCanvas ? '#FFFFFF' : resolvedInk,
        backgroundColor: useDarkPill ? 'rgba(12,12,14,0.92)' : 'rgba(255,255,255,0.96)',
        boxShadow: '0 10px 26px rgba(0,0,0,0.22)',
        textShadow: neonGlow,
      },
    };
  }
  if (bgMode === 'translucent') {
    if (isAuto) {
      return {
        inkClass: 'text-neutral-950 dark:text-white bg-black/10 dark:bg-white/15 backdrop-blur-md',
        style: {
          textShadow: neonGlow,
        },
      };
    }
    return {
      inkClass: '',
      style: {
        color: resolvedInk,
        backgroundColor:
          isDarkInk && isLightTextCanvas
            ? 'rgba(0,0,0,0.08)'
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

async function renderCollageToFile(
  layout: StoryCanvasLayout,
  slots: Array<CollageSlot | null>,
  themeId: string
): Promise<File> {
  const width = 1080;
  const height = 1920;
  const pad = 16;
  const gap = 14;
  const radius = 32;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not prepare collage canvas.');

  // Paint theme background
  if (themeId === 'paper') {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
  } else if (themeId === 'amber') {
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, '#FCD34D');
    grad.addColorStop(0.5, '#FEF08A');
    grad.addColorStop(1, '#FDBA74');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  } else if (themeId === 'emerald') {
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, '#047857');
    grad.addColorStop(0.5, '#0F766E');
    grad.addColorStop(1, '#022C22');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  } else if (themeId === 'indigo') {
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, '#4F46E5');
    grad.addColorStop(0.5, '#6D28D9');
    grad.addColorStop(1, '#0F172A');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  } else if (themeId === 'rose') {
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, '#F43F5E');
    grad.addColorStop(0.5, '#DB2777');
    grad.addColorStop(1, '#F59E0B');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  } else {
    ctx.fillStyle = '#0B0B0B';
    ctx.fillRect(0, 0, width, height);
  }

  const innerW = width - pad * 2;
  const innerH = height - pad * 2;
  const halfW = (innerW - gap) / 2;
  const halfH = (innerH - gap) / 2;

  const rects: Array<{ x: number; y: number; w: number; h: number }> =
    layout === 'split-2'
      ? [
          { x: pad, y: pad, w: halfW, h: innerH },
          { x: pad + halfW + gap, y: pad, w: halfW, h: innerH },
        ]
      : layout === 'split-3'
        ? [
            { x: pad, y: pad, w: halfW, h: halfH },
            { x: pad + halfW + gap, y: pad, w: halfW, h: halfH },
            { x: pad, y: pad + halfH + gap, w: innerW, h: halfH },
          ]
        : [
            { x: pad, y: pad, w: halfW, h: halfH },
            { x: pad + halfW + gap, y: pad, w: halfW, h: halfH },
            { x: pad, y: pad + halfH + gap, w: halfW, h: halfH },
            { x: pad + halfW + gap, y: pad + halfH + gap, w: halfW, h: halfH },
          ];

  const loadImg = (file: File) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
      const objUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(objUrl);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(objUrl);
        reject(new Error('Could not load one of the collage photos.'));
      };
      img.src = objUrl;
    });

  const drawRoundedClip = (x: number, y: number, w: number, h: number, r: number) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  };

  for (let i = 0; i < rects.length; i += 1) {
    const slot = slots[i];
    const rect = rects[i];
    if (!slot) continue;
    const img = await loadImg(slot.file);
    const scale = Math.max(rect.w / img.naturalWidth, rect.h / img.naturalHeight);
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    const dx = rect.x + (rect.w - dw) / 2;
    const dy = rect.y + (rect.h - dh) / 2;

    ctx.save();
    drawRoundedClip(rect.x, rect.y, rect.w, rect.h, radius);
    ctx.clip();
    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.restore();
  }

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.9)
  );
  if (!blob) throw new Error('Could not export collage photo.');
  return new File([blob], `folio-layout-${Date.now()}.jpg`, { type: 'image/jpeg' });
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

  const otherGroups = useMemo(
    () => authorGroups.filter((g) => g.authorUid !== profile.uid),
    [authorGroups, profile.uid]
  );
  const totalItems = 1 + otherGroups.length;
  const isCentered = totalItems <= 3;
  const isDraggable = totalItems >= 5;

  const stripRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startScrollLeft: number;
    moved: boolean;
  }>({ active: false, pointerId: null, startX: 0, startScrollLeft: 0, moved: false });
  const suppressClickUntilRef = useRef(0);

  const handleStripPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggable || e.pointerType !== 'mouse' || e.button !== 0) return;
    const el = stripRef.current;
    if (!el) return;
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startScrollLeft: el.scrollLeft,
      moved: false,
    };
  };

  const handleStripPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const el = stripRef.current;
    if (!drag.active || !el || e.pointerId !== drag.pointerId) return;
    const dx = e.clientX - drag.startX;
    if (!drag.moved && Math.abs(dx) > 4) {
      drag.moved = true;
      try {
        el.setPointerCapture?.(e.pointerId);
      } catch {
        // Ignore unsupported capture
      }
    }
    if (drag.moved) {
      el.scrollLeft = drag.startScrollLeft - dx;
    }
  };

  const endStripDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active || e.pointerId !== drag.pointerId) return;
    const el = stripRef.current;
    if (el && drag.pointerId !== null) {
      try {
        if (el.hasPointerCapture?.(drag.pointerId)) {
          el.releasePointerCapture(drag.pointerId);
        }
      } catch {
        // Ignore release errors
      }
    }
    if (drag.moved) {
      suppressClickUntilRef.current = Date.now() + 260;
    }
    dragRef.current = { active: false, pointerId: null, startX: 0, startScrollLeft: 0, moved: false };
  };

  const handleStripClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (Date.now() < suppressClickUntilRef.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  return (
    <div className="px-3.5 pt-2.5 pb-1">
      <div
        ref={stripRef}
        onPointerDown={handleStripPointerDown}
        onPointerMove={handleStripPointerMove}
        onPointerUp={endStripDrag}
        onPointerCancel={endStripDrag}
        onClickCapture={handleStripClickCapture}
        onDragStart={(e) => e.preventDefault()}
        className={`flex items-center gap-3 pb-1 ${
          isCentered
            ? 'justify-center'
            : isDraggable
              ? 'justify-start overflow-x-auto no-scrollbar touch-pan-x cursor-grab active:cursor-grabbing select-none'
              : 'justify-start'
        }`}
      >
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
              <div className="rounded-full ring-2 ring-white dark:ring-[#0B0B0B]">
                <UserAvatar
                  uid={profile.uid}
                  name={profile.displayName}
                  avatarColor={profile.avatarColor}
                  avatarUrl={profile.avatarUrl}
                  allowEmptyAvatar
                  className="w-11 h-11"
                  textClassName="text-sm font-semibold"
                />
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
        {otherGroups.map((group) => {
          const isOnline = onlineUids.has(group.authorUid);
          return (
            <button
              key={group.authorUid}
              type="button"
              onClick={() => onOpenStory?.(group.authorUid)}
              className="flex flex-col items-center gap-1 shrink-0 w-14 group active:scale-95 transition-transform"
            >
              <div
                className={`relative p-[2.5px] rounded-full transition-all ${
                  group.hasUnviewed
                    ? 'bg-gradient-to-tr from-yellow-400 via-amber-400 to-yellow-500 shadow-[0_0_12px_rgba(250,204,21,0.3)]'
                    : 'bg-neutral-300/80 dark:bg-neutral-700/80 opacity-75'
                }`}
              >
                <div className="rounded-full ring-2 ring-white dark:ring-[#0B0B0B]">
                  <UserAvatar
                    uid={group.authorUid}
                    name={group.authorDisplayName}
                    avatarColor={group.authorAvatarColor}
                    className="w-11 h-11"
                    textClassName="text-sm font-semibold"
                  />
                </div>
                {isOnline && (
                  <span
                    aria-label="Online"
                    className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-yellow-400 ring-2 ring-white dark:ring-[#0B0B0B]"
                  />
                )}
              </div>
              <span
                className={`text-[10px] font-medium truncate max-w-full ${
                  group.hasUnviewed
                    ? 'text-black dark:text-white'
                    : 'text-neutral-500 dark:text-neutral-400'
                }`}
              >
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
  const [themeId, setThemeId] = useState<string>(() => getInitialStudioThemeId());
  const [themePickerOpen, setThemePickerOpen] = useState(false);
  const [layoutPickerOpen, setLayoutPickerOpen] = useState(false);
  const [fontStyle, setFontStyle] = useState<StoryFontStyle>('classic');
  const [textColor, setTextColor] = useState<string>(() =>
    getDefaultInkForTheme(getInitialStudioThemeId())
  );
  const [textBgMode, setTextBgMode] = useState<StoryTextBgMode>('none');
  const [canvasLayout, setCanvasLayout] = useState<StoryCanvasLayout>('full');
  const [textTransform, setTextTransform] = useState<StoryOverlayTransform>({ x: 0, y: 0, scale: 1 });
  const [mediaTransform, setMediaTransform] = useState<StoryOverlayTransform>({ x: 0, y: 0, scale: 1 });
  const [activeLayer, setActiveLayer] = useState<'text' | 'media'>('text');
  const [editingTextBox, setEditingTextBox] = useState(false);
  const [styleBarOpen, setStyleBarOpen] = useState(false);
  const [isGesturing, setIsGesturing] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedPreviewUrl, setSelectedPreviewUrl] = useState<string | null>(null);
  const [collageSlots, setCollageSlots] = useState<Array<CollageSlot | null>>([
    null,
    null,
    null,
    null,
  ]);
  const [storyDurationSec, setStoryDurationSec] = useState<StoryDurationSec>(15);
  const [durationPickerOpen, setDurationPickerOpen] = useState(false);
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
  const [slideElapsedMs, setSlideElapsedMs] = useState(0);
  const [isHoldingPause, setIsHoldingPause] = useState(false);
  const [isViewerMuted, setIsViewerMuted] = useState(false);
  const [viewerAudioBlocked, setViewerAudioBlocked] = useState(false);
  const [composerVideoMuted, setComposerVideoMuted] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const textTransformRef = useRef(textTransform);
  textTransformRef.current = textTransform;
  const mediaTransformRef = useRef(mediaTransform);
  mediaTransformRef.current = mediaTransform;
  const collageSlotsRef = useRef(collageSlots);
  collageSlotsRef.current = collageSlots;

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
  const viewerHoldTimerRef = useRef<number | null>(null);
  const suppressViewerTapRef = useRef(false);
  const slideElapsedRef = useRef(0);
  const viewerVideoRef = useRef<HTMLVideoElement>(null);
  const composerVideoRef = useRef<HTMLVideoElement>(null);
  const imageFileInputRef = useRef<HTMLInputElement>(null);
  const videoFileInputRef = useRef<HTMLInputElement>(null);
  const collageFileInputRef = useRef<HTMLInputElement>(null);
  const activeSlotIndexRef = useRef<number>(0);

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

  useEffect(() => {
    return () => {
      for (const s of collageSlotsRef.current) {
        if (s?.url) URL.revokeObjectURL(s.url);
      }
    };
  }, []);

  // Reset composer fields when Story Studio opens
  useEffect(() => {
    if (!composerOpen) {
      setAudienceSheetOpen(false);
      setDurationPickerOpen(false);
      setLayoutPickerOpen(false);
      return;
    }
    const initialTheme = getInitialStudioThemeId();
    for (const s of collageSlotsRef.current) {
      if (s?.url) URL.revokeObjectURL(s.url);
    }
    setCollageSlots([null, null, null, null]);
    setComposerKind('text');
    setComposerError(null);
    setStoryText('');
    setShowTextOnMedia(false);
    setThemeId(initialTheme);
    setThemePickerOpen(false);
    setLayoutPickerOpen(false);
    setDurationPickerOpen(false);
    setStoryDurationSec(15);
    setFontStyle('classic');
    setTextColor(String(getDefaultInkForTheme(initialTheme)));
    setTextBgMode('none');
    setCanvasLayout('full');
    setTextTransform({ x: 0, y: 0, scale: 1 });
    setMediaTransform({ x: 0, y: 0, scale: 1 });
    setActiveLayer('text');
    setEditingTextBox(true);
    setStyleBarOpen(false);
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
    if (viewerHoldTimerRef.current) {
      window.clearTimeout(viewerHoldTimerRef.current);
      viewerHoldTimerRef.current = null;
    }
    setIsHoldingPause(false);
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
      return;
    }
    closeViewer();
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
    } else {
      slideElapsedRef.current = 0;
      setSlideElapsedMs(0);
    }
  };

  const currentStoryDurationMs = Math.max(5, Number(currentStory?.durationSec) || 15) * 1000;
  const isViewerMediaLoading = Boolean(
    currentStory && currentStory.kind !== 'text' && !viewerMediaSrc
  );
  const isViewerPaused = isHoldingPause || insightsOpen || isViewerMediaLoading;

  const goNextSlideRef = useRef(goNextSlide);
  goNextSlideRef.current = goNextSlide;

  useEffect(() => {
    if (!currentStory || currentStory.authorUid !== profile.uid) return;
    void syncCreatorActivityForStory(currentStory.id, profile.uid);
    const timer = window.setInterval(() => {
      void syncCreatorActivityForStory(currentStory.id, profile.uid);
    }, 3500);
    return () => window.clearInterval(timer);
  }, [currentStory?.id, currentStory?.authorUid, profile.uid, insightsOpen]);

  const playViewerVideo = async (vid: HTMLVideoElement, wantMuted: boolean) => {
    vid.muted = wantMuted;
    vid.volume = 1;
    try {
      await vid.play();
      if (!wantMuted) setViewerAudioBlocked(false);
    } catch {
      if (!wantMuted) {
        vid.muted = true;
        setIsViewerMuted(true);
        setViewerAudioBlocked(true);
        try {
          await vid.play();
        } catch {
          // Ignore if video element is not ready
        }
      }
    }
  };

  useEffect(() => {
    slideElapsedRef.current = 0;
    setSlideElapsedMs(0);
    setIsHoldingPause(false);
    setViewerAudioBlocked(false);
    setIsViewerMuted(false);
  }, [currentStory?.id]);

  useEffect(() => {
    const vid = viewerVideoRef.current;
    if (!vid || !currentStory || currentStory.kind !== 'video' || !viewerMediaSrc) return;
    if (isViewerPaused) {
      vid.pause();
    } else {
      void playViewerVideo(vid, isViewerMuted);
    }
  }, [isViewerPaused, isViewerMuted, currentStory?.id, currentStory?.kind, viewerMediaSrc]);

  useEffect(() => {
    if (!currentStory || isViewerPaused) return;
    let rafId = 0;
    let lastTs = performance.now();
    let completed = false;

    const tick = (now: number) => {
      const delta = Math.max(0, now - lastTs);
      lastTs = now;
      const next = slideElapsedRef.current + delta;
      if (next >= currentStoryDurationMs) {
        slideElapsedRef.current = currentStoryDurationMs;
        setSlideElapsedMs(currentStoryDurationMs);
        if (!completed) {
          completed = true;
          goNextSlideRef.current();
        }
        return;
      }
      slideElapsedRef.current = next;
      setSlideElapsedMs(next);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [currentStory?.id, currentStoryDurationMs, isViewerPaused]);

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

  const handleCollageFilesChosen = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).filter((f) => f.type.startsWith('image/'));
    e.target.value = '';
    if (files.length === 0) return;

    const slotCount = getCollageSlotCount(canvasLayout);
    const startIdx = Math.min(Math.max(0, activeSlotIndexRef.current), slotCount - 1);

    setCollageSlots((prev) => {
      const next = [...prev];
      const targetUrl = next[startIdx]?.url;
      if (targetUrl) URL.revokeObjectURL(targetUrl);
      next[startIdx] = { file: files[0], url: URL.createObjectURL(files[0]) };

      // If multiple images were selected at once, fill remaining empty slots
      let fileCursor = 1;
      for (let i = 0; i < slotCount && fileCursor < files.length; i += 1) {
        if (i === startIdx || next[i]) continue;
        next[i] = { file: files[fileCursor], url: URL.createObjectURL(files[fileCursor]) };
        fileCursor += 1;
      }
      return next;
    });

    setComposerKind('image');
    setEditingTextBox(false);
    setStyleBarOpen(false);
    setThemePickerOpen(false);
    setDurationPickerOpen(false);
    setLayoutPickerOpen(false);
    setComposerError(null);
  };

  const handleClearCollageSlot = (idx: number) => {
    setCollageSlots((prev) => {
      const next = [...prev];
      const existing = next[idx];
      if (existing?.url) URL.revokeObjectURL(existing.url);
      next[idx] = null;
      return next;
    });
  };

  const handleSelectLayout = (nextLayout: StoryCanvasLayout) => {
    setLayoutPickerOpen(false);
    setThemePickerOpen(false);
    setDurationPickerOpen(false);
    setComposerError(null);

    if (isCollageLayout(nextLayout)) {
      if (!isCollageLayout(canvasLayout) && selectedFile) {
        setCollageSlots((prev) => {
          if (prev[0]) return prev;
          const next = [...prev];
          next[0] = { file: selectedFile, url: URL.createObjectURL(selectedFile) };
          return next;
        });
      }
      setComposerKind('image');
      setCanvasLayout(nextLayout);
      setMediaTransform({ x: 0, y: 0, scale: 1 });
      if (composerKind === 'text' && !showTextOnMedia) {
        setEditingTextBox(false);
        setStyleBarOpen(false);
        setTextColor('#FFFFFF');
      }
      return;
    }

    if (isCollageLayout(canvasLayout) && collageSlots[0]) {
      if (selectedPreviewUrl) URL.revokeObjectURL(selectedPreviewUrl);
      setSelectedFile(collageSlots[0].file);
      setSelectedPreviewUrl(URL.createObjectURL(collageSlots[0].file));
    }
    if (composerKind === 'text') {
      setComposerKind('image');
      setTextColor('#FFFFFF');
      setEditingTextBox(false);
      setStyleBarOpen(false);
    }
    setCanvasLayout(nextLayout);
  };

  const handleFileChosen = (e: React.ChangeEvent<HTMLInputElement>, kind: 'image' | 'video') => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (kind === 'image' && isCollageLayout(canvasLayout)) {
      const slotCount = getCollageSlotCount(canvasLayout);
      const emptyIdx = collageSlots.findIndex((s, i) => i < slotCount && !s);
      const targetIdx = emptyIdx >= 0 ? emptyIdx : 0;
      setCollageSlots((prev) => {
        const next = [...prev];
        if (next[targetIdx]?.url) URL.revokeObjectURL(next[targetIdx]!.url);
        next[targetIdx] = { file, url: URL.createObjectURL(file) };
        return next;
      });
      setComposerKind('image');
      setEditingTextBox(false);
      setStyleBarOpen(false);
      setThemePickerOpen(false);
      setDurationPickerOpen(false);
      setLayoutPickerOpen(false);
      setComposerError(null);
      return;
    }

    if (selectedPreviewUrl) URL.revokeObjectURL(selectedPreviewUrl);
    if (kind === 'video' && isCollageLayout(canvasLayout)) {
      setCanvasLayout('full');
    }
    setComposerKind(kind);
    setSelectedFile(file);
    setSelectedPreviewUrl(URL.createObjectURL(file));
    setMediaTransform({ x: 0, y: 0, scale: 1 });
    setActiveLayer('media');
    setTextColor('#FFFFFF');
    setEditingTextBox(false);
    setStyleBarOpen(false);
    setThemePickerOpen(false);
    setDurationPickerOpen(false);
    setLayoutPickerOpen(false);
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
    setDurationPickerOpen(false);
    setLayoutPickerOpen(false);
    const g = gestureRef.current;

    if (g.pointers.size === 0) {
      g.target = target;
      g.moved = false;
      setActiveLayer(target);
    }
    g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (!editingTextBox || target !== 'text') {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore unsupported capture
      }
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

    if (!g.moved && (Math.hypot(dx, dy) > 6 || Math.abs(dist - g.startDist) > 6)) {
      g.moved = true;
      try {
        if (!e.currentTarget.hasPointerCapture?.(e.pointerId)) {
          e.currentTarget.setPointerCapture(e.pointerId);
        }
      } catch {
        // Ignore unsupported capture
      }
      if (g.target === 'text' && editingTextBox) {
        setEditingTextBox(false);
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      }
    }

    if (!g.moved) return;

    const dxPct = (dx / Math.max(1, rect.width)) * 100;
    const dyPct = (dy / Math.max(1, rect.height)) * 100;
    let nx = clamp(g.orig.x + dxPct, -42, 42);
    let ny = clamp(g.orig.y + dyPct, -42, 42);

    if (Math.abs(nx) < 1.1) nx = 0;
    if (Math.abs(ny) < 1.1) ny = 0;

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
    } else if (composerKind !== 'text' && selectedPreviewUrl && !isCollageLayout(canvasLayout)) {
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
    if (composerKind === 'image' && isCollageLayout(canvasLayout)) {
      const requiredCount = getCollageSlotCount(canvasLayout);
      const filledCount = collageSlots.slice(0, requiredCount).filter(Boolean).length;
      if (filledCount < requiredCount) {
        setComposerError(`Add all ${requiredCount} photos to your layout first.`);
        return;
      }
    } else if (composerKind !== 'text' && !selectedFile) {
      setComposerError(`Please pick a ${composerKind} first.`);
      return;
    }
    setEditingTextBox(false);
    setStyleBarOpen(false);
    setThemePickerOpen(false);
    setDurationPickerOpen(false);
    setLayoutPickerOpen(false);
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
          durationSec: storyDurationSec,
        });
      } else if (composerKind === 'image' && isCollageLayout(canvasLayout)) {
        const requiredCount = getCollageSlotCount(canvasLayout);
        const filledCount = collageSlots.slice(0, requiredCount).filter(Boolean).length;
        if (filledCount < requiredCount) {
          setComposerError(`Add all ${requiredCount} photos to your layout first.`);
          setPublishing(false);
          return;
        }
        const collageFile = await renderCollageToFile(canvasLayout, collageSlots, themeId);
        await publishMediaStory({
          profile,
          file: collageFile,
          kind: 'image',
          caption: showTextOnMedia ? storyText : undefined,
          themeId,
          fontStyle,
          textColor: textColor || undefined,
          textBgMode,
          canvasLayout: 'full',
          textTransform,
          mediaTransform: { x: 0, y: 0, scale: 1 },
          visibility: storyVisibility,
          allowedUids,
          durationSec: storyDurationSec,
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
          durationSec: storyDurationSec,
        });
      }
      setAudienceSheetOpen(false);
      if (selectedPreviewUrl) URL.revokeObjectURL(selectedPreviewUrl);
      for (const s of collageSlotsRef.current) {
        if (s?.url) URL.revokeObjectURL(s.url);
      }
      setCollageSlots([null, null, null, null]);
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
  const isLightComposerCanvas =
    composerKind === 'text' &&
    (themeId === 'adaptive' || themeId === 'paper' || themeId === 'amber');

  const studioSurfaceClass =
    composerKind === 'text' && themeId === 'adaptive'
      ? 'folio-glass text-neutral-900 dark:text-white'
      : composerKind === 'text' && (themeId === 'paper' || themeId === 'amber')
        ? 'bg-black/[0.06] backdrop-blur-xl border border-black/10 text-neutral-950 shadow-sm'
        : 'bg-black/45 backdrop-blur-xl border border-white/15 text-white shadow-lg';

  const activeSegClass =
    composerKind === 'text' && themeId === 'adaptive'
      ? 'bg-black text-white dark:bg-white dark:text-black shadow-sm'
      : composerKind === 'text' && (themeId === 'paper' || themeId === 'amber')
        ? 'bg-black text-white shadow-sm'
        : 'bg-white text-black shadow-sm';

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
          <input
            ref={collageFileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={handleCollageFilesChosen}
          />

          {/* Interactive Gesture Stage */}
          <div
            ref={stageRef}
            onWheel={handleStageWheel}
            onPointerDown={(e) => {
              if (gestureRef.current.pointers.size > 0) {
                handleStagePointerDown(gestureRef.current.target, e);
              } else if (composerKind !== 'text' && selectedPreviewUrl && !isCollageLayout(canvasLayout)) {
                handleStagePointerDown('media', e);
              } else {
                setThemePickerOpen(false);
                setDurationPickerOpen(false);
                setLayoutPickerOpen(false);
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

            {/* Collage Photo Grid Layer */}
            {composerKind === 'image' && isCollageLayout(canvasLayout) && (
              <div
                className={`w-full h-full p-2 pt-[max(4.5rem,calc(env(safe-area-inset-top)+3.75rem))] pb-[max(5.5rem,calc(env(safe-area-inset-bottom)+4.75rem))] grid gap-2 ${
                  canvasLayout === 'split-2'
                    ? 'grid-cols-2 grid-rows-1'
                    : 'grid-cols-2 grid-rows-2'
                }`}
              >
                {Array.from({ length: getCollageSlotCount(canvasLayout) }).map((_, idx) => {
                  const slot = collageSlots[idx];
                  const isWideBottom = canvasLayout === 'split-3' && idx === 2;
                  const slotLabel = getCollageSlotLabel(canvasLayout, idx);
                  return (
                    <div
                      key={idx}
                      onPointerDown={(e) => e.stopPropagation()}
                      className={`relative rounded-2xl overflow-hidden border transition-colors ${
                        isWideBottom ? 'col-span-2' : ''
                      } ${
                        slot
                          ? 'border-white/20 bg-black/30'
                          : 'border-dashed border-black/20 dark:border-white/25 bg-black/15 dark:bg-white/10 backdrop-blur-sm'
                      }`}
                    >
                      {slot ? (
                        <>
                          <img
                            src={slot.url}
                            alt={slotLabel}
                            draggable={false}
                            onClick={() => {
                              activeSlotIndexRef.current = idx;
                              collageFileInputRef.current?.click();
                            }}
                            className="w-full h-full object-cover cursor-pointer select-none"
                          />
                          <div className="absolute top-2 right-2 flex items-center gap-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                activeSlotIndexRef.current = idx;
                                collageFileInputRef.current?.click();
                              }}
                              aria-label={`Replace ${slotLabel} photo`}
                              className="w-7 h-7 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center backdrop-blur-md active:scale-90 transition-transform"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleClearCollageSlot(idx);
                              }}
                              aria-label={`Remove ${slotLabel} photo`}
                              className="w-7 h-7 rounded-full bg-black/55 hover:bg-red-500 text-white flex items-center justify-center backdrop-blur-md active:scale-90 transition-colors"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            activeSlotIndexRef.current = idx;
                            collageFileInputRef.current?.click();
                          }}
                          className="w-full h-full flex flex-col items-center justify-center gap-2 text-white/90 hover:bg-black/10 transition-colors active:scale-[0.98]"
                        >
                          <span className="w-10 h-10 rounded-full bg-black/45 border border-white/25 flex items-center justify-center shadow-md backdrop-blur-md">
                            <Plus className="w-5 h-5" />
                          </span>
                          <span className="px-2.5 py-0.5 rounded-full bg-black/40 text-[11px] font-semibold backdrop-blur-md">
                            {slotLabel}
                          </span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Single Photo / Video Layer */}
            {composerKind !== 'text' && !isCollageLayout(canvasLayout) && (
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
                    ref={composerVideoRef}
                    src={selectedPreviewUrl}
                    autoPlay
                    loop
                    muted={composerVideoMuted}
                    playsInline
                    onLoadedData={(e) => {
                      const vid = e.currentTarget;
                      vid.muted = composerVideoMuted;
                      vid.volume = 1;
                      void vid.play().catch(() => {
                        vid.muted = true;
                        setComposerVideoMuted(true);
                        void vid.play().catch(() => {});
                      });
                    }}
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
                  left: `${50 + textTransform.x}%`,
                  top: `${50 + textTransform.y}%`,
                  transform: `translate3d(-50%, -50%, 0) scale(${textTransform.scale})`,
                }}
                className="absolute z-20 max-w-[84%] touch-none cursor-grab active:cursor-grabbing"
              >
                <div
                  style={studioTextVisual.style}
                  className={`px-3.5 py-2 rounded-2xl text-center transition-colors ${getFontClass(
                    fontStyle
                  )} ${studioTextVisual.inkClass}`}
                >
                  {editingTextBox ? (
                    <div className="inline-grid items-center justify-items-center min-w-0 max-w-[78vw]">
                      <span
                        aria-hidden="true"
                        className="col-start-1 row-start-1 invisible whitespace-pre-wrap break-words font-inherit text-2xl sm:text-3xl leading-snug tracking-[inherit] min-w-[2ch] p-0 m-0"
                      >
                        {storyText.length > 0
                          ? storyText + (storyText.endsWith('\n') ? ' ' : '')
                          : 'Type…'}
                      </span>
                      <textarea
                        autoFocus
                        cols={1}
                        rows={1}
                        value={storyText}
                        onChange={(e) => setStoryText(e.target.value)}
                        maxLength={280}
                        placeholder="Type…"
                        className="col-start-1 row-start-1 w-full h-full min-w-0 bg-transparent resize-none overflow-hidden text-center font-inherit text-2xl sm:text-3xl leading-snug tracking-[inherit] p-0 m-0 border-0 focus:outline-none placeholder:opacity-45"
                      />
                    </div>
                  ) : (
                    <p className="text-2xl sm:text-3xl leading-snug break-words whitespace-pre-wrap min-w-[2ch]">
                      {storyText.trim() || 'Tap to type'}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Minimal Top Bar */}
          <div className="relative z-30 px-4 pt-[max(0.9rem,env(safe-area-inset-top))] flex items-center justify-between gap-2 pointer-events-none">
            <button
              type="button"
              onClick={onCloseComposer}
              aria-label="Close status studio"
              className={`pointer-events-auto w-10 h-10 rounded-full flex items-center justify-center active:scale-95 transition-transform ${studioSurfaceClass}`}
            >
              <X className="w-4 h-4" />
            </button>

            <div className="pointer-events-auto flex items-center gap-2">
              <div
                className={`h-10 px-1 rounded-full flex items-center gap-0.5 ${studioSurfaceClass}`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setThemePickerOpen(false);
                    setDurationPickerOpen(false);
                    setLayoutPickerOpen(false);
                    if (composerKind === 'text') {
                      setStyleBarOpen((v) => !v);
                      setEditingTextBox(true);
                      setActiveLayer('text');
                    } else if (!showTextOnMedia) {
                      setShowTextOnMedia(true);
                      setEditingTextBox(true);
                      setStyleBarOpen(true);
                      setActiveLayer('text');
                      if (!textColor) setTextColor('#FFFFFF');
                    } else if (!styleBarOpen && !editingTextBox) {
                      setStyleBarOpen(true);
                      setEditingTextBox(true);
                      setActiveLayer('text');
                    } else {
                      setStyleBarOpen(false);
                      setEditingTextBox(false);
                    }
                  }}
                  aria-label="Add or style text"
                  className={`h-8 px-3 rounded-full text-xs font-bold flex items-center justify-center gap-1 transition-colors ${
                    (composerKind === 'text' ? styleBarOpen : showTextOnMedia)
                      ? activeSegClass
                      : 'hover:bg-black/5 dark:hover:bg-white/10'
                  }`}
                >
                  <span>Aa</span>
                  {composerKind !== 'text' && !showTextOnMedia && (
                    <span className="text-[11px] font-semibold">Text</span>
                  )}
                </button>

                {composerKind === 'video' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const nextMuted = !composerVideoMuted;
                        setComposerVideoMuted(nextMuted);
                        const vid = composerVideoRef.current;
                        if (vid) {
                          vid.muted = nextMuted;
                          vid.volume = 1;
                          void vid.play().catch(() => {});
                        }
                      }}
                      aria-label={composerVideoMuted ? 'Unmute preview video' : 'Mute preview video'}
                      className="h-8 w-8 rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                    >
                      {composerVideoMuted ? (
                        <VolumeX className="w-4 h-4" />
                      ) : (
                        <Volume2 className="w-4 h-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={cycleLayout}
                      aria-label="Switch video frame"
                      className="h-8 w-8 rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                    >
                      <Layers className="w-4 h-4" />
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setThemePickerOpen(false);
                      setDurationPickerOpen(false);
                      setLayoutPickerOpen((v) => !v);
                    }}
                    aria-label="Collage and layout options"
                    className={`h-8 w-8 rounded-full flex items-center justify-center transition-colors ${
                      layoutPickerOpen || isCollageLayout(canvasLayout)
                        ? activeSegClass
                        : 'hover:bg-black/5 dark:hover:bg-white/10'
                    }`}
                  >
                    <LayoutGrid className="w-4 h-4" />
                  </button>
                )}

                {(composerKind === 'text' || canvasLayout !== 'full') && (
                  <button
                    type="button"
                    onClick={() => {
                      setDurationPickerOpen(false);
                      setLayoutPickerOpen(false);
                      setThemePickerOpen((v) => !v);
                    }}
                    aria-label="Background theme"
                    className={`h-8 w-8 rounded-full flex items-center justify-center transition-colors ${
                      themePickerOpen
                        ? activeSegClass
                        : 'hover:bg-black/5 dark:hover:bg-white/10'
                    }`}
                  >
                    <Palette className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setThemePickerOpen(false);
                    setLayoutPickerOpen(false);
                    setDurationPickerOpen((v) => !v);
                  }}
                  aria-label="Story timer duration"
                  className={`h-8 px-2.5 rounded-full text-[11px] font-semibold flex items-center gap-1 transition-colors ${
                    durationPickerOpen
                      ? activeSegClass
                      : 'hover:bg-black/5 dark:hover:bg-white/10'
                  }`}
                >
                  <Timer className="w-3.5 h-3.5" />
                  <span className="font-mono-tabular">
                    {storyDurationSec === 60 ? '1m' : `${storyDurationSec}s`}
                  </span>
                </button>

                {hasCustomTransform && (
                  <button
                    type="button"
                    onClick={() => {
                      setTextTransform({ x: 0, y: composerKind === 'text' ? 0 : 22, scale: 1 });
                      setMediaTransform({ x: 0, y: 0, scale: 1 });
                    }}
                    aria-label="Reset position"
                    className="h-8 w-8 rounded-full flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                )}
              </div>

              {editingTextBox && storyText.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingTextBox(false);
                    setStyleBarOpen(false);
                  }}
                  aria-label="Done typing"
                  className={`w-10 h-10 rounded-full flex items-center justify-center active:scale-95 transition-transform ${activeSegClass}`}
                >
                  <Check className="w-4 h-4 stroke-[2.5]" />
                </button>
              )}
            </div>
          </div>

          {/* Popover Instagram-style Collage & Frame Layout Picker */}
          {layoutPickerOpen && (
            <div
              className={`absolute right-4 top-[calc(max(0.9rem,env(safe-area-inset-top))+3.25rem)] z-30 w-64 p-2.5 rounded-2xl space-y-2 pointer-events-auto animate-folio-enter ${studioSurfaceClass}`}
            >
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => handleSelectLayout('split-2')}
                  className={`p-2 rounded-xl flex flex-col items-center gap-1.5 text-[11px] font-semibold transition-colors ${
                    canvasLayout === 'split-2' && composerKind === 'image'
                      ? activeSegClass
                      : 'hover:bg-black/5 dark:hover:bg-white/10'
                  }`}
                >
                  <span className="w-7 h-9 rounded-md border border-current/40 p-0.5 grid grid-cols-2 gap-0.5">
                    <span className="rounded-[2px] bg-current opacity-75" />
                    <span className="rounded-[2px] bg-current opacity-75" />
                  </span>
                  <span>2 Split</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectLayout('split-3')}
                  className={`p-2 rounded-xl flex flex-col items-center gap-1.5 text-[11px] font-semibold transition-colors ${
                    canvasLayout === 'split-3' && composerKind === 'image'
                      ? activeSegClass
                      : 'hover:bg-black/5 dark:hover:bg-white/10'
                  }`}
                >
                  <span className="w-7 h-9 rounded-md border border-current/40 p-0.5 grid grid-cols-2 grid-rows-2 gap-0.5">
                    <span className="rounded-[2px] bg-current opacity-75" />
                    <span className="rounded-[2px] bg-current opacity-75" />
                    <span className="col-span-2 rounded-[2px] bg-current opacity-75" />
                  </span>
                  <span>3 Grid</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectLayout('grid-4')}
                  className={`p-2 rounded-xl flex flex-col items-center gap-1.5 text-[11px] font-semibold transition-colors ${
                    canvasLayout === 'grid-4' && composerKind === 'image'
                      ? activeSegClass
                      : 'hover:bg-black/5 dark:hover:bg-white/10'
                  }`}
                >
                  <span className="w-7 h-9 rounded-md border border-current/40 p-0.5 grid grid-cols-2 grid-rows-2 gap-0.5">
                    <span className="rounded-[2px] bg-current opacity-75" />
                    <span className="rounded-[2px] bg-current opacity-75" />
                    <span className="rounded-[2px] bg-current opacity-75" />
                    <span className="rounded-[2px] bg-current opacity-75" />
                  </span>
                  <span>4 Grid</span>
                </button>
              </div>

              {composerKind === 'image' && (
                <div className="pt-1.5 border-t border-current/10 grid grid-cols-3 gap-1">
                  {(['full', 'framed', 'polaroid'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => handleSelectLayout(mode)}
                      className={`py-1.5 rounded-xl text-[11px] font-semibold capitalize transition-colors ${
                        canvasLayout === mode
                          ? activeSegClass
                          : 'opacity-75 hover:opacity-100'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Popover Theme Swatches (anchored top-right under toolbar) */}
          {themePickerOpen && (
            <div
              className={`absolute right-4 top-[calc(max(0.9rem,env(safe-area-inset-top))+3.25rem)] z-30 p-2.5 rounded-2xl pointer-events-auto animate-folio-enter ${studioSurfaceClass}`}
            >
              <div className="flex items-center gap-2.5 p-0.5">
                {STORY_THEMES.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setThemeId(preset.id);
                      if (composerKind === 'text') {
                        if ((preset.id === 'paper' || preset.id === 'amber') && textColor === '#FFFFFF') {
                          setTextColor('#111111');
                        } else if (
                          preset.id !== 'paper' &&
                          preset.id !== 'amber' &&
                          textColor === '#111111'
                        ) {
                          setTextColor('#FFFFFF');
                        }
                      }
                      setThemePickerOpen(false);
                    }}
                    aria-label={`${preset.label} background`}
                    className={`w-7 h-7 rounded-full border shrink-0 transition-all ${
                      isLightComposerCanvas
                        ? 'border-black/15 dark:border-white/30'
                        : 'border-white/35'
                    } ${
                      themeId === preset.id
                        ? `ring-2 ring-yellow-400 ring-offset-2 ${
                            isLightComposerCanvas
                              ? 'ring-offset-white dark:ring-offset-neutral-900'
                              : 'ring-offset-neutral-900'
                          }`
                        : 'hover:scale-105'
                    }`}
                    style={{
                      background: preset.swatchHex,
                    }}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Popover Story Duration Picker (anchored flush top-right under toolbar) */}
          {durationPickerOpen && (
            <div
              className={`absolute right-4 top-[calc(max(0.9rem,env(safe-area-inset-top))+3.25rem)] z-30 p-1.5 rounded-2xl grid grid-cols-4 gap-1 pointer-events-auto animate-folio-enter ${studioSurfaceClass}`}
            >
              {STORY_DURATION_OPTIONS.map((opt) => (
                <button
                  key={opt.seconds}
                  type="button"
                  onClick={() => {
                    setStoryDurationSec(opt.seconds);
                    setDurationPickerOpen(false);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
                    storyDurationSec === opt.seconds
                      ? activeSegClass
                      : 'opacity-75 hover:opacity-100'
                  }`}
                >
                  {opt.shortLabel}
                </button>
              ))}
            </div>
          )}

          {/* Clean Bottom Dock */}
          <div className="relative z-30 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-3 pointer-events-none mt-auto">
            {composerError && !audienceSheetOpen && (
              <div className="mx-auto w-fit px-3.5 py-1.5 rounded-full bg-red-500 text-white text-xs font-medium pointer-events-auto shadow-md">
                {composerError}
              </div>
            )}

            {styleBarOpen && (composerKind === 'text' || showTextOnMedia) && (
              <div
                className={`pointer-events-auto max-w-md mx-auto rounded-2xl p-3.5 space-y-3 animate-folio-enter ${studioSurfaceClass}`}
              >
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                  <button
                    type="button"
                    onClick={cycleTextBgMode}
                    aria-label="Toggle text highlight"
                    className={`h-8 px-2.5 rounded-xl text-xs font-bold shrink-0 transition-colors ${
                      textBgMode !== 'none'
                        ? activeSegClass
                        : 'opacity-75 hover:opacity-100'
                    }`}
                  >
                    {textBgMode === 'none' ? 'A' : textBgMode === 'solid' ? 'A■' : 'A▒'}
                  </button>

                  <span
                    aria-hidden="true"
                    className={`h-4 w-px shrink-0 mx-0.5 ${
                      isLightComposerCanvas ? 'bg-black/15 dark:bg-white/15' : 'bg-white/20'
                    }`}
                  />

                  {FONT_OPTIONS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFontStyle(f.id)}
                      className={`h-8 px-3 rounded-xl text-xs shrink-0 transition-colors ${f.sampleClass} ${
                        fontStyle === f.id
                          ? activeSegClass
                          : 'opacity-70 hover:opacity-100'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}

                  {composerKind !== 'text' && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowTextOnMedia(false);
                        setEditingTextBox(false);
                        setStyleBarOpen(false);
                        setStoryText('');
                        setActiveLayer('media');
                      }}
                      aria-label="Remove text from media"
                      className="h-8 w-8 rounded-xl shrink-0 flex items-center justify-center text-red-400 hover:bg-red-500/20 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 px-1 py-1">
                  {TEXT_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setTextColor(c)}
                      aria-label={`Text color ${c}`}
                      className={`w-6 h-6 rounded-full border shrink-0 transition-all ${
                        isLightComposerCanvas
                          ? 'border-black/15 dark:border-white/30'
                          : 'border-white/40'
                      } ${
                        textColor === c
                          ? `ring-2 ring-yellow-400 ring-offset-2 ${
                              isLightComposerCanvas
                                ? 'ring-offset-white dark:ring-offset-neutral-900'
                                : 'ring-offset-neutral-900'
                            }`
                          : 'hover:scale-105'
                      }`}
                      style={{
                        background: c,
                      }}
                    />
                  ))}
                </div>
              </div>
            )}

            <div className="pointer-events-auto max-w-md mx-auto flex items-center justify-between gap-3">
              <div className={`flex items-center gap-0.5 rounded-full p-1 ${studioSurfaceClass}`}>
                <button
                  type="button"
                  onClick={() => {
                    setComposerKind('text');
                    setCanvasLayout('full');
                    setActiveLayer('text');
                    setEditingTextBox(true);
                    if (!textColor) setTextColor(String(getDefaultInkForTheme(themeId)));
                  }}
                  aria-label="Text story"
                  className={`h-9 px-3 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                    composerKind === 'text' ? activeSegClass : 'opacity-75 hover:opacity-100'
                  }`}
                >
                  <Type className="w-3.5 h-3.5" />
                  <span>Text</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (isCollageLayout(canvasLayout)) {
                      const slotCount = getCollageSlotCount(canvasLayout);
                      const emptyIdx = collageSlots.findIndex((s, i) => i < slotCount && !s);
                      activeSlotIndexRef.current = emptyIdx >= 0 ? emptyIdx : 0;
                      collageFileInputRef.current?.click();
                    } else {
                      imageFileInputRef.current?.click();
                    }
                  }}
                  aria-label="Photo story"
                  className={`h-9 px-3 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                    composerKind === 'image' ? activeSegClass : 'opacity-75 hover:opacity-100'
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Photo</span>
                </button>
                <button
                  type="button"
                  onClick={() => videoFileInputRef.current?.click()}
                  aria-label="Video story"
                  className={`h-9 px-3 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                    composerKind === 'video' ? activeSegClass : 'opacity-75 hover:opacity-100'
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
                className="h-11 px-6 rounded-full bg-yellow-400 hover:bg-yellow-300 text-[#1A1604] text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 shadow-lg active:scale-95 transition-all disabled:opacity-50"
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
                                  <UserAvatar
                                    uid={person.uid}
                                    name={person.displayName}
                                    avatarColor={person.avatarColor}
                                    className="w-8 h-8"
                                    textClassName="text-xs font-semibold"
                                  />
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

                  {/* View Timer Duration Selector */}
                  <div className="p-3 rounded-2xl border border-black/8 dark:border-white/10 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold flex items-center gap-1.5">
                        <Timer className="w-3.5 h-3.5 text-yellow-500" />
                        <span>View timer</span>
                      </span>
                      <span className="text-[11px] font-mono-tabular text-neutral-500 dark:text-neutral-400">
                        {STORY_DURATION_OPTIONS.find((o) => o.seconds === storyDurationSec)?.label}
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {STORY_DURATION_OPTIONS.map((opt) => {
                        const active = storyDurationSec === opt.seconds;
                        return (
                          <button
                            key={opt.seconds}
                            type="button"
                            onClick={() => setStoryDurationSec(opt.seconds)}
                            className={`py-2 rounded-xl text-xs font-semibold transition-all active:scale-95 ${
                              active
                                ? 'bg-yellow-400 text-[#1A1604] shadow-sm'
                                : 'bg-black/5 dark:bg-white/10 text-neutral-700 dark:text-neutral-200 hover:bg-black/10 dark:hover:bg-white/15'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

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
                const currentIdx = viewerPos?.index ?? 0;
                const progressPct =
                  idx < currentIdx
                    ? 100
                    : idx > currentIdx
                      ? 0
                      : Math.min(100, Math.max(0, (slideElapsedMs / currentStoryDurationMs) * 100));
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
                      className={`h-full will-change-[width] ${
                        currentStory.kind === 'text' &&
                        (currentStory.themeId === 'adaptive' ||
                          currentStory.themeId === 'paper' ||
                          currentStory.themeId === 'amber')
                          ? 'bg-black dark:bg-white'
                          : 'bg-white'
                      }`}
                      style={{ width: `${progressPct}%` }}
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
                  <div className="rounded-full ring-2 ring-white dark:ring-black">
                    <UserAvatar
                      uid={currentStory.authorUid}
                      name={currentStory.authorDisplayName}
                      avatarColor={currentStory.authorAvatarColor}
                      className="w-9 h-9"
                      textClassName="text-xs font-semibold"
                    />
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
                {currentStory.kind === 'video' && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextMuted = !isViewerMuted;
                      setIsViewerMuted(nextMuted);
                      setViewerAudioBlocked(false);
                      const vid = viewerVideoRef.current;
                      if (vid) {
                        vid.muted = nextMuted;
                        vid.volume = 1;
                        if (!isViewerPaused) {
                          void vid.play().catch(() => {});
                        }
                      }
                    }}
                    aria-label={isViewerMuted ? 'Unmute video' : 'Mute video'}
                    className={`h-8 rounded-full flex items-center justify-center gap-1.5 backdrop-blur-md transition-colors ${
                      viewerAudioBlocked && isViewerMuted
                        ? 'px-2.5 bg-yellow-400 text-[#1A1604] font-semibold text-[11px]'
                        : 'w-8 bg-black/35 hover:bg-black/55 text-white border border-white/15'
                    }`}
                  >
                    {isViewerMuted ? (
                      <VolumeX className="w-3.5 h-3.5" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5" />
                    )}
                    {viewerAudioBlocked && isViewerMuted && <span>Tap for sound</span>}
                  </button>
                )}
                {(() => {
                  const secondsLeft = Math.max(
                    0,
                    Math.ceil((currentStoryDurationMs - slideElapsedMs) / 1000)
                  );
                  const isLightTextTheme =
                    currentStory.kind === 'text' &&
                    (currentStory.themeId === 'adaptive' ||
                      currentStory.themeId === 'paper' ||
                      currentStory.themeId === 'amber');
                  return (
                    <span
                      aria-label={`${secondsLeft} seconds left`}
                      className={`h-8 px-2.5 rounded-full text-[11px] font-mono-tabular font-semibold inline-flex items-center gap-1 backdrop-blur-md ${
                        isLightTextTheme
                          ? 'bg-black/10 dark:bg-white/15 text-neutral-900 dark:text-white'
                          : 'bg-black/35 text-white border border-white/15'
                      }`}
                    >
                      <Timer className="w-3 h-3 opacity-80" />
                      <span>{isHoldingPause ? 'Paused' : `${secondsLeft}s`}</span>
                    </span>
                  );
                })()}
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
              suppressViewerTapRef.current = false;
              if (viewerHoldTimerRef.current) {
                window.clearTimeout(viewerHoldTimerRef.current);
              }
              viewerHoldTimerRef.current = window.setTimeout(() => {
                suppressViewerTapRef.current = true;
                setIsHoldingPause(true);
              }, 180);
            }}
            onPointerUp={(e) => {
              if (viewerHoldTimerRef.current) {
                window.clearTimeout(viewerHoldTimerRef.current);
                viewerHoldTimerRef.current = null;
              }
              setIsHoldingPause(false);
              const start = viewerSwipeRef.current;
              viewerSwipeRef.current = null;
              if (!start) return;
              const dy = e.clientY - start.y;
              const dx = e.clientX - start.x;
              if (dy > 80 && Math.abs(dy) > Math.abs(dx)) {
                suppressViewerTapRef.current = true;
                closeViewer();
              }
            }}
            onPointerCancel={() => {
              if (viewerHoldTimerRef.current) {
                window.clearTimeout(viewerHoldTimerRef.current);
                viewerHoldTimerRef.current = null;
              }
              setIsHoldingPause(false);
              viewerSwipeRef.current = null;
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
                    ref={viewerVideoRef}
                    key={currentStory.id}
                    src={viewerMediaSrc}
                    autoPlay
                    loop
                    muted={isViewerMuted}
                    playsInline
                    onLoadedData={(e) => {
                      if (!isViewerPaused) {
                        void playViewerVideo(e.currentTarget, isViewerMuted);
                      }
                    }}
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
                      left: `${50 + (currentStory.textTransform?.x ?? 0)}%`,
                      top: `${50 + (currentStory.textTransform?.y ?? (currentStory.kind === 'text' ? 0 : 22))}%`,
                      transform: `translate3d(-50%, -50%, 0) scale(${currentStory.textTransform?.scale ?? 1})`,
                    }}
                    className="pointer-events-none absolute z-10 max-w-[84%]"
                  >
                    <div
                      style={viewerTextVisual.style}
                      className={`px-4 py-2 rounded-2xl text-center ${getFontClass(
                        currentStory.fontStyle
                      )} ${viewerTextVisual.inkClass}`}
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
              onClick={() => {
                if (suppressViewerTapRef.current) {
                  suppressViewerTapRef.current = false;
                  return;
                }
                goPrevSlide();
              }}
              aria-label="Previous status"
              className="absolute inset-y-0 left-0 w-[30%] z-10 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                if (suppressViewerTapRef.current) {
                  suppressViewerTapRef.current = false;
                  return;
                }
                goNextSlide();
              }}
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

            {!isCreator && (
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
            )}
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
                              <UserAvatar
                                uid={viewer.uid}
                                name={viewer.displayName}
                                avatarColor={viewer.avatarColor}
                                className="w-8 h-8"
                                textClassName="text-xs font-semibold"
                              />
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
