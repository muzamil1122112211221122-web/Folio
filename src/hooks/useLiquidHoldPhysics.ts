import React, { useEffect, useRef, useState } from 'react';

function rubberBand(delta: number, maxOffset: number): number {
  if (delta === 0) return 0;
  const sign = delta < 0 ? -1 : 1;
  const abs = Math.abs(delta);
  return sign * maxOffset * (1 - Math.exp(-abs / (maxOffset * 2.4)));
}

export interface LiquidHoldOptions {
  baseScaleX: number;
  baseScaleY: number;
  maxStretchX?: number;
  maxStretchY?: number;
  holdDelayMs?: number;
  dragEngageThreshold?: number;
  suppressClickDragThreshold?: number;
  preventDefaultOnDown?: boolean;
  capturePointer?: boolean;
  captureOnHold?: boolean;
  liftShadow?: boolean;
  requireHoldToDrag?: boolean;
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

export function useLiquidHoldPhysics({
  baseScaleX,
  baseScaleY,
  maxStretchX = 0.5,
  maxStretchY = 0.5,
  holdDelayMs = 170,
  dragEngageThreshold = 3,
  suppressClickDragThreshold = 9,
  preventDefaultOnDown = false,
  capturePointer = false,
  captureOnHold = false,
  liftShadow = true,
  requireHoldToDrag = false,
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
    maxStretchX,
    maxStretchY,
    holdDelayMs,
    dragEngageThreshold,
    suppressClickDragThreshold,
    captureOnHold,
    requireHoldToDrag,
  });
  optsRef.current = {
    baseScaleX,
    baseScaleY,
    maxStretchX,
    maxStretchY,
    holdDelayMs,
    dragEngageThreshold,
    suppressClickDragThreshold,
    captureOnHold,
    requireHoldToDrag,
  };

