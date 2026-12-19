import { useEffect } from 'react';

let activeLocks = 0;
let savedStyles: {
  htmlOverflow: string;
  bodyOverflow: string;
  htmlOverscroll: string;
  bodyOverscroll: string;
} | null = null;

function isInsideScrollableModalArea(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest('[data-folio-modal-scroll="true"]'));
}

function isRangeInput(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement && target.type === 'range';
}

function handleWheel(e: WheelEvent) {
  if (isInsideScrollableModalArea(e.target)) return;
  if (e.cancelable) {
    e.preventDefault();
  }
}

function handleTouchMove(e: TouchEvent) {
  if (isInsideScrollableModalArea(e.target) || isRangeInput(e.target)) return;
  if (e.cancelable) {
    e.preventDefault();
  }
}

const SCROLL_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'PageUp',
  'PageDown',
  'Home',
  'End',
  ' ',
]);

function handleKeyDown(e: KeyboardEvent) {
  if (!SCROLL_KEYS.has(e.key)) return;
  const active = document.activeElement;
  if (
    active instanceof HTMLInputElement ||
    active instanceof HTMLTextAreaElement ||
    active instanceof HTMLSelectElement ||
    (active instanceof HTMLElement && active.isContentEditable)
  ) {
    return;
  }
  if (e.key === ' ' && active instanceof HTMLElement && active.closest('[data-folio-modal-content="true"]')) {
    return;
  }
  if (isInsideScrollableModalArea(active)) return;
  if (e.cancelable) {
    e.preventDefault();
  }
}

function acquireScrollLock() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  if (activeLocks === 0) {
    const html = document.documentElement;
    const body = document.body;
    savedStyles = {
      htmlOverflow: html.style.overflow,
      bodyOverflow: body.style.overflow,
      htmlOverscroll: html.style.overscrollBehavior,
      bodyOverscroll: body.style.overscrollBehavior,
    };

    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    html.style.overscrollBehavior = 'none';
    body.style.overscrollBehavior = 'none';

    window.addEventListener('wheel', handleWheel, { passive: false, capture: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: false, capture: true });
    window.addEventListener('keydown', handleKeyDown, { capture: true });
  }

  activeLocks += 1;
}

function releaseScrollLock() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  activeLocks = Math.max(0, activeLocks - 1);
  if (activeLocks === 0) {
    window.removeEventListener('wheel', handleWheel, { capture: true });
    window.removeEventListener('touchmove', handleTouchMove, { capture: true });
    window.removeEventListener('keydown', handleKeyDown, { capture: true });

    if (savedStyles) {
      document.documentElement.style.overflow = savedStyles.htmlOverflow;
      document.body.style.overflow = savedStyles.bodyOverflow;
      document.documentElement.style.overscrollBehavior = savedStyles.htmlOverscroll;
      document.body.style.overscrollBehavior = savedStyles.bodyOverscroll;
      savedStyles = null;
    }
  }
}

export function useScrollLock(locked = true): void {
  useEffect(() => {
    if (!locked) return;
    acquireScrollLock();
    return () => {
      releaseScrollLock();
    };
  }, [locked]);
}
