import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import {
  fetchGiphyGifs,
  GIF_QUICK_CATEGORIES,
  type GiphyGifItem,
} from '../services/giphy';
import { useLiquidHoldPhysics } from '../hooks/useLiquidHoldPhysics';

interface GifPickerPopoverProps {
  onSelect: (gif: GiphyGifItem) => void;
  onClose: () => void;
}

export const GifPickerPopover: React.FC<GifPickerPopoverProps> = ({
  onSelect,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [items, setItems] = useState<GiphyGifItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [nextOffset, setNextOffset] = useState(0);
  const [configured, setConfigured] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const [expanded, setExpanded] = useState(false);
  const [closing, setClosing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [sheetHeight, setSheetHeight] = useState<number>(() => {
    const vh = typeof window !== 'undefined' ? window.innerHeight : 760;
    return Math.min(360, Math.max(260, vh - 190));
  });
  const [translateY, setTranslateY] = useState(0);
  const liveHeightRef = useRef(sheetHeight);
  const liveTranslateYRef = useRef(0);
  const expandedRef = useRef(false);

  const getSnapHeights = useCallback(() => {
    const vh = typeof window !== 'undefined' ? window.innerHeight : 760;
    const compact = Math.min(360, Math.max(250, vh - 190));
    const maxH = Math.min(620, Math.max(compact + 90, Math.round(vh * 0.72)));
    return { compact, expanded: maxH };
  }, []);

  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startY: number;
    startHeight: number;
    wasExpanded: boolean;
    lastY: number;
    lastTime: number;
    velocityY: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: null,
    startY: 0,
    startHeight: 360,
    wasExpanded: false,
    lastY: 0,
    lastTime: 0,
    velocityY: 0,
    moved: false,
  });

  const gridTouchRef = useRef<{
    tracking: boolean;
    engaged: boolean;
    startY: number;
    lastY: number;
    lastTime: number;
    velocityY: number;
  }>({
    tracking: false,
    engaged: false,
    startY: 0,
    lastY: 0,
    lastTime: 0,
    velocityY: 0,
  });

  const closingRef = useRef(false);

  const closeHold = useLiquidHoldPhysics({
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

  const loadGifs = useCallback(async (q: string, offset: number, append: boolean) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    if (append) {
      setLoadingMore(true);
    } else {
      setLoading(true);
      setErrorMsg(null);
    }

    try {
      const res = await fetchGiphyGifs({
        query: q,
        limit: 24,
        offset,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;

      setConfigured(res.configured);
      setErrorMsg(res.error || null);
      setHasMore(res.hasMore);
      setNextOffset(res.nextOffset);

      if (append) {
        setItems((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...res.items.filter((i) => !seen.has(i.id))];
        });
      } else {
        setItems(res.items);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (!controller.signal.aborted) {
        setErrorMsg('Could not load GIFs right now.');
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, []);

  // Debounced search query
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setActiveQuery(query.trim());
    }, 280);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    void loadGifs(activeQuery, 0, false);
    return () => abortRef.current?.abort();
  }, [activeQuery, loadGifs]);

  const blurSearch = useCallback(() => {
    inputRef.current?.blur();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }, []);

  const dismissAnimated = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    blurSearch();
    const targetTy = liveHeightRef.current + 80;
    liveTranslateYRef.current = targetTy;
    setDragging(false);
    setClosing(true);
    setTranslateY(targetTy);
    window.setTimeout(() => {
      onCloseRef.current();
    }, 190);
  }, [blurSearch]);

  const snapToHeight = useCallback(
    (target: 'compact' | 'expanded') => {
      const snaps = getSnapHeights();
      const nextH = target === 'expanded' ? snaps.expanded : snaps.compact;
      expandedRef.current = target === 'expanded';
      liveHeightRef.current = nextH;
      liveTranslateYRef.current = 0;
      setDragging(false);
      setTranslateY(0);
      setExpanded(target === 'expanded');
      setSheetHeight(nextH);
    },
    [getSnapHeights]
  );

  const finishDrag = useCallback(
    (dy: number, vy: number, currentHeight: number, currentTy: number, wasExpanded: boolean) => {
      const snaps = getSnapHeights();
      const mid = (snaps.compact + snaps.expanded) / 2;

      if (dy < -8 && (vy < -0.42 || currentHeight >= mid)) {
        snapToHeight('expanded');
        return;
      }

      if (vy > 0.45) {
        if (wasExpanded && currentTy < 55 && currentHeight > snaps.compact + 24) {
          snapToHeight('compact');
        } else {
          dismissAnimated();
        }
        return;
      }

      if (currentTy > 92) {
        dismissAnimated();
        return;
      }

      if (currentHeight >= mid) {
        snapToHeight('expanded');
      } else {
        snapToHeight('compact');
      }
    },
    [dismissAnimated, getSnapHeights, snapToHeight]
  );

  const handleSheetPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (closingRef.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, button')) return;

    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors
    }

    const now = performance.now();
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startY: e.clientY,
      startHeight: liveHeightRef.current,
      wasExpanded: expandedRef.current,
      lastY: e.clientY,
      lastTime: now,
      velocityY: 0,
      moved: false,
    };
    setDragging(true);
  };

  const handleSheetPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st.active || st.pointerId !== e.pointerId) return;

    const dy = e.clientY - st.startY;
    const now = performance.now();
    const dt = Math.max(1, now - st.lastTime);
    st.velocityY = 0.65 * st.velocityY + 0.35 * ((e.clientY - st.lastY) / dt);
    st.lastY = e.clientY;
    st.lastTime = now;

    if (Math.abs(dy) > 4) {
      st.moved = true;
      blurSearch();
    }

    const snaps = getSnapHeights();
    const desiredHeight = st.startHeight - dy;

    if (desiredHeight >= snaps.compact) {
      const over = desiredHeight - snaps.expanded;
      const nextH =
        over > 0 ? snaps.expanded + Math.min(44, over * 0.28) : desiredHeight;
      liveHeightRef.current = nextH;
      liveTranslateYRef.current = 0;
      setSheetHeight(nextH);
      setTranslateY(0);
    } else {
      const nextTy = Math.max(0, snaps.compact - desiredHeight);
      liveHeightRef.current = snaps.compact;
      liveTranslateYRef.current = nextTy;
      setSheetHeight(snaps.compact);
      setTranslateY(nextTy);
    }
  };

  const handleSheetPointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st.active || st.pointerId !== e.pointerId) return;
    st.active = false;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }

    const dy = e.clientY - st.startY;
    if (!st.moved) {
      liveTranslateYRef.current = 0;
      setDragging(false);
      setTranslateY(0);
      if ((e.target as HTMLElement | null)?.closest('[data-gif-handle="true"]')) {
        snapToHeight(st.wasExpanded ? 'compact' : 'expanded');
      }
      return;
    }

    finishDrag(
      dy,
      st.velocityY,
      liveHeightRef.current,
      liveTranslateYRef.current,
      st.wasExpanded
    );
  };

  const handleGridTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    blurSearch();
    const touch = e.touches[0];
    if (!touch) return;
    const atTop = (gridRef.current?.scrollTop ?? 0) <= 1;
    gridTouchRef.current = {
      tracking: atTop,
      engaged: false,
      startY: touch.clientY,
      lastY: touch.clientY,
      lastTime: performance.now(),
      velocityY: 0,
    };
  };

  const handleGridTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const gt = gridTouchRef.current;
    if (!gt.tracking || closingRef.current) return;
    const touch = e.touches[0];
    if (!touch) return;

    const dy = touch.clientY - gt.startY;
    const now = performance.now();
    const dt = Math.max(1, now - gt.lastTime);
    gt.velocityY = 0.65 * gt.velocityY + 0.35 * ((touch.clientY - gt.lastY) / dt);
    gt.lastY = touch.clientY;
    gt.lastTime = now;

    if (!gt.engaged) {
      if ((gridRef.current?.scrollTop ?? 0) > 1 || dy < -4) {
        gt.tracking = false;
        return;
      }
      if (dy > 8) {
        gt.engaged = true;
        setDragging(true);
      } else {
        return;
      }
    }

    const snaps = getSnapHeights();
    if (expandedRef.current) {
      const nextH = snaps.expanded - dy;
      if (nextH >= snaps.compact) {
        liveHeightRef.current = nextH;
        liveTranslateYRef.current = 0;
        setSheetHeight(nextH);
        setTranslateY(0);
      } else {
        const nextTy = Math.max(0, snaps.compact - nextH);
        liveHeightRef.current = snaps.compact;
        liveTranslateYRef.current = nextTy;
        setSheetHeight(snaps.compact);
        setTranslateY(nextTy);
      }
    } else {
      const nextTy = Math.max(0, dy);
      liveTranslateYRef.current = nextTy;
      setTranslateY(nextTy);
    }
  };

  const handleGridTouchEnd = () => {
    const gt = gridTouchRef.current;
    if (!gt.engaged) {
      gt.tracking = false;
      return;
    }
    const dy = gt.lastY - gt.startY;
    gt.tracking = false;
    gt.engaged = false;
    finishDrag(
      dy,
      gt.velocityY,
      liveHeightRef.current,
      liveTranslateYRef.current,
      expandedRef.current
    );
  };

  useEffect(() => {
    // Blur only once on initial mount so tapping the search bar stays focused
    blurSearch();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        dismissAnimated();
      }
    };
    const onResize = () => {
      const snaps = getSnapHeights();
      const nextH = expandedRef.current
        ? snaps.expanded
        : Math.min(liveHeightRef.current, snaps.expanded);
      liveHeightRef.current = nextH;
      setSheetHeight(nextH);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeCategoryLabel = activeQuery || 'Trending';
  const closeFade = Math.max(0, 1 - translateY / 260);

  return (
    <div
      data-folio-modal-content="true"
      onClick={(e) => e.stopPropagation()}
      style={{
        height: `${Math.round(sheetHeight)}px`,
        transform: `translate3d(0, ${Math.round(translateY)}px, 0)`,
        opacity: closing ? 0 : Math.min(1, Math.max(0.2, closeFade)),
        transition: dragging
          ? 'none'
          : 'height 280ms cubic-bezier(0.22, 1, 0.36, 1), transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease',
      }}
      className="folio-glass w-full rounded-3xl overflow-hidden flex flex-col shadow-2xl animate-folio-popup will-change-transform"
    >
      {/* Drag Handle + Search Header */}
      <div
        onPointerDown={handleSheetPointerDown}
        onPointerMove={handleSheetPointerMove}
        onPointerUp={handleSheetPointerUpOrCancel}
        onPointerCancel={handleSheetPointerUpOrCancel}
        className="px-2.5 pt-2 pb-2 space-y-2 border-b border-black/[0.06] dark:border-white/[0.08] touch-none select-none cursor-grab active:cursor-grabbing"
      >
        <div
          data-gif-handle="true"
          role="button"
          aria-label={expanded ? 'Collapse GIF menu' : 'Expand GIF menu'}
          className="mx-auto w-16 py-0.5 flex items-center justify-center"
        >
          <span className="w-10 h-1 rounded-full bg-black/20 dark:bg-white/25 transition-all" />
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              enterKeyHint="search"
              value={query}
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                e.currentTarget.focus();
              }}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  blurSearch();
                }
              }}
              placeholder="Search GIPHY…"
              aria-label="Search GIFs"
              className="w-full h-9 pl-8 pr-8 rounded-full bg-black/[0.05] dark:bg-white/[0.08] text-xs text-black dark:text-white placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear GIF search"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full flex items-center justify-center text-neutral-500 hover:text-black dark:hover:text-white"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          <button
            type="button"
            {...closeHold.handlers}
            onMouseDown={(e) => e.preventDefault()}
            style={closeHold.style}
            onClick={() => {
              if (closeHold.shouldSuppressClick()) return;
              dismissAnimated();
            }}
            aria-label="Close GIF picker"
            className={`folio-glass-button touch-none select-none w-9 h-9 rounded-full flex items-center justify-center text-neutral-700 dark:text-neutral-200 hover:text-black dark:hover:text-white shrink-0 ${
              closeHold.lifting ? 'relative z-20' : ''
            }`}
          >
            <X className="w-4 h-4 pointer-events-none" />
          </button>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {GIF_QUICK_CATEGORIES.map((cat) => {
            const isSelected =
              cat === 'Trending'
                ? activeQuery === ''
                : activeCategoryLabel.toLowerCase() === cat.toLowerCase();
            return (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  blurSearch();
                  setQuery(cat === 'Trending' ? '' : cat);
                }}
                className={`px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap shrink-0 transition-all active:scale-95 ${
                  isSelected
                    ? 'bg-black text-white dark:bg-white dark:text-black'
                    : 'bg-black/[0.06] text-neutral-700 hover:bg-black/10 dark:bg-white/[0.08] dark:text-neutral-200 dark:hover:bg-white/[0.14]'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      {/* GIF Grid */}
      <div
        ref={gridRef}
        data-folio-modal-scroll="true"
        onTouchStart={handleGridTouchStart}
        onTouchMove={handleGridTouchMove}
        onTouchEnd={handleGridTouchEnd}
        onTouchCancel={handleGridTouchEnd}
        onScroll={() => {
          if (document.activeElement === inputRef.current) {
            blurSearch();
          }
        }}
        className={`flex-1 overscroll-contain p-2.5 min-h-[140px] ${
          dragging ? 'overflow-hidden' : 'overflow-y-auto'
        }`}
      >
        {loading ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="aspect-[4/3] rounded-2xl bg-black/[0.06] dark:bg-white/[0.08] animate-pulse"
              />
            ))}
          </div>
        ) : !configured ? (
          <div className="h-full min-h-[160px] flex flex-col items-center justify-center text-center px-4 gap-1.5">
            <p className="text-xs font-semibold text-black dark:text-white">
              Connect your GIPHY API key
            </p>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 max-w-[260px]">
              Add <span className="font-mono text-black dark:text-white">GIPHY_API_KEY</span> in
              environment secrets to unlock trending and searchable GIFs.
            </p>
          </div>
        ) : errorMsg ? (
          <div className="h-full min-h-[160px] flex flex-col items-center justify-center text-center px-4 gap-2">
            <p className="text-xs text-neutral-600 dark:text-neutral-300">{errorMsg}</p>
            <button
              type="button"
              onClick={() => void loadGifs(activeQuery, 0, false)}
              className="folio-glass-pill px-3.5 py-1.5 rounded-full text-[11px] font-medium text-black dark:text-white"
            >
              Retry
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="h-full min-h-[160px] flex items-center justify-center text-center px-4">
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              No GIFs found for &ldquo;{activeQuery}&rdquo;.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {items.map((gif) => (
                <button
                  key={gif.id}
                  type="button"
                  onClick={() => {
                    blurSearch();
                    onSelect(gif);
                  }}
                  title={gif.title}
                  aria-label={`Send GIF: ${gif.title}`}
                  className="group relative aspect-[4/3] rounded-2xl overflow-hidden bg-black/[0.06] dark:bg-white/[0.08] active:scale-[0.96] transition-transform focus:outline-none focus:ring-2 focus:ring-black/25 dark:focus:ring-white/30"
                >
                  <img
                    src={gif.previewUrl}
                    alt={gif.title}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                  />
                </button>
              ))}
            </div>

            {hasMore && (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => void loadGifs(activeQuery, nextOffset, true)}
                  className="folio-glass-pill px-4 py-1.5 rounded-full text-[11px] font-medium text-black dark:text-white inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  {loadingMore && <Loader2 className="w-3 h-3 animate-spin" />}
                  <span>{loadingMore ? 'Loading…' : 'Load more GIFs'}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Required Giphy Attribution */}
      <div className="px-3 py-1.5 border-t border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between text-[10px] text-neutral-400">
        <span>{activeQuery ? `Results for "${activeQuery}"` : 'Trending GIFs'}</span>
        <span className="font-semibold tracking-wider uppercase text-neutral-500 dark:text-neutral-400">
          Powered by GIPHY
        </span>
      </div>
    </div>
  );
};