  const activePointerIdRef = useRef<number | null>(null);
  const targetElRef = useRef<HTMLElement | null>(null);
  const capturedElRef = useRef<HTMLElement | null>(null);
  const elSizeRef = useRef<{ w: number; h: number }>({ w: 40, h: 40 });
  const startRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const downAtRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const releaseTimerRef = useRef<number | null>(null);
  const engagedRef = useRef(false);
  const didDragRef = useRef(false);
  const suppressUntilRef = useRef(0);
  const cleanupListenersRef = useRef<(() => void) | null>(null);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const clearReleaseTimer = () => {
    if (releaseTimerRef.current !== null) {
      window.clearTimeout(releaseTimerRef.current);
      releaseTimerRef.current = null;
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

  const endSession = (immediate = false) => {
    clearTimer();
    clearReleaseTimer();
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
    targetElRef.current = null;
    capturedElRef.current = null;
    activePointerIdRef.current = null;
    const wasHeldOrDragged = engagedRef.current || didDragRef.current;
    if (wasHeldOrDragged) {
      suppressUntilRef.current = Date.now() + 360;
    }
    engagedRef.current = false;
    didDragRef.current = false;

    const elapsed = downAtRef.current > 0 ? Date.now() - downAtRef.current : 999;
    const minPopMs = 185;
    const cur = optsRef.current;
    if (!immediate && !wasHeldOrDragged && !cur.requireHoldToDrag && downAtRef.current > 0 && elapsed < minPopMs) {
      setState({
        pressing: true,
        held: false,
        dragging: false,
        tx: 0,
        ty: 0,
        sx: cur.baseScaleX,
        sy: cur.baseScaleY,
      });
      releaseTimerRef.current = window.setTimeout(() => {
        releaseTimerRef.current = null;
        resetVisuals();
      }, minPopMs - elapsed);
      return;
    }

    resetVisuals();
  };

  useEffect(() => {
    return () => {
      clearTimer();
      clearReleaseTimer();
      if (cleanupListenersRef.current) {
        cleanupListenersRef.current();
        cleanupListenersRef.current = null;
      }
    };
  }, []);

  const engageHoldLock = (fromLongPress: boolean) => {
    const ptrId = activePointerIdRef.current;
    if (ptrId === null) return;
    const cur = optsRef.current;
    if (cur.captureOnHold && targetElRef.current && !capturedElRef.current) {
      try {
        targetElRef.current.setPointerCapture?.(ptrId);
        capturedElRef.current = targetElRef.current;
      } catch {
        // Ignore unsupported pointer capture
      }
    }
    if (!engagedRef.current) {
      engagedRef.current = true;
      try {
        window.getSelection()?.removeAllRanges();
      } catch {
        // Ignore selection errors
      }
      if (fromLongPress && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(10);
        } catch {
          // Ignore unsupported vibrate
        }
      }
    }
  };

  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (preventDefaultOnDown) {
      e.preventDefault();
    }

    endSession(true);
    downAtRef.current = Date.now();
    activePointerIdRef.current = e.pointerId;
    targetElRef.current = e.currentTarget;
    elSizeRef.current = {
      w: e.currentTarget.offsetWidth || 40,
      h: e.currentTarget.offsetHeight || 40,
    };
    startRef.current = { x: e.clientX, y: e.clientY };
    engagedRef.current = false;
    didDragRef.current = false;

    if (capturePointer && !optsRef.current.requireHoldToDrag) {
      try {
        e.currentTarget.setPointerCapture?.(e.pointerId);
        capturedElRef.current = e.currentTarget;
      } catch {
        // Ignore unsupported pointer capture
      }
    }

    const opts = optsRef.current;
    if (!opts.requireHoldToDrag) {
      setState({
        pressing: true,
        held: false,
        dragging: false,
        tx: 0,
        ty: 0,
        sx: opts.baseScaleX,
        sy: opts.baseScaleY,
      });
    }

    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      if (activePointerIdRef.current === null) return;
      engageHoldLock(true);
      suppressUntilRef.current = Date.now() + 650;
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

    const onWinTouchMove = (ev: TouchEvent) => {
      if (engagedRef.current) {
        ev.preventDefault();
      }
    };

    const onWinMove = (ev: PointerEvent) => {
      if (ev.pointerId !== activePointerIdRef.current) return;
      const dx = ev.clientX - startRef.current.x;
      const dy = ev.clientY - startRef.current.y;
      const dist = Math.hypot(dx, dy);
      const cur = optsRef.current;

      if (cur.requireHoldToDrag && !engagedRef.current) {
        if (dist >= 8) {
          endSession(true);
        }
        return;
      }

      if (dist < cur.dragEngageThreshold && !engagedRef.current) {
        return;
      }

      if (dist >= cur.suppressClickDragThreshold) {
        didDragRef.current = true;
        clearTimer();
        engageHoldLock(false);
      }

      const normX = rubberBand(Math.abs(dx), 42) / 42;
      const normY = rubberBand(Math.abs(dy), 42) / 42;
      const stretchX = normX * cur.maxStretchX;
      const stretchY = normY * cur.maxStretchY;
      const sx = Math.max(0.84, cur.baseScaleX * (1 + stretchX - stretchY * 0.34));
      const sy = Math.max(0.84, cur.baseScaleY * (1 + stretchY - stretchX * 0.34));

      const { w, h } = elSizeRef.current;
      const leanX = rubberBand(dx, 3.5);
      const leanY = rubberBand(dy, 3.5);
      const tx = (dx >= 0 ? 1 : -1) * w * Math.max(0, sx - cur.baseScaleX) * 0.5 + leanX;
      const ty = (dy >= 0 ? 1 : -1) * h * Math.max(0, sy - cur.baseScaleY) * 0.5 + leanY;

      setState({
        pressing: true,
        held: engagedRef.current || didDragRef.current,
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

    window.addEventListener('touchmove', onWinTouchMove, { passive: false });
    window.addEventListener('pointermove', onWinMove, { passive: true });
    window.addEventListener('pointerup', onWinUpOrCancel);
    window.addEventListener('pointercancel', onWinUpOrCancel);
    cleanupListenersRef.current = () => {
      window.removeEventListener('touchmove', onWinTouchMove);
      window.removeEventListener('pointermove', onWinMove);
      window.removeEventListener('pointerup', onWinUpOrCancel);
      window.removeEventListener('pointercancel', onWinUpOrCancel);
    };
  };

  const onContextMenu = (e: React.MouseEvent<HTMLElement>) => {
    if (engagedRef.current || didDragRef.current || state.held || Date.now() < suppressUntilRef.current) {
      e.preventDefault();
    }
  };

  const shouldSuppressClick = () =>
    engagedRef.current || didDragRef.current || state.held || Date.now() < suppressUntilRef.current;

  const transform = `translate3d(${state.tx.toFixed(2)}px, ${state.ty.toFixed(2)}px, 0) scale(${state.sx.toFixed(4)}, ${state.sy.toFixed(4)})`;

  const transition =
    state.dragging
      ? 'none'
      : state.pressing
        ? liftShadow
          ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 220ms cubic-bezier(0.22, 1, 0.36, 1)'
          : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'
        : liftShadow
          ? 'transform 460ms cubic-bezier(0.16, 1, 0.3, 1), box-shadow 380ms cubic-bezier(0.16, 1, 0.3, 1)'
          : 'transform 460ms cubic-bezier(0.16, 1, 0.3, 1)';

  const lifting = state.pressing || state.held;

  const style: React.CSSProperties = {
    transform,
    transition,
    willChange: 'transform',
    backfaceVisibility: 'hidden',
    boxShadow:
      lifting && liftShadow
        ? '0 20px 42px -6px rgba(0, 0, 0, 0.32), inset 0 2px 1.5px rgba(255, 255, 255, 0.9)'
        : undefined,
  };

  return {
    held: state.held,
    pressing: state.pressing,
    lifting,
    handlers: {
      onPointerDown,
      onContextMenu,
    },
    style,
    shouldSuppressClick,
  };
}
