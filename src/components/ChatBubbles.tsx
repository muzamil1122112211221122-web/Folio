import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Download,
  EyeOff,
  Image as ImageIcon,
  Loader2,
  Mic,
  Play,
  Video,
} from 'lucide-react';
import {
  getChatMediaLocal,
  parseGifMessageText,
  parseMediaMessageList,
  parseVoiceMessageText,
  saveMediaToDevice,
  type MediaViewLimit,
  type ParsedChatMediaItem,
  type ParsedReplyMeta,
} from '../services/media';

export const REACTION_EMOJIS = ['❤️', '😂', '😮', '😢', '🙏', '👍'] as const;

export function getSimplePeriodLabel(ms: number): string {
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

export function formatTinyClock(ms: number): string {
  const d = new Date(ms);
  const h = d.getHours() % 12 || 12;
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

export function buildUnifiedBubblePath(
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
          <path
            d={bubblePath}
            fill="none"
            strokeWidth="2.2"
            clipPath={`url(#${clipUid})`}
            className={isSent ? 'folio-glass-yellow-inner-rim' : 'folio-glass-neutral-inner-rim'}
          />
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

export interface UnifiedSideBubbleProps {
  withTail?: boolean;
  className?: string;
  onClick?: () => void;
  children: React.ReactNode;
}

export const UnifiedSentBubble: React.FC<UnifiedSideBubbleProps> = (props) => (
  <UnifiedBubble side="sent" {...props} />
);

export const UnifiedReceivedBubble: React.FC<UnifiedSideBubbleProps> = (props) => (
  <UnifiedBubble side="received" {...props} />
);

export interface LightboxMediaEntry {
  kind: 'image' | 'video';
  src: string;
  title?: string;
}

export interface ChatMediaViewProps {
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

export const ChatMediaView: React.FC<ChatMediaViewProps> = ({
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

export interface ReplyMessageLike {
  senderUid: string;
  text: string;
  articleTitle?: string;
  articleThumbnail?: string;
}

export interface ReplyThumbnailBadgeProps {
  reply?: ParsedReplyMeta | null;
  originalMessage?: ReplyMessageLike;
  myUid: string;
}

export const ReplyThumbnailBadge: React.FC<ReplyThumbnailBadgeProps> = ({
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
      const isUrl =
        ref.startsWith('http://') || ref.startsWith('https://') || ref.startsWith('data:');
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
          <video
            src={resolvedSrc}
            muted
            playsInline
            preload="metadata"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-black/30 flex items-center justify-center pointer-events-none">
            <Play className="w-2.5 h-2.5 text-white fill-white ml-0.5" />
          </div>
        </>
      )}
    </div>
  );
};

export function rubberBand(delta: number, maxOffset: number): number {
  if (delta === 0) return 0;
  const sign = delta < 0 ? -1 : 1;
  const abs = Math.abs(delta);
  return sign * maxOffset * (1 - Math.exp(-abs / (maxOffset * 2.4)));
}
