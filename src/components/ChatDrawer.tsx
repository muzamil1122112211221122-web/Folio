import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Bookmark,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Copy,
  CornerUpLeft,
  EyeOff,
  Forward,
  Image as ImageIcon,
  Loader2,
  MessageCircle,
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
  getHandleProfile,
  makeChatId,
  markChatAsRead,
  normalizeHandle,
  searchHandlesByPrefix,
  sendChatMessage,
  subscribeChatMessages,
  subscribeChatReactions,
  subscribeDeletedMessageIds,
  toggleMessageReaction,
  type ChatReactionsMap,
} from '../services/social';
import {
  encodeMultiMediaMessageText,
  formatMessagePreviewText,
  getChatMediaLocal,
  parseMediaMessageList,
  parseMediaMessageText,
  persistAndShareMedia,
  prepareMediaAttachment,
  saveChatMediaLocal,
  subscribeChatMedia,
  type ParsedChatMediaItem,
  type PendingMediaAttachment,
} from '../services/media';
import type {
  ChatMessage,
  ChatThread,
  HandleProfile,
  SharedArticlePayload,
  UserProfile,
} from '../types/social';
import { playMessageSendSound } from '../utils/sound';

const REACTION_EMOJIS = ['❤️', '😂', '😮', '😢', '🙏', '👍'] as const;

interface PendingMediaItem extends PendingMediaAttachment {
  id: string;
}

