import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface UseDraggablePillOptions<T extends string> {
  keys: readonly T[];
  activeKey: T | null;
  onSelect: (key: T) => void;
  soundEnabled?: boolean;
  deps?: ReadonlyArray<unknown>;
}

interface ItemGeom<T extends string> {
  key: T;
  left: number;
  width: number;
  center: number;
}

export function useDraggablePill<T extends string>({
  keys,
  activeKey,
  onSelect,
  soundEnabled = false,
  deps = [],
}: UseDraggablePillOptions<T>) {
  const trackRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Partial<Record<T, HTMLButtonElement | null>>>({});

  const [settledRect, setSettledRect] = useState<{
    left: number;
    width: number;
    visible: boolean;
  }>({ left: 0, width: 0, visible: false });

  const [dragState, setDragState] = useState<{
    active: boolean;
    left: number;
    width: number;
    hoveredKey: T | null;
  }>({ active: false, left: 0, width: 0, hoveredKey: null });

  const pointerIdRef = useRef<number | null>(null);
  const startXRef = useRef(0);
  const draggingRef = useRef(false);
  const suppressClickRef = useRef(false);
  const latestHoveredRef = useRef<T | null>(null);
  const geomsRef = useRef<ItemGeom<T>[]>([]);

  // Weighted liquid damper state for Apple-like slow silky drag
  const targetRectRef = useRef<{ left: number; width: number; hoveredKey: T | null }>({
    left: 0,
    width: 0,
    hoveredKey: null,
  });
  const currentRectRef = useRef<{ left: number; width: number }>({ left: 0, width: 0 });
  const dragRafRef = useRef<number | null>(null);
  const lastFrameTsRef = useRef<number>(0);

  const keysSignature = keys.join('|');

  const measureGeoms = useCallback((): ItemGeom<T>[] => {
    const geoms: ItemGeom<T>[] = [];
    for (const key of keys) {
      const el = itemRefs.current[key];
      if (el) {
        const left = el.offsetLeft;
        const width = el.offsetWidth;
        geoms.push({ key, left, width, center: left + width / 2 });
      }
    }
    return geoms;
  }, [keysSignature]);

  const remeasure = useCallback(() => {
    if (!activeKey) {
      setSettledRect((prev) => ({ ...prev, visible: false }));
      return;
    }
    const el = itemRefs.current[activeKey];
    if (el) {
      setSettledRect((prev) => {
        if (
          prev.visible &&
          Math.abs(prev.left - el.offsetLeft) < 0.5 &&
          Math.abs(prev.width - el.offsetWidth) < 0.5
        ) {
          return prev;
        }
        return {
          left: el.offsetLeft,
          width: el.offsetWidth,
          visible: true,
        };
      });
    } else {
      setSettledRect((prev) => ({ ...prev, visible: false }));
    }
  }, [activeKey]);

  useLayoutEffect(() => {
    remeasure();
    window.addEventListener('resize', remeasure);

    const trackEl = trackRef.current;
    let observer: ResizeObserver | null = null;
    if (trackEl && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        remeasure();
      });
      observer.observe(trackEl);
      keys.forEach((k) => {
        const el = itemRefs.current[k];
        if (el) observer?.observe(el);
      });
    }

    return () => {
      window.removeEventListener('resize', remeasure);
      observer?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remeasure, keysSignature, ...deps]);

  const stopDragLoop = useCallback(() => {
    if (dragRafRef.current !== null) {
      window.cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => stopDragLoop();
  }, [stopDragLoop]);

  const stepLiquidDrag = useCallback(
    (ts: number) => {
      if (!draggingRef.current) {
        dragRafRef.current = null;
        return;
      }

      const prevTs = lastFrameTsRef.current || ts;
      lastFrameTsRef.current = ts;
      const dt = Math.min(0.032, Math.max(0.004, (ts - prevTs) / 1000));

      // Apple weighted liquid damping: slow, silky follow instead of instant snap
      const alpha = 1 - Math.exp(-8.5 * dt);
      const tgt = targetRectRef.current;
      const cur = currentRectRef.current;

      const nextLeft = cur.left + (tgt.left - cur.left) * alpha;
      const nextWidth = cur.width + (tgt.width - cur.width) * alpha;

      currentRectRef.current = { left: nextLeft, width: nextWidth };

      setDragState({
        active: true,
        left: nextLeft,
        width: nextWidth,
        hoveredKey: tgt.hoveredKey,
      });

      dragRafRef.current = window.requestAnimationFrame(stepLiquidDrag);
    },
    []
  );

  const startDragLoop = useCallback(() => {
    if (dragRafRef.current !== null) return;
    lastFrameTsRef.current = performance.now();
    dragRafRef.current = window.requestAnimationFrame(stepLiquidDrag);
  }, [stepLiquidDrag]);

  const setItemRef = useCallback(
    (key: T) => (el: HTMLButtonElement | null) => {
      itemRefs.current[key] = el;
    },
    []
  );

  const computeDragPosition = (localX: number) => {
    const geoms = geomsRef.current;
    if (geoms.length === 0) return null;
    if (geoms.length === 1) {
      return { left: geoms[0].left, width: geoms[0].width, hoveredKey: geoms[0].key };
    }

    const first = geoms[0];
    const last = geoms[geoms.length - 1];

    if (localX <= first.center) {
      const overshoot = Math.max(-5, (localX - first.center) * 0.12);
      return {
        left: first.left + overshoot,
        width: first.width,
        hoveredKey: first.key,
      };
    }

    if (localX >= last.center) {
      const overshoot = Math.min(5, (localX - last.center) * 0.12);
      return {
        left: last.left + overshoot,
        width: last.width,
        hoveredKey: last.key,
      };
    }

    for (let i = 0; i < geoms.length - 1; i++) {
      const a = geoms[i];
      const b = geoms[i + 1];
      if (localX >= a.center && localX <= b.center) {
        const span = Math.max(1, b.center - a.center);
        const t = (localX - a.center) / span;
        return {
          left: a.left + (b.left - a.left) * t,
          width: a.width + (b.width - a.width) * t,
          hoveredKey: t < 0.5 ? a.key : b.key,
        };
      }
    }

    return { left: last.left, width: last.width, hoveredKey: last.key };
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    if (pointerIdRef.current !== e.pointerId) return;
    const trackEl = trackRef.current;
    try {
      if (trackEl?.hasPointerCapture?.(e.pointerId)) {
        trackEl.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }

    stopDragLoop();

    const wasDragging = draggingRef.current;
    const target = latestHoveredRef.current;

    pointerIdRef.current = null;
    draggingRef.current = false;
    latestHoveredRef.current = null;

    if (wasDragging) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 90);

      setDragState({ active: false, left: 0, width: 0, hoveredKey: null });

      if (!cancelled && target && target !== activeKey) {
        onSelect(target);
      }
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const trackEl = trackRef.current;
    if (!trackEl) return;

    geomsRef.current = measureGeoms();
    if (geomsRef.current.length < 2) return;

    pointerIdRef.current = e.pointerId;
    startXRef.current = e.clientX;
    draggingRef.current = false;
    latestHoveredRef.current = activeKey;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    const trackEl = trackRef.current;
    if (!trackEl) return;

    const dx = e.clientX - startXRef.current;

    if (!draggingRef.current) {
      if (Math.abs(dx) < 4) return;

      draggingRef.current = true;
      geomsRef.current = measureGeoms();

      const startRect = trackEl.getBoundingClientRect();
      const startScaleX =
        startRect.width > 0 && trackEl.offsetWidth > 0
          ? startRect.width / trackEl.offsetWidth
          : 1;
      const startLocalX =
        (startXRef.current - startRect.left) / startScaleX + trackEl.scrollLeft;
      const startPos = computeDragPosition(startLocalX);

      const activeGeom = activeKey
        ? geomsRef.current.find((g) => g.key === activeKey)
        : undefined;
      currentRectRef.current = {
        left: activeGeom
          ? activeGeom.left
          : startPos
          ? startPos.left
          : settledRect.left,
        width: activeGeom
          ? activeGeom.width
          : startPos
          ? startPos.width
          : settledRect.width,
      };
      targetRectRef.current = {
        left: currentRectRef.current.left,
        width: currentRectRef.current.width,
        hoveredKey: activeKey ?? (startPos ? startPos.hoveredKey : null),
      };

      try {
        trackEl.setPointerCapture?.(e.pointerId);
      } catch {
        // Ignore capture failure on synthetic pointers
      }

      startDragLoop();
    }

    const rect = trackEl.getBoundingClientRect();
    // Normalize against any CSS scale transform on ancestor bars (e.g. scroll-compact scale)
    const scaleX = rect.width > 0 && trackEl.offsetWidth > 0 ? rect.width / trackEl.offsetWidth : 1;
    const localX = (e.clientX - rect.left) / scaleX + trackEl.scrollLeft;
    const next = computeDragPosition(localX);
    if (!next) return;

    latestHoveredRef.current = next.hoveredKey;
    targetRectRef.current = {
      left: next.left,
      width: next.width,
      hoveredKey: next.hoveredKey,
    };
  };

  const handleClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
      suppressClickRef.current = false;
    }
  };

  const isDragging = dragState.active;
  const displayLeft = isDragging ? dragState.left : settledRect.left;
  const displayWidth = isDragging ? dragState.width : settledRect.width;
  const displayVisible = isDragging
    ? dragState.width > 0
    : settledRect.visible && settledRect.width > 0;
  const visualKey = isDragging ? dragState.hoveredKey : activeKey;

  const pillIndicatorStyle: React.CSSProperties = {
    left: `${displayLeft}px`,
    width: `${displayWidth}px`,
    opacity: displayVisible ? 1 : 0,
    transform: isDragging
      ? 'scale(1.03)'
      : displayVisible
      ? 'scale(1)'
      : 'scale(0.88)',
    transition: isDragging
      ? 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease'
      : 'left 540ms cubic-bezier(0.22, 1, 0.36, 1), width 540ms cubic-bezier(0.22, 1, 0.36, 1), transform 420ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease',
  };

  return {
    trackRef,
    setItemRef,
    isDragging,
    visualKey,
    pillIndicatorStyle,
    trackHandlers: {
      onPointerDown: handlePointerDown,
      onPointerMove: handlePointerMove,
      onPointerUp: (e: React.PointerEvent<HTMLDivElement>) => finishDrag(e, false),
      onPointerCancel: (e: React.PointerEvent<HTMLDivElement>) => finishDrag(e, true),
      onClickCapture: handleClickCapture,
    },
    trackStyle: {
      touchAction: 'none',
      userSelect: 'none',
      WebkitUserSelect: 'none',
      WebkitTouchCallout: 'none',
    } as React.CSSProperties,
    remeasure,
  };
}
