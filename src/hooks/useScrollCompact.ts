import { useEffect, useRef, useState } from 'react';

interface ScrollCompactOptions {
  paused?: boolean;
  topRestoreY?: number;
  downDelta?: number;
  upDelta?: number;
  settleMs?: number;
}

/**
 * Smoothly tracks whether floating bars should compact during downward scroll
 * and expand back cleanly when scrolling stops or scrolls upward.
 */
export function useScrollCompact(options: ScrollCompactOptions = {}): boolean {
  const {
    paused = false,
    topRestoreY = 24,
    downDelta = 26,
    upDelta = -18,
    settleMs = 720,
  } = options;

  const [compact, setCompact] = useState(false);
  const lastYRef = useRef(0);
  const accumDeltaRef = useRef(0);
  const compactRef = useRef(false);
  const lastToggleAtRef = useRef(0);

  useEffect(() => {
    compactRef.current = compact;
  }, [compact]);

  useEffect(() => {
    if (paused) {
      if (compactRef.current) setCompact(false);
      accumDeltaRef.current = 0;
      return;
    }

    lastYRef.current = window.scrollY;
    let rafId: number | null = null;
    let settleTimer: number | null = null;

    const commitCompact = (next: boolean, force = false) => {
      if (compactRef.current === next) return;
      const now = performance.now();
      if (!force && now - lastToggleAtRef.current < 220) return;
      lastToggleAtRef.current = now;
      compactRef.current = next;
      setCompact(next);
    };

    const processScroll = () => {
      rafId = null;
      const y = window.scrollY;
      const step = y - lastYRef.current;
      lastYRef.current = y;

      if (y <= topRestoreY) {
        accumDeltaRef.current = 0;
        commitCompact(false, true);
      } else {
        // Reset accumulator cleanly on direction reversal
        if ((step > 0 && accumDeltaRef.current < 0) || (step < 0 && accumDeltaRef.current > 0)) {
          accumDeltaRef.current = 0;
        }
        accumDeltaRef.current += step;

        if (!compactRef.current && accumDeltaRef.current >= downDelta) {
          accumDeltaRef.current = 0;
          commitCompact(true);
        } else if (compactRef.current && accumDeltaRef.current <= upDelta) {
          accumDeltaRef.current = 0;
          commitCompact(false);
        }
      }

      if (settleTimer) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        accumDeltaRef.current = 0;
        commitCompact(false, true);
      }, settleMs);
    };

    const onScroll = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(processScroll);
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (settleTimer) window.clearTimeout(settleTimer);
    };
  }, [paused, topRestoreY, downDelta, upDelta, settleMs]);

  return compact;
}