interface ChatDrawerProps {
  profile: UserProfile;
  threads: ChatThread[];
  currentArticle: SharedArticlePayload | null;
  preattachCurrentArticle: boolean;
  initialPeer: HandleProfile | null;
  soundEnabled: boolean;
  keyboardOpen?: boolean;
  onThreadActiveChange?: (active: boolean) => void;
  onOpenArticle: (title: string, language?: string) => void;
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

function formatTinyClock(ms: number): string {
  const d = new Date(ms);
  const h = d.getHours() % 12 || 12;
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

function buildUnifiedSentBubblePath(w: number, h: number, withTail: boolean): string {
  const maxR = h > 68 ? 16 : 20;
  const r = Math.max(8, Math.min(maxR, h * 0.5, w * 0.48, Math.max(10, w - 16)));
  if (!withTail) {
    return (
      `M ${r} 0 ` +
      `L ${w - r} 0 ` +
      `A ${r} ${r} 0 0 1 ${w} ${r} ` +
      `L ${w} ${h - r} ` +
      `A ${r} ${r} 0 0 1 ${w - r} ${h} ` +
      `L ${r} ${h} ` +
      `A ${r} ${r} 0 0 1 0 ${h - r} ` +
      `L 0 ${r} ` +
      `A ${r} ${r} 0 0 1 ${r} 0 Z`
    );
  }

  const tailJoinX = Math.max(r + 1, w - 14);
  const tuckX = Math.max(tailJoinX + 3, w - 4.8);
  const tuckQCtrlX = (tailJoinX + tuckX) * 0.5;
  const tailStartY = Math.max(r, h - 15);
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

interface UnifiedSentBubbleProps {
  withTail?: boolean;
  className?: string;
  onClick?: () => void;
  children: React.ReactNode;
}

const UnifiedSentBubble: React.FC<UnifiedSentBubbleProps> = ({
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
    return buildUnifiedSentBubblePath(size.w, size.h, withTail);
  }, [size.w, size.h, withTail]);

  const fallbackClass = size.w === 0 ? 'folio-glass-yellow rounded-3xl rounded-br-[4px]' : '';

  const backdropLayer =
    bubblePath && size.w > 0 && size.h > 0 ? (
      <>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 folio-glass-yellow-fill"
          style={{
            width: withTail ? size.w + 7 : size.w,
            height: size.h,
            clipPath: `path('${bubblePath}')`,
            WebkitClipPath: `path('${bubblePath}')`,
          }}
        />
        <svg
          aria-hidden="true"
          width={size.w + (withTail ? 9 : 2)}
          height={size.h + 2}
          viewBox={`-1 -1 ${size.w + (withTail ? 9 : 2)} ${size.h + 2}`}
          className="pointer-events-none absolute -top-[1px] -left-[1px] overflow-visible folio-sent-svg-shadow"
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
            className="folio-glass-yellow-inner-rim"
          />
          {/* Delicate outer glass hairline border */}
          <path
            d={bubblePath}
            fill="none"
            strokeWidth="1"
            className="folio-glass-yellow-border"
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

interface LightboxMediaEntry {
  kind: 'image' | 'video';
  src: string;
  title?: string;
}

interface ChatMediaViewProps {
  items: ParsedChatMediaItem[];
  caption?: string;
  isMine: boolean;
  onOpenMedia?: (entries: LightboxMediaEntry[], index: number) => void;
}

const ChatMediaView: React.FC<ChatMediaViewProps> = ({
  items,
  caption,
  isMine,
  onOpenMedia,
}) => {
  const [srcMap, setSrcMap] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const item of items) {
      if (item.remoteUrl) initial[item.mediaId] = item.remoteUrl;
    }
    return initial;
  });

  useEffect(() => {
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
  }, [items]);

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
      onOpenMedia(entries, targetGalleryIdx);
    }
  };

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
            onClick={() => openAtIndex(0)}
            className="block rounded-xl overflow-hidden focus:outline-none"
          >
            <img
              src={src}
              alt={caption || 'Shared photo'}
              className="max-h-72 w-full max-w-[260px] object-cover rounded-xl block"
            />
          </button>
        ) : (
          <video
            src={src}
            controls
            playsInline
            preload="metadata"
            className="max-h-72 w-full max-w-[260px] rounded-xl bg-black/25 block"
          />
        )}

        {caption && (
          <p
            className={`text-sm leading-relaxed break-words ${
              isMine ? 'text-[#1A1604] dark:text-[#FEF9C3]' : 'text-black dark:text-white'
            }`}
          >
            {caption}
          </p>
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
              onClick={() => openAtIndex(idx)}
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

      {caption && (
        <p
          className={`text-sm leading-relaxed break-words max-w-[272px] ${
            isMine ? 'text-[#1A1604] dark:text-[#FEF9C3]' : 'text-black dark:text-white'
          }`}
        >
          {caption}
        </p>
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

interface LiquidHoldOptions {
  baseScaleX: number;
  baseScaleY: number;
  pressScale?: number;
  maxOffsetX?: number;
  maxOffsetY?: number;
  holdDelayMs?: number;
  moveCancelThreshold?: number;
  preventDefaultOnDown?: boolean;
  capturePointer?: boolean;
}

interface LiquidHoldState {
  pressing: boolean;
  held: boolean;
  dragging: boolean;
  tx: number;
  ty: number;
  sx: number;
  sy: number;
}

function useLiquidHoldPhysics({
  baseScaleX,
  baseScaleY,
  pressScale = 1,
  maxOffsetX = 11,
  maxOffsetY = 18,
  holdDelayMs = 100,
  moveCancelThreshold = 20,
  preventDefaultOnDown = false,
  capturePointer = false,
}: LiquidHoldOptions) {
  const [state, setState] = useState<LiquidHoldState>({
    pressing: false,
    held: false,
    dragging: false,
    tx: 0,
    ty: 0,
    sx: 1,
    sy: 1,
  });

  const optsRef = useRef({
    baseScaleX,
    baseScaleY,
    pressScale,
    maxOffsetX,
    maxOffsetY,
    holdDelayMs,
    moveCancelThreshold,
  });
  optsRef.current = {
    baseScaleX,
    baseScaleY,
    pressScale,
    maxOffsetX,
    maxOffsetY,
    holdDelayMs,
    moveCancelThreshold,
  };

  const activePointerIdRef = useRef<number | null>(null);
  const capturedElRef = useRef<HTMLElement | null>(null);
  const startRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const timerRef = useRef<number | null>(null);
  const engagedRef = useRef(false);
  const suppressUntilRef = useRef(0);
  const cleanupListenersRef = useRef<(() => void) | null>(null);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const resetVisuals = () => {
    setState({
      pressing: false,
      held: false,
      dragging: false,
      tx: 0,
      ty: 0,
      sx: 1,
      sy: 1,
    });
  };

  const endSession = () => {
    clearTimer();
    if (cleanupListenersRef.current) {
      cleanupListenersRef.current();
      cleanupListenersRef.current = null;
    }
    const ptrId = activePointerIdRef.current;
    const capEl = capturedElRef.current;
    if (ptrId !== null && capEl) {
      try {
        if (capEl.hasPointerCapture?.(ptrId)) {
          capEl.releasePointerCapture(ptrId);
        }
      } catch {
        // Ignore release errors
      }
    }
    capturedElRef.current = null;
    activePointerIdRef.current = null;
    if (engagedRef.current) {
      suppressUntilRef.current = Date.now() + 380;
    }
    engagedRef.current = false;
    resetVisuals();
  };

  useEffect(() => {
    return () => {
      clearTimer();
      if (cleanupListenersRef.current) {
        cleanupListenersRef.current();
        cleanupListenersRef.current = null;
      }
    };
  }, []);

  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (preventDefaultOnDown) {
      e.preventDefault();
    }

    endSession();
    activePointerIdRef.current = e.pointerId;
    startRef.current = { x: e.clientX, y: e.clientY };
    engagedRef.current = false;

    if (capturePointer) {
      try {
        e.currentTarget.setPointerCapture?.(e.pointerId);
        capturedElRef.current = e.currentTarget;
      } catch {
        // Ignore unsupported pointer capture
      }
    }

    const opts = optsRef.current;
    setState({
      pressing: true,
      held: false,
      dragging: false,
      tx: 0,
      ty: 0,
      sx: opts.pressScale,
      sy: opts.pressScale,
    });

    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      if (activePointerIdRef.current === null) return;
      engagedRef.current = true;
      suppressUntilRef.current = Date.now() + 650;
      try {
        window.getSelection()?.removeAllRanges();
      } catch {
        // Ignore selection errors
      }
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(12);
        } catch {
          // Ignore unsupported vibrate
        }
      }
      const cur = optsRef.current;
      setState({
        pressing: true,
        held: true,
        dragging: false,
        tx: 0,
        ty: 0,
        sx: cur.baseScaleX,
        sy: cur.baseScaleY,
      });
    }, opts.holdDelayMs);

    const onWinMove = (ev: PointerEvent) => {
      if (ev.pointerId !== activePointerIdRef.current) return;
      const dx = ev.clientX - startRef.current.x;
      const dy = ev.clientY - startRef.current.y;
      const cur = optsRef.current;

      if (!engagedRef.current) {
        if (Math.hypot(dx, dy) > cur.moveCancelThreshold) {
          endSession();
        }
        return;
      }

      const tx = rubberBand(dx, cur.maxOffsetX);
      const ty = rubberBand(dy, cur.maxOffsetY);
      const normX = Math.min(1, Math.abs(tx) / Math.max(1, cur.maxOffsetX));
      const normY = Math.min(1, Math.abs(ty) / Math.max(1, cur.maxOffsetY));
      const sy = cur.baseScaleY * (1 + normY * 0.14 - normX * 0.05);
      const sx = cur.baseScaleX * (1 + normX * 0.1 - normY * 0.065);

      setState({
        pressing: true,
        held: true,
        dragging: true,
        tx,
        ty,
        sx,
        sy,
      });
    };

    const onWinUpOrCancel = (ev: PointerEvent) => {
      if (ev.pointerId !== activePointerIdRef.current) return;
      endSession();
    };

    window.addEventListener('pointermove', onWinMove, { passive: true });
    window.addEventListener('pointerup', onWinUpOrCancel);
    window.addEventListener('pointercancel', onWinUpOrCancel);
    cleanupListenersRef.current = () => {
      window.removeEventListener('pointermove', onWinMove);
      window.removeEventListener('pointerup', onWinUpOrCancel);
      window.removeEventListener('pointercancel', onWinUpOrCancel);
    };
  };

  const onContextMenu = (e: React.MouseEvent<HTMLElement>) => {
    if (engagedRef.current || state.held || Date.now() < suppressUntilRef.current) {
      e.preventDefault();
    }
  };

  const shouldSuppressClick = () =>
    engagedRef.current || state.held || Date.now() < suppressUntilRef.current;

  const transform = `translate3d(${state.tx.toFixed(2)}px, ${state.ty.toFixed(2)}px, 0) scale(${state.sx.toFixed(4)}, ${state.sy.toFixed(4)})`;

  const transition =
    state.held && state.dragging
      ? 'none'
      : state.held
        ? 'transform 260ms cubic-bezier(0.22, 1.42, 0.36, 1), box-shadow 200ms ease'
        : 'transform 420ms cubic-bezier(0.22, 1.28, 0.36, 1), box-shadow 260ms ease';

  const style: React.CSSProperties = {
    transform,
    transition,
    willChange: state.pressing || state.held ? 'transform' : undefined,
    boxShadow: state.held
      ? '0 20px 42px -6px rgba(0, 0, 0, 0.28), inset 0 2px 1.5px rgba(255, 255, 255, 0.9)'
      : undefined,
  };

  return {
    held: state.held,
    pressing: state.pressing,
    handlers: {
      onPointerDown,
      onContextMenu,
    },
    style,
    shouldSuppressClick,
  };
}

