import { useEffect, useRef, useState } from 'react';

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

function isEditableTarget(target: EventTarget | null): target is HTMLElement {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target.tagName === 'TEXTAREA') {
    const el = target as HTMLTextAreaElement;
    return !el.disabled && !el.readOnly;
  }
  if (target.tagName === 'INPUT') {
    const el = target as HTMLInputElement;
    if (el.disabled || el.readOnly) return false;
    return !NON_TEXT_INPUT_TYPES.has((el.type || 'text').toLowerCase());
  }
  return false;
}

function isTouchKeyboardDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const hasCoarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const hasFine = window.matchMedia?.('(pointer: fine)').matches ?? false;
  return (
    hasCoarse ||
    (!hasFine && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0)
  );
}

/**
 * Detects when the on-screen keyboard is open for typing and immediately
 * reports false as soon as the keyboard closes or focus leaves editable fields.
 */
export function useKeyboardOpen(): boolean {
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const baselineHeightRef = useRef<number>(
    typeof window !== 'undefined'
      ? Math.max(window.innerHeight, window.visualViewport?.height ?? 0)
      : 0
  );
  const viewportShrunkRef = useRef(false);
  const blurTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const getHeight = () => window.visualViewport?.height ?? window.innerHeight;
    baselineHeightRef.current = Math.max(window.innerHeight, getHeight());

    const clearBlurTimer = () => {
      if (blurTimerRef.current !== null) {
        window.clearTimeout(blurTimerRef.current);
        blurTimerRef.current = null;
      }
    };

    const handleFocusIn = (e: FocusEvent) => {
      clearBlurTimer();
      if (isEditableTarget(e.target) && isTouchKeyboardDevice()) {
        setKeyboardOpen(true);
      }
    };

    const handleFocusOut = () => {
      clearBlurTimer();
      blurTimerRef.current = window.setTimeout(() => {
        if (!isEditableTarget(document.activeElement)) {
          viewportShrunkRef.current = false;
          setKeyboardOpen(false);
        }
      }, 30);
    };

    const handleViewportResize = () => {
      const currentH = getHeight();
      if (currentH > baselineHeightRef.current) {
        baselineHeightRef.current = currentH;
      }
      const drop = baselineHeightRef.current - currentH;

      if (drop > 110 && isEditableTarget(document.activeElement)) {
        viewportShrunkRef.current = true;
        setKeyboardOpen(true);
      } else if (viewportShrunkRef.current && drop < 70) {
        viewportShrunkRef.current = false;
        setKeyboardOpen(false);
        if (isEditableTarget(document.activeElement)) {
          document.activeElement.blur();
        }
      }
    };

    let orientationTimer: number | null = null;
    const handleOrientationChange = () => {
      viewportShrunkRef.current = false;
      if (orientationTimer !== null) {
        window.clearTimeout(orientationTimer);
      }
      orientationTimer = window.setTimeout(() => {
        orientationTimer = null;
        baselineHeightRef.current = Math.max(window.innerHeight, getHeight());
        if (!isEditableTarget(document.activeElement)) {
          setKeyboardOpen(false);
        }
      }, 250);
    };

    document.addEventListener('focusin', handleFocusIn, true);
    document.addEventListener('focusout', handleFocusOut, true);
    window.visualViewport?.addEventListener('resize', handleViewportResize);
    window.addEventListener('resize', handleViewportResize);
    window.addEventListener('orientationchange', handleOrientationChange);

    return () => {
      clearBlurTimer();
      if (orientationTimer !== null) {
        window.clearTimeout(orientationTimer);
      }
      document.removeEventListener('focusin', handleFocusIn, true);
      document.removeEventListener('focusout', handleFocusOut, true);
      window.visualViewport?.removeEventListener('resize', handleViewportResize);
      window.removeEventListener('resize', handleViewportResize);
      window.removeEventListener('orientationchange', handleOrientationChange);
    };
  }, []);

  return keyboardOpen;
}
