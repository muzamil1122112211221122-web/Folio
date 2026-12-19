import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Copy,
  CornerUpLeft,
  Download,
  EyeOff,
  Forward,
  Image as ImageIcon,
  Infinity as InfinityIcon,
  Loader2,
  Lock,
  MessageCircle,
  Mic,
  Phone,
  Play,
  Plus,
  Search,
  Send,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import {
  deleteMessageForEveryone,
  deleteMessageForMe,
  followUserDirect,
  getHandleProfile,
  makeChatId,
  markChatAsRead,
  markChatReadReceipt,
  normalizeHandle,
  searchHandlesByPrefix,
  sendChatMessage,
  subscribeChatMessages,
  subscribeChatReactions,
  subscribeChatReadReceipts,
  subscribeDeletedMessageIds,
  toggleMessageReaction,
  unfollowUser,
  type ChatReactionsMap,
  type ChatReadReceiptsMap,
} from '../services/social';
import {
  encodeGifMessageText,
  encodeMultiMediaMessageText,
  encodeReplyPrefix,
  encodeVoiceMessageText,
  formatMessagePreviewText,
  getChatMediaLocal,
  incrementMediaViewCount,
  parseGifMessageText,
  parseMediaMessageList,
  parseMediaMessageText,
  parseVoiceMessageText,
  persistAndShareGif,
  persistAndShareMedia,
  persistAndShareVoice,
  prepareMediaAttachment,
  saveChatMediaLocal,
  saveMediaToDevice,
  stripLeadingMediaEmoji,
  stripReplyPrefix,
  subscribeChatMedia,
  subscribeMediaViewCounts,
  type MediaViewLimit,
  type MediaViewsMap,
  type ParsedChatMediaItem,
  type ParsedReplyMeta,
  type PendingMediaAttachment,
} from '../services/media';
import type { GiphyGifItem } from '../services/giphy';
import { useOnlineUsers, useUserLastActive } from '../services/presence';
import { useActiveStoryAuthorUids, useUnviewedStoryAuthorUids } from '../services/stories';
import type { CallMode } from '../services/calls';
import type {
  ChatMessage,
  ChatThread,
  FollowEdgeItem,
  HandleProfile,
  SharedArticlePayload,
  UserProfile,
} from '../types/social';
import { DraggableSegmentedControl } from './DraggableSegmentedControl';
import { GifPickerPopover } from './GifPickerPopover';
import { ProfileChoicePopup } from './ProfileChoicePopup';
import { ProfilePhotoViewerModal } from './ProfilePhotoViewerModal';
import { StoriesStrip } from './StoriesStrip';
import { UserAvatar } from './UserAvatar';
import { VoiceMessageBubble } from './VoiceMessageBubble';
import { VoiceRecorderBar, type RecordedVoicePayload } from './VoiceRecorderBar';
import { useLiquidHoldPhysics } from '../hooks/useLiquidHoldPhysics';
import { playMessageSendSound } from '../utils/sound';

const REACTION_EMOJIS = ['❤️', '😂', '😮', '😢', '🙏', '👍'] as const;
const INBOX_SECTION_OPTIONS = [
  { id: 'recent', label: 'Recent chats' },
  { id: 'people', label: 'People you may know' },
] as const;

interface PendingMediaItem extends PendingMediaAttachment {
  id: string;
}

interface ChatDrawerProps {
  profile: UserProfile;
  threads: ChatThread[];
  following?: FollowEdgeItem[];
  currentArticle: SharedArticlePayload | null;
  preattachCurrentArticle: boolean;
  initialPeer: HandleProfile | null;
  soundEnabled: boolean;
  keyboardOpen?: boolean;
  onThreadActiveChange?: (active: boolean) => void;
  onOpenUserProfile?: (user: HandleProfile) => void;
  onOpenStoryAuthor?: (authorUid: string) => void;
  onOpenStoryComposer?: () => void;
  onOpenArticle: (title: string, language?: string) => void;
  onStartCall?: (peer: HandleProfile, mode: CallMode) => void;
  onClearPreattach: () => void;
  onClearInitialPeer: () => void;
}

function getSimplePeriodLabel(ms: number): string {
  const now = new Date();
  const d = new Date(ms);

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / 86400000);

  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return 'This week';

  if (d.getFullYear() === now.getFullYear()) {
    if (d.getMonth() === now.getMonth()) return 'This month';
    if (d.getMonth() === now.getMonth() - 1) return 'Last month';
    return d.toLocaleDateString(undefined, { month: 'long' });
  }

  if (now.getFullYear() - d.getFullYear() === 1) return 'Last year';
  return String(d.getFullYear());
}

function formatSimpleAgo(ms: number): string {
  const diff = Math.max(0, Date.now() - ms);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;

  const now = new Date();
  const d = new Date(ms);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / 86400000);

  if (diffDays <= 0) {
    const hrs = Math.floor(mins / 60);
    return `${hrs}h ago`;
  }
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return 'This week';
  if (d.getFullYear() === now.getFullYear()) {
    if (d.getMonth() === now.getMonth()) return 'This month';
    if (d.getMonth() === now.getMonth() - 1) return 'Last month';
    return d.toLocaleDateString(undefined, { month: 'short' });
  }
  if (now.getFullYear() - d.getFullYear() === 1) return 'Last year';
  return String(d.getFullYear());
}

function formatActiveAgo(ms: number, nowMs: number): string {
  const diff = Math.max(0, nowMs - ms);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Active just now';
  if (mins < 60) return `Active ${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Active ${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `Active ${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `Active ${months}mo ago`;
  const years = Math.floor(days / 365);
  return `Active ${years}y ago`;
}

function formatSeenAgo(ms: number, nowMs: number): string {
  const diff = Math.max(0, nowMs - ms);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days} ${days === 1 ? 'day' : 'days'} ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} ${months === 1 ? 'month' : 'months'} ago`;
  const years = Math.floor(days / 365);
  return `${years} ${years === 1 ? 'year' : 'years'} ago`;
}

function formatTinyClock(ms: number): string {
  const d = new Date(ms);
  const h = d.getHours() % 12 || 12;
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

function buildUnifiedBubblePath(
  w: number,
  h: number,
  side: 'sent' | 'received',
  withTail: boolean
): string {
  const maxR = h > 68 ? 16 : 20;
  const r = Math.max(8, Math.min(maxR, h * 0.5, w * 0.48, Math.max(10, w - 16)));
  const ox = side === 'received' && withTail ? 7 : 0;

  if (!withTail) {
    return (
      `M ${ox + r} 0 ` +
      `L ${ox + w - r} 0 ` +
      `A ${r} ${r} 0 0 1 ${ox + w} ${r} ` +
      `L ${ox + w} ${h - r} ` +
      `A ${r} ${r} 0 0 1 ${ox + w - r} ${h} ` +
      `L ${ox + r} ${h} ` +
      `A ${r} ${r} 0 0 1 ${ox} ${h - r} ` +
      `L ${ox} ${r} ` +
      `A ${r} ${r} 0 0 1 ${ox + r} 0 Z`
    );
  }

  const tailStartY = Math.max(r, h - 15);

  if (side === 'sent') {
    const tailJoinX = Math.max(r + 1, w - 14);
    const tuckX = Math.max(tailJoinX + 3, w - 4.8);
    const tuckQCtrlX = (tailJoinX + tuckX) * 0.5;
    const tipX = w + 6.5;

    return (
      `M ${r} 0 ` +
      `L ${w - r} 0 ` +
      `A ${r} ${r} 0 0 1 ${w} ${r} ` +
      `L ${w} ${tailStartY} ` +
      `C ${w} ${h - 5.5}, ${w + 2} ${h - 1.5}, ${tipX} ${h} ` +
      `C ${w + 2} ${h}, ${w - 2.2} ${h - 0.8}, ${tuckX} ${h - 3.2} ` +
      `Q ${tuckQCtrlX} ${h}, ${tailJoinX} ${h} ` +
      `L ${r} ${h} ` +
      `A ${r} ${r} 0 0 1 0 ${h - r} ` +
      `L 0 ${r} ` +
      `A ${r} ${r} 0 0 1 ${r} 0 Z`
    );
  }

  const tailJoinLocal = Math.min(w - r - 1, 14);
  const tuckLocal = Math.min(tailJoinLocal - 3, 4.8);
  const tailJoinX = ox + tailJoinLocal;
  const tuckX = ox + tuckLocal;
  const tuckQCtrlX = (tailJoinX + tuckX) * 0.5;
  const tipX = ox - 6.5;

  return (
    `M ${ox + r} 0 ` +
    `L ${ox + w - r} 0 ` +
    `A ${r} ${r} 0 0 1 ${ox + w} ${r} ` +
    `L ${ox + w} ${h - r} ` +
    `A ${r} ${r} 0 0 1 ${ox + w - r} ${h} ` +
    `L ${tailJoinX} ${h} ` +
    `Q ${tuckQCtrlX} ${h}, ${tuckX} ${h - 3.2} ` +
    `C ${ox + 2.2} ${h - 0.8}, ${ox - 2} ${h}, ${tipX} ${h} ` +
    `C ${ox - 2} ${h - 1.5}, ${ox} ${h - 5.5}, ${ox} ${tailStartY} ` +
    `L ${ox} ${r} ` +
    `A ${r} ${r} 0 0 1 ${ox + r} 0 Z`
  );
}

interface UnifiedBubbleProps {
  side: 'sent' | 'received';
  withTail?: boolean;
  className?: string;
  onClick?: () => void;
  children: React.ReactNode;
}

const UnifiedBubble: React.FC<UnifiedBubbleProps> = ({
  side,
  withTail = true,
  className = '',
  onClick,
  children,
}) => {
  const clipUid = useId().replace(/:/g, '');
  const hostRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  useLayoutEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    const update = () => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      setSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };

    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const bubblePath = useMemo(() => {
    if (size.w <= 0 || size.h <= 0) return '';
    return buildUnifiedBubblePath(size.w, size.h, side, withTail);
  }, [size.w, size.h, side, withTail]);

  const isSent = side === 'sent';
  const fallbackClass =
    size.w === 0
      ? isSent
        ? 'folio-glass-yellow rounded-3xl rounded-br-[4px]'
        : 'folio-glass-subtle rounded-3xl rounded-bl-[4px]'
      : '';

  const leftOffset = !isSent && withTail ? -7 : 0;
  const fillWidth = withTail ? size.w + 7 : size.w;
  const svgWidth = size.w + (withTail ? 9 : 2);

  const backdropLayer =
    bubblePath && size.w > 0 && size.h > 0 ? (
      <>
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute top-0 ${
            isSent ? 'folio-glass-yellow-fill' : 'folio-glass-neutral-fill'
          }`}
          style={{
            left: leftOffset,
            width: fillWidth,
            height: size.h,
            clipPath: `path('${bubblePath}')`,
            WebkitClipPath: `path('${bubblePath}')`,
          }}
        />
        <svg
          aria-hidden="true"
          width={svgWidth}
          height={size.h + 2}
          viewBox={`-1 -1 ${svgWidth} ${size.h + 2}`}
          style={{ left: leftOffset - 1 }}
          className={`pointer-events-none absolute -top-[1px] overflow-visible ${
            isSent ? 'folio-sent-svg-shadow' : 'folio-received-svg-shadow'
          }`}
        >
          <defs>
            <clipPath id={clipUid}>
              <path d={bubblePath} />
            </clipPath>
          </defs>
          {/* Crisp inner frosted white specular rim */}
          <path
            d={bubblePath}
            fill="none"
            strokeWidth="2.2"
            clipPath={`url(#${clipUid})`}
            className={isSent ? 'folio-glass-yellow-inner-rim' : 'folio-glass-neutral-inner-rim'}
          />
          {/* Delicate outer glass hairline border */}
          <path
            d={bubblePath}
            fill="none"
            strokeWidth="1"
            className={isSent ? 'folio-glass-yellow-border' : 'folio-glass-neutral-border'}
          />
        </svg>
      </>
    ) : null;

  if (onClick) {
    return (
      <div ref={hostRef} className={`relative ${fallbackClass} ${className}`}>
        {backdropLayer}
        <button
          type="button"
          onClick={onClick}
          className="relative z-10 w-full text-left block cursor-pointer"
        >
          {children}
        </button>
      </div>
    );
  }

  return (
    <div ref={hostRef} className={`relative ${fallbackClass} ${className}`}>
      {backdropLayer}
      <div className="relative z-10">{children}</div>
    </div>
  );
};

interface UnifiedSideBubbleProps {
  withTail?: boolean;
  className?: string;
  onClick?: () => void;
  children: React.ReactNode;
}

const UnifiedSentBubble: React.FC<UnifiedSideBubbleProps> = (props) => (
  <UnifiedBubble side="sent" {...props} />
);

const UnifiedReceivedBubble: React.FC<UnifiedSideBubbleProps> = (props) => (
  <UnifiedBubble side="received" {...props} />
);

interface LightboxMediaEntry {
  kind: 'image' | 'video';
  src: string;
  title?: string;
}

interface ChatMediaViewProps {
  items: ParsedChatMediaItem[];
  caption?: string;
  isMine: boolean;
  viewLimit?: MediaViewLimit;
  viewsUsed?: number;
  isPreviewOnly?: boolean;
  onOpenMedia?: (entries: LightboxMediaEntry[], index: number, allowSave: boolean) => void;
  onOpenLimitedMedia?: (items: ParsedChatMediaItem[], caption?: string) => void;
  onSavedToast?: (msg: string) => void;
}