export const ChatDrawer: React.FC<ChatDrawerProps> = ({
  profile,
  threads,
  currentArticle,
  preattachCurrentArticle,
  initialPeer,
  soundEnabled,
  keyboardOpen = false,
  onThreadActiveChange,
  onOpenArticle,
  onClearPreattach,
  onClearInitialPeer,
}) => {
  const [selectedPeer, setSelectedPeer] = useState<HandleProfile | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [optimisticMessages, setOptimisticMessages] = useState<ChatMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [directoryResults, setDirectoryResults] = useState<HandleProfile[]>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);

  const [draft, setDraft] = useState('');
  const [composerHeight, setComposerHeight] = useState(40);
  const [attachedArticle, setAttachedArticle] = useState<SharedArticlePayload | null>(null);
  const [pendingMedia, setPendingMedia] = useState<PendingMediaItem[]>([]);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [lightboxGallery, setLightboxGallery] = useState<{
    items: LightboxMediaEntry[];
    index: number;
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

  const attachMenuRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const prevComposerHeightRef = useRef(40);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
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

  const attachHold = useLiquidHoldPhysics({
    baseScaleX: 1.5,
    baseScaleY: 1.5,
    pressScale: 0.92,
    maxOffsetX: 11,
    maxOffsetY: 18,
    holdDelayMs: 100,
    moveCancelThreshold: 20,
    capturePointer: true,
  });
  const msgBarHold = useLiquidHoldPhysics({
    baseScaleX: 1.055,
    baseScaleY: composerHeight <= 56 ? 1.28 : composerHeight <= 96 ? 1.16 : 1.1,
    pressScale: 0.985,
    maxOffsetX: 7,
    maxOffsetY: 15,
    holdDelayMs: 110,
    moveCancelThreshold: 20,
  });
  const sendHold = useLiquidHoldPhysics({
    baseScaleX: 1.5,
    baseScaleY: 1.5,
    pressScale: 0.92,
    maxOffsetX: 11,
    maxOffsetY: 18,
    holdDelayMs: 100,
    moveCancelThreshold: 20,
    preventDefaultOnDown: true,
    capturePointer: true,
  });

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
    setPendingMedia([]);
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

  // Close attachment menu when clicking outside
  useEffect(() => {
    if (!attachMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (attachMenuRef.current && !attachMenuRef.current.contains(e.target as Node)) {
        setAttachMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [attachMenuOpen]);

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

  // Subscribe to per-message reactions, deletions, and media broadcasts for this chat thread
  useEffect(() => {
    if (!activeChatId) {
      setReactionsMap({});
      setDeletedMessageIds(new Set());
      return;
    }
    const unsubReactions = subscribeChatReactions(activeChatId, setReactionsMap);
    const unsubDeleted = subscribeDeletedMessageIds(
      activeChatId,
      profile.uid,
      setDeletedMessageIds
    );
    const unsubMedia = subscribeChatMedia(activeChatId);
    return () => {
      unsubReactions();
      unsubDeleted();
      unsubMedia();
    };
  }, [activeChatId, profile.uid]);

  // Close overlays on Escape & navigate gallery with Arrow keys
  useEffect(() => {
    if (
      !activeReactionTarget &&
      forwardTargetMessages.length === 0 &&
      !lightboxGallery &&
      !selectionMode
    ) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxGallery) {
          setLightboxGallery(null);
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
  }, [activeReactionTarget, forwardTargetMessages.length, lightboxGallery, selectionMode]);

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
    const cleanText = media ? media.caption : msg.text;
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

  const handleOpenReplyPreview = async () => {
    if (!replyingTo) return;
    const msg = replyingTo.message;
    if (msg.articleTitle) {
      onOpenArticle(msg.articleTitle, msg.articleLang || 'en');
      return;
    }
    const bundle = parseMediaMessageList(msg.text);
    if (bundle && bundle.items.length > 0) {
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
        setLightboxGallery({ items: entries, index: 0 });
      }
    }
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
        await sendChatMessage({
          me: profile,
          peer,
          text: msg.text || '',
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
    });
    showToast('Deleted for everyone');
  };

  const handleDeleteForMe = (msg: ChatMessage) => {
    if (!activeChatId) return;
    setActiveReactionTarget(null);
    setOptimisticMessages((prev) => prev.filter((opt) => opt.id !== msg.id));
    deleteMessageForMe({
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
        })
      )
    );
    showToast(
      ownMsgs.length === 1 ? 'Deleted for everyone' : `Deleted ${ownMsgs.length} for everyone`
    );
  };

  const handleBulkDeleteForMe = (msgs: ChatMessage[]) => {
    if (!activeChatId || msgs.length === 0) return;
    const idSet = new Set(msgs.map((m) => m.id));
    setOptimisticMessages((prev) => prev.filter((opt) => !idSet.has(opt.id)));
    for (const m of msgs) {
      deleteMessageForMe({
        chatId: activeChatId,
        messageId: m.id,
        myUid: profile.uid,
      });
    }
    exitSelectionMode();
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
      setPendingMedia((prev) => [...prev, ...prepared]);
    }
    if (firstError) {
      setSendError(firstError);
    }
  };

  const handleSend = async (e?: React.FormEvent, instantArticle?: SharedArticlePayload) => {
    if (e) e.preventDefault();
    if (!selectedPeer || !activeChatId || sendingRef.current || sendHold.shouldSuppressClick()) {
      return;
    }

    const articleToSend = instantArticle || attachedArticle || undefined;
    const mediaListToSend = instantArticle ? [] : [...pendingMedia];
    const rawDraft = instantArticle ? '' : draft.trim();
    if (!articleToSend && mediaListToSend.length === 0 && !rawDraft) return;

    sendingRef.current = true;
    setSending(true);
    setSendError(null);

    const prevDraft = draft;
    const prevAttached = attachedArticle;
    const prevMedia = pendingMedia;
    const prevReply = replyingTo;

    const replySnippet = replyingTo
      ? formatMessagePreviewText(
          replyingTo.message.text,
          replyingTo.message.articleTitle || undefined
        )
          .replace(/\s+/g, ' ')
          .slice(0, 72)
      : '';
    const captionedDraft =
      replyingTo && rawDraft
        ? `↩ ${replySnippet}\n\n${rawDraft}`.slice(0, 1850)
        : rawDraft;

    const baseNow = Date.now();
    const initialMsgText =
      mediaListToSend.length > 0
        ? encodeMultiMediaMessageText({
            items: mediaListToSend.map((item) => ({
              kind: item.kind,
              mediaId: item.id,
            })),
            caption: captionedDraft,
          })
        : captionedDraft;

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
    setSendPulse(false);
    window.requestAnimationFrame(() => {
      setSendPulse(true);
      scrollToMaxBottom(true);
      window.setTimeout(() => scrollToMaxBottom(false), 140);
      window.setTimeout(() => setSendPulse(false), 300);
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
          caption: captionedDraft,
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

  const selfNotesPeer: HandleProfile = {
    uid: profile.uid,
    handle: profile.handle,
    displayName: `${profile.displayName} (Notes)`,
    avatarColor: profile.avatarColor,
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
      aria-label="Folio Chat"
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
          className={`flex flex-col min-h-0 pt-16 sm:pt-20 transition-[padding-bottom] duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)] md:border-r border-black/5 dark:border-white/10 ${
            keyboardOpen
              ? 'pb-2 sm:pb-3'
              : 'pb-[max(5rem,calc(env(safe-area-inset-bottom)+4.5rem))] sm:pb-24'
          } ${
            selectedPeer ? 'hidden md:flex' : 'flex-1 flex'
          }`}
        >
          <div className="px-4 py-3 border-b border-black/5 dark:border-white/10">
            <h1 className="text-base font-semibold text-black dark:text-white truncate">
              {profile.displayName}
            </h1>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
              Messages &amp; shared articles
            </p>
          </div>

          <div className="px-3.5 pt-3 pb-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search @handle to start chat…"
                className="folio-glass-subtle w-full rounded-full pl-9 pr-4 py-2 text-xs text-black dark:text-white placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
              />
            </div>

            {currentArticle && (
              <div className="mt-2.5 folio-glass-subtle rounded-2xl px-3 py-2 flex items-center gap-2">
                <BookOpen className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                <p className="text-[11px] text-neutral-700 dark:text-neutral-300 truncate">
                  Ready to share: <span className="font-semibold">{currentArticle.title}</span>
                </p>
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto px-2.5 pb-4 space-y-3">
            {/* Quick Personal Notes Space */}
            {!searchQuery.trim() && (
              <button
                type="button"
                onClick={() => openThreadWith(selfNotesPeer)}
                className={`w-full text-left px-3 py-2.5 rounded-2xl transition-colors flex items-center gap-3 active:scale-[0.99] ${
                  selectedPeer?.uid === profile.uid
                    ? 'bg-black/8 dark:bg-white/12'
                    : 'hover:bg-black/5 dark:hover:bg-white/10'
                }`}
              >
                <div className="folio-glass-pill w-10 h-10 rounded-full flex items-center justify-center text-black dark:text-white shrink-0">
                  <Bookmark className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-black dark:text-white truncate">
                    Saved Notes
                  </p>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                    Keep article thoughts, notes, &amp; links for yourself.
                  </p>
                </div>
              </button>
            )}

            {/* Recent Conversations */}
            {threads.length > 0 && !searchQuery.trim() && (
              <div className="space-y-1">
                <p className="px-2 pt-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                  Recent chats
                </p>
                {threads
                  .filter((t) => t.uidA !== t.uidB)
                  .map((thread) => {
                    const isMeA = thread.uidA === profile.uid;
                    const peerUid = isMeA ? thread.uidB : thread.uidA;
                    const peerName = isMeA ? thread.displayNameB : thread.displayNameA;
                    const peerColor = isMeA ? thread.avatarColorB : thread.avatarColorA;
                    const hasUnread =
                      thread.unreadByUid === profile.uid && thread.unreadCount > 0;
                    const isActive = selectedPeer?.uid === peerUid;

                    return (
                      <button
                        key={thread.chatId}
                        type="button"
                        onClick={() => openExistingThread(thread)}
                        className={`w-full text-left px-3 py-2.5 rounded-2xl transition-colors flex items-center gap-3 active:scale-[0.99] ${
                          isActive
                            ? 'bg-black/8 dark:bg-white/12'
                            : 'hover:bg-black/5 dark:hover:bg-white/10'
                        }`}
                      >
                        <div
                          className="w-10 h-10 rounded-full flex items-center justify-center text-white text-sm font-semibold shrink-0"
                          style={{ backgroundColor: peerColor }}
                        >
                          {peerName.slice(0, 1).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-black dark:text-white truncate">
                              {peerName}
                            </span>
                            <span className="text-[10px] text-neutral-400 shrink-0 tabular-nums">
                              {formatSimpleAgo(thread.lastMessageAt)}
                            </span>
                          </div>
                          <p
                            className={`text-[11px] truncate mt-0.5 ${
                              hasUnread
                                ? 'font-semibold text-black dark:text-white'
                                : 'text-neutral-500 dark:text-neutral-400'
                            }`}
                          >
                            {thread.lastMessageText}
                          </p>
                        </div>
                        {hasUnread && (
                          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-black text-white dark:bg-white dark:text-black text-[10px] font-semibold flex items-center justify-center shrink-0">
                            {thread.unreadCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
              </div>
            )}

            {/* People Directory */}
            <div className="space-y-1">
              <div className="px-2 pt-1 flex items-center justify-between">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                  {searchQuery.trim() ? 'Matching @handles' : 'People on Folio'}
                </p>
                {searchingUsers && <Loader2 className="w-3 h-3 animate-spin text-neutral-400" />}
              </div>

              {directoryResults.length === 0 && !searchingUsers ? (
                <p className="px-3 py-3 text-xs text-neutral-500 dark:text-neutral-400 text-center">
                  {searchQuery.trim()
                    ? `No reader found for "@${normalizeHandle(searchQuery)}".`
                    : 'Share your @handle with friends so they can join Folio, follow you, and chat!'}
                </p>
              ) : (
                directoryResults.map((user) => (
                  <button
                    key={user.uid}
                    type="button"
                    onClick={() => openThreadWith(user)}
                    className="w-full text-left px-3 py-2 rounded-2xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors flex items-center gap-3 active:scale-[0.99]"
                  >
                    <div
                      className="w-9 h-9 rounded-full flex items-center justify-center text-white text-xs font-semibold shrink-0"
                      style={{ backgroundColor: user.avatarColor }}
                    >
                      {user.displayName.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-black dark:text-white truncate">
                        {user.displayName}
                      </p>
                    </div>
                    <span className="folio-glass-pill px-2.5 py-1 rounded-full text-[11px] font-medium text-neutral-700 dark:text-neutral-200 shrink-0">
                      Chat
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>

        {/* RIGHT PANE: CONVERSATION */}
        <div
          className={`relative flex-col min-h-0 ${
            selectedPeer
              ? 'flex-1 flex pt-[env(safe-area-inset-top)]'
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
              <div className="relative z-10 shrink-0 px-4 py-2.5 flex items-center justify-between gap-2">
                {selectionMode ? (
                  <>
                    <div className="flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={exitSelectionMode}
                        aria-label="Cancel selection"
                        className="folio-glass-pill w-8 h-8 rounded-full flex items-center justify-center text-neutral-700 dark:text-neutral-200 shrink-0 active:scale-95 transition-transform"
                      >
                        <X className="w-4 h-4" />
                      </button>
                      <p className="text-sm font-semibold text-black dark:text-white truncate tabular-nums">
                        {selectedMessagesList.length} selected
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedMessagesList.length === displayedMessages.length) {
                          setSelectedMessageIds(new Set());
                        } else {
                          setSelectedMessageIds(new Set(displayedMessages.map((m) => m.id)));
                        }
                      }}
                      className="folio-glass-pill px-3 py-1.5 rounded-full text-xs font-medium text-neutral-700 dark:text-neutral-200 shrink-0 active:scale-95 transition-transform"
                    >
                      {selectedMessagesList.length === displayedMessages.length
                        ? 'Clear'
                        : 'Select all'}
                    </button>
                  </>
                ) : (
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPeer(null);
                        setSendError(null);
                      }}
                      aria-label="Back to chats"
                      className="folio-glass-pill w-8 h-8 rounded-full flex items-center justify-center text-neutral-700 dark:text-neutral-200 shrink-0 active:scale-95 transition-transform"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <div
                      className="w-9 h-9 rounded-full flex items-center justify-center text-white text-xs font-semibold shrink-0"
                      style={{ backgroundColor: selectedPeer.avatarColor }}
                    >
                      {selectedPeer.displayName.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-black dark:text-white truncate">
                        {selectedPeer.displayName}
                      </p>
                    </div>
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
                className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden flex flex-col px-4 pt-3 transition-[padding-bottom] duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
                style={{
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
                            onClick={
                              selectionMode ? () => toggleSelectMessage(msg.id) : undefined
                            }
                            className={`relative flex items-center gap-2.5 ${popClass} ${
                              selectionMode ? 'cursor-pointer rounded-2xl py-0.5' : ''
                            } ${isSelected ? 'bg-amber-400/[0.08] dark:bg-amber-300/[0.09]' : ''}`}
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
                                className={`w-full flex flex-col ${isMine ? 'items-end' : 'items-start'} folio-no-select touch-pan-y ${
                                  selectionMode ? 'pointer-events-none' : ''
                                }`}
                              >
                                {msg.kind === 'article' && msg.articleTitle && (
                                  isMine ? (
                                    <UnifiedSentBubble
                                      withTail={!msg.text}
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
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (suppressNextClickRef.current) {
                                          suppressNextClickRef.current = false;
                                          return;
                                        }
                                        if (!msg.articleTitle) return;
                                        onOpenArticle(msg.articleTitle, msg.articleLang || 'en');
                                      }}
                                      className="relative bg-transparent border border-black/10 dark:border-white/15 rounded-2xl hover:bg-black/[0.03] dark:hover:bg-white/[0.04] w-full max-w-[340px] p-3.5 mb-1 text-left transition-all group active:scale-[0.99]"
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
                                            <span className="text-[10px] font-mono uppercase text-neutral-400">
                                              {msg.articleLang || 'en'} · Wikipedia
                                            </span>
                                            <ArrowUpRight className="w-3.5 h-3.5 shrink-0 text-neutral-400 group-hover:text-black dark:group-hover:text-white" />
                                          </div>
                                          <p className="text-sm font-semibold line-clamp-2 text-black dark:text-white">
                                            {msg.articleTitle}
                                          </p>
                                          {msg.articleDescription && (
                                            <p className="text-xs line-clamp-2 text-neutral-500 dark:text-neutral-400">
                                              {msg.articleDescription}
                                            </p>
                                          )}
                                        </div>
                                      </div>
                                    </button>
                                  )
                                )}

                                {msg.text && (() => {
                                  const bundle = parseMediaMessageList(msg.text);
                                  if (bundle) {
                                    const openMedia = (entries: LightboxMediaEntry[], entryIdx: number) => {
                                      if (suppressNextClickRef.current) {
                                        suppressNextClickRef.current = false;
                                        return;
                                      }
                                      setLightboxGallery({ items: entries, index: entryIdx });
                                    };
                                    return isMine ? (
                                      <UnifiedSentBubble
                                        withTail
                                        className="w-fit max-w-[78%] mr-2.5 p-2 text-[#1A1604] dark:text-[#FEF9C3]"
                                      >
                                        <ChatMediaView
                                          items={bundle.items}
                                          caption={bundle.caption}
                                          isMine
                                          onOpenMedia={openMedia}
                                        />
                                      </UnifiedSentBubble>
                                    ) : (
                                      <div className="folio-glass-pill w-fit max-w-[78%] rounded-2xl p-2 text-black dark:text-white">
                                        <ChatMediaView
                                          items={bundle.items}
                                          caption={bundle.caption}
                                          isMine={false}
                                          onOpenMedia={openMedia}
                                        />
                                      </div>
                                    );
                                  }
                                  return isMine ? (
                                    <UnifiedSentBubble
                                      withTail
                                      className="w-fit max-w-[78%] mr-2.5 px-3.5 py-2 text-sm leading-relaxed break-words text-[#1A1604] dark:text-[#FEF9C3]"
                                    >
                                      {msg.text}
                                    </UnifiedSentBubble>
                                  ) : (
                                    <div className="max-w-[78%] text-sm leading-relaxed break-words bg-transparent px-1 py-1 text-black dark:text-white">
                                      <span>{msg.text}</span>
                                    </div>
                                  );
                                })()}
                              </div>

                              {groupedReactions.length > 0 && (
                                <div
                                  className={`relative z-10 flex items-center gap-1 ${
                                    isMine ? '-mt-2 mr-3.5 mb-0.5' : '-mt-0.5 ml-1 mb-0.5'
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

                              {isLast ? (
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
                  multiple
                  className="hidden"
                  onChange={(e) => void handleMediaFilePicked(e, 'video')}
                />

                <div
                  ref={attachMenuRef}
                  className="max-w-2xl mx-auto flex flex-col items-start gap-1.5 pointer-events-auto"
                >
                  {attachMenuOpen && (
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
                            <CornerUpLeft className="w-3.5 h-3.5 text-neutral-500 dark:text-neutral-400 shrink-0" />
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
                            <div className="min-w-0 max-w-[200px] sm:max-w-[280px]">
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
                                setPendingMedia([]);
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
                                  setPendingMedia((prev) => prev.filter((p) => p.id !== item.id));
                                }}
                                aria-label={`Remove ${item.name}`}
                                className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/65 text-white flex items-center justify-center hover:bg-black transition-colors"
                              >
                                <X className="w-2.5 h-2.5" />
                              </button>
                            </div>
                          ))}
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

                  <div className="w-full flex items-end gap-2">
                    <button
                      type="button"
                      {...attachHold.handlers}
                      onClick={() => {
                        if (attachHold.shouldSuppressClick()) return;
                        setAttachMenuOpen((v) => !v);
                      }}
                      style={attachHold.style}
                      title="Attachments"
                      aria-label="Attachments"
                      aria-expanded={attachMenuOpen}
                      className={`folio-glass-button touch-none select-none w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                        attachHold.held ? 'relative z-20' : ''
                      } ${
                        attachMenuOpen || attachedArticle || pendingMedia.length > 0
                          ? 'text-black dark:text-white'
                          : 'text-neutral-700 dark:text-neutral-200'
                      }`}
                    >
                      <Plus
                        className={`w-4 h-4 pointer-events-none transition-transform duration-200 ${
                          attachMenuOpen ? 'rotate-45' : ''
                        }`}
                      />
                    </button>

                    <div
                      {...msgBarHold.handlers}
                      style={msgBarHold.style}
                      className={`flex-1 min-w-0 flex rounded-[20px] ${
                        msgBarHold.held ? 'relative z-20 folio-no-select touch-none' : composerHeight < 132 ? 'touch-none' : 'touch-pan-y'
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
                        className={`folio-glass-subtle w-full min-h-10 max-h-[132px] resize-none rounded-[20px] px-4 py-[8px] text-sm leading-[22px] text-black dark:text-white placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20 transition-[height] duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                          msgBarHold.held
                            ? 'folio-no-select pointer-events-none touch-none'
                            : composerHeight < 132
                              ? 'touch-none overflow-hidden'
                              : 'touch-pan-y overflow-y-auto no-scrollbar'
                        }`}
                      />
                    </div>

                    <button
                      type="submit"
                      {...sendHold.handlers}
                      onMouseDown={(e) => e.preventDefault()}
                      style={
                        sendPulse && !sendHold.held
                          ? { boxShadow: sendHold.style.boxShadow }
                          : sendHold.style
                      }
                      aria-disabled={
                        sending || (!draft.trim() && !attachedArticle && pendingMedia.length === 0)
                      }
                      aria-label="Send message"
                      className={`folio-glass-yellow touch-none select-none w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                        sendHold.held ? 'relative z-20' : ''
                      } ${sendPulse ? 'animate-send-pulse' : ''}`}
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
                <div className={`w-full flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                  {message.kind === 'article' && message.articleTitle && (
                    isMine ? (
                      <div onClick={(e) => e.stopPropagation()} className="mr-2.5 w-full max-w-[340px]">
                        <UnifiedSentBubble
                          withTail={!message.text}
                          className="w-full p-3.5 mb-1 text-[#1A1604] dark:text-[#FEF9C3]"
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
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="folio-glass-pill rounded-2xl w-full max-w-[340px] p-3.5 mb-1 text-left"
                      >
                        <p className="text-[10px] font-mono uppercase text-neutral-400">
                          {message.articleLang || 'en'} · Wikipedia
                        </p>
                        <p className="text-sm font-semibold line-clamp-2 text-black dark:text-white mt-0.5">
                          {message.articleTitle}
                        </p>
                      </div>
                    )
                  )}

                  {message.text && (() => {
                    const bundle = parseMediaMessageList(message.text);
                    if (bundle) {
                      return isMine ? (
                        <div onClick={(e) => e.stopPropagation()} className="w-fit max-w-[78%] mr-2.5">
                          <UnifiedSentBubble
                            withTail
                            className="w-full p-2 text-[#1A1604] dark:text-[#FEF9C3]"
                          >
                            <ChatMediaView items={bundle.items} caption={bundle.caption} isMine />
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
                          {message.text}
                        </UnifiedSentBubble>
                      </div>
                    ) : (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="folio-glass-pill max-w-[78%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed break-words text-black dark:text-white"
                      >
                        {message.text}
                      </div>
                    );
                  })()}
                </div>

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
                        <div
                          className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-semibold shrink-0"
                          style={{ backgroundColor: peer.avatarColor }}
                        >
                          {peer.displayName.slice(0, 1).toUpperCase()}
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
      {/* Fullscreen Media Gallery Lightbox (Photo & Video) */}
      {lightboxGallery && lightboxGallery.items[lightboxGallery.index] && (() => {
        const current = lightboxGallery.items[lightboxGallery.index];
        const total = lightboxGallery.items.length;
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={current.kind === 'video' ? 'Video preview' : 'Image preview'}
            onClick={() => setLightboxGallery(null)}
            className="fixed inset-0 z-[60] bg-black/90 backdrop-blur-md flex flex-col items-center justify-center p-4 animate-folio-enter"
          >
            {total > 1 && (
              <div className="folio-glass-pill fixed top-4 left-1/2 -translate-x-1/2 z-10 px-3 py-1 rounded-full text-xs font-semibold tabular-nums text-black dark:text-white">
                {lightboxGallery.index + 1} / {total}
              </div>
            )}

            <button
              type="button"
              onClick={() => setLightboxGallery(null)}
              aria-label="Close preview"
              className="folio-glass-pill fixed top-4 right-4 z-10 w-9 h-9 rounded-full flex items-center justify-center text-black dark:text-white"
            >
              <X className="w-4 h-4" />
            </button>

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
                  className="folio-glass-pill fixed left-3 sm:left-5 top-1/2 -translate-y-1/2 z-10 w-9 h-9 rounded-full flex items-center justify-center text-black dark:text-white active:scale-95 transition-transform"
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
                  className="folio-glass-pill fixed right-3 sm:right-5 top-1/2 -translate-y-1/2 z-10 w-9 h-9 rounded-full flex items-center justify-center text-black dark:text-white active:scale-95 transition-transform"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </>
            )}

            <div onClick={(e) => e.stopPropagation()} className="max-w-full flex items-center justify-center">
              {current.kind === 'video' ? (
                <video
                  key={current.src}
                  src={current.src}
                  controls
                  autoPlay
                  playsInline
                  className="max-w-full max-h-[78vh] rounded-2xl bg-black shadow-2xl"
                />
              ) : (
                <img
                  key={current.src}
                  src={current.src}
                  alt={current.title || 'Photo preview'}
                  className="max-w-full max-h-[80vh] rounded-2xl object-contain shadow-2xl"
                />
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
    </main>
  );
};