const ChatMediaView: React.FC<ChatMediaViewProps> = ({
  items,
  caption,
  isMine,
  viewLimit = null,
  viewsUsed = 0,
  isPreviewOnly = false,
  onOpenMedia,
  onOpenLimitedMedia,
  onSavedToast,
}) => {
  const [srcMap, setSrcMap] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const item of items) {
      if (item.remoteUrl) initial[item.mediaId] = item.remoteUrl;
    }
    return initial;
  });
  const [savingMedia, setSavingMedia] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  useEffect(() => {
    if (viewLimit === 1 || viewLimit === 2) return;
    let active = true;
    const itemIds = new Set(items.map((i) => i.mediaId));

    const loadAll = async () => {
      const next: Record<string, string> = {};
      await Promise.all(
        items.map(async (item) => {
          const local = await getChatMediaLocal(item.mediaId);
          if (local?.dataUrl) {
            next[item.mediaId] = local.dataUrl;
          } else if (item.remoteUrl) {
            next[item.mediaId] = item.remoteUrl;
          }
        })
      );
      if (active) {
        setSrcMap((prev) => ({ ...prev, ...next }));
      }
    };

    void loadAll();

    const onMediaSync = (e: Event) => {
      const detail = (e as CustomEvent<{ mediaId?: string }>).detail;
      if (!detail?.mediaId || itemIds.has(detail.mediaId)) {
        void loadAll();
      }
    };
    window.addEventListener('folio-media-sync', onMediaSync);
    return () => {
      active = false;
      window.removeEventListener('folio-media-sync', onMediaSync);
    };
  }, [items, viewLimit]);

  if (viewLimit === 1 || viewLimit === 2) {
    const count = items.length;
    const allImages = items.every((i) => i.kind === 'image');
    const allVideos = items.every((i) => i.kind === 'video');
    const mediaLabel =
      count === 1
        ? items[0].kind === 'image'
          ? 'Photo'
          : 'Video'
        : allImages
          ? `${count} Photos`
          : allVideos
            ? `${count} Videos`
            : `${count} Media`;
    const primaryKind = items[0]?.kind || 'image';

    if (isMine) {
      return (
        <div className="space-y-1.5 min-w-[164px] px-1 py-0.5">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-full border-[1.5px] border-dashed border-amber-950/45 dark:border-amber-200/55 flex items-center justify-center text-[11px] font-bold tabular-nums shrink-0">
              {viewLimit}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                {primaryKind === 'image' ? (
                  <ImageIcon className="w-3.5 h-3.5 shrink-0 opacity-80" />
                ) : (
                  <Video className="w-3.5 h-3.5 shrink-0 opacity-80" />
                )}
                <span>{mediaLabel}</span>
              </div>
              <p className="text-[10px] opacity-70 leading-tight">
                {viewLimit === 1 ? 'View once · Sent' : 'View twice · Sent'}
              </p>
            </div>
          </div>
          {caption && (
            <p className="text-sm leading-relaxed break-words text-[#1A1604] dark:text-[#FEF9C3]">
              {caption}
            </p>
          )}
        </div>
      );
    }

    const remaining = Math.max(0, viewLimit - viewsUsed);
    if (remaining === 0) {
      return (
        <div className="space-y-1.5 min-w-[164px] px-1 py-0.5">
          <div className="flex items-center gap-2.5 opacity-60">
            <div className="w-7 h-7 rounded-full bg-black/10 dark:bg-white/10 flex items-center justify-center shrink-0">
              <EyeOff className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold">Opened</p>
              <p className="text-[10px] opacity-80 leading-tight">{mediaLabel}</p>
            </div>
          </div>
          {caption && (
            <p className="text-sm leading-relaxed break-words text-black dark:text-white">
              {caption}
            </p>
          )}
        </div>
      );
    }

    return (
      <div className="space-y-1.5 min-w-[176px]">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenLimitedMedia?.(items, caption);
          }}
          className="w-full text-left px-1.5 py-1 rounded-xl flex items-center gap-2.5 hover:bg-black/[0.05] dark:hover:bg-white/[0.07] active:scale-[0.98] transition-all"
        >
          <div className="w-8 h-8 rounded-full border-[1.5px] border-dashed border-black/45 dark:border-white/55 flex items-center justify-center text-xs font-bold tabular-nums shrink-0 text-black dark:text-white">
            {remaining}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-black dark:text-white">
              {primaryKind === 'image' ? (
                <ImageIcon className="w-3.5 h-3.5 shrink-0 opacity-80" />
              ) : (
                <Video className="w-3.5 h-3.5 shrink-0 opacity-80" />
              )}
              <span>{mediaLabel}</span>
            </div>
            <p className="text-[10px] text-neutral-600 dark:text-neutral-300 leading-tight mt-0.5">
              {viewLimit === 1
                ? 'View once · Tap to open'
                : `Tap to open · ${remaining} of 2 left`}
            </p>
          </div>
        </button>
        {caption && (
          <p className="text-sm leading-relaxed break-words px-1 text-black dark:text-white">
            {caption}
          </p>
        )}
      </div>
    );
  }

  const openAtIndex = (clickedItemIdx: number) => {
    if (!onOpenMedia) return;
    const entries: LightboxMediaEntry[] = [];
    let targetGalleryIdx = 0;
    items.forEach((item, idx) => {
      const resolved = srcMap[item.mediaId] || item.remoteUrl;
      if (!resolved) return;
      if (idx === clickedItemIdx) {
        targetGalleryIdx = entries.length;
      }
      entries.push({
        kind: item.kind,
        src: resolved,
        title: caption || (item.kind === 'image' ? 'Shared photo' : 'Shared video'),
      });
    });
    if (entries.length > 0) {
      onOpenMedia(entries, targetGalleryIdx, true);
    }
  };

  const resolvedEntries = items
    .map((item, idx) => ({
      kind: item.kind,
      src: srcMap[item.mediaId] || item.remoteUrl || '',
      name: `folio-${item.kind}-${idx + 1}`,
    }))
    .filter((entry) => Boolean(entry.src));

  const handleSaveReceivedMedia = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (savingMedia || resolvedEntries.length === 0) return;
    setSavingMedia(true);
    try {
      for (const entry of resolvedEntries) {
        await saveMediaToDevice(entry.src, entry.kind, entry.name);
      }
      setJustSaved(true);
      onSavedToast?.(
        resolvedEntries.length > 1 ? `Saved ${resolvedEntries.length} items` : 'Saved to device'
      );
      window.setTimeout(() => setJustSaved(false), 1800);
    } finally {
      setSavingMedia(false);
    }
  };

  const showSaveRow = !isMine && !isPreviewOnly && resolvedEntries.length > 0;

  if (items.length === 1) {
    const item = items[0];
    const src = srcMap[item.mediaId] || item.remoteUrl || null;
    return (
      <div className="space-y-1.5">
        {!src ? (
          <div className="w-52 h-36 rounded-xl bg-black/10 dark:bg-white/10 flex flex-col items-center justify-center gap-1.5 text-xs opacity-75">
            {item.kind === 'image' ? (
              <ImageIcon className="w-5 h-5" />
            ) : (
              <Video className="w-5 h-5" />
            )}
            <span>{item.kind === 'image' ? 'Loading photo…' : 'Loading video…'}</span>
          </div>
        ) : item.kind === 'image' ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openAtIndex(0);
            }}
            className="block rounded-xl overflow-hidden focus:outline-none"
          >
            <img
              src={src}
              alt={caption || 'Shared photo'}
              className="max-h-72 w-full max-w-[260px] object-cover rounded-xl block"
            />
          </button>
        ) : (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openAtIndex(0);
            }}
            aria-label="Play video"
            className="relative block rounded-xl overflow-hidden bg-black/30 focus:outline-none group"
          >
            <video
              src={src}
              muted
              playsInline
              preload="metadata"
              className="max-h-72 w-full max-w-[260px] object-cover rounded-xl block"
            />
            <div className="absolute inset-0 bg-black/25 flex items-center justify-center group-active:scale-95 transition-transform">
              <div className="w-11 h-11 rounded-full bg-black/55 backdrop-blur-sm border border-white/25 flex items-center justify-center text-white shadow-lg">
                <Play className="w-5 h-5 fill-white ml-0.5" />
              </div>
            </div>
          </button>
        )}

        {(caption || showSaveRow) && (
          <div className="flex items-end justify-between gap-2">
            {caption ? (
              <p
                className={`text-sm leading-relaxed break-words min-w-0 flex-1 ${
                  isMine ? 'text-[#1A1604] dark:text-[#FEF9C3]' : 'text-black dark:text-white'
                }`}
              >
                {caption}
              </p>
            ) : (
              <span />
            )}
            {showSaveRow && (
              <button
                type="button"
                onClick={(e) => void handleSaveReceivedMedia(e)}
                disabled={savingMedia}
                aria-label={item.kind === 'image' ? 'Save photo' : 'Save video'}
                className="folio-glass-button h-7 px-2.5 rounded-full text-[11px] font-medium text-black dark:text-white flex items-center gap-1 shrink-0 active:scale-95 transition-transform"
              >
                {savingMedia ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : justSaved ? (
                  <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Download className="w-3 h-3" />
                )}
                <span>{justSaved ? 'Saved' : 'Save'}</span>
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  const visibleItems = items.slice(0, 4);
  const extraCount = items.length - 4;

  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-2 gap-1 w-[240px] sm:w-[272px] max-w-full rounded-xl overflow-hidden">
        {visibleItems.map((item, idx) => {
          const src = srcMap[item.mediaId] || item.remoteUrl || null;
          const isThreeLead = items.length === 3 && idx === 0;
          const tileAspect = isThreeLead
            ? 'col-span-2 aspect-[16/10]'
            : items.length === 2
              ? 'aspect-[4/5]'
              : 'aspect-square';
          const showMoreBadge = idx === 3 && extraCount > 0;

          return (
            <button
              key={`${item.mediaId}-${idx}`}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openAtIndex(idx);
              }}
              aria-label={`Open ${item.kind} ${idx + 1} of ${items.length}`}
              className={`relative ${tileAspect} w-full overflow-hidden bg-black/10 dark:bg-white/10 focus:outline-none group`}
            >
              {!src ? (
                <div className="w-full h-full flex items-center justify-center opacity-70">
                  {item.kind === 'image' ? (
                    <ImageIcon className="w-5 h-5" />
                  ) : (
                    <Video className="w-5 h-5" />
                  )}
                </div>
              ) : item.kind === 'image' ? (
                <img
                  src={src}
                  alt={caption || `Photo ${idx + 1}`}
                  className="w-full h-full object-cover block group-active:scale-[0.98] transition-transform"
                />
              ) : (
                <>
                  <video
                    src={src}
                    muted
                    playsInline
                    preload="metadata"
                    className="w-full h-full object-cover block"
                  />
                  {!showMoreBadge && (
                    <div className="absolute inset-0 bg-black/25 flex items-center justify-center pointer-events-none">
                      <div className="w-9 h-9 rounded-full bg-black/55 backdrop-blur-sm flex items-center justify-center text-white">
                        <Play className="w-4 h-4 fill-white ml-0.5" />
                      </div>
                    </div>
                  )}
                </>
              )}

              {showMoreBadge && (
                <div className="absolute inset-0 bg-black/55 backdrop-blur-[2px] flex items-center justify-center text-white font-semibold text-base">
                  +{extraCount}
                </div>
              )}
            </button>
          );
        })}
      </div>

      {(caption || showSaveRow) && (
        <div className="flex items-end justify-between gap-2 max-w-[272px]">
          {caption ? (
            <p
              className={`text-sm leading-relaxed break-words min-w-0 flex-1 ${
                isMine ? 'text-[#1A1604] dark:text-[#FEF9C3]' : 'text-black dark:text-white'
              }`}
            >
              {caption}
            </p>
          ) : (
            <span />
          )}
          {showSaveRow && (
            <button
              type="button"
              onClick={(e) => void handleSaveReceivedMedia(e)}
              disabled={savingMedia}
              aria-label="Save media"
              className="folio-glass-button h-7 px-2.5 rounded-full text-[11px] font-medium text-black dark:text-white flex items-center gap-1 shrink-0 active:scale-95 transition-transform"
            >
              {savingMedia ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : justSaved ? (
                <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Download className="w-3 h-3" />
              )}
              <span>{justSaved ? 'Saved' : 'Save all'}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};

interface ReplyThumbnailBadgeProps {
  reply?: ParsedReplyMeta | null;
  originalMessage?: ChatMessage;
  myUid: string;
}

const ReplyThumbnailBadge: React.FC<ReplyThumbnailBadgeProps> = ({
  reply,
  originalMessage,
  myUid,
}) => {
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(null);

  const info = useMemo(() => {
    if (originalMessage) {
      if (originalMessage.articleTitle) {
        return {
          kind: 'article' as const,
          mediaId: undefined,
          remoteUrl: originalMessage.articleThumbnail || undefined,
          viewLimit: null as MediaViewLimit,
          isOriginalMine: originalMessage.senderUid === myUid,
        };
      }
      const voice = parseVoiceMessageText(originalMessage.text);
      if (voice) {
        return {
          kind: 'audio' as const,
          mediaId: voice.mediaId,
          remoteUrl: voice.remoteUrl,
          viewLimit: null as MediaViewLimit,
          isOriginalMine: originalMessage.senderUid === myUid,
        };
      }
      const gif = parseGifMessageText(originalMessage.text);
      if (gif) {
        return {
          kind: 'gif' as const,
          mediaId: undefined,
          remoteUrl: gif.url,
          viewLimit: null as MediaViewLimit,
          isOriginalMine: originalMessage.senderUid === myUid,
        };
      }
      const bundle = parseMediaMessageList(originalMessage.text);
      if (bundle && bundle.items.length > 0) {
        return {
          kind: bundle.items[0].kind,
          mediaId: bundle.items[0].mediaId,
          remoteUrl: bundle.items[0].remoteUrl,
          viewLimit: bundle.viewLimit ?? null,
          isOriginalMine: originalMessage.senderUid === myUid,
        };
      }
    }
    if (reply?.mediaKind) {
      const ref = reply.mediaRef || '';
      const isUrl = ref.startsWith('http://') || ref.startsWith('https://') || ref.startsWith('data:');
      return {
        kind: reply.mediaKind,
        mediaId: isUrl ? undefined : ref || undefined,
        remoteUrl: isUrl ? ref : undefined,
        viewLimit: reply.viewLimit ?? null,
        isOriginalMine: false,
      };
    }
    return null;
  }, [originalMessage, reply, myUid]);

  useEffect(() => {
    if (!info) {
      setResolvedSrc(null);
      return;
    }
    if (info.viewLimit && !info.isOriginalMine) {
      setResolvedSrc(null);
      return;
    }
    if (info.remoteUrl) {
      setResolvedSrc(info.remoteUrl);
    } else {
      setResolvedSrc(null);
    }
    if (!info.mediaId) return;

    let active = true;
    const load = async () => {
      const local = await getChatMediaLocal(info.mediaId!);
      if (active && local?.dataUrl) {
        setResolvedSrc(local.dataUrl);
      }
    };
    void load();

    const onSync = (e: Event) => {
      const detail = (e as CustomEvent<{ mediaId?: string }>).detail;
      if (!detail?.mediaId || detail.mediaId === info.mediaId) {
        void load();
      }
    };
    window.addEventListener('folio-media-sync', onSync);
    return () => {
      active = false;
      window.removeEventListener('folio-media-sync', onSync);
    };
  }, [info]);

  if (!info) return null;

  if ((info.viewLimit === 1 || info.viewLimit === 2) && !info.isOriginalMine) {
    return (
      <div className="w-8 h-8 rounded-[9px] border-[1.5px] border-dashed border-black/40 dark:border-white/50 flex items-center justify-center text-[11px] font-bold tabular-nums shrink-0 text-black dark:text-white">
        {info.viewLimit}×
      </div>
    );
  }

  if (info.kind === 'article') {
    return resolvedSrc ? (
      <img
        src={resolvedSrc}
        alt=""
        className="w-8 h-8 rounded-[9px] object-cover shrink-0 bg-black/10 dark:bg-white/10"
      />
    ) : (
      <div className="w-8 h-8 rounded-[9px] bg-amber-400/20 dark:bg-amber-300/15 flex items-center justify-center shrink-0">
        <BookOpen className="w-3.5 h-3.5 text-amber-800 dark:text-amber-200" />
      </div>
    );
  }

  if (info.kind === 'audio') {
    return (
      <div className="w-8 h-8 rounded-[9px] bg-amber-400/20 dark:bg-amber-300/15 flex items-center justify-center shrink-0">
        <Mic className="w-3.5 h-3.5 text-amber-800 dark:text-amber-200" />
      </div>
    );
  }

  if (info.kind === 'gif') {
    return (
      <div className="relative w-8 h-8 rounded-[9px] overflow-hidden bg-black/10 dark:bg-white/10 shrink-0 flex items-center justify-center">
        {resolvedSrc ? (
          <img src={resolvedSrc} alt="" className="w-full h-full object-cover" />
        ) : (
          <span className="text-[9px] font-bold tracking-tight text-neutral-600 dark:text-neutral-300">
            GIF
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="relative w-8 h-8 rounded-[9px] overflow-hidden bg-black/10 dark:bg-white/10 shrink-0 flex items-center justify-center">
      {!resolvedSrc ? (
        info.kind === 'image' ? (
          <ImageIcon className="w-3.5 h-3.5 text-neutral-500 dark:text-neutral-400" />
        ) : (
          <Video className="w-3.5 h-3.5 text-neutral-500 dark:text-neutral-400" />
        )
      ) : info.kind === 'image' ? (
        <img src={resolvedSrc} alt="" className="w-full h-full object-cover" />
      ) : (
        <>
          <video src={resolvedSrc} muted playsInline preload="metadata" className="w-full h-full object-cover" />
          <div className="absolute inset-0 bg-black/30 flex items-center justify-center pointer-events-none">
            <Play className="w-2.5 h-2.5 text-white fill-white ml-0.5" />
          </div>
        </>
      )}
    </div>
  );
};

function rubberBand(delta: number, maxOffset: number): number {
  if (delta === 0) return 0;
  const sign = delta < 0 ? -1 : 1;
  const abs = Math.abs(delta);
  return sign * maxOffset * (1 - Math.exp(-abs / (maxOffset * 2.4)));
}

interface RecentChatUserPillProps {
  peerProfile: HandleProfile;
  isPeerOnline: boolean;
  hasStory: boolean;
  hasUnviewedStory: boolean;
  onOpenProfileChoice: (peer: HandleProfile) => void;
  onOpenThread: () => void;
}

function RecentChatUserPill({
  peerProfile,
  isPeerOnline,
  hasStory,
  hasUnviewedStory,
  onOpenProfileChoice,
  onOpenThread,
}: RecentChatUserPillProps) {
  const pillHold = useLiquidHoldPhysics({
    baseScaleX: 1.18,
    baseScaleY: 1.18,
    maxStretchX: 0.45,
    maxStretchY: 0.45,
    holdDelayMs: 120,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 6,
    captureOnHold: true,
    liftShadow: false,
  });

  return (
    <div
      {...pillHold.handlers}
      style={pillHold.style}
      onDragStart={(e) => e.preventDefault()}
      onClick={() => {
        if (pillHold.shouldSuppressClick()) return;
        onOpenThread();
      }}
      className={`folio-glass folio-no-select select-none touch-none relative w-fit max-w-full rounded-full p-1.5 pr-4 flex items-center gap-2.5 min-w-0 cursor-pointer ${
        pillHold.lifting ? 'z-30' : 'z-10'
      }`}
    >
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.stopPropagation();
          if (pillHold.shouldSuppressClick()) return;
          onOpenProfileChoice(peerProfile);
        }}
        aria-label={`View ${peerProfile.displayName}'s photo or status`}
        className="relative shrink-0 active:scale-95 transition-transform"
      >
        <div
          className={`rounded-full ${
            hasStory
              ? hasUnviewedStory
                ? 'ring-2 ring-yellow-400 ring-offset-1 ring-offset-white dark:ring-offset-[#0B0B0B]'
                : 'ring-2 ring-neutral-300 dark:ring-neutral-600 ring-offset-1 ring-offset-white dark:ring-offset-[#0B0B0B] opacity-80'
              : ''
          }`}
        >
          <UserAvatar
            uid={peerProfile.uid}
            name={peerProfile.displayName}
            avatarColor={peerProfile.avatarColor}
            avatarUrl={peerProfile.avatarUrl}
            className="w-10 h-10"
            textClassName="text-sm font-semibold"
          />
        </div>
        {isPeerOnline && (
          <span
            aria-label="Online"
            className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-yellow-400 ring-2 ring-white dark:ring-[#0B0B0B]"
          />
        )}
      </button>
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.stopPropagation();
          if (pillHold.shouldSuppressClick()) return;
          onOpenThread();
        }}
        className="min-w-0 text-left"
      >
        <span className="block text-[13px] sm:text-sm font-semibold text-black dark:text-white truncate whitespace-nowrap leading-tight pointer-events-none">
          {peerProfile.displayName}
        </span>
      </button>
    </div>
  );
}

interface DirectoryActionPillButtonProps {
  disabled?: boolean;
  ariaLabel?: string;
  title?: string;
  className: string;
  onClick: () => void;
  children: React.ReactNode;
}

function DirectoryActionPillButton({
  disabled = false,
  ariaLabel,
  title,
  className,
  onClick,
  children,
}: DirectoryActionPillButtonProps) {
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
      type="button"
      disabled={disabled}
      aria-label={ariaLabel}
      title={title}
      {...hold.handlers}
      style={hold.style}
      onDragStart={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        if (hold.shouldSuppressClick()) return;
        onClick();
      }}
      className={`${className} folio-no-select select-none touch-none relative shrink-0 disabled:opacity-60 ${
        hold.lifting ? 'z-30' : 'z-10'
      }`}
    >
      {children}
    </button>
  );
}

export const ChatDrawer: React.FC<ChatDrawerProps> = ({
  profile,
  threads,
  following = [],
  currentArticle,
  preattachCurrentArticle,
  initialPeer,
  soundEnabled,
  keyboardOpen = false,
  onThreadActiveChange,
  onOpenUserProfile,
  onOpenStoryAuthor,
  onOpenStoryComposer,
  onOpenArticle,
  onStartCall,
  onClearPreattach,
  onClearInitialPeer,
}) => {
  const onlineUids = useOnlineUsers();
  const activeStoryUids = useActiveStoryAuthorUids(profile.uid);
  const unviewedStoryUids = useUnviewedStoryAuthorUids(profile.uid);
  const [selectedPeer, setSelectedPeer] = useState<HandleProfile | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [optimisticMessages, setOptimisticMessages] = useState<ChatMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [readReceiptsMap, setReadReceiptsMap] = useState<ChatReadReceiptsMap>({});
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const lastMarkedReadRef = useRef<string>('');
  const isSelectedPeerOnline = Boolean(
    selectedPeer && selectedPeer.uid !== profile.uid && onlineUids.has(selectedPeer.uid)
  );
  const peerLastActiveRaw = useUserLastActive(
    selectedPeer && selectedPeer.uid !== profile.uid ? selectedPeer.uid : null,
    isSelectedPeerOnline
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [directoryResults, setDirectoryResults] = useState<HandleProfile[]>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [followBusyUids, setFollowBusyUids] = useState<Set<string>>(() => new Set());
  const [followOverrideMap, setFollowOverrideMap] = useState<Record<string, boolean>>({});

  const followingUidSet = useMemo(
    () => new Set(following.map((f) => f.followingUid)),
    [following]
  );

  useEffect(() => {
    setFollowOverrideMap((prev) => {
      const keys = Object.keys(prev);
      if (keys.length === 0) return prev;
      let changed = false;
      const next = { ...prev };
      for (const uid of keys) {
        if (followingUidSet.has(uid) === prev[uid]) {
          delete next[uid];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [followingUidSet]);

  const isFollowingUser = (uid: string) => followOverrideMap[uid] ?? followingUidSet.has(uid);

  const handleToggleFollow = async (target: HandleProfile) => {
    if (followBusyUids.has(target.uid)) return;
    const currentlyFollowing = isFollowingUser(target.uid);
    const nextValue = !currentlyFollowing;
    setFollowOverrideMap((prev) => ({ ...prev, [target.uid]: nextValue }));
    setFollowBusyUids((prev) => {
      const next = new Set(prev);
      next.add(target.uid);
      return next;
    });
    try {
      if (currentlyFollowing) {
        await unfollowUser(profile.uid, target.uid);
      } else {
        await followUserDirect(profile, target);
      }
    } catch {
      setFollowOverrideMap((prev) => {
        const next = { ...prev };
        delete next[target.uid];
        return next;
      });
      showToast('Could not update follow status.');
    } finally {
      setFollowBusyUids((prev) => {
        const next = new Set(prev);
        next.delete(target.uid);
        return next;
      });
    }
  };

  const [draft, setDraft] = useState('');
  const [composerHeight, setComposerHeight] = useState(40);
  const [attachedArticle, setAttachedArticle] = useState<SharedArticlePayload | null>(null);
  const [pendingMedia, setPendingMedia] = useState<PendingMediaItem[]>([]);
  const [mediaViewLimit, setMediaViewLimit] = useState<MediaViewLimit>(null);
  const [mediaLimitConfirmed, setMediaLimitConfirmed] = useState(false);
  const [mediaLimitPromptMode, setMediaLimitPromptMode] = useState<'attach' | 'send' | null>(null);
  const [mediaViewsMap, setMediaViewsMap] = useState<MediaViewsMap>({});
  const [savingLightbox, setSavingLightbox] = useState(false);
  const [privacyShieldActive, setPrivacyShieldActive] = useState(false);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [gifPickerOpen, setGifPickerOpen] = useState(false);
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [lightboxGallery, setLightboxGallery] = useState<{
    items: LightboxMediaEntry[];
    index: number;
    allowSave?: boolean;
    viewLimitLabel?: string;
  } | null>(null);
  const [sending, setSending] = useState(false);
  const [sendPulse, setSendPulse] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [reactionsMap, setReactionsMap] = useState<ChatReactionsMap>({});
  const [deletedMessageIds, setDeletedMessageIds] = useState<Set<string>>(() => new Set());
  const [activeReactionTarget, setActiveReactionTarget] = useState<{
    message: ChatMessage;
    isMine: boolean;
  } | null>(null);
  const [replyingTo, setReplyingTo] = useState<{
    message: ChatMessage;
    senderName: string;
  } | null>(null);
  const [forwardTargetMessages, setForwardTargetMessages] = useState<ChatMessage[]>([]);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedMessageIds, setSelectedMessageIds] = useState<Set<string>>(() => new Set());
  const [forwardSearch, setForwardSearch] = useState('');
  const [forwardingUid, setForwardingUid] = useState<string | null>(null);
  const [forwardedUids, setForwardedUids] = useState<Set<string>>(() => new Set());
  const [actionToast, setActionToast] = useState<string | null>(null);
  const [viewportBox, setViewportBox] = useState<{ top: number; height: number } | null>(null);
  const [swipeState, setSwipeState] = useState<{ msgId: string; offsetX: number } | null>(null);
  const [profileChoiceTarget, setProfileChoiceTarget] = useState<HandleProfile | null>(null);
  const [viewingDpTarget, setViewingDpTarget] = useState<HandleProfile | null>(null);
  const profileHoldTimerRef = useRef<number | null>(null);
  const profileHoldStartRef = useRef<{ x: number; y: number } | null>(null);
  const profileHoldSuppressClickRef = useRef(false);

  const openProfileChoice = (peer: HandleProfile) => {
    clearProfileHoldTimer();
    if (profileChoiceTarget || viewingDpTarget) return;
    setProfileChoiceTarget(peer);
  };

  const clearProfileHoldTimer = () => {
    if (profileHoldTimerRef.current !== null) {
      window.clearTimeout(profileHoldTimerRef.current);
      profileHoldTimerRef.current = null;
    }
    profileHoldStartRef.current = null;
  };

  const makeProfileHoldHandlers = (peer: HandleProfile) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      clearProfileHoldTimer();
      profileHoldSuppressClickRef.current = false;
      profileHoldStartRef.current = { x: e.clientX, y: e.clientY };
      profileHoldTimerRef.current = window.setTimeout(() => {
        profileHoldTimerRef.current = null;
        profileHoldSuppressClickRef.current = true;
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          try {
            navigator.vibrate(10);
          } catch {
            // Ignore unsupported vibrate
          }
        }
        openProfileChoice(peer);
      }, 420);
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const start = profileHoldStartRef.current;
      if (!start) return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) {
        clearProfileHoldTimer();
      }
    },
    onPointerUp: clearProfileHoldTimer,
    onPointerCancel: clearProfileHoldTimer,
    onContextMenu: (e: React.MouseEvent<HTMLElement>) => {
      e.preventDefault();
    },
  });

  const attachMenuRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const inboxSearchInputRef = useRef<HTMLInputElement>(null);
  const prevComposerHeightRef = useRef(40);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const msgRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const endRef = useRef<HTMLDivElement>(null);
  const holdTimerRef = useRef<number | null>(null);
  const holdStartRef = useRef<{ x: number; y: number } | null>(null);
  const holdCancelledByMoveRef = useRef(false);
  const holdOpenedRef = useRef(false);
  const holdMenuOpenedAtRef = useRef(0);
  const swipeLockedRef = useRef(false);
  const swipeOffsetRef = useRef(0);
  const swipeHapticFiredRef = useRef(false);
  const swipeMsgIdRef = useRef<string | null>(null);
  const lastTapRef = useRef<{ msgId: string; time: number; x: number; y: number } | null>(null);
  const lastDoubleTapAtRef = useRef(0);
  const suppressNextClickRef = useRef(false);
  const sendingRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);
  const optimisticRef = useRef<ChatMessage[]>([]);
  optimisticRef.current = optimisticMessages;
  const seededChatRef = useRef<string | null>(null);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const popKeysRef = useRef<Set<string>>(new Set());
  const stableKeyByDbIdRef = useRef<Map<string, string>>(new Map());

  const backHold = useLiquidHoldPhysics({
    baseScaleX: 1.24,
    baseScaleY: 1.24,
    maxStretchX: 0.52,
    maxStretchY: 0.52,
    holdDelayMs: 180,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 9,
    preventDefaultOnDown: true,
    capturePointer: true,
  });
  const cancelSelectHold = useLiquidHoldPhysics({
    baseScaleX: 1.24,
    baseScaleY: 1.24,
    maxStretchX: 0.52,
    maxStretchY: 0.52,
    holdDelayMs: 180,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 9,
    preventDefaultOnDown: true,
    capturePointer: true,
  });
  const audioCallHold = useLiquidHoldPhysics({
    baseScaleX: 1.24,
    baseScaleY: 1.24,
    maxStretchX: 0.52,
    maxStretchY: 0.52,
    holdDelayMs: 180,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 9,
    preventDefaultOnDown: true,
    capturePointer: true,
  });
  const videoCallHold = useLiquidHoldPhysics({
    baseScaleX: 1.24,
    baseScaleY: 1.24,
    maxStretchX: 0.52,
    maxStretchY: 0.52,
    holdDelayMs: 180,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 9,
    preventDefaultOnDown: true,
    capturePointer: true,
  });
  const attachHold = useLiquidHoldPhysics({
    baseScaleX: 1.24,
    baseScaleY: 1.24,
    maxStretchX: 0.52,
    maxStretchY: 0.52,
    holdDelayMs: 180,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 9,
    preventDefaultOnDown: true,
    capturePointer: true,
  });
  const msgBarScale = composerHeight <= 56 ? 1.18 : composerHeight <= 96 ? 1.12 : 1.07;
  const msgBarHold = useLiquidHoldPhysics({
    baseScaleX: msgBarScale,
    baseScaleY: msgBarScale,
    maxStretchX: 0.45,
    maxStretchY: 0.45,
    holdDelayMs: 160,
    dragEngageThreshold: 5,
    suppressClickDragThreshold: 7,
    captureOnHold: true,
  });
  const inboxSearchHold = useLiquidHoldPhysics({
    baseScaleX: 1.18,
    baseScaleY: 1.18,
    maxStretchX: 0.45,
    maxStretchY: 0.45,
    holdDelayMs: 120,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 6,
    captureOnHold: true,
    liftShadow: false,
  });
  useEffect(() => {
    if (inboxSearchHold.held) {
      inboxSearchInputRef.current?.blur();
    }
  }, [inboxSearchHold.held]);
  const [inboxSection, setInboxSection] = useState<'recent' | 'people'>(() =>
    threads.some((t) => t.uidA !== t.uidB) ? 'recent' : 'people'
  );
  const micHold = useLiquidHoldPhysics({
    baseScaleX: 1.24,
    baseScaleY: 1.24,
    maxStretchX: 0.52,
    maxStretchY: 0.52,
    holdDelayMs: 180,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 9,
    preventDefaultOnDown: true,
    capturePointer: true,
  });
  const sendHold = useLiquidHoldPhysics({
    baseScaleX: 1.24,
    baseScaleY: 1.24,
    maxStretchX: 0.52,
    maxStretchY: 0.52,
    holdDelayMs: 180,
    dragEngageThreshold: 3,
    suppressClickDragThreshold: 9,
    preventDefaultOnDown: true,
    capturePointer: true,
  });

  const dismissKeyboard = () => {
    composerRef.current?.blur();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  };

  const hasHeaderCallButtons = Boolean(
    selectedPeer && selectedPeer.uid !== profile.uid && onStartCall
  );

  // Notify parent when an actual chat thread is open vs inbox list
  useEffect(() => {
    onThreadActiveChange?.(Boolean(selectedPeer));
    return () => {
      onThreadActiveChange?.(false);
    };
  }, [selectedPeer, onThreadActiveChange]);

  // Sync preselected peer (e.g. clicking Message in Accounts & Friends)
  useEffect(() => {
    if (initialPeer) {
      setSelectedPeer(initialPeer);
      onClearInitialPeer();
    }
  }, [initialPeer, onClearInitialPeer]);

  // Sync preattach trigger (e.g. clicking "Send article" from ArticleView or BottomDock)
  useEffect(() => {
    if (preattachCurrentArticle && currentArticle) {
      setAttachedArticle(currentArticle);
      onClearPreattach();
    }
  }, [preattachCurrentArticle, currentArticle, onClearPreattach]);

  // Search handles directory
  useEffect(() => {
    let cancelled = false;
    setSearchingUsers(true);
    const timer = window.setTimeout(async () => {
      try {
        const clean = normalizeHandle(searchQuery);
        let results = await searchHandlesByPrefix(clean);
        if (clean.length >= 3 && !results.some((r) => r.handle === clean)) {
          const exact = await getHandleProfile(clean);
          if (exact) results = [exact, ...results];
        }
        if (!cancelled) {
          setDirectoryResults(results.filter((u) => u.uid !== profile.uid));
        }
      } catch {
        if (!cancelled) setDirectoryResults([]);
      } finally {
        if (!cancelled) setSearchingUsers(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [profile.uid, searchQuery]);

  const activeChatId = useMemo(() => {
    if (!selectedPeer) return null;
    return makeChatId(profile.uid, selectedPeer.uid);
  }, [profile.uid, selectedPeer]);

  const activeThread = useMemo(() => {
    if (!activeChatId) return null;
    return threads.find((t) => t.chatId === activeChatId) || null;
  }, [threads, activeChatId]);

  const activeThreadExists = Boolean(activeThread);

  // Keep fixed chat container pinned inside mobile visualViewport when keyboard opens
  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const updateViewport = () => {
      setViewportBox({ top: vv.offsetTop, height: vv.height });
      if (selectedPeer && window.scrollY !== 0) {
        window.scrollTo(0, 0);
      }
    };
    updateViewport();
    vv.addEventListener('resize', updateViewport);
    vv.addEventListener('scroll', updateViewport);
    return () => {
      vv.removeEventListener('resize', updateViewport);
      vv.removeEventListener('scroll', updateViewport);
    };
  }, [selectedPeer]);

  // Reset animation tracking & menus when switching threads
  useEffect(() => {
    setOptimisticMessages([]);
    setAttachMenuOpen(false);
    setGifPickerOpen(false);
    setRecordingVoice(false);
    setPendingMedia([]);
    setMediaViewLimit(null);
    setMediaLimitConfirmed(false);
    setMediaLimitPromptMode(null);
    setMediaViewsMap({});
    setActiveReactionTarget(null);
    setReplyingTo(null);
    setForwardTargetMessages([]);
    setSelectionMode(false);
    setSelectedMessageIds(new Set());
    setReactionsMap({});
    setDeletedMessageIds(new Set());
    seededChatRef.current = null;
    seenIdsRef.current = new Set();
    popKeysRef.current = new Set();
    stableKeyByDbIdRef.current = new Map();
  }, [activeChatId]);

  // Close attachment menu & GIF picker when clicking outside
  useEffect(() => {
    if (!attachMenuOpen && !gifPickerOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (attachMenuRef.current && !attachMenuRef.current.contains(e.target as Node)) {
        setAttachMenuOpen(false);
        setGifPickerOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [attachMenuOpen, gifPickerOpen]);

  // Smoothly scale composer height upward on long text and downward on deletion
  useLayoutEffect(() => {
    const el = composerRef.current;
    if (!el) return;

    const measureAndAnimate = () => {
      const prevHeight = prevComposerHeightRef.current;
      el.style.transition = 'none';
      el.style.height = '40px';
      const nextHeight = Math.min(132, Math.max(40, el.scrollHeight));
      el.style.height = `${prevHeight}px`;
      void el.offsetHeight;
      el.style.transition = '';
      el.style.height = `${nextHeight}px`;
      prevComposerHeightRef.current = nextHeight;
      setComposerHeight((cur) => (cur === nextHeight ? cur : nextHeight));
    };

    measureAndAnimate();

    if (typeof ResizeObserver === 'undefined') return;
    let lastWidth = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth !== lastWidth) {
        lastWidth = el.clientWidth;
        measureAndAnimate();
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [draft, selectedPeer?.uid]);

  // Only subscribe to messages when the chat thread exists in Firestore
  useEffect(() => {
    if (!activeChatId || !activeThreadExists) {
      setMessages([]);
      setMessagesLoading(false);
      return;
    }
    setMessagesLoading(true);
    const unsub = subscribeChatMessages(
      activeChatId,
      (nextMsgs) => {
        const currentOptimistic = [...optimisticRef.current];
        const consumedOptIds = new Set<string>();
        const isFirstSeed = seededChatRef.current !== activeChatId;

        const normalizeMatchText = (raw: string) =>
          raw
            .replace(/\[\[folio:(image|video):([^|\]]+)(?:\|[^\]]+)?\]\]/g, '[[folio:$1:$2]]')
            .trim()
            .slice(0, 1800);

        for (const msg of nextMsgs) {
          if (!seenIdsRef.current.has(msg.id)) {
            const normalizedMsgText = normalizeMatchText(msg.text);
            const matchIdx = currentOptimistic.findIndex(
              (opt) =>
                !consumedOptIds.has(opt.id) &&
                opt.senderUid === msg.senderUid &&
                opt.kind === msg.kind &&
                (opt.text === msg.text ||
                  normalizeMatchText(opt.text) === normalizedMsgText) &&
                (opt.articleTitle || '') === (msg.articleTitle || '')
            );
            if (matchIdx >= 0) {
              const matchedOpt = currentOptimistic[matchIdx];
              consumedOptIds.add(matchedOpt.id);
              stableKeyByDbIdRef.current.set(msg.id, matchedOpt.id);
              popKeysRef.current.add(matchedOpt.id);
            } else if (!isFirstSeed) {
              popKeysRef.current.add(msg.id);
            }
          }
          seenIdsRef.current.add(msg.id);
        }

        seededChatRef.current = activeChatId;
        if (consumedOptIds.size > 0) {
          setOptimisticMessages((prev) => prev.filter((opt) => !consumedOptIds.has(opt.id)));
        }
        setMessages(nextMsgs);
        setMessagesLoading(false);
      },
      (err) => {
        setMessagesLoading(false);
        setSendError(err.message || 'Could not load messages.');
      }
    );
    return () => unsub();
  }, [activeChatId, activeThreadExists]);

  // Subscribe to per-message reactions, deletions, view counts, read receipts, and media broadcasts for this chat thread
  useEffect(() => {
    if (!activeChatId) {
      setReactionsMap({});
      setDeletedMessageIds(new Set());
      setMediaViewsMap({});
      setReadReceiptsMap({});
      lastMarkedReadRef.current = '';
      return;
    }
    setNowTick(Date.now());
    const tickInterval = window.setInterval(() => setNowTick(Date.now()), 15_000);
    const peerUid = selectedPeer && selectedPeer.uid !== profile.uid ? selectedPeer.uid : '';
    const unsubReactions = subscribeChatReactions(activeChatId, setReactionsMap);
    const unsubDeleted = subscribeDeletedMessageIds(
      activeChatId,
      profile.uid,
      setDeletedMessageIds
    );
    const unsubViews = subscribeMediaViewCounts(activeChatId, profile.uid, setMediaViewsMap);
    const unsubReceipts = peerUid
      ? subscribeChatReadReceipts(activeChatId, peerUid, setReadReceiptsMap)
      : () => {};
    const unsubMedia = subscribeChatMedia(activeChatId);
    return () => {
      window.clearInterval(tickInterval);
      unsubReactions();
      unsubDeleted();
      unsubViews();
      unsubReceipts();
      unsubMedia();
    };
  }, [activeChatId, profile.uid, selectedPeer?.uid]);

  // Close overlays on Escape & navigate gallery with Arrow keys
  useEffect(() => {
    if (
      !activeReactionTarget &&
      forwardTargetMessages.length === 0 &&
      !lightboxGallery &&
      !selectionMode &&
      !mediaLimitPromptMode
    ) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxGallery) {
          setLightboxGallery(null);
        } else if (mediaLimitPromptMode) {
          setMediaLimitPromptMode(null);
        } else if (activeReactionTarget) {
          setActiveReactionTarget(null);
        } else if (forwardTargetMessages.length > 0) {
          setForwardTargetMessages([]);
        } else if (selectionMode) {
          setSelectionMode(false);
          setSelectedMessageIds(new Set());
        }
      } else if (lightboxGallery && lightboxGallery.items.length > 1) {
        if (e.key === 'ArrowRight') {
          setLightboxGallery((prev) =>
            prev ? { ...prev, index: (prev.index + 1) % prev.items.length } : null
          );
        } else if (e.key === 'ArrowLeft') {
          setLightboxGallery((prev) =>
            prev
              ? {
                  ...prev,
                  index: (prev.index - 1 + prev.items.length) % prev.items.length,
                }
              : null
          );
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeReactionTarget, forwardTargetMessages.length, lightboxGallery, selectionMode, mediaLimitPromptMode]);

  // Deter screenshots, app-switcher snapshots, and print capture on 1× / 2× protected media
  useEffect(() => {
    const isProtectedOpen = Boolean(lightboxGallery && lightboxGallery.allowSave === false);
    if (!isProtectedOpen) {
      setPrivacyShieldActive(false);
      return;
    }
    setPrivacyShieldActive(false);

    const activateShield = (toastMsg?: string) => {
      setPrivacyShieldActive(true);
      if (toastMsg) showToast(toastMsg);
    };

    const onBlur = () => activateShield();
    const onVisibility = () => {
      if (document.hidden) activateShield();
    };
    const onBeforePrint = () => activateShield('Screenshots & printing are disabled');
    const onScreenshotKeys = (e: KeyboardEvent) => {
      const key = (e.key || '').toLowerCase();
      const isPrintScreen = e.key === 'PrintScreen' || e.code === 'PrintScreen';
      const isOsScreenshotCombo =
        (e.metaKey || e.ctrlKey) &&
        e.shiftKey &&
        (key === '3' || key === '4' || key === '5' || key === 's');
      const isPrintOrSave = (e.metaKey || e.ctrlKey) && (key === 'p' || key === 's');
      if (isPrintScreen || isOsScreenshotCombo || isPrintOrSave) {
        e.preventDefault();
        e.stopPropagation();
        if (isPrintScreen && navigator.clipboard?.writeText) {
          void navigator.clipboard.writeText('').catch(() => {});
        }
        activateShield('Screenshots are disabled for limited media');
      }
    };

    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('keydown', onScreenshotKeys, true);
    window.addEventListener('keyup', onScreenshotKeys, true);

    return () => {
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('keydown', onScreenshotKeys, true);
      window.removeEventListener('keyup', onScreenshotKeys, true);
    };
  }, [lightboxGallery]);

  const showToast = (msg: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setActionToast(msg);
    toastTimerRef.current = window.setTimeout(() => {
      setActionToast(null);
      toastTimerRef.current = null;
    }, 1800);
  };

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  const resetSwipe = () => {
    holdStartRef.current = null;
    swipeLockedRef.current = false;
    swipeOffsetRef.current = 0;
    swipeHapticFiredRef.current = false;
    swipeMsgIdRef.current = null;
    setSwipeState(null);
  };

  const triggerHeartReaction = (message: ChatMessage) => {
    if (!activeChatId) return;
    if (typeof window !== 'undefined') {
      window.getSelection()?.removeAllRanges();
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(10);
      } catch {
        // Ignore unsupported vibration
      }
    }
    void toggleMessageReaction({
      chatId: activeChatId,
      messageId: message.id,
      uid: profile.uid,
      emoji: '❤️',
    });
  };

  const openReactionPickerForMessage = (message: ChatMessage, isMine: boolean) => {
    if (typeof window !== 'undefined') {
      window.getSelection()?.removeAllRanges();
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(14);
      } catch {
        // Ignore unsupported vibration
      }
    }
    holdMenuOpenedAtRef.current = Date.now();
    setActiveReactionTarget({ message, isMine });
  };

  const getHoldHandlers = (message: ChatMessage, isMine: boolean) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button === 2) return;
      suppressNextClickRef.current = false;
      holdCancelledByMoveRef.current = false;
      holdOpenedRef.current = false;
      resetSwipe();
      clearHoldTimer();
      swipeMsgIdRef.current = message.id;
      holdStartRef.current = { x: e.clientX, y: e.clientY };
      holdTimerRef.current = window.setTimeout(() => {
        holdTimerRef.current = null;
        holdStartRef.current = null;
        if (holdCancelledByMoveRef.current || swipeLockedRef.current) return;
        holdOpenedRef.current = true;
        suppressNextClickRef.current = true;
        openReactionPickerForMessage(message, isMine);
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 450);
      }, 420);
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      if (!holdStartRef.current || swipeMsgIdRef.current !== message.id) return;
      const dx = e.clientX - holdStartRef.current.x;
      const dy = e.clientY - holdStartRef.current.y;

      if (!swipeLockedRef.current) {
        if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.15) {
          swipeLockedRef.current = true;
          holdCancelledByMoveRef.current = true;
          clearHoldTimer();
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // Ignore unsupported pointer capture
          }
        } else if (dx * dx + dy * dy > 100) {
          holdCancelledByMoveRef.current = true;
          clearHoldTimer();
          return;
        } else {
          return;
        }
      }

      const clamped = Math.max(-72, Math.min(72, dx * 0.85));
      swipeOffsetRef.current = clamped;
      setSwipeState({ msgId: message.id, offsetX: clamped });
      if (Math.abs(clamped) >= 34 && !swipeHapticFiredRef.current) {
        swipeHapticFiredRef.current = true;
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          try {
            navigator.vibrate(8);
          } catch {
            // Ignore unsupported vibration
          }
        }
      } else if (Math.abs(clamped) < 30) {
        swipeHapticFiredRef.current = false;
      }
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      const wasSwipe = swipeLockedRef.current && swipeMsgIdRef.current === message.id;
      const finalOffset = swipeOffsetRef.current;
      const tapOrigin = holdStartRef.current;
      const timerWasActive = holdTimerRef.current !== null;
      try {
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
      clearHoldTimer();
      resetSwipe();

      if (wasSwipe) {
        suppressNextClickRef.current = true;
        if (Math.abs(finalOffset) >= 34) {
          handleReplyToMessage(message, isMine);
        }
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 280);
        return;
      }

      if (
        holdOpenedRef.current ||
        holdCancelledByMoveRef.current ||
        !timerWasActive ||
        !tapOrigin ||
        suppressNextClickRef.current ||
        e.button === 2
      ) {
        return;
      }
      const dx = e.clientX - tapOrigin.x;
      const dy = e.clientY - tapOrigin.y;
      if (dx * dx + dy * dy > 100) return;

      const now = Date.now();
      const prev = lastTapRef.current;
      if (
        prev &&
        prev.msgId === message.id &&
        now - prev.time < 280 &&
        Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 34
      ) {
        lastTapRef.current = null;
        lastDoubleTapAtRef.current = now;
        suppressNextClickRef.current = true;
        triggerHeartReaction(message);
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 320);
      } else {
        lastTapRef.current = { msgId: message.id, time: now, x: e.clientX, y: e.clientY };
      }
    },
    onPointerCancel: (e: React.PointerEvent<HTMLElement>) => {
      const wasSwipe = swipeLockedRef.current && swipeMsgIdRef.current === message.id;
      const finalOffset = swipeOffsetRef.current;
      try {
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
      clearHoldTimer();
      resetSwipe();
      if (wasSwipe && Math.abs(finalOffset) >= 34) {
        handleReplyToMessage(message, isMine);
      }
    },
    onPointerLeave: () => {
      if (!swipeLockedRef.current) {
        holdCancelledByMoveRef.current = true;
        clearHoldTimer();
      }
    },
    onDoubleClick: (e: React.MouseEvent<HTMLElement>) => {
      e.preventDefault();
      if (Date.now() - lastDoubleTapAtRef.current < 400) return;
      lastDoubleTapAtRef.current = Date.now();
      triggerHeartReaction(message);
    },
    onContextMenu: (e: React.MouseEvent<HTMLElement>) => {
      e.preventDefault();
      if (holdCancelledByMoveRef.current || swipeLockedRef.current || holdOpenedRef.current) {
        return;
      }
      clearHoldTimer();
      holdOpenedRef.current = true;
      suppressNextClickRef.current = true;
      openReactionPickerForMessage(message, isMine);
      window.setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 450);
    },
  });

  const handleSelectReaction = (emoji: string) => {
    if (!activeReactionTarget || !activeChatId) return;
    void toggleMessageReaction({
      chatId: activeChatId,
      messageId: activeReactionTarget.message.id,
      uid: profile.uid,
      emoji,
    });
    setActiveReactionTarget(null);
  };

  const handleCopyMessage = async (msg: ChatMessage) => {
    const media = parseMediaMessageText(msg.text);
    const voice = parseVoiceMessageText(msg.text);
    const gif = parseGifMessageText(msg.text);
    const { body } = stripReplyPrefix(msg.text);
    const cleanText = media ? media.caption : voice || gif ? '' : body;
    const content = [msg.articleTitle, cleanText].filter(Boolean).join('\n');
    setActiveReactionTarget(null);
    if (!content) return;
    try {
      await navigator.clipboard.writeText(content);
      showToast('Copied');
    } catch {
      showToast('Could not copy');
    }
  };

  const handleReplyToMessage = (msg: ChatMessage, isMine: boolean) => {
    const senderName = isMine
      ? 'yourself'
      : selectedPeer?.displayName || `@${msg.senderHandle}`;
    setReplyingTo({ message: msg, senderName });
    setActiveReactionTarget(null);
    composerRef.current?.focus({ preventScroll: true });
    window.setTimeout(() => composerRef.current?.focus({ preventScroll: true }), 40);
  };

  const handleOpenReplyTarget = async (
    targetMsg?: ChatMessage,
    replyMeta?: ParsedReplyMeta | null
  ) => {
    if (targetMsg?.articleTitle) {
      onOpenArticle(targetMsg.articleTitle, targetMsg.articleLang || 'en');
      return;
    }

    if (targetMsg) {
      const bundle = parseMediaMessageList(targetMsg.text);
      if (bundle && bundle.items.length > 0) {
        if (bundle.viewLimit && targetMsg.senderUid !== profile.uid) {
          await openLimitedForMessage(targetMsg, bundle.items, bundle.caption);
          return;
        }
        const entries: LightboxMediaEntry[] = [];
        for (const item of bundle.items) {
          const local = await getChatMediaLocal(item.mediaId);
          const src = local?.dataUrl || item.remoteUrl;
          if (src) {
            entries.push({
              kind: item.kind,
              src,
              title: bundle.caption || (item.kind === 'image' ? 'Photo' : 'Video'),
            });
          }
        }
        if (entries.length > 0) {
          setLightboxGallery({
            items: entries,
            index: 0,
            allowSave: !bundle.viewLimit,
          });
          return;
        }
      }
    } else if (replyMeta?.mediaKind && replyMeta.mediaRef && !replyMeta.viewLimit) {
      if (replyMeta.mediaKind === 'image' || replyMeta.mediaKind === 'video') {
        const ref = replyMeta.mediaRef;
        const isUrl = ref.startsWith('http://') || ref.startsWith('https://') || ref.startsWith('data:');
        const local = isUrl ? null : await getChatMediaLocal(ref);
        const src = local?.dataUrl || (isUrl ? ref : '');
        if (src) {
          setLightboxGallery({
            items: [{ kind: replyMeta.mediaKind, src, title: replyMeta.snippet || 'Media' }],
            index: 0,
            allowSave: true,
          });
          return;
        }
      }
    }

    const scrollId = targetMsg?.id || replyMeta?.replyToId;
    if (scrollId) {
      const targetEl = msgRowRefs.current.get(scrollId);
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setHighlightedMsgId(scrollId);
        window.setTimeout(() => {
          setHighlightedMsgId((cur) => (cur === scrollId ? null : cur));
        }, 1400);
      }
    }
  };

  const handleOpenReplyPreview = async () => {
    if (!replyingTo) return;
    await handleOpenReplyTarget(replyingTo.message, null);
  };

  const exitSelectionMode = () => {
    setSelectionMode(false);
    setSelectedMessageIds(new Set());
  };

  const toggleSelectMessage = (msgId: string) => {
    setSelectedMessageIds((prev) => {
      const next = new Set(prev);
      if (next.has(msgId)) {
        next.delete(msgId);
      } else {
        next.add(msgId);
      }
      return next;
    });
  };

  const handleEnterSelectionMode = (msg: ChatMessage) => {
    setActiveReactionTarget(null);
    setAttachMenuOpen(false);
    setSelectionMode(true);
    setSelectedMessageIds(new Set([msg.id]));
  };

  const handleOpenForward = (msg: ChatMessage) => {
    setActiveReactionTarget(null);
    setForwardSearch('');
    setForwardedUids(new Set());
    setForwardTargetMessages([msg]);
  };

  const handleOpenForwardSelected = (msgs: ChatMessage[]) => {
    if (msgs.length === 0) return;
    setForwardSearch('');
    setForwardedUids(new Set());
    setForwardTargetMessages(msgs);
  };

  const handleForwardToPeer = async (peer: HandleProfile) => {
    if (forwardTargetMessages.length === 0 || forwardingUid) return;
    setForwardingUid(peer.uid);
    try {
      for (const msg of forwardTargetMessages) {
        const articlePayload: SharedArticlePayload | undefined =
          msg.kind === 'article' && msg.articleTitle
            ? {
                title: msg.articleTitle,
                language: msg.articleLang || 'en',
                description: msg.articleDescription,
                extract: msg.articleExtract,
                thumbnail: msg.articleThumbnail,
              }
            : undefined;
        const { body: forwardBody } = stripReplyPrefix(msg.text || '');
        await sendChatMessage({
          me: profile,
          peer,
          text: forwardBody,
          article: articlePayload,
        });
      }
      setForwardedUids((prev) => new Set(prev).add(peer.uid));
      const count = forwardTargetMessages.length;
      showToast(
        count === 1
          ? `Forwarded to ${peer.displayName}`
          : `Forwarded ${count} messages to ${peer.displayName}`
      );
      if (selectionMode) {
        exitSelectionMode();
      }
    } catch {
      showToast('Could not forward message');
    } finally {
      setForwardingUid(null);
    }
  };

  const handleDeleteForEveryone = async (msg: ChatMessage) => {
    if (!activeChatId) return;
    setActiveReactionTarget(null);
    setOptimisticMessages((prev) => prev.filter((opt) => opt.id !== msg.id));
    await deleteMessageForEveryone({
      chatId: activeChatId,
      messageId: msg.id,
      myUid: profile.uid,
      messageText: msg.text,
    });
    showToast('Deleted for everyone');
  };

  const handleDeleteForMe = async (msg: ChatMessage) => {
    if (!activeChatId) return;
    setActiveReactionTarget(null);
    setOptimisticMessages((prev) => prev.filter((opt) => opt.id !== msg.id));
    await deleteMessageForMe({
      chatId: activeChatId,
      messageId: msg.id,
      myUid: profile.uid,
    });
    showToast('Removed for you');
  };

  const handleBulkDeleteForEveryone = async (msgs: ChatMessage[]) => {
    if (!activeChatId || msgs.length === 0) return;
    const ownMsgs = msgs.filter((m) => m.senderUid === profile.uid);
    if (ownMsgs.length === 0) return;
    const idSet = new Set(ownMsgs.map((m) => m.id));
    setOptimisticMessages((prev) => prev.filter((opt) => !idSet.has(opt.id)));
    exitSelectionMode();
    await Promise.all(
      ownMsgs.map((m) =>
        deleteMessageForEveryone({
          chatId: activeChatId,
          messageId: m.id,
          myUid: profile.uid,
          messageText: m.text,
        })
      )
    );
    showToast(
      ownMsgs.length === 1 ? 'Deleted for everyone' : `Deleted ${ownMsgs.length} for everyone`
    );
  };

  const handleBulkDeleteForMe = async (msgs: ChatMessage[]) => {
    if (!activeChatId || msgs.length === 0) return;
    const idSet = new Set(msgs.map((m) => m.id));
    setOptimisticMessages((prev) => prev.filter((opt) => !idSet.has(opt.id)));
    exitSelectionMode();
    await Promise.all(
      msgs.map((m) =>
        deleteMessageForMe({
          chatId: activeChatId,
          messageId: m.id,
          myUid: profile.uid,
        })
      )
    );
    showToast(msgs.length === 1 ? 'Removed for you' : `Removed ${msgs.length} for you`);
  };

  useEffect(() => {
    if (activeThread && activeThread.unreadByUid === profile.uid) {
      void markChatAsRead(activeThread, profile.uid);
    }
  }, [profile.uid, activeThread]);

  const displayedMessages = useMemo(() => {
    return [...messages, ...optimisticMessages].filter(
      (msg) => !deletedMessageIds.has(msg.id)
    );
  }, [messages, optimisticMessages, deletedMessageIds]);

  const peerReceipt = useMemo(() => {
    if (!selectedPeer || selectedPeer.uid === profile.uid) return null;
    return readReceiptsMap[selectedPeer.uid] || null;
  }, [readReceiptsMap, selectedPeer, profile.uid]);

  const lastSeenOutgoingMsgId = useMemo(() => {
    if (!peerReceipt || !selectedPeer || selectedPeer.uid === profile.uid) return null;
    for (let i = displayedMessages.length - 1; i >= 0; i--) {
      const m = displayedMessages[i];
      if (m.senderUid !== profile.uid) continue;
      if (m.id.startsWith('temp_')) continue;
      if (
        (peerReceipt.lastReadMessageId && m.id === peerReceipt.lastReadMessageId) ||
        m.createdAt <= peerReceipt.lastReadAt
      ) {
        return m.id;
      }
    }
    return null;
  }, [displayedMessages, peerReceipt, selectedPeer, profile.uid]);

  const peerLastActiveLabel = useMemo(() => {
    if (!selectedPeer || selectedPeer.uid === profile.uid || isSelectedPeerOnline) return '';
    if (!peerLastActiveRaw || peerLastActiveRaw <= 0) return '';
    return formatActiveAgo(peerLastActiveRaw, nowTick);
  }, [selectedPeer, isSelectedPeerOnline, peerLastActiveRaw, nowTick]);

  // Broadcast/persist my read receipt only while tab is visibly active on the thread
  useEffect(() => {
    if (!activeChatId || !selectedPeer || selectedPeer.uid === profile.uid) return;
    let latestPeerMsgId = '';
    for (let i = displayedMessages.length - 1; i >= 0; i--) {
      const m = displayedMessages[i];
      if (m.senderUid === selectedPeer.uid && !m.id.startsWith('temp_')) {
        latestPeerMsgId = m.id;
        break;
      }
    }
    const key = `${activeChatId}:${latestPeerMsgId}`;
    const sendIfVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (!latestPeerMsgId && activeThread?.unreadByUid !== profile.uid) return;
      if (lastMarkedReadRef.current === key) return;
      lastMarkedReadRef.current = key;
      void markChatReadReceipt({
        chatId: activeChatId,
        myUid: profile.uid,
        lastReadMessageId: latestPeerMsgId || undefined,
      });
    };
    sendIfVisible();
    window.addEventListener('focus', sendIfVisible);
    document.addEventListener('visibilitychange', sendIfVisible);
    return () => {
      window.removeEventListener('focus', sendIfVisible);
      document.removeEventListener('visibilitychange', sendIfVisible);
    };
  }, [activeChatId, selectedPeer, profile.uid, displayedMessages, activeThread?.unreadByUid]);

  const messageByIdMap = useMemo(() => {
    const map = new Map<string, ChatMessage>();
    displayedMessages.forEach((m) => map.set(m.id, m));
    return map;
  }, [displayedMessages]);

  const openLimitedForMessage = async (
    targetMsg: ChatMessage,
    limitedItems: ParsedChatMediaItem[],
    limitedCaption?: string
  ) => {
    if (!activeChatId) return;
    const bundle = parseMediaMessageList(targetMsg.text || '');
    const limit = bundle?.viewLimit;
    if (!limit) return;
    const alreadyUsed = mediaViewsMap[targetMsg.id] || 0;
    if (alreadyUsed >= limit) {
      showToast('No views remaining');
      return;
    }
    const entries: LightboxMediaEntry[] = [];
    for (const item of limitedItems) {
      const local = await getChatMediaLocal(item.mediaId);
      const src = local?.dataUrl || item.remoteUrl;
      if (src) {
        entries.push({
          kind: item.kind,
          src,
          title: limitedCaption || (item.kind === 'image' ? 'Shared photo' : 'Shared video'),
        });
      }
    }
    if (entries.length === 0) {
      showToast('Loading media, try again in a moment');
      return;
    }
    const usedAfter = incrementMediaViewCount(activeChatId, profile.uid, targetMsg.id);
    const leftAfter = Math.max(0, limit - usedAfter);
    setLightboxGallery({
      items: entries,
      index: 0,
      allowSave: false,
      viewLimitLabel:
        limit === 1
          ? 'View once'
          : leftAfter === 0
            ? 'Final view'
            : `${leftAfter} view left after this`,
    });
  };

  const selectedMessagesList = useMemo(() => {
    if (!selectionMode || selectedMessageIds.size === 0) return [];
    return displayedMessages.filter((m) => selectedMessageIds.has(m.id));
  }, [selectionMode, selectedMessageIds, displayedMessages]);

  const allSelectedAreMine =
    selectedMessagesList.length > 0 &&
    selectedMessagesList.every((m) => m.senderUid === profile.uid);

  const scrollToMaxBottom = (smooth = true) => {
    const el = scrollContainerRef.current;
    if (!el) {
      endRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'end' });
      return;
    }
    const maxTop = Math.max(0, el.scrollHeight - el.clientHeight);
    if (smooth && typeof el.scrollTo === 'function') {
      el.scrollTo({ top: maxTop, behavior: 'smooth' });
    } else {
      el.scrollTop = el.scrollHeight;
    }
  };

  useEffect(() => {
    if (!selectedPeer || displayedMessages.length === 0) return;
    const raf = window.requestAnimationFrame(() => scrollToMaxBottom(true));
    const timer = window.setTimeout(() => scrollToMaxBottom(false), 180);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [displayedMessages.length, selectedPeer]);

  useEffect(() => {
    if (!keyboardOpen || !selectedPeer) return;
    const timer = window.setTimeout(() => {
      scrollToMaxBottom(true);
    }, 100);
    const settleTimer = window.setTimeout(() => {
      scrollToMaxBottom(false);
    }, 280);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(settleTimer);
    };
  }, [keyboardOpen, selectedPeer]);

  const openThreadWith = (peer: HandleProfile) => {
    setSendError(null);
    setSelectedPeer(peer);
  };

  const openExistingThread = (thread: ChatThread) => {
    const isSelf = thread.uidA === thread.uidB;
    const isMeA = thread.uidA === profile.uid;
    if (isSelf) {
      openThreadWith({
        uid: profile.uid,
        handle: profile.handle,
        displayName: `${profile.displayName} (Saved Notes)`,
        avatarColor: profile.avatarColor,
        avatarUrl: profile.avatarUrl,
        bio: profile.bio,
      });
      return;
    }
    openThreadWith({
      uid: isMeA ? thread.uidB : thread.uidA,
      handle: isMeA ? thread.handleB : thread.handleA,
      displayName: isMeA ? thread.displayNameB : thread.displayNameA,
      avatarColor: isMeA ? thread.avatarColorB : thread.avatarColorA,
      bio: '',
    });
  };

  const handleMediaFilePicked = async (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: 'image' | 'video'
  ) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    setAttachMenuOpen(false);
    if (files.length === 0) return;

    setSendError(null);
    const results = await Promise.allSettled(
      files.map((file) => prepareMediaAttachment(file, kind))
    );
    const prepared: PendingMediaItem[] = [];
    let firstError: string | null = null;
    const batchTs = Date.now();
    results.forEach((res, idx) => {
      if (res.status === 'fulfilled') {
        prepared.push({
          ...res.value,
          id: `pm-${batchTs}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        });
      } else if (!firstError) {
        firstError =
          res.reason instanceof Error ? res.reason.message : 'Could not attach media.';
      }
    });

    if (prepared.length > 0) {
      if (pendingMedia.length === 0) {
        setMediaViewLimit(null);
        setMediaLimitConfirmed(false);
      }
      setPendingMedia((prev) => [...prev, ...prepared]);
      setMediaLimitPromptMode('attach');
    }
    if (firstError) {
      setSendError(firstError);
    }
  };

  const handleSend = async (
    e?: React.FormEvent,
    instantArticle?: SharedArticlePayload,
    chosenViewLimit?: MediaViewLimit
  ) => {
    if (e) e.preventDefault();
    if (!selectedPeer || !activeChatId || sendingRef.current || sendHold.shouldSuppressClick()) {
      return;
    }

    const articleToSend = instantArticle || attachedArticle || undefined;
    const mediaListToSend = instantArticle ? [] : [...pendingMedia];
    const rawDraft = instantArticle ? '' : draft.trim();
    if (!articleToSend && mediaListToSend.length === 0 && !rawDraft) return;

    if (
      !instantArticle &&
      mediaListToSend.length > 0 &&
      chosenViewLimit === undefined &&
      !mediaLimitConfirmed
    ) {
      setMediaLimitPromptMode('send');
      return;
    }

    const viewLimitToSend: MediaViewLimit =
      instantArticle || mediaListToSend.length === 0
        ? null
        : chosenViewLimit !== undefined
          ? chosenViewLimit
          : mediaViewLimit;

    sendingRef.current = true;
    setSending(true);
    setSendError(null);

    const prevDraft = draft;
    const prevAttached = attachedArticle;
    const prevMedia = pendingMedia;
    const prevReply = replyingTo;
    const prevMediaLimit = mediaViewLimit;
    const prevLimitConfirmed = mediaLimitConfirmed;

    const replyBundle = replyingTo ? parseMediaMessageList(replyingTo.message.text) : null;
    const replyVoice = replyingTo ? parseVoiceMessageText(replyingTo.message.text) : null;
    const replyGif = replyingTo ? parseGifMessageText(replyingTo.message.text) : null;
    const replySnippet = replyingTo
      ? formatMessagePreviewText(
          replyingTo.message.text,
          replyingTo.message.articleTitle || undefined
        )
          .replace(/\s+/g, ' ')
          .slice(0, 72)
      : '';
    const replyTargetName = replyingTo
      ? replyingTo.message.senderUid === profile.uid
        ? profile.displayName
        : selectedPeer.displayName || `@${replyingTo.message.senderHandle}`
      : '';
    const replyPrefix = replyingTo
      ? encodeReplyPrefix({
          replyToId: replyingTo.message.id,
          senderName: replyTargetName,
          snippet: replySnippet,
          mediaKind: replyingTo.message.articleTitle
            ? 'article'
            : replyVoice
              ? 'audio'
              : replyGif
                ? 'gif'
                : replyBundle?.items[0]?.kind,
          mediaRef: replyingTo.message.articleTitle
            ? replyingTo.message.articleThumbnail || ''
            : replyVoice
              ? replyVoice.mediaId
              : replyGif
                ? replyGif.url
                : replyBundle?.items[0]?.mediaId || replyBundle?.items[0]?.remoteUrl || '',
          viewLimit: replyBundle?.viewLimit ?? undefined,
        })
      : '';

    const baseNow = Date.now();
    const initialMsgText =
      mediaListToSend.length > 0
        ? encodeMultiMediaMessageText({
            items: mediaListToSend.map((item) => ({
              kind: item.kind,
              mediaId: item.id,
            })),
            caption: rawDraft,
            viewLimit: viewLimitToSend,
            replyPrefix: replyPrefix || undefined,
          })
        : replyPrefix
          ? (rawDraft ? `${replyPrefix}\n${rawDraft}` : replyPrefix).slice(0, 2000)
          : rawDraft;

    const tempId = `opt-${baseNow}-${Math.random().toString(36).slice(2, 7)}`;
    const optimisticItem: ChatMessage = {
      id: tempId,
      senderUid: profile.uid,
      senderHandle: profile.handle,
      kind: articleToSend ? 'article' : 'text',
      text: initialMsgText,
      articleTitle: articleToSend?.title || '',
      articleLang: articleToSend?.language || '',
      articleDescription: articleToSend?.description || '',
      articleExtract: articleToSend?.extract || '',
      articleThumbnail: articleToSend?.thumbnail || '',
      createdAt: baseNow,
    };

    if (!instantArticle) {
      setDraft('');
      setAttachedArticle(null);
      setPendingMedia([]);
      setReplyingTo(null);
      setMediaViewLimit(null);
      setMediaLimitConfirmed(false);
      setMediaLimitPromptMode(null);
    }

    if (mediaListToSend.length > 0) {
      await Promise.all(
        mediaListToSend.map((item) =>
          saveChatMediaLocal({
            id: item.id,
            kind: item.kind,
            mimeType: item.mimeType,
            name: item.name,
            dataUrl: item.dataUrl,
            createdAt: baseNow,
          })
        )
      );
    }

    popKeysRef.current.add(tempId);
    setOptimisticMessages((prev) => [...prev, optimisticItem]);
    playMessageSendSound(soundEnabled);
    const shouldCssPulse = !sendHold.lifting;
    setSendPulse(false);
    window.requestAnimationFrame(() => {
      if (shouldCssPulse) setSendPulse(true);
      scrollToMaxBottom(true);
      window.setTimeout(() => scrollToMaxBottom(false), 140);
      if (shouldCssPulse) window.setTimeout(() => setSendPulse(false), 300);
    });

    try {
      let finalMsgText = initialMsgText;
      if (mediaListToSend.length > 0) {
        const uploadedInfos = await Promise.all(
          mediaListToSend.map((item) => persistAndShareMedia(activeChatId, item))
        );
        finalMsgText = encodeMultiMediaMessageText({
          items: uploadedInfos.map((info, idx) => ({
            kind: mediaListToSend[idx].kind,
            mediaId: info.mediaId,
            remoteUrl: info.remoteUrl,
          })),
          caption: rawDraft,
          viewLimit: viewLimitToSend,
          replyPrefix: replyPrefix || undefined,
        });
        if (finalMsgText !== initialMsgText) {
          setOptimisticMessages((prev) =>
            prev.map((opt) => (opt.id === tempId ? { ...opt, text: finalMsgText } : opt))
          );
        }
      }

      await sendChatMessage({
        me: profile,
        peer: selectedPeer,
        text: finalMsgText,
        article: articleToSend,
      });
    } catch (err) {
      setOptimisticMessages((prev) => prev.filter((opt) => opt.id !== tempId));
      if (!instantArticle) {
        setDraft((cur) => cur || prevDraft);
        setAttachedArticle((cur) => cur || prevAttached);
        setPendingMedia((cur) => (cur.length > 0 ? cur : prevMedia));
        setReplyingTo((cur) => cur || prevReply);
        setMediaViewLimit(prevMediaLimit);
        setMediaLimitConfirmed(prevLimitConfirmed);
      }
      let friendly = 'Message could not be sent. Please try again.';
      if (err instanceof Error) {
        try {
          const parsed = JSON.parse(err.message);
          friendly = parsed.error || friendly;
        } catch {
          friendly = err.message || friendly;
        }
      }
      setSendError(friendly);
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const buildCurrentReplyPrefix = (): string => {
    if (!replyingTo || !selectedPeer) return '';
    const replyBundle = parseMediaMessageList(replyingTo.message.text);
    const replyVoice = parseVoiceMessageText(replyingTo.message.text);
    const replyGif = parseGifMessageText(replyingTo.message.text);
    const replySnippet = formatMessagePreviewText(
      replyingTo.message.text,
      replyingTo.message.articleTitle || undefined
    )
      .replace(/\s+/g, ' ')
      .slice(0, 72);
    const replyTargetName =
      replyingTo.message.senderUid === profile.uid
        ? profile.displayName
        : selectedPeer.displayName || `@${replyingTo.message.senderHandle}`;
    return encodeReplyPrefix({
      replyToId: replyingTo.message.id,
      senderName: replyTargetName,
      snippet: replySnippet,
      mediaKind: replyingTo.message.articleTitle
        ? 'article'
        : replyVoice
          ? 'audio'
          : replyGif
            ? 'gif'
            : replyBundle?.items[0]?.kind,
      mediaRef: replyingTo.message.articleTitle
        ? replyingTo.message.articleThumbnail || ''
        : replyVoice
          ? replyVoice.mediaId
          : replyGif
            ? replyGif.url
            : replyBundle?.items[0]?.mediaId || replyBundle?.items[0]?.remoteUrl || '',
      viewLimit: replyBundle?.viewLimit ?? undefined,
    });
  };

  const handleSendVoice = async (voice: RecordedVoicePayload) => {
    if (!selectedPeer || !activeChatId || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setSendError(null);
    setRecordingVoice(false);

    const replyPrefix = buildCurrentReplyPrefix();
    const baseNow = Date.now();
    const initialMsgText = encodeVoiceMessageText({
      mediaId: voice.id,
      durationSec: voice.durationSec,
      peaks: voice.peaks,
      replyPrefix: replyPrefix || undefined,
    });

    const tempId = `opt-${baseNow}-${Math.random().toString(36).slice(2, 7)}`;
    const optimisticItem: ChatMessage = {
      id: tempId,
      senderUid: profile.uid,
      senderHandle: profile.handle,
      kind: 'text',
      text: initialMsgText,
      articleTitle: '',
      articleLang: '',
      articleDescription: '',
      articleExtract: '',
      articleThumbnail: '',
      createdAt: baseNow,
    };

    const prevReply = replyingTo;
    setReplyingTo(null);

    await saveChatMediaLocal({
      id: voice.id,
      kind: 'audio',
      mimeType: voice.mimeType,
      name: `voice_${voice.id}`,
      dataUrl: voice.dataUrl,
      durationSec: voice.durationSec,
      peaks: voice.peaks,
      createdAt: baseNow,
    });

    popKeysRef.current.add(tempId);
    setOptimisticMessages((prev) => [...prev, optimisticItem]);
    playMessageSendSound(soundEnabled);
    window.requestAnimationFrame(() => {
      scrollToMaxBottom(true);
      window.setTimeout(() => scrollToMaxBottom(false), 140);
    });

    try {
      const uploaded = await persistAndShareVoice(activeChatId, voice);
      const finalMsgText = encodeVoiceMessageText({
        mediaId: uploaded.mediaId,
        durationSec: voice.durationSec,
        remoteUrl: uploaded.remoteUrl,
        peaks: voice.peaks,
        replyPrefix: replyPrefix || undefined,
      });
      if (finalMsgText !== initialMsgText) {
        setOptimisticMessages((prev) =>
          prev.map((opt) => (opt.id === tempId ? { ...opt, text: finalMsgText } : opt))
        );
      }
      await sendChatMessage({
        me: profile,
        peer: selectedPeer,
        text: finalMsgText,
      });
    } catch {
      setOptimisticMessages((prev) => prev.filter((opt) => opt.id !== tempId));
      setReplyingTo((cur) => cur || prevReply);
      setSendError('Voice message could not be sent. Please try again.');
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const handleSendGif = async (gif: GiphyGifItem) => {
    if (!selectedPeer || !activeChatId || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setSendError(null);
    setGifPickerOpen(false);
    setAttachMenuOpen(false);

    const replyPrefix = buildCurrentReplyPrefix();
    const aspectRatio = gif.height > 0 ? gif.width / gif.height : 1.33;
    const msgText = encodeGifMessageText({
      giphyId: gif.id,
      url: gif.url,
      aspectRatio,
      title: gif.title,
      replyPrefix: replyPrefix || undefined,
    });

    const baseNow = Date.now();
    const tempId = `opt-${baseNow}-${Math.random().toString(36).slice(2, 7)}`;
    const optimisticItem: ChatMessage = {
      id: tempId,
      senderUid: profile.uid,
      senderHandle: profile.handle,
      kind: 'text',
      text: msgText,
      articleTitle: '',
      articleLang: '',
      articleDescription: '',
      articleExtract: '',
      articleThumbnail: '',
      createdAt: baseNow,
    };

    const prevReply = replyingTo;
    setReplyingTo(null);

    popKeysRef.current.add(tempId);
    setOptimisticMessages((prev) => [...prev, optimisticItem]);
    playMessageSendSound(soundEnabled);
    window.requestAnimationFrame(() => {
      scrollToMaxBottom(true);
      window.setTimeout(() => scrollToMaxBottom(false), 140);
    });

    try {
      const { cloudId } = await persistAndShareGif(activeChatId, {
        giphyId: gif.id,
        url: gif.url,
        aspectRatio,
        title: gif.title,
      });
      const finalMsgText = cloudId
        ? encodeGifMessageText({
            giphyId: gif.id,
            url: gif.url,
            aspectRatio,
            title: gif.title,
            cloudId,
            replyPrefix: replyPrefix || undefined,
          })
        : msgText;
      if (finalMsgText !== msgText) {
        setOptimisticMessages((prev) =>
          prev.map((opt) => (opt.id === tempId ? { ...opt, text: finalMsgText } : opt))
        );
      }
      await sendChatMessage({
        me: profile,
        peer: selectedPeer,
        text: finalMsgText,
      });
    } catch {
      setOptimisticMessages((prev) => prev.filter((opt) => opt.id !== tempId));
      setReplyingTo((cur) => cur || prevReply);
      setSendError('GIF could not be sent. Please try again.');
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const selfNotesPeer: HandleProfile = {
    uid: profile.uid,
    handle: profile.handle,
    displayName: `${profile.displayName} (Notes)`,
    avatarColor: profile.avatarColor,
    avatarUrl: profile.avatarUrl,
    bio: 'Personal notes & saved article clips',
  };

  const forwardPeers = useMemo(() => {
    const q = forwardSearch.trim().toLowerCase().replace(/^@+/, '');
    const map = new Map<string, HandleProfile>();
    map.set(selfNotesPeer.uid, selfNotesPeer);
    for (const thread of threads) {
      if (thread.uidA === thread.uidB) continue;
      const isMeA = thread.uidA === profile.uid;
      const peerUid = isMeA ? thread.uidB : thread.uidA;
      if (!map.has(peerUid)) {
        map.set(peerUid, {
          uid: peerUid,
          handle: isMeA ? thread.handleB : thread.handleA,
          displayName: isMeA ? thread.displayNameB : thread.displayNameA,
          avatarColor: isMeA ? thread.avatarColorB : thread.avatarColorA,
          bio: '',
        });
      }
    }
    for (const user of directoryResults) {
      if (!map.has(user.uid)) {
        map.set(user.uid, user);
      }
    }
    const list = Array.from(map.values());
    if (!q) return list;
    return list.filter(
      (p) =>
        p.handle.toLowerCase().includes(q) ||
        p.displayName.toLowerCase().includes(q)
    );
  }, [forwardSearch, threads, directoryResults, profile, selfNotesPeer]);

  return (
    <main
      aria-label="Blinga Pages Chat"
      style={
        viewportBox
          ? { top: `${viewportBox.top}px`, height: `${viewportBox.height}px`, bottom: 'auto' }
          : undefined
      }
      className="fixed inset-x-0 top-0 bottom-0 z-30 bg-white dark:bg-[#0B0B0B] flex flex-col animate-folio-enter"
    >
      <div className="h-full w-full overflow-hidden flex flex-col md:grid md:grid-cols-[320px_1fr]">
        {/* LEFT PANE: INBOX & SEARCH BY HANDLE */}
        <div
          className={`flex flex-col min-h-0 pt-[max(0.75rem,env(safe-area-inset-top))] sm:pt-4 md:border-r border-black/5 dark:border-white/10 ${
            selectedPeer ? 'hidden md:flex' : 'flex-1 flex'
          }`}
        >
          <div className="px-3.5 pt-2.5 pb-2 flex justify-center">
            <div
              {...inboxSearchHold.handlers}
              style={inboxSearchHold.style}
              onDragStart={(e) => e.preventDefault()}
              className={`relative w-full max-w-[240px] rounded-full touch-none ${
                inboxSearchHold.lifting ? 'z-30' : 'z-10'
              } ${inboxSearchHold.held ? 'folio-no-select select-none' : ''}`}
            >
              <Search className="w-3.5 h-3.5 text-neutral-500 dark:text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 z-10 pointer-events-none" />
              <input
                ref={inboxSearchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onDragStart={(e) => e.preventDefault()}
                draggable={false}
                placeholder="Search friend"
                className={`folio-glass-subtle w-full rounded-full pl-9 pr-4 py-2 text-xs text-black dark:text-white placeholder:text-neutral-400 touch-none focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20 ${
                  inboxSearchHold.held ? 'folio-no-select select-none pointer-events-none' : ''
                }`}
              />
            </div>
          </div>

          <div className="relative flex-1 min-h-0 flex flex-col">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 z-10 h-6 bg-gradient-to-b from-white via-white/80 to-transparent dark:from-[#0B0B0B] dark:via-[#0B0B0B]/80 dark:to-transparent"
            />
            <div
              className={`flex-1 min-h-0 overflow-y-auto px-2.5 pt-2 space-y-3 transition-[padding-bottom] duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                keyboardOpen
                  ? 'pb-4'
                  : 'pb-[max(5.5rem,calc(env(safe-area-inset-bottom)+5rem))] sm:pb-24'
              }`}
            >
            {/* Status / Stories Strip */}
            {!searchQuery.trim() && (
              <StoriesStrip
                profile={profile}
                onlineUids={onlineUids}
                onOpenStory={onOpenStoryAuthor}
                onOpenComposer={onOpenStoryComposer}
              />
            )}

            {/* Centered Section Switcher: Recent chats & People you may know with sliding draggable pill */}
            {!searchQuery.trim() && (
              <div className="pt-0.5 flex justify-center">
                <DraggableSegmentedControl<'recent' | 'people'>
                  ariaLabel="Chat inbox sections"
                  soundEnabled={soundEnabled}
                  surfaceClassName="folio-glass-subtle w-fit max-w-full"
                  pillClassName="bg-black dark:bg-white shadow-sm"
                  activeTextClassName="text-white dark:text-black font-semibold"
                  inactiveTextClassName="text-neutral-600 dark:text-neutral-300 hover:text-black dark:hover:text-white"
                  buttonClassName="px-3 py-1.5 text-[11px] leading-none"
                  value={inboxSection}
                  onChange={setInboxSection}
                  options={INBOX_SECTION_OPTIONS}
                />
              </div>
            )}

            {/* Recent Conversations */}
            {!searchQuery.trim() && inboxSection === 'recent' && (
              <div className="space-y-1">
                {threads.filter((t) => t.uidA !== t.uidB).length === 0 ? (
                  <p className="px-3 py-4 text-xs text-neutral-500 dark:text-neutral-400 text-center">
                    No recent chats yet. Tap People you may know to start one.
                  </p>
                ) : (
                  threads
                    .filter((t) => t.uidA !== t.uidB)
                    .map((thread) => {
                      const isMeA = thread.uidA === profile.uid;
                      const peerUid = isMeA ? thread.uidB : thread.uidA;
                      const peerHandle = isMeA ? thread.handleB : thread.handleA;
                      const peerName = isMeA ? thread.displayNameB : thread.displayNameA;
                      const peerColor = isMeA ? thread.avatarColorB : thread.avatarColorA;
                      const peerProfile: HandleProfile = {
                        uid: peerUid,
                        handle: peerHandle,
                        displayName: peerName,
                        avatarColor: peerColor,
                        bio: '',
                      };
                      const hasUnread =
                        thread.unreadByUid === profile.uid && thread.unreadCount > 0;
                      const isActive = selectedPeer?.uid === peerUid;
                      const isPeerOnline = onlineUids.has(peerUid);
                      const hasStory = activeStoryUids.has(peerUid);
                      const hasUnviewedStory = unviewedStoryUids.has(peerUid);

                      return (
                        <div
                          key={thread.chatId}
                          className={`w-full px-2 py-2 rounded-2xl transition-colors flex flex-col items-center ${
                            isActive
                              ? 'bg-black/8 dark:bg-white/12'
                              : 'hover:bg-black/5 dark:hover:bg-white/10'
                          }`}
                        >
                          <div className="w-full flex items-center justify-center gap-2">
                            <RecentChatUserPill
                              peerProfile={peerProfile}
                              isPeerOnline={isPeerOnline}
                              hasStory={hasStory}
                              hasUnviewedStory={hasUnviewedStory}
                              onOpenProfileChoice={openProfileChoice}
                              onOpenThread={() => openExistingThread(thread)}
                            />
                            {hasUnread && (
                              <button
                                type="button"
                                onClick={() => openExistingThread(thread)}
                                className="flex items-center shrink-0 active:scale-95 transition-transform"
                                aria-label={`Open ${thread.unreadCount} unread messages from ${peerName}`}
                              >
                                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-black text-white dark:bg-white dark:text-black text-[10px] font-semibold flex items-center justify-center shrink-0">
                                  {thread.unreadCount}
                                </span>
                              </button>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => openExistingThread(thread)}
                            className="mt-1 px-2 w-full text-center active:scale-[0.985] transition-transform duration-150"
                          >
                            <p
                              className={`text-[11px] truncate ${
                                hasUnread
                                  ? 'font-semibold text-black dark:text-white'
                                  : 'text-neutral-500 dark:text-neutral-400'
                              }`}
                            >
                              {stripLeadingMediaEmoji(thread.lastMessageText)}
                            </p>
                          </button>
                        </div>
                      );
                    })
                )}
              </div>
            )}

            {/* People Directory */}
            {(Boolean(searchQuery.trim()) || inboxSection === 'people') && (
            <div className="space-y-1">
              {searchQuery.trim() && (
                <div className="px-2 pt-1 flex items-center justify-center gap-1.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                    Matching @handles
                  </p>
                  {searchingUsers && <Loader2 className="w-3 h-3 animate-spin text-neutral-400" />}
                </div>
              )}

              {directoryResults.length === 0 && !searchingUsers ? (
                <p className="px-3 py-3 text-xs text-neutral-500 dark:text-neutral-400 text-center">
                  {searchQuery.trim()
                    ? `No reader found for "@${normalizeHandle(searchQuery)}".`
                    : 'Share your @handle with friends so they can join Blinga Pages, follow you, and chat!'}
                </p>
              ) : (
                directoryResults.map((user) => {
                  const hasStory = activeStoryUids.has(user.uid);
                  const hasUnviewedStory = unviewedStoryUids.has(user.uid);
                  const followed = isFollowingUser(user.uid);
                  const busy = followBusyUids.has(user.uid);
                  return (
                    <div
                      key={user.uid}
                      className="w-full px-2 py-2 rounded-2xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors flex flex-wrap items-center justify-center gap-2"
                    >
                      <RecentChatUserPill
                        peerProfile={user}
                        isPeerOnline={onlineUids.has(user.uid)}
                        hasStory={hasStory}
                        hasUnviewedStory={hasUnviewedStory}
                        onOpenProfileChoice={openProfileChoice}
                        onOpenThread={() => openThreadWith(user)}
                      />
                      <div className="flex items-center gap-1.5 shrink-0">
                        <DirectoryActionPillButton
                          disabled={busy}
                          onClick={() => void handleToggleFollow(user)}
                          className={`px-3.5 py-2 rounded-full text-[11px] font-semibold flex items-center gap-1 ${
                            followed
                              ? 'folio-glass text-neutral-800 dark:text-neutral-100'
                              : 'folio-glass-yellow'
                          }`}
                        >
                          {busy && <Loader2 className="w-3 h-3 animate-spin pointer-events-none" />}
                          <span className="pointer-events-none">
                            {followed ? 'Unfollow' : 'Follow'}
                          </span>
                        </DirectoryActionPillButton>
                        {followed && (
                          <DirectoryActionPillButton
                            onClick={() => openThreadWith(user)}
                            ariaLabel={`Message ${user.displayName}`}
                            title="Message"
                            className="folio-glass-yellow w-8 h-8 rounded-full flex items-center justify-center"
                          >
                            <MessageCircle className="w-3.5 h-3.5 pointer-events-none" />
                          </DirectoryActionPillButton>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            )}
          </div>
          </div>
        </div>

        {/* RIGHT PANE: CONVERSATION */}
        <div
          className={`relative flex-col min-h-0 ${
            selectedPeer
              ? 'flex-1 flex'
              : 'hidden md:flex md:pt-20 md:pb-24'
          }`}
        >
          {!selectedPeer ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-8 space-y-3">
              <div className="folio-glass-pill w-12 h-12 rounded-full flex items-center justify-center text-neutral-600 dark:text-neutral-300">
                <MessageCircle className="w-5 h-5" />
              </div>
              <p className="text-sm font-semibold text-black dark:text-white">
                Select a conversation
              </p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-xs">
                Pick a chat, open your Saved Notes, or search any @handle to message and share articles.
              </p>
            </div>
          ) : (
            <>
              {/* Thread Header */}
              <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex justify-center px-3 sm:px-5 pt-[max(0.5rem,env(safe-area-inset-top))]">
                {selectionMode ? (
                  <div className="pointer-events-auto relative w-fit max-w-full rounded-full p-1.5 flex items-center gap-2.5">
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 z-0 rounded-full folio-glass"
                    />
                    <button
                      type="button"
                      {...cancelSelectHold.handlers}
                      style={cancelSelectHold.style}
                      onClick={() => {
                        if (cancelSelectHold.shouldSuppressClick()) return;
                        exitSelectionMode();
                      }}
                      aria-label="Cancel selection"
                      className={`folio-glass-yellow relative touch-none select-none w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                        cancelSelectHold.lifting ? 'z-30' : 'z-10'
                      }`}
                    >
                      <X className="w-4 h-4 pointer-events-none" />
                    </button>
                    <p className="relative z-10 text-[13.5px] font-semibold text-black dark:text-white truncate tabular-nums whitespace-nowrap">
                      {selectedMessagesList.length} selected
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedMessagesList.length === displayedMessages.length) {
                          setSelectedMessageIds(new Set());
                        } else {
                          setSelectedMessageIds(new Set(displayedMessages.map((m) => m.id)));
                        }
                      }}
                      className="relative z-10 px-3 py-1.5 rounded-full text-[11px] font-medium text-neutral-800 dark:text-neutral-100 bg-black/[0.06] dark:bg-white/[0.1] hover:bg-black/[0.1] dark:hover:bg-white/[0.16] shrink-0 active:scale-95 transition whitespace-nowrap"
                    >
                      {selectedMessagesList.length === displayedMessages.length
                        ? 'Clear'
                        : 'Select all'}
                    </button>
                  </div>
                ) : (
                  <div className="pointer-events-auto relative w-fit max-w-full rounded-full p-1.5 flex items-center gap-2.5">
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 z-0 rounded-full folio-glass"
                    />
                    <button
                      type="button"
                      {...backHold.handlers}
                      onClick={() => {
                        if (backHold.shouldSuppressClick()) return;
                        window.setTimeout(() => {
                          setSelectedPeer(null);
                          setSendError(null);
                        }, 150);
                      }}
                      style={backHold.style}
                      aria-label="Back to chats"
                      className={`folio-glass-yellow relative touch-none select-none w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                        backHold.lifting ? 'z-30' : 'z-10'
                      }`}
                    >
                      <ArrowLeft className="w-4 h-4 pointer-events-none" />
                    </button>

                    <div className="relative z-10 flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        {...(selectedPeer.uid !== profile.uid
                          ? makeProfileHoldHandlers(selectedPeer)
                          : {})}
                        onClick={() => {
                          if (profileHoldSuppressClickRef.current) {
                            profileHoldSuppressClickRef.current = false;
                            return;
                          }
                          if (selectedPeer.uid === profile.uid) {
                            if (activeStoryUids.has(profile.uid)) {
                              onOpenStoryAuthor?.(profile.uid);
                            } else {
                              onOpenStoryComposer?.();
                            }
                          } else {
                            openProfileChoice(selectedPeer);
                          }
                        }}
                        aria-label={
                          selectedPeer.uid === profile.uid
                            ? activeStoryUids.has(profile.uid)
                              ? 'View your status'
                              : 'Add status'
                            : `View ${selectedPeer.displayName}'s photo or status`
                        }
                        className="relative shrink-0 active:scale-95 transition-transform touch-manipulation"
                      >
                        <div
                          className={`rounded-full ${
                            activeStoryUids.has(selectedPeer.uid)
                              ? selectedPeer.uid === profile.uid || unviewedStoryUids.has(selectedPeer.uid)
                                ? 'ring-2 ring-yellow-400 ring-offset-1 ring-offset-white/70 dark:ring-offset-zinc-900/70'
                                : 'ring-2 ring-neutral-300 dark:ring-neutral-600 ring-offset-1 ring-offset-white/70 dark:ring-offset-zinc-900/70 opacity-80'
                              : ''
                          }`}
                        >
                          <UserAvatar
                            uid={selectedPeer.uid}
                            name={selectedPeer.displayName}
                            avatarColor={selectedPeer.avatarColor}
                            avatarUrl={selectedPeer.avatarUrl}
                            className="w-9 h-9"
                            textClassName="text-xs font-semibold"
                          />
                        </div>
                        {selectedPeer.uid !== profile.uid && onlineUids.has(selectedPeer.uid) && (
                          <span
                            aria-label="Online"
                            className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-yellow-400 ring-[1.5px] ring-white/90 dark:ring-zinc-900/90"
                          />
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={selectedPeer.uid === profile.uid}
                        {...(selectedPeer.uid !== profile.uid
                          ? makeProfileHoldHandlers(selectedPeer)
                          : {})}
                        onClick={() => {
                          if (profileHoldSuppressClickRef.current) {
                            profileHoldSuppressClickRef.current = false;
                            return;
                          }
                          if (selectedPeer.uid !== profile.uid) {
                            openProfileChoice(selectedPeer);
                          }
                        }}
                        className={`min-w-0 text-left ${
                          hasHeaderCallButtons ? 'pr-2' : 'pr-3'
                        } ${
                          selectedPeer.uid !== profile.uid ? 'hover:opacity-75 cursor-pointer' : 'cursor-default'
                        }`}
                      >
                        <p className="text-[13.5px] font-semibold leading-none text-black dark:text-white truncate whitespace-nowrap">
                          {selectedPeer.displayName}
                        </p>
                        {peerLastActiveLabel && (
                          <p className="mt-1 text-[10.5px] leading-none text-neutral-500 dark:text-neutral-400 truncate whitespace-nowrap">
                            {peerLastActiveLabel}
                          </p>
                        )}
                      </button>
                    </div>

                    {hasHeaderCallButtons && onStartCall && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          {...audioCallHold.handlers}
                          style={audioCallHold.style}
                          onClick={() => {
                            if (audioCallHold.shouldSuppressClick()) return;
                            onStartCall(selectedPeer, 'audio');
                          }}
                          aria-label={`Audio call ${selectedPeer.displayName}`}
                          className={`folio-glass-yellow relative touch-none select-none w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                            audioCallHold.lifting ? 'z-30' : 'z-10'
                          }`}
                        >
                          <Phone className="w-4 h-4 pointer-events-none" />
                        </button>
                        <button
                          type="button"
                          {...videoCallHold.handlers}
                          style={videoCallHold.style}
                          onClick={() => {
                            if (videoCallHold.shouldSuppressClick()) return;
                            onStartCall(selectedPeer, 'video');
                          }}
                          aria-label={`Video call ${selectedPeer.displayName}`}
                          className={`folio-glass-yellow relative touch-none select-none w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                            videoCallHold.lifting ? 'z-30' : 'z-10'
                          }`}
                        >
                          <Video className="w-4 h-4 pointer-events-none" />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Messages Stream */}
              <div
                ref={scrollContainerRef}
                onScroll={() => {
                  holdCancelledByMoveRef.current = true;
                  clearHoldTimer();
                }}
                className="relative z-0 isolate [contain:paint] flex-1 min-h-0 overflow-y-auto overflow-x-hidden flex flex-col px-4 bg-white dark:bg-[#0B0B0B] transition-[padding-bottom] duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
                style={{
                  paddingTop: 'calc(4.35rem + env(safe-area-inset-top))',
                  paddingBottom: selectionMode
                    ? `calc(4.75rem + env(safe-area-inset-bottom))`
                    : `calc(${
                        4.15 +
                        (replyingTo || pendingMedia.length > 0 || attachedArticle
                          ? 0.45 +
                            (replyingTo ? 2.75 : 0) +
                            (attachedArticle ? 2.75 : 0) +
                            (pendingMedia.length > 1
                              ? 3.5
                              : pendingMedia.length === 1
                                ? 2.75
                                : 0)
                          : 0) +
                        Math.max(0, composerHeight - 40) / 16
                      }rem + env(safe-area-inset-bottom))`,
                }}
              >
                <div className="w-full max-w-2xl mx-auto shrink-0 mt-auto space-y-3 folio-no-select">
                  {messagesLoading && displayedMessages.length === 0 ? (
                    <div className="h-full flex items-center justify-center">
                      <Loader2 className="w-5 h-5 animate-spin text-neutral-400" />
                    </div>
                  ) : displayedMessages.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center px-4 space-y-1.5">
                      <p className="text-sm font-medium text-black dark:text-white">
                        Say hello to {selectedPeer.displayName}!
                      </p>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">
                        Send a message, or drop an encyclopedia article right into this chat!
                      </p>
                    </div>
                  ) : (
                    displayedMessages.map((msg, idx) => {
                      const isMine = msg.senderUid === profile.uid;
                      const isLast = idx === displayedMessages.length - 1;
                      const periodLabel = getSimplePeriodLabel(msg.createdAt);
                      const prevPeriodLabel =
                        idx > 0 ? getSimplePeriodLabel(displayedMessages[idx - 1].createdAt) : null;
                      const showPeriodHeader = periodLabel !== prevPeriodLabel;
                      const renderKey = stableKeyByDbIdRef.current.get(msg.id) || msg.id;
                      const shouldPop =
                        popKeysRef.current.has(renderKey) || popKeysRef.current.has(msg.id);
                      const popClass = shouldPop
                        ? isMine
                          ? 'animate-msg-pop-sent'
                          : 'animate-msg-pop-received'
                        : '';
                      const msgReactions = reactionsMap[msg.id] || msg.reactions || {};
                      const reactionEntries = Object.entries(msgReactions);
                      const groupedReactions = Array.from(
                        reactionEntries.reduce((acc, [uid, emoji]) => {
                          const cur = acc.get(emoji) || { emoji, count: 0, mine: false };
                          cur.count += 1;
                          if (uid === profile.uid) cur.mine = true;
                          acc.set(emoji, cur);
                          return acc;
                        }, new Map<string, { emoji: string; count: number; mine: boolean }>())
                      ).map(([, v]) => v);

                      const isSwiping = !selectionMode && swipeState?.msgId === msg.id;
                      const swipeOffset = isSwiping ? swipeState.offsetX : 0;
                      const isSelected = selectionMode && selectedMessageIds.has(msg.id);
                      const { reply: replyMeta, body: messageBodyText } = stripReplyPrefix(
                        msg.text || ''
                      );
                      const replyTargetLabel = replyMeta
                        ? replyMeta.senderName === profile.displayName
                          ? isMine
                            ? 'yourself'
                            : 'you'
                          : replyMeta.senderName || ''
                        : '';
                      const isHighlighted = highlightedMsgId === msg.id;

                      return (
                        <React.Fragment key={renderKey}>
                          {showPeriodHeader && (
                            <div className="flex justify-center pt-2 pb-1">
                              <span className="text-[11px] font-medium text-neutral-400 dark:text-neutral-500">
                                {periodLabel}
                              </span>
                            </div>
                          )}
                          <div
                            ref={(el) => {
                              if (el) {
                                msgRowRefs.current.set(msg.id, el);
                              } else {
                                msgRowRefs.current.delete(msg.id);
                              }
                            }}
                            onClick={
                              selectionMode ? () => toggleSelectMessage(msg.id) : undefined
                            }
                            className={`relative flex items-center gap-2.5 transition-all duration-300 ${popClass} ${
                              selectionMode ? 'cursor-pointer rounded-2xl py-0.5' : ''
                            } ${
                              isSelected
                                ? 'bg-amber-400/[0.08] dark:bg-amber-300/[0.09]'
                                : isHighlighted
                                  ? 'rounded-2xl bg-amber-400/15 dark:bg-amber-300/15 ring-1 ring-amber-400/40'
                                  : ''
                            }`}
                          >
                            {selectionMode && (
                              <span
                                aria-hidden="true"
                                className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-all ${
                                  isSelected
                                    ? 'folio-glass-yellow text-[#1A1604] dark:text-[#FEF9C3] scale-105'
                                    : 'border border-black/25 dark:border-white/30 bg-transparent'
                                }`}
                              >
                                {isSelected && <Check className="w-3 h-3 stroke-[2.5]" />}
                              </span>
                            )}

                            <div className={`relative flex-1 min-w-0 flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                              {isSwiping && Math.abs(swipeOffset) > 4 && (
                                <div
                                  aria-hidden="true"
                                  className={`pointer-events-none absolute top-1/2 w-8 h-8 rounded-full folio-glass-pill flex items-center justify-center ${
                                    swipeOffset > 0 ? 'left-0.5' : 'right-0.5'
                                  }`}
                                  style={{
                                    opacity: Math.min(1, Math.abs(swipeOffset) / 34),
                                    transform: `translateY(-50%) scale(${Math.min(
                                      1.12,
                                      0.55 + (Math.abs(swipeOffset) / 34) * 0.55
                                    )})`,
                                  }}
                                >
                                  <CornerUpLeft
                                    className={`w-4 h-4 ${
                                      Math.abs(swipeOffset) >= 34
                                        ? 'text-black dark:text-white'
                                        : 'text-neutral-500 dark:text-neutral-400'
                                    }`}
                                  />
                                </div>
                              )}
                              <div
                                {...(selectionMode ? {} : getHoldHandlers(msg, isMine))}
                                style={{
                                  transform: swipeOffset
                                    ? `translate3d(${swipeOffset}px, 0, 0)`
                                    : undefined,
                                  transition: isSwiping
                                    ? 'none'
                                    : 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)',
                                }}
                                className={`w-full flex flex-col ${isMine ? 'items-end' : 'items-start'} folio-no-select touch-pan-y`}
                              >
                                {replyMeta && (() => {
                                  const repliedOriginal = replyMeta.replyToId
                                    ? messageByIdMap.get(replyMeta.replyToId)
                                    : undefined;
                                  return (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void handleOpenReplyTarget(repliedOriginal, replyMeta);
                                      }}
                                      className={`folio-glass-pill rounded-2xl px-2.5 py-1.5 mb-1 max-w-[76%] flex items-center gap-2 text-left transition-transform active:scale-[0.98] cursor-pointer ${
                                        isMine ? 'mr-2.5' : 'ml-2.5'
                                      }`}
                                    >
                                      <span className="w-[3px] h-6 rounded-full bg-amber-500/85 dark:bg-amber-300/85 shrink-0" />
                                      <ReplyThumbnailBadge
                                        reply={replyMeta}
                                        originalMessage={repliedOriginal}
                                        myUid={profile.uid}
                                      />
                                      <div className="min-w-0">
                                        {replyTargetLabel && (
                                          <p className="text-[10px] font-medium text-neutral-500 dark:text-neutral-400 leading-tight truncate">
                                            Replied to {replyTargetLabel}
                                          </p>
                                        )}
                                        <p className="text-xs font-medium text-black dark:text-white leading-tight truncate">
                                          {stripLeadingMediaEmoji(replyMeta.snippet)}
                                        </p>
                                      </div>
                                    </button>
                                  );
                                })()}

                                {msg.kind === 'article' && msg.articleTitle && (
                                  isMine ? (
                                    <UnifiedSentBubble
                                      withTail={!messageBodyText}
                                      onClick={() => {
                                        if (suppressNextClickRef.current) {
                                          suppressNextClickRef.current = false;
                                          return;
                                        }
                                        if (!msg.articleTitle) return;
                                        onOpenArticle(msg.articleTitle, msg.articleLang || 'en');
                                      }}
                                      className="mr-2.5 w-full max-w-[340px] p-3.5 mb-1 text-[#1A1604] dark:text-[#FEF9C3] transition-all group active:scale-[0.99] hover:brightness-[0.98] dark:hover:brightness-110"
                                    >
                                      <div className="flex items-start gap-3">
                                        {msg.articleThumbnail && (
                                          <img
                                            src={msg.articleThumbnail}
                                            alt=""
                                            className="w-14 h-14 rounded-xl object-cover shrink-0"
                                          />
                                        )}
                                        <div className="min-w-0 flex-1 space-y-1">
                                          <div className="flex items-center justify-between gap-1">
                                            <span className="text-[10px] font-mono uppercase text-amber-950/65 dark:text-amber-200/75">
                                              {msg.articleLang || 'en'} · Wikipedia
                                            </span>
                                            <ArrowUpRight className="w-3.5 h-3.5 shrink-0 text-amber-950/65 dark:text-amber-200/80" />
                                          </div>
                                          <p className="text-sm font-semibold line-clamp-2 text-neutral-950 dark:text-amber-50">
                                            {msg.articleTitle}
                                          </p>
                                          {msg.articleDescription && (
                                            <p className="text-xs line-clamp-2 text-amber-950/75 dark:text-amber-100/75">
                                              {msg.articleDescription}
                                            </p>
                                          )}
                                        </div>
                                      </div>
                                    </UnifiedSentBubble>
                                  ) : (
                                    <UnifiedReceivedBubble
                                      withTail={!messageBodyText}
                                      onClick={() => {
                                        if (suppressNextClickRef.current) {
                                          suppressNextClickRef.current = false;
                                          return;
                                        }
                                        if (!msg.articleTitle) return;
                                        onOpenArticle(msg.articleTitle, msg.articleLang || 'en');
                                      }}
                                      className="ml-2.5 w-full max-w-[340px] p-3.5 mb-1 text-black dark:text-white transition-all group active:scale-[0.99] hover:brightness-[0.98] dark:hover:brightness-110"
                                    >
                                      <div className="flex items-start gap-3">
                                        {msg.articleThumbnail && (
                                          <img
                                            src={msg.articleThumbnail}
                                            alt=""
                                            className="w-14 h-14 rounded-xl object-cover shrink-0"
                                          />
                                        )}
                                        <div className="min-w-0 flex-1 space-y-1">
                                          <div className="flex items-center justify-between gap-1">
                                            <span className="text-[10px] font-mono uppercase text-neutral-500 dark:text-neutral-400">
                                              {msg.articleLang || 'en'} · Wikipedia
                                            </span>
                                            <ArrowUpRight className="w-3.5 h-3.5 shrink-0 text-neutral-500 dark:text-neutral-400 group-hover:text-black dark:group-hover:text-white" />
                                          </div>
                                          <p className="text-sm font-semibold line-clamp-2 text-black dark:text-white">
                                            {msg.articleTitle}
                                          </p>
                                          {msg.articleDescription && (
                                            <p className="text-xs line-clamp-2 text-neutral-600 dark:text-neutral-300">
                                              {msg.articleDescription}
                                            </p>
                                          )}
                                        </div>
                                      </div>
                                    </UnifiedReceivedBubble>
                                  )
                                )}

                                {messageBodyText && (() => {
                                  const voice = parseVoiceMessageText(messageBodyText);
                                  if (voice) {
                                    return isMine ? (
                                      <UnifiedSentBubble
                                        withTail
                                        className="w-fit max-w-[82%] mr-2.5 px-3 py-2 text-[#1A1604] dark:text-[#FEF9C3]"
                                      >
                                        <VoiceMessageBubble
                                          chatId={activeChatId || undefined}
                                          mediaId={voice.mediaId}
                                          durationSec={voice.durationSec}
                                          remoteUrl={voice.remoteUrl}
                                          peaks={voice.peaks}
                                          isMine
                                        />
                                      </UnifiedSentBubble>
                                    ) : (
                                      <UnifiedReceivedBubble
                                        withTail
                                        className="w-fit max-w-[82%] ml-2.5 px-3 py-2 text-black dark:text-white"
                                      >
                                        <VoiceMessageBubble
                                          chatId={activeChatId || undefined}
                                          mediaId={voice.mediaId}
                                          durationSec={voice.durationSec}
                                          remoteUrl={voice.remoteUrl}
                                          peaks={voice.peaks}
                                          isMine={false}
                                        />
                                      </UnifiedReceivedBubble>
                                    );
                                  }

                                  const gif = parseGifMessageText(messageBodyText);
                                  if (gif) {
                                    const openGifLightbox = () => {
                                      if (suppressNextClickRef.current) {
                                        suppressNextClickRef.current = false;
                                        return;
                                      }
                                      setLightboxGallery({
                                        items: [
                                          {
                                            kind: 'image',
                                            src: gif.url,
                                            title: gif.title || 'GIF',
                                          },
                                        ],
                                        index: 0,
                                        allowSave: true,
                                      });
                                    };
                                    const gifContent = (
                                      <button
                                        type="button"
                                        onClick={openGifLightbox}
                                        aria-label={gif.title ? `Open GIF: ${gif.title}` : 'Open GIF'}
                                        style={{ aspectRatio: String(gif.aspectRatio) }}
                                        className="relative block w-[220px] sm:w-[248px] max-w-full rounded-[14px] overflow-hidden bg-black/10 dark:bg-white/10 active:scale-[0.98] transition-transform"
                                      >
                                        <img
                                          src={gif.url}
                                          alt={gif.title || 'GIF'}
                                          loading="lazy"
                                          className="w-full h-full object-cover"
                                        />
                                        <span className="pointer-events-none absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-black/55 backdrop-blur-sm text-[9px] font-bold tracking-wider uppercase text-white">
                                          GIF
                                        </span>
                                      </button>
                                    );
                                    return isMine ? (
                                      <UnifiedSentBubble
                                        withTail
                                        className="w-fit max-w-[78%] mr-2.5 p-1.5 text-[#1A1604] dark:text-[#FEF9C3]"
                                      >
                                        {gifContent}
                                      </UnifiedSentBubble>
                                    ) : (
                                      <UnifiedReceivedBubble
                                        withTail
                                        className="w-fit max-w-[78%] ml-2.5 p-1.5 text-black dark:text-white"
                                      >
                                        {gifContent}
                                      </UnifiedReceivedBubble>
                                    );
                                  }

                                  const bundle = parseMediaMessageList(messageBodyText);
                                  if (bundle) {
                                    const openMedia = (
                                      entries: LightboxMediaEntry[],
                                      entryIdx: number,
                                      allowSave: boolean
                                    ) => {
                                      if (suppressNextClickRef.current) {
                                        suppressNextClickRef.current = false;
                                        return;
                                      }
                                      setLightboxGallery({
                                        items: entries,
                                        index: entryIdx,
                                        allowSave,
                                      });
                                    };
                                    const openLimitedMedia = async (
                                      limitedItems: ParsedChatMediaItem[],
                                      limitedCaption?: string
                                    ) => {
                                      if (suppressNextClickRef.current) {
                                        suppressNextClickRef.current = false;
                                        return;
                                      }
                                      await openLimitedForMessage(msg, limitedItems, limitedCaption);
                                    };
                                    const viewsUsed = mediaViewsMap[msg.id] || 0;
                                    return isMine ? (
                                      <UnifiedSentBubble
                                        withTail
                                        className="w-fit max-w-[78%] mr-2.5 p-2 text-[#1A1604] dark:text-[#FEF9C3]"
                                      >
                                        <ChatMediaView
                                          items={bundle.items}
                                          caption={bundle.caption}
                                          isMine
                                          viewLimit={bundle.viewLimit ?? null}
                                          viewsUsed={viewsUsed}
                                          onOpenMedia={openMedia}
                                          onSavedToast={showToast}
                                        />
                                      </UnifiedSentBubble>
                                    ) : (
                                      <UnifiedReceivedBubble
                                        withTail
                                        className="w-fit max-w-[78%] ml-2.5 p-2 text-black dark:text-white"
                                      >
                                        <ChatMediaView
                                          items={bundle.items}
                                          caption={bundle.caption}
                                          isMine={false}
                                          viewLimit={bundle.viewLimit ?? null}
                                          viewsUsed={viewsUsed}
                                          onOpenMedia={openMedia}
                                          onOpenLimitedMedia={(lItems, lCap) =>
                                            void openLimitedMedia(lItems, lCap)
                                          }
                                          onSavedToast={showToast}
                                        />
                                      </UnifiedReceivedBubble>
                                    );
                                  }
                                  return isMine ? (
                                    <UnifiedSentBubble
                                      withTail
                                      className="w-fit max-w-[78%] mr-2.5 px-3.5 py-2 text-sm leading-relaxed break-words text-[#1A1604] dark:text-[#FEF9C3]"
                                    >
                                      {messageBodyText}
                                    </UnifiedSentBubble>
                                  ) : (
                                    <UnifiedReceivedBubble
                                      withTail
                                      className="w-fit max-w-[78%] ml-2.5 px-3.5 py-2 text-sm leading-relaxed break-words text-black dark:text-white"
                                    >
                                      {messageBodyText}
                                    </UnifiedReceivedBubble>
                                  );
                                })()}
                              </div>

                              {groupedReactions.length > 0 && (
                                <div
                                  className={`relative z-10 flex items-center gap-1 ${
                                    isMine ? '-mt-2 mr-3.5 mb-0.5' : '-mt-2 ml-3.5 mb-0.5'
                                  } ${selectionMode ? 'pointer-events-none' : ''}`}
                                >
                                {groupedReactions.map((r) => (
                                  <button
                                    key={`${r.emoji}-${r.count}`}
                                    type="button"
                                    onClick={() => {
                                      if (!activeChatId) return;
                                      void toggleMessageReaction({
                                        chatId: activeChatId,
                                        messageId: msg.id,
                                        uid: profile.uid,
                                        emoji: r.emoji,
                                      });
                                    }}
                                    aria-label={`Reaction ${r.emoji}`}
                                    className={`folio-glass-pill animate-reaction-pop inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] leading-none active:scale-95 transition-transform ${
                                      r.mine ? 'ring-1 ring-black/15 dark:ring-white/25' : ''
                                    }`}
                                  >
                                    <span>{r.emoji}</span>
                                    {r.count > 1 && (
                                      <span className="text-[9px] font-semibold tabular-nums text-neutral-600 dark:text-neutral-300">
                                        {r.count}
                                      </span>
                                    )}
                                  </button>
                                ))}
                              </div>
                            )}

                              {isMine && msg.id === lastSeenOutgoingMsgId && peerReceipt ? (
                                <span
                                  className={`text-[10px] text-neutral-400 mt-1 tabular-nums ${
                                    isMine ? 'pr-3.5 pl-1' : 'px-1'
                                  }`}
                                >
                                  {`Seen ${formatSeenAgo(peerReceipt.lastReadAt, nowTick)}`}
                                </span>
                              ) : isLast ? (
                                <span
                                  className={`text-[10px] text-neutral-400 mt-1 tabular-nums ${
                                    isMine ? 'pr-3.5 pl-1' : 'px-1'
                                  }`}
                                >
                                  {formatSimpleAgo(msg.createdAt)}
                                </span>
                              ) : (
                                <span
                                  aria-hidden="true"
                                  className={`text-[8px] leading-none font-medium text-neutral-400/75 dark:text-neutral-500/80 mt-1 tabular-nums ${
                                    isMine ? 'pr-3.5 pl-1' : 'px-1'
                                  }`}
                                >
                                  {formatTinyClock(msg.createdAt)}
                                </span>
                              )}
                            </div>
                          </div>
                        </React.Fragment>
                      );
                    })
                  )}
                  <div ref={endRef} />
                </div>
              </div>

              {selectionMode ? (
                <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 px-3 sm:px-5 pt-1 pb-[max(0.65rem,env(safe-area-inset-bottom))]">
                  <div className="pointer-events-auto max-w-2xl mx-auto folio-glass rounded-2xl p-1.5 flex items-center justify-between gap-1 animate-folio-enter">
                    <button
                      type="button"
                      disabled={selectedMessagesList.length === 0}
                      onClick={() => handleOpenForwardSelected(selectedMessagesList)}
                      className="flex-1 min-w-0 py-2 px-2 rounded-xl flex items-center justify-center gap-1.5 text-[11px] sm:text-xs font-semibold text-black dark:text-white hover:bg-black/5 dark:hover:bg-white/10 active:scale-[0.98] transition-all disabled:opacity-35 disabled:pointer-events-none"
                    >
                      <Forward className="w-4 h-4 shrink-0" />
                      <span className="truncate">Forward</span>
                    </button>

                    <button
                      type="button"
                      disabled={!allSelectedAreMine}
                      onClick={() => {
                        if (!allSelectedAreMine) return;
                        void handleBulkDeleteForEveryone(selectedMessagesList);
                      }}
                      className="flex-1 min-w-0 py-2 px-2 rounded-xl flex items-center justify-center gap-1.5 text-[11px] sm:text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/10 active:scale-[0.98] transition-all disabled:opacity-35 disabled:pointer-events-none"
                    >
                      <Trash2 className="w-4 h-4 shrink-0" />
                      <span className="truncate">Delete for everyone</span>
                    </button>

                    <button
                      type="button"
                      disabled={selectedMessagesList.length === 0}
                      onClick={() => handleBulkDeleteForMe(selectedMessagesList)}
                      className="flex-1 min-w-0 py-2 px-2 rounded-xl flex items-center justify-center gap-1.5 text-[11px] sm:text-xs font-semibold text-neutral-700 dark:text-neutral-200 hover:bg-black/5 dark:hover:bg-white/10 active:scale-[0.98] transition-all disabled:opacity-35 disabled:pointer-events-none"
                    >
                      <EyeOff className="w-4 h-4 shrink-0" />
                      <span className="truncate">Delete for me</span>
                    </button>
                  </div>
                </div>
              ) : (
                <>

              {/* Floating Frosted Composer (transparent over message stream) */}
              <form
                onSubmit={(e) => handleSend(e)}
                className="pointer-events-none absolute inset-x-0 bottom-0 z-20 px-3 sm:px-5 pt-0.5 pb-[max(0.6rem,env(safe-area-inset-bottom))]"
              >
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => void handleMediaFilePicked(e, 'image')}
                />
                <input
                  ref={videoInputRef}
                  type="file"
                  accept="video/*"
                  className="hidden"
                  onChange={(e) => void handleMediaFilePicked(e, 'video')}
                />

                <div
                  ref={attachMenuRef}
                  className="max-w-2xl mx-auto flex flex-col items-start gap-1.5 pointer-events-auto"
                >
                  {gifPickerOpen && !recordingVoice && (
                    <GifPickerPopover
                      onSelect={(gif) => void handleSendGif(gif)}
                      onClose={() => setGifPickerOpen(false)}
                    />
                  )}

                  {attachMenuOpen && !recordingVoice && (
                    <div className="folio-glass rounded-3xl p-2 w-fit max-w-full space-y-1 animate-folio-enter">
                      <button
                        type="button"
                        onClick={() => imageInputRef.current?.click()}
                        className="w-full text-left px-3 py-2.5 rounded-2xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors flex items-center gap-3 active:scale-[0.99]"
                      >
                        <div className="folio-glass-pill w-9 h-9 rounded-full flex items-center justify-center text-black dark:text-white shrink-0">
                          <ImageIcon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-black dark:text-white whitespace-nowrap">
                            Upload images
                          </p>
                          <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                            Photos from your device
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => videoInputRef.current?.click()}
                        className="w-full text-left px-3 py-2.5 rounded-2xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors flex items-center gap-3 active:scale-[0.99]"
                      >
                        <div className="folio-glass-pill w-9 h-9 rounded-full flex items-center justify-center text-black dark:text-white shrink-0">
                          <Video className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-black dark:text-white whitespace-nowrap">
                            Upload videos
                          </p>
                          <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                            Clips from your device
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          dismissKeyboard();
                          setAttachMenuOpen(false);
                          setGifPickerOpen(true);
                        }}
                        className="w-full text-left px-3 py-2.5 rounded-2xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors flex items-center gap-3 active:scale-[0.99]"
                      >
                        <div className="folio-glass-pill w-9 h-9 rounded-full flex items-center justify-center text-black dark:text-white shrink-0">
                          <svg
                            viewBox="0 0 24 24"
                            className="w-4 h-4 pointer-events-none"
                            fill="none"
                            aria-hidden="true"
                          >
                            <rect
                              x="2.5"
                              y="5"
                              width="19"
                              height="14"
                              rx="4"
                              stroke="currentColor"
                              strokeWidth="1.65"
                            />
                            <text
                              x="12"
                              y="14.7"
                              textAnchor="middle"
                              fill="currentColor"
                              fontSize="7.4"
                              fontWeight="800"
                              letterSpacing="0.2"
                              fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
                            >
                              GIF
                            </text>
                          </svg>
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-black dark:text-white whitespace-nowrap">
                            Search GIFs
                          </p>
                          <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                            Powered by GIPHY
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        disabled={!currentArticle}
                        onClick={() => {
                          if (!currentArticle) return;
                          setAttachedArticle(currentArticle);
                          setAttachMenuOpen(false);
                        }}
                        className="w-full text-left px-3 py-2.5 rounded-2xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors flex items-center gap-3 active:scale-[0.99] disabled:opacity-45 disabled:pointer-events-none"
                      >
                        <div className="folio-glass-pill w-9 h-9 rounded-full flex items-center justify-center text-black dark:text-white shrink-0">
                          <BookOpen className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 max-w-[200px]">
                          <p className="text-xs font-semibold text-black dark:text-white whitespace-nowrap">
                            Share current article
                          </p>
                          <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                            {currentArticle ? currentArticle.title : 'Open an article first'}
                          </p>
                        </div>
                      </button>
                    </div>
                  )}

                  {(replyingTo || pendingMedia.length > 0 || attachedArticle) && (
                    <div className="folio-glass w-fit max-w-full rounded-[18px] overflow-hidden divide-y divide-black/[0.06] dark:divide-white/[0.08] animate-folio-enter">
                      {replyingTo && (() => {
                        const replyMedia = parseMediaMessageText(replyingTo.message.text);
                        const replyClickable = Boolean(replyingTo.message.articleTitle || replyMedia);
                        return (
                          <div
                            role={replyClickable ? 'button' : undefined}
                            tabIndex={replyClickable ? 0 : undefined}
                            onClick={() => {
                              if (replyClickable) void handleOpenReplyPreview();
                            }}
                            onKeyDown={(e) => {
                              if (replyClickable && (e.key === 'Enter' || e.key === ' ')) {
                                e.preventDefault();
                                void handleOpenReplyPreview();
                              }
                            }}
                            className={`h-11 px-2.5 flex items-center gap-2 max-w-full ${
                              replyClickable
                                ? 'cursor-pointer hover:bg-black/[0.04] dark:hover:bg-white/[0.06] active:bg-black/[0.07] dark:active:bg-white/[0.1] transition-colors'
                                : ''
                            }`}
                          >
                            <span className="w-[3px] h-6 rounded-full bg-amber-500/85 dark:bg-amber-300/85 shrink-0" />
                            {replyingTo.message.articleTitle || replyMedia ? (
                              <ReplyThumbnailBadge
                                originalMessage={replyingTo.message}
                                myUid={profile.uid}
                              />
                            ) : (
                              <CornerUpLeft className="w-3.5 h-3.5 text-neutral-500 dark:text-neutral-400 shrink-0" />
                            )}
                            <div className="min-w-0 max-w-[230px] sm:max-w-[320px]">
                              <p className="text-[10px] font-medium text-neutral-500 dark:text-neutral-400 leading-tight truncate">
                                Reply to {replyingTo.senderName}
                              </p>
                              <p className="text-xs font-medium text-black dark:text-white leading-tight truncate">
                                {formatMessagePreviewText(
                                  replyingTo.message.text,
                                  replyingTo.message.articleTitle || undefined
                                )}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setReplyingTo(null);
                              }}
                              className="w-6 h-6 rounded-full flex items-center justify-center text-neutral-500 hover:text-black dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 shrink-0 transition-colors"
                              aria-label="Cancel reply"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })()}

                      {pendingMedia.length === 1 && (() => {
                        const item = pendingMedia[0];
                        return (
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() =>
                              setLightboxGallery({
                                items: [
                                  {
                                    kind: item.kind,
                                    src: item.dataUrl,
                                    title: item.name,
                                  },
                                ],
                                index: 0,
                                allowSave: true,
                              })
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setLightboxGallery({
                                  items: [
                                    {
                                      kind: item.kind,
                                      src: item.dataUrl,
                                      title: item.name,
                                    },
                                  ],
                                  index: 0,
                                  allowSave: true,
                                });
                              }
                            }}
                            className="h-11 px-2 flex items-center gap-2 max-w-full cursor-pointer hover:bg-black/[0.04] dark:hover:bg-white/[0.06] active:bg-black/[0.07] dark:active:bg-white/[0.1] transition-colors"
                          >
                            <div className="relative w-8 h-8 rounded-[10px] overflow-hidden bg-black/10 dark:bg-white/10 shrink-0">
                              {item.kind === 'image' ? (
                                <img
                                  src={item.dataUrl}
                                  alt=""
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <>
                                  <video
                                    src={item.dataUrl}
                                    muted
                                    playsInline
                                    className="w-full h-full object-cover"
                                  />
                                  <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
                                    <Play className="w-3 h-3 text-white fill-white" />
                                  </div>
                                </>
                              )}
                            </div>
                            <div className="min-w-0 max-w-[165px] sm:max-w-[235px]">
                              <p className="text-[10px] font-medium text-neutral-500 dark:text-neutral-400 leading-tight truncate">
                                {item.kind === 'image' ? 'Photo' : 'Video'}
                              </p>
                              <p className="text-xs font-semibold text-black dark:text-white leading-tight truncate">
                                {item.name}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setMediaLimitPromptMode('attach');
                              }}
                              aria-label="Change view limit"
                              className={`h-6 px-2 rounded-full text-[10px] font-semibold shrink-0 flex items-center gap-1 transition-all active:scale-95 ${
                                mediaViewLimit
                                  ? 'folio-glass-yellow text-[#1A1604] dark:text-[#FEF9C3]'
                                  : 'folio-glass-pill text-neutral-700 dark:text-neutral-200'
                              }`}
                            >
                              {mediaViewLimit === 1 ? (
                                <span>1×</span>
                              ) : mediaViewLimit === 2 ? (
                                <span>2×</span>
                              ) : (
                                <InfinityIcon className="w-3 h-3" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPendingMedia([]);
                                setMediaViewLimit(null);
                                setMediaLimitConfirmed(false);
                                setMediaLimitPromptMode(null);
                              }}
                              className="w-6 h-6 rounded-full flex items-center justify-center text-neutral-500 hover:text-black dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 shrink-0 transition-colors"
                              aria-label="Remove attached media"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })()}

                      {pendingMedia.length > 1 && (
                        <div className="p-1.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full">
                          {pendingMedia.map((item, idx) => (
                            <div
                              key={item.id}
                              role="button"
                              tabIndex={0}
                              onClick={() =>
                                setLightboxGallery({
                                  items: pendingMedia.map((p) => ({
                                    kind: p.kind,
                                    src: p.dataUrl,
                                    title: p.name,
                                  })),
                                  index: idx,
                                  allowSave: true,
                                })
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  setLightboxGallery({
                                    items: pendingMedia.map((p) => ({
                                      kind: p.kind,
                                      src: p.dataUrl,
                                      title: p.name,
                                    })),
                                    index: idx,
                                    allowSave: true,
                                  });
                                }
                              }}
                              className="relative w-11 h-11 rounded-[12px] overflow-hidden bg-black/10 dark:bg-white/10 shrink-0 cursor-pointer group active:scale-95 transition-transform"
                            >
                              {item.kind === 'image' ? (
                                <img
                                  src={item.dataUrl}
                                  alt={item.name}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <>
                                  <video
                                    src={item.dataUrl}
                                    muted
                                    playsInline
                                    className="w-full h-full object-cover"
                                  />
                                  <div className="absolute inset-0 bg-black/30 flex items-center justify-center pointer-events-none">
                                    <Play className="w-3.5 h-3.5 text-white fill-white" />
                                  </div>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setPendingMedia((prev) => {
                                    const next = prev.filter((p) => p.id !== item.id);
                                    if (next.length === 0) {
                                      setMediaViewLimit(null);
                                      setMediaLimitConfirmed(false);
                                      setMediaLimitPromptMode(null);
                                    }
                                    return next;
                                  });
                                }}
                                aria-label={`Remove ${item.name}`}
                                className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/65 text-white flex items-center justify-center hover:bg-black transition-colors"
                              >
                                <X className="w-2.5 h-2.5" />
                              </button>
                            </div>
                          ))}
                          <button
                            type="button"
                            onClick={() => setMediaLimitPromptMode('attach')}
                            aria-label="Change view limit"
                            className={`h-8 px-2.5 rounded-xl text-[11px] font-semibold shrink-0 flex items-center gap-1 transition-all active:scale-95 ${
                              mediaViewLimit
                                ? 'folio-glass-yellow text-[#1A1604] dark:text-[#FEF9C3]'
                                : 'folio-glass-pill text-neutral-700 dark:text-neutral-200'
                            }`}
                          >
                            {mediaViewLimit === 1 ? (
                              <span>1×</span>
                            ) : mediaViewLimit === 2 ? (
                              <span>2×</span>
                            ) : (
                              <InfinityIcon className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      )}

                      {attachedArticle && (
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() =>
                            onOpenArticle(attachedArticle.title, attachedArticle.language || 'en')
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onOpenArticle(attachedArticle.title, attachedArticle.language || 'en');
                            }
                          }}
                          className="h-11 px-2 flex items-center gap-2 max-w-full cursor-pointer hover:bg-black/[0.04] dark:hover:bg-white/[0.06] active:bg-black/[0.07] dark:active:bg-white/[0.1] transition-colors"
                        >
                          {attachedArticle.thumbnail ? (
                            <img
                              src={attachedArticle.thumbnail}
                              alt=""
                              className="w-8 h-8 rounded-[10px] object-cover shrink-0"
                            />
                          ) : (
                            <div className="w-8 h-8 rounded-[10px] bg-amber-400/20 dark:bg-amber-300/15 flex items-center justify-center shrink-0">
                              <BookOpen className="w-3.5 h-3.5 text-amber-800 dark:text-amber-200" />
                            </div>
                          )}
                          <div className="min-w-0 max-w-[210px] sm:max-w-[300px]">
                            <p className="text-[10px] font-medium text-neutral-500 dark:text-neutral-400 leading-tight truncate">
                              Article · {(attachedArticle.language || 'en').toUpperCase()}
                            </p>
                            <p className="text-xs font-semibold text-black dark:text-white leading-tight truncate">
                              {attachedArticle.title}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setAttachedArticle(null);
                            }}
                            className="w-6 h-6 rounded-full flex items-center justify-center text-neutral-500 hover:text-black dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 shrink-0 transition-colors"
                            aria-label="Remove attached article"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {sendError && (
                    <p className="text-xs text-red-600 dark:text-red-400 px-1">{sendError}</p>
                  )}

                  {recordingVoice ? (
                    <VoiceRecorderBar
                      onCancel={() => setRecordingVoice(false)}
                      onSend={(voice) => handleSendVoice(voice)}
                    />
                  ) : (
                    <div className="w-full flex items-end gap-2">
                      <button
                        type="button"
                        {...attachHold.handlers}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          if (attachHold.shouldSuppressClick()) return;
                          setGifPickerOpen(false);
                          setAttachMenuOpen((v) => !v);
                        }}
                        style={attachHold.style}
                        title="Attachments"
                        aria-label="Attachments"
                        aria-expanded={attachMenuOpen}
                        className={`folio-glass-yellow relative touch-none select-none w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                          attachHold.lifting ? 'z-30' : 'z-10'
                        }`}
                      >
                        <Plus
                          className={`w-4 h-4 pointer-events-none transition-transform duration-200 ${
                            attachMenuOpen ? 'rotate-45' : ''
                          } ${
                            attachMenuOpen || attachedArticle || pendingMedia.length > 0
                              ? 'opacity-100'
                              : 'opacity-85'
                          }`}
                        />
                      </button>

                      <div
                        {...msgBarHold.handlers}
                        style={msgBarHold.style}
                        className={`relative flex-1 min-w-0 flex rounded-[20px] ${
                          msgBarHold.lifting ? 'z-30 ' : 'z-10 '
                        }${
                          msgBarHold.held ? 'folio-no-select touch-none' : composerHeight < 132 ? 'touch-none' : 'touch-pan-y'
                        }`}
                      >
                        <textarea
                          ref={composerRef}
                          rows={1}
                          value={draft}
                          onChange={(e) => setDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                              e.preventDefault();
                              void handleSend();
                            }
                          }}
                          maxLength={2000}
                          placeholder={`Message ${selectedPeer.displayName}…`}
                          className={`folio-glass-subtle w-full min-h-10 max-h-[132px] resize-none rounded-[20px] pl-4 pr-12 py-[8px] text-sm leading-[22px] text-black dark:text-white placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20 transition-[height] duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                            msgBarHold.held
                              ? 'folio-no-select pointer-events-none touch-none'
                              : composerHeight < 132
                                ? 'touch-none overflow-hidden'
                                : 'touch-pan-y overflow-y-auto no-scrollbar'
                          }`}
                        />
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            dismissKeyboard();
                            setAttachMenuOpen(false);
                            setGifPickerOpen((v) => !v);
                          }}
                          aria-label="Send a GIF"
                          title="GIFs"
                          className={`absolute right-1.5 bottom-1.5 w-7 h-7 rounded-full flex items-center justify-center transition-all active:scale-90 ${
                            gifPickerOpen
                              ? 'bg-black text-white dark:bg-white dark:text-black shadow-sm'
                              : 'folio-glass-pill text-neutral-700 hover:text-black dark:text-neutral-200 dark:hover:text-white'
                          }`}
                        >
                          <svg
                            viewBox="0 0 24 24"
                            className="w-4 h-4 pointer-events-none"
                            fill="none"
                            aria-hidden="true"
                          >
                            <rect
                              x="2.5"
                              y="5"
                              width="19"
                              height="14"
                              rx="4"
                              stroke="currentColor"
                              strokeWidth="1.65"
                            />
                            <text
                              x="12"
                              y="14.7"
                              textAnchor="middle"
                              fill="currentColor"
                              fontSize="7.4"
                              fontWeight="800"
                              letterSpacing="0.2"
                              fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
                            >
                              GIF
                            </text>
                          </svg>
                        </button>
                      </div>

                      <button
                        type="button"
                        {...micHold.handlers}
                        onMouseDown={(e) => e.preventDefault()}
                        style={micHold.style}
                        onClick={() => {
                          if (micHold.shouldSuppressClick()) return;
                          dismissKeyboard();
                          setAttachMenuOpen(false);
                          setGifPickerOpen(false);
                          setRecordingVoice(true);
                        }}
                        aria-label="Record voice message"
                        title="Voice message"
                        className={`folio-glass-yellow relative touch-none select-none w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                          micHold.lifting ? 'z-30' : 'z-10'
                        }`}
                      >
                        <Mic className="w-4 h-4 pointer-events-none" />
                      </button>

                      <button
                        type="submit"
                        {...sendHold.handlers}
                        onMouseDown={(e) => e.preventDefault()}
                        style={sendHold.style}
                        aria-disabled={
                          sending || (!draft.trim() && !attachedArticle && pendingMedia.length === 0)
                        }
                        aria-label="Send message"
                        className={`folio-glass-yellow relative touch-none select-none w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                          sendHold.lifting ? 'z-30' : 'z-10'
                        } ${sendPulse && !sendHold.lifting ? 'animate-send-pulse' : ''}`}
                      >
                        {sending ? (
                          <Loader2 className="w-4 h-4 pointer-events-none animate-spin opacity-85" />
                        ) : (
                          <Send
                            className={`w-4 h-4 pointer-events-none transition-opacity ${
                              !draft.trim() && !attachedArticle && pendingMedia.length === 0
                                ? 'opacity-45'
                                : 'opacity-100'
                            }`}
                          />
                        )}
                      </button>
                    </div>
                  )}
                </div>
              </form>
                </>
              )}
            </>
          )}
        </div>
      </div>

      {/* Subtle Action Toast */}
      {actionToast && (
        <div className="pointer-events-none fixed top-14 left-1/2 -translate-x-1/2 z-[60] folio-glass-pill px-3.5 py-1.5 rounded-full text-xs font-medium text-black dark:text-white animate-folio-enter">
          {actionToast}
        </div>
      )}

      {/* Instagram-style Hold-to-React & Message Actions Overlay */}
      {activeReactionTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Message options"
          onClick={() => {
            if (Date.now() - holdMenuOpenedAtRef.current < 240) return;
            setActiveReactionTarget(null);
          }}
          className="fixed inset-0 z-50 bg-black/25 dark:bg-black/55 backdrop-blur-md flex flex-col justify-center px-4 py-6 overflow-y-auto folio-no-select animate-folio-enter"
        >
          {(() => {
            const { message, isMine } = activeReactionTarget;
            const myCurrent = (reactionsMap[message.id] || message.reactions || {})[profile.uid];
            return (
              <div
                className={`max-w-2xl w-full mx-auto flex flex-col gap-2.5 ${
                  isMine ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="folio-glass rounded-full px-2.5 py-1.5 flex items-center gap-1 shadow-2xl"
                >
                  {REACTION_EMOJIS.map((emoji) => {
                    const selected = myCurrent === emoji;
                    return (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => handleSelectReaction(emoji)}
                        aria-label={`React with ${emoji}`}
                        className={`w-9 h-9 rounded-full flex items-center justify-center text-xl transition-transform hover:scale-125 active:scale-95 ${
                          selected ? 'bg-black/10 dark:bg-white/20 scale-110' : ''
                        }`}
                      >
                        {emoji}
                      </button>
                    );
                  })}
                </div>

                {/* Focused Preview of Held Message */}
                {(() => {
                  const { reply: focusedReply, body: focusedBody } = stripReplyPrefix(
                    message.text || ''
                  );
                  const focusedReplyTarget = focusedReply
                    ? focusedReply.senderName === profile.displayName
                      ? isMine
                        ? 'yourself'
                        : 'you'
                      : focusedReply.senderName || ''
                    : '';
                  return (
                    <div className={`w-full flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                      {focusedReply && (() => {
                        const focusedReplyOrig = focusedReply.replyToId
                          ? messageByIdMap.get(focusedReply.replyToId)
                          : undefined;
                        return (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveReactionTarget(null);
                              void handleOpenReplyTarget(focusedReplyOrig, focusedReply);
                            }}
                            className={`folio-glass-pill rounded-2xl px-2.5 py-1.5 mb-1 max-w-[76%] flex items-center gap-2 text-left cursor-pointer active:scale-[0.98] transition-transform ${
                              isMine ? 'mr-2.5' : 'ml-2.5'
                            }`}
                          >
                            <span className="w-[3px] h-6 rounded-full bg-amber-500/85 dark:bg-amber-300/85 shrink-0" />
                            <ReplyThumbnailBadge
                              reply={focusedReply}
                              originalMessage={focusedReplyOrig}
                              myUid={profile.uid}
                            />
                            <div className="min-w-0">
                              {focusedReplyTarget && (
                                <p className="text-[10px] font-medium text-neutral-500 dark:text-neutral-400 leading-tight truncate">
                                  Replied to {focusedReplyTarget}
                                </p>
                              )}
                              <p className="text-xs font-medium text-black dark:text-white leading-tight truncate">
                                {stripLeadingMediaEmoji(focusedReply.snippet)}
                              </p>
                            </div>
                          </button>
                        );
                      })()}

                      {message.kind === 'article' && message.articleTitle && (
                        isMine ? (
                          <div onClick={(e) => e.stopPropagation()} className="mr-2.5 w-full max-w-[340px]">
                            <UnifiedSentBubble
                              withTail={!focusedBody}
                              onClick={() => {
                                setActiveReactionTarget(null);
                                if (message.articleTitle) {
                                  onOpenArticle(message.articleTitle, message.articleLang || 'en');
                                }
                              }}
                              className="w-full p-3.5 mb-1 text-[#1A1604] dark:text-[#FEF9C3] active:scale-[0.99] transition-transform"
                            >
                              <p className="text-[10px] font-mono uppercase text-amber-950/65 dark:text-amber-200/75">
                                {message.articleLang || 'en'} · Wikipedia
                              </p>
                              <p className="text-sm font-semibold line-clamp-2 text-neutral-950 dark:text-amber-50 mt-0.5">
                                {message.articleTitle}
                              </p>
                            </UnifiedSentBubble>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveReactionTarget(null);
                              if (message.articleTitle) {
                                onOpenArticle(message.articleTitle, message.articleLang || 'en');
                              }
                            }}
                            className="folio-glass-pill rounded-2xl w-full max-w-[340px] p-3.5 mb-1 text-left cursor-pointer active:scale-[0.99] transition-transform"
                          >
                            <p className="text-[10px] font-mono uppercase text-neutral-400">
                              {message.articleLang || 'en'} · Wikipedia
                            </p>
                            <p className="text-sm font-semibold line-clamp-2 text-black dark:text-white mt-0.5">
                              {message.articleTitle}
                            </p>
                          </button>
                        )
                      )}

                      {focusedBody && (() => {
                        const voice = parseVoiceMessageText(focusedBody);
                        if (voice) {
                          return isMine ? (
                            <div onClick={(e) => e.stopPropagation()} className="w-fit max-w-[82%] mr-2.5">
                              <UnifiedSentBubble
                                withTail
                                className="w-full px-3 py-2 text-[#1A1604] dark:text-[#FEF9C3]"
                              >
                                <VoiceMessageBubble
                                  chatId={activeChatId || undefined}
                                  mediaId={voice.mediaId}
                                  durationSec={voice.durationSec}
                                  remoteUrl={voice.remoteUrl}
                                  peaks={voice.peaks}
                                  isMine
                                />
                              </UnifiedSentBubble>
                            </div>
                          ) : (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="folio-glass-pill w-fit max-w-[82%] rounded-2xl px-3 py-2 text-black dark:text-white"
                            >
                              <VoiceMessageBubble
                                chatId={activeChatId || undefined}
                                mediaId={voice.mediaId}
                                durationSec={voice.durationSec}
                                remoteUrl={voice.remoteUrl}
                                peaks={voice.peaks}
                                isMine={false}
                              />
                            </div>
                          );
                        }

                        const gif = parseGifMessageText(focusedBody);
                        if (gif) {
                          const gifNode = (
                            <div
                              style={{ aspectRatio: String(gif.aspectRatio) }}
                              className="relative w-[220px] max-w-full rounded-[14px] overflow-hidden bg-black/10 dark:bg-white/10"
                            >
                              <img
                                src={gif.url}
                                alt={gif.title || 'GIF'}
                                className="w-full h-full object-cover"
                              />
                              <span className="pointer-events-none absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-black/55 backdrop-blur-sm text-[9px] font-bold tracking-wider uppercase text-white">
                                GIF
                              </span>
                            </div>
                          );
                          return isMine ? (
                            <div onClick={(e) => e.stopPropagation()} className="w-fit max-w-[78%] mr-2.5">
                              <UnifiedSentBubble
                                withTail
                                className="w-full p-1.5 text-[#1A1604] dark:text-[#FEF9C3]"
                              >
                                {gifNode}
                              </UnifiedSentBubble>
                            </div>
                          ) : (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="folio-glass-pill w-fit max-w-[78%] rounded-2xl p-1.5 text-black dark:text-white"
                            >
                              {gifNode}
                            </div>
                          );
                        }

                        const bundle = parseMediaMessageList(focusedBody);
                        if (bundle) {
                          const previewViewsUsed = mediaViewsMap[message.id] || 0;
                          const openFromFocused = (
                            entries: LightboxMediaEntry[],
                            entryIdx: number,
                            allowSave: boolean
                          ) => {
                            setActiveReactionTarget(null);
                            setLightboxGallery({
                              items: entries,
                              index: entryIdx,
                              allowSave,
                            });
                          };
                          const openLimitedFromFocused = (
                            lItems: ParsedChatMediaItem[],
                            lCap?: string
                          ) => {
                            setActiveReactionTarget(null);
                            void openLimitedForMessage(message, lItems, lCap);
                          };
                          return isMine ? (
                            <div onClick={(e) => e.stopPropagation()} className="w-fit max-w-[78%] mr-2.5">
                              <UnifiedSentBubble
                                withTail
                                className="w-full p-2 text-[#1A1604] dark:text-[#FEF9C3]"
                              >
                                <ChatMediaView
                                  items={bundle.items}
                                  caption={bundle.caption}
                                  isMine
                                  viewLimit={bundle.viewLimit ?? null}
                                  viewsUsed={previewViewsUsed}
                                  isPreviewOnly
                                  onOpenMedia={openFromFocused}
                                  onOpenLimitedMedia={openLimitedFromFocused}
                                />
                              </UnifiedSentBubble>
                            </div>
                          ) : (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="folio-glass-pill w-fit max-w-[78%] rounded-2xl p-2 text-black dark:text-white"
                            >
                              <ChatMediaView
                                items={bundle.items}
                                caption={bundle.caption}
                                isMine={false}
                                viewLimit={bundle.viewLimit ?? null}
                                viewsUsed={previewViewsUsed}
                                isPreviewOnly
                                onOpenMedia={openFromFocused}
                                onOpenLimitedMedia={openLimitedFromFocused}
                              />
                            </div>
                          );
                        }
                        return isMine ? (
                          <div onClick={(e) => e.stopPropagation()} className="w-fit max-w-[78%] mr-2.5">
                            <UnifiedSentBubble
                              withTail
                              className="w-full px-3.5 py-2 text-sm leading-relaxed break-words text-[#1A1604] dark:text-[#FEF9C3]"
                            >
                              {focusedBody}
                            </UnifiedSentBubble>
                          </div>
                        ) : (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="folio-glass-pill max-w-[78%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed break-words text-black dark:text-white"
                          >
                            {focusedBody}
                          </div>
                        );
                      })()}
                    </div>
                  );
                })()}

                {/* Instagram-style Message Actions Menu */}
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="folio-glass rounded-2xl w-56 overflow-hidden divide-y divide-black/5 dark:divide-white/10 shadow-2xl"
                >
                  <button
                    type="button"
                    onClick={() => handleReplyToMessage(message, isMine)}
                    className="w-full px-4 py-2.5 text-left text-[13px] font-medium text-black dark:text-white flex items-center justify-between hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                  >
                    <span>Reply</span>
                    <CornerUpLeft className="w-4 h-4 text-neutral-500 dark:text-neutral-400" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenForward(message)}
                    className="w-full px-4 py-2.5 text-left text-[13px] font-medium text-black dark:text-white flex items-center justify-between hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                  >
                    <span>Forward</span>
                    <Forward className="w-4 h-4 text-neutral-500 dark:text-neutral-400" />
                  </button>

                  {(message.text || message.articleTitle) && (
                    <button
                      type="button"
                      onClick={() => void handleCopyMessage(message)}
                      className="w-full px-4 py-2.5 text-left text-[13px] font-medium text-black dark:text-white flex items-center justify-between hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                    >
                      <span>Copy</span>
                      <Copy className="w-4 h-4 text-neutral-500 dark:text-neutral-400" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleEnterSelectionMode(message)}
                    className="w-full px-4 py-2.5 text-left text-[13px] font-medium text-black dark:text-white flex items-center justify-between hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                  >
                    <span>Select</span>
                    <CheckSquare className="w-4 h-4 text-neutral-500 dark:text-neutral-400" />
                  </button>

                  {isMine && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteForEveryone(message)}
                      className="w-full px-4 py-2.5 text-left text-[13px] font-medium text-red-600 dark:text-red-400 flex items-center justify-between hover:bg-red-500/10 transition-colors"
                    >
                      <span>Delete for everyone</span>
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleDeleteForMe(message)}
                    className="w-full px-4 py-2.5 text-left text-[13px] font-medium text-neutral-700 dark:text-neutral-300 flex items-center justify-between hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                  >
                    <span>Delete for me</span>
                    <EyeOff className="w-4 h-4 text-neutral-500 dark:text-neutral-400" />
                  </button>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* Forward Message Modal */}
      {forwardTargetMessages.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Forward message"
          onClick={() => setForwardTargetMessages([])}
          className="fixed inset-0 z-50 bg-black/25 dark:bg-black/55 backdrop-blur-md flex items-center justify-center p-4 animate-folio-enter"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="folio-glass rounded-3xl w-full max-w-sm max-h-[75vh] flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="px-4 py-3 flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-black dark:text-white">
                {forwardTargetMessages.length > 1
                  ? `Forward ${forwardTargetMessages.length} messages to`
                  : 'Forward to'}
              </p>
              <button
                type="button"
                onClick={() => setForwardTargetMessages([])}
                aria-label="Close forward dialog"
                className="w-7 h-7 rounded-full flex items-center justify-center text-neutral-500 hover:text-black dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-4 pb-2.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={forwardSearch}
                  onChange={(e) => setForwardSearch(e.target.value)}
                  placeholder="Search people or @handle…"
                  className="folio-glass-subtle w-full rounded-full pl-8 pr-4 py-2 text-xs text-black dark:text-white placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-1">
              {forwardPeers.length === 0 ? (
                <p className="text-xs text-neutral-500 dark:text-neutral-400 text-center py-6">
                  No matching chats found.
                </p>
              ) : (
                forwardPeers.map((peer) => {
                  const sent = forwardedUids.has(peer.uid);
                  const busy = forwardingUid === peer.uid;
                  return (
                    <div
                      key={peer.uid}
                      className="px-2.5 py-2 rounded-2xl flex items-center justify-between gap-3 hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="relative shrink-0">
                          <UserAvatar
                            uid={peer.uid}
                            name={peer.displayName}
                            avatarColor={peer.avatarColor}
                            avatarUrl={peer.avatarUrl}
                            className="w-8 h-8"
                            textClassName="text-xs font-semibold"
                          />
                          {peer.uid !== profile.uid && onlineUids.has(peer.uid) && (
                            <span
                              aria-label="Online"
                              className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-yellow-400 ring-2 ring-white dark:ring-[#0B0B0B]"
                            />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-black dark:text-white truncate">
                            {peer.displayName}
                          </p>
                          <p className="text-[10px] text-neutral-500 dark:text-neutral-400 truncate">
                            @{peer.handle}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={busy || sent}
                        onClick={() => void handleForwardToPeer(peer)}
                        className={`px-3 py-1.5 rounded-full text-[11px] font-semibold shrink-0 transition-all active:scale-95 flex items-center gap-1 ${
                          sent
                            ? 'folio-glass-pill text-neutral-600 dark:text-neutral-300'
                            : 'folio-glass-yellow text-[#1A1604] dark:text-[#FEF9C3]'
                        }`}
                      >
                        {busy ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : sent ? (
                          <>
                            <Check className="w-3 h-3" />
                            <span>Sent</span>
                          </>
                        ) : (
                          <span>Send</span>
                        )}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
      {/* WhatsApp-style View Limit Prompt Before Sending Media */}
      {mediaLimitPromptMode && pendingMedia.length > 0 && (() => {
        const previewItem = pendingMedia[0];
        const count = pendingMedia.length;
        const chooseLimit = (limit: MediaViewLimit) => {
          setMediaViewLimit(limit);
          setMediaLimitConfirmed(true);
          const mode = mediaLimitPromptMode;
          setMediaLimitPromptMode(null);
          if (mode === 'send') {
            void handleSend(undefined, undefined, limit);
          }
        };
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Choose media view limit"
            onClick={() => setMediaLimitPromptMode(null)}
            className="fixed inset-0 z-50 bg-black/25 dark:bg-black/55 backdrop-blur-md flex items-center justify-center p-4 animate-folio-enter"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="folio-glass rounded-3xl w-full max-w-xs p-4 space-y-3.5 shadow-2xl"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="relative w-10 h-10 rounded-xl overflow-hidden bg-black/10 dark:bg-white/10 shrink-0">
                    {previewItem.kind === 'image' ? (
                      <img
                        src={previewItem.dataUrl}
                        alt=""
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <>
                        <video
                          src={previewItem.dataUrl}
                          muted
                          playsInline
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
                          <Play className="w-3.5 h-3.5 text-white fill-white" />
                        </div>
                      </>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-black dark:text-white leading-tight">
                      {count > 1
                        ? `Send ${count} items`
                        : previewItem.kind === 'image'
                          ? 'Send photo'
                          : 'Send video'}
                    </p>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-tight mt-0.5">
                      Choose how many times they can view
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMediaLimitPromptMode(null)}
                  aria-label="Close view limit options"
                  className="w-7 h-7 rounded-full flex items-center justify-center text-neutral-500 hover:text-black dark:hover:text-white shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => chooseLimit(1)}
                  className={`w-full text-left px-3 py-2.5 rounded-2xl flex items-center gap-3 transition-all active:scale-[0.98] ${
                    mediaLimitConfirmed && mediaViewLimit === 1
                      ? 'folio-glass-yellow text-[#1A1604] dark:text-[#FEF9C3]'
                      : 'hover:bg-black/5 dark:hover:bg-white/10 text-black dark:text-white'
                  }`}
                >
                  <div className="folio-glass-pill w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold tabular-nums shrink-0">
                    1×
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold leading-tight">1 time</p>
                    <p className="text-[11px] opacity-70 leading-tight mt-0.5">
                      View once · Cannot be saved
                    </p>
                  </div>
                  {mediaLimitConfirmed && mediaViewLimit === 1 && (
                    <Check className="w-4 h-4 shrink-0" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => chooseLimit(2)}
                  className={`w-full text-left px-3 py-2.5 rounded-2xl flex items-center gap-3 transition-all active:scale-[0.98] ${
                    mediaLimitConfirmed && mediaViewLimit === 2
                      ? 'folio-glass-yellow text-[#1A1604] dark:text-[#FEF9C3]'
                      : 'hover:bg-black/5 dark:hover:bg-white/10 text-black dark:text-white'
                  }`}
                >
                  <div className="folio-glass-pill w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold tabular-nums shrink-0">
                    2×
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold leading-tight">2 times</p>
                    <p className="text-[11px] opacity-70 leading-tight mt-0.5">
                      View twice · Cannot be saved
                    </p>
                  </div>
                  {mediaLimitConfirmed && mediaViewLimit === 2 && (
                    <Check className="w-4 h-4 shrink-0" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => chooseLimit(null)}
                  className={`w-full text-left px-3 py-2.5 rounded-2xl flex items-center gap-3 transition-all active:scale-[0.98] ${
                    mediaLimitConfirmed && mediaViewLimit === null
                      ? 'folio-glass-yellow text-[#1A1604] dark:text-[#FEF9C3]'
                      : 'hover:bg-black/5 dark:hover:bg-white/10 text-black dark:text-white'
                  }`}
                >
                  <div className="folio-glass-pill w-9 h-9 rounded-full flex items-center justify-center shrink-0">
                    <InfinityIcon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold leading-tight">Unlimited</p>
                    <p className="text-[11px] opacity-70 leading-tight mt-0.5">
                      Always visible · Recipient can save
                    </p>
                  </div>
                  {mediaLimitConfirmed && mediaViewLimit === null && (
                    <Check className="w-4 h-4 shrink-0" />
                  )}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Fullscreen Media Gallery Lightbox (Photo & Video) */}
      {lightboxGallery && lightboxGallery.items[lightboxGallery.index] && (() => {
        const current = lightboxGallery.items[lightboxGallery.index];
        const total = lightboxGallery.items.length;
        const canSave = lightboxGallery.allowSave !== false;
        const shielded = !canSave && privacyShieldActive;
        const handleSaveCurrentLightbox = async (e: React.MouseEvent) => {
          e.stopPropagation();
          if (!canSave || savingLightbox) return;
          setSavingLightbox(true);
          try {
            await saveMediaToDevice(current.src, current.kind, current.title);
            showToast('Saved to device');
          } finally {
            setSavingLightbox(false);
          }
        };
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={current.kind === 'video' ? 'Video preview' : 'Image preview'}
            onClick={() => setLightboxGallery(null)}
            className={`fixed inset-0 z-[60] bg-black/90 backdrop-blur-md flex flex-col items-center justify-center p-4 animate-folio-enter ${
              !canSave ? 'folio-protected-screen folio-protected-media' : ''
            }`}
          >
            {(lightboxGallery.viewLimitLabel || !canSave) && (
              <div className="folio-glass-pill fixed top-4 left-4 z-20 px-3 py-1 rounded-full text-xs font-semibold text-black dark:text-white flex items-center gap-1.5">
                <Lock className="w-3 h-3 shrink-0" />
                <span>
                  {lightboxGallery.viewLimitLabel
                    ? `${lightboxGallery.viewLimitLabel} · No screenshots`
                    : 'No screenshots'}
                </span>
              </div>
            )}

            {total > 1 && (
              <div className="folio-glass-pill fixed top-4 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-full text-xs font-semibold tabular-nums text-black dark:text-white">
                {lightboxGallery.index + 1} / {total}
              </div>
            )}

            <div className="fixed top-4 right-4 z-20 flex items-center gap-2">
              {canSave && (
                <button
                  type="button"
                  onClick={(e) => void handleSaveCurrentLightbox(e)}
                  disabled={savingLightbox}
                  aria-label={current.kind === 'video' ? 'Save video' : 'Save photo'}
                  className="folio-glass-pill h-9 px-3 rounded-full flex items-center gap-1.5 text-xs font-semibold text-black dark:text-white active:scale-95 transition-transform"
                >
                  {savingLightbox ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>Save</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setLightboxGallery(null)}
                aria-label="Close preview"
                className="folio-glass-pill w-9 h-9 rounded-full flex items-center justify-center text-black dark:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {total > 1 && (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setLightboxGallery((prev) =>
                      prev
                        ? { ...prev, index: (prev.index - 1 + prev.items.length) % prev.items.length }
                        : null
                    );
                  }}
                  aria-label="Previous media"
                  className="folio-glass-pill fixed left-3 sm:left-5 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full flex items-center justify-center text-black dark:text-white active:scale-95 transition-transform"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setLightboxGallery((prev) =>
                      prev ? { ...prev, index: (prev.index + 1) % prev.items.length } : null
                    );
                  }}
                  aria-label="Next media"
                  className="folio-glass-pill fixed right-3 sm:right-5 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full flex items-center justify-center text-black dark:text-white active:scale-95 transition-transform"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </>
            )}

            <div
              onClick={(e) => e.stopPropagation()}
              onContextMenu={(e) => {
                if (!canSave) e.preventDefault();
              }}
              onDragStart={(e) => {
                if (!canSave) e.preventDefault();
              }}
              className="relative max-w-full flex items-center justify-center"
            >
              {shielded && (
                <div className="absolute inset-0 z-30 rounded-2xl bg-black flex flex-col items-center justify-center text-center px-6 py-8 gap-3 border border-white/10">
                  <div className="w-12 h-12 rounded-full bg-white/10 flex items-center justify-center text-white">
                    <Lock className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-white">
                      Screenshots disabled
                    </p>
                    <p className="text-xs text-neutral-400 max-w-[240px]">
                      Hidden while switching apps or when capture is detected.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPrivacyShieldActive(false);
                    }}
                    className="mt-1 px-4 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-xs font-semibold text-white transition-colors active:scale-95"
                  >
                    Tap to resume
                  </button>
                </div>
              )}

              {current.kind === 'video' ? (
                <video
                  key={current.src}
                  src={current.src}
                  controls={!shielded}
                  controlsList={!canSave ? 'nodownload noremoteplayback noplaybackrate' : undefined}
                  disablePictureInPicture={!canSave}
                  autoPlay
                  playsInline
                  className={`max-w-full max-h-[78vh] rounded-2xl bg-black shadow-2xl ${
                    shielded ? 'opacity-0 invisible pointer-events-none' : ''
                  }`}
                />
              ) : (
                <div className="relative">
                  <img
                    key={current.src}
                    src={current.src}
                    alt={current.title || 'Photo preview'}
                    draggable={canSave}
                    className={`max-w-full max-h-[80vh] rounded-2xl object-contain shadow-2xl ${
                      !canSave ? 'pointer-events-none folio-protected-media' : ''
                    } ${shielded ? 'opacity-0 invisible' : ''}`}
                  />
                  {!canSave && !shielded && (
                    <div
                      aria-hidden="true"
                      onContextMenu={(e) => e.preventDefault()}
                      className="absolute inset-0 z-10 folio-protected-media"
                    />
                  )}
                </div>
              )}
            </div>

            {total > 1 && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="fixed bottom-4 left-1/2 -translate-x-1/2 z-10 max-w-[92vw] folio-glass rounded-2xl p-1.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar"
              >
                {lightboxGallery.items.map((item, idx) => (
                  <button
                    key={`${item.src.slice(0, 24)}-${idx}`}
                    type="button"
                    onClick={() =>
                      setLightboxGallery((prev) => (prev ? { ...prev, index: idx } : null))
                    }
                    className={`relative w-10 h-10 rounded-xl overflow-hidden shrink-0 transition-all ${
                      idx === lightboxGallery.index
                        ? 'ring-2 ring-amber-400 scale-105'
                        : 'opacity-60 hover:opacity-100'
                    }`}
                  >
                    {item.kind === 'image' ? (
                      <img src={item.src} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <>
                        <video src={item.src} muted playsInline className="w-full h-full object-cover" />
                        <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
                          <Play className="w-3 h-3 text-white fill-white" />
                        </div>
                      </>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })()}
      {profileChoiceTarget && (
        <ProfileChoicePopup
          uid={profileChoiceTarget.uid}
          name={profileChoiceTarget.displayName}
          handle={profileChoiceTarget.handle}
          avatarColor={profileChoiceTarget.avatarColor}
          avatarUrl={profileChoiceTarget.avatarUrl}
          hasStatus={activeStoryUids.has(profileChoiceTarget.uid)}
          onViewDp={() => setViewingDpTarget(profileChoiceTarget)}
          onViewStatus={
            onOpenStoryAuthor
              ? () => onOpenStoryAuthor(profileChoiceTarget.uid)
              : undefined
          }
          onViewProfile={
            onOpenUserProfile
              ? () => onOpenUserProfile(profileChoiceTarget)
              : undefined
          }
          onClose={() => setProfileChoiceTarget(null)}
        />
      )}

      {viewingDpTarget && (
        <ProfilePhotoViewerModal
          uid={viewingDpTarget.uid}
          name={viewingDpTarget.displayName}
          handle={viewingDpTarget.handle}
          avatarColor={viewingDpTarget.avatarColor}
          avatarUrl={viewingDpTarget.avatarUrl}
          onClose={() => setViewingDpTarget(null)}
          onViewStatus={
            activeStoryUids.has(viewingDpTarget.uid) && onOpenStoryAuthor
              ? () => onOpenStoryAuthor(viewingDpTarget.uid)
              : undefined
          }
        />
      )}
    </main>
  );
};
