import { useEffect, useRef, useState } from 'react';
import { createTapGuard } from '../utils/tapGuard';

const LONG_PRESS_DELAY = 500;

interface LongPressOptions {
  /** How long the press must be held, in ms. */
  delay?: number;
  /**
   * Fire when the finger LIFTS after a long enough hold, instead of the moment the hold
   * completes. Needed when the long-press opens something the browser only allows inside a
   * user gesture (a native picker): on touch screens a press grants that permission on
   * pointerup, never while the finger is still down, so a timer-fired call is refused.
   */
  fireOnRelease?: boolean;
}

interface LongPressHandlers {
  onPointerDown: () => void;
  onPointerMove: (e: React.PointerEvent) => void;
  onPointerUp: () => void;
  onPointerLeave: () => void;
  onPointerCancel: () => void;
  onContextMenu: (e: React.SyntheticEvent) => void;
  draggable: false;
}

interface UseLongPressResult<T> {
  handlers: (target: T) => LongPressHandlers;
  /** Call from a click handler — false when the press was a long-press, a slide, or stopped a scroll (tapGuard). */
  wasTap: () => boolean;
}

/** Detects a long-press on touch/pointer targets without hijacking normal taps or scrolls. */
export function useLongPress<T>(
  onLongPress: (target: T) => void,
  { delay = LONG_PRESS_DELAY, fireOnRelease = false }: LongPressOptions = {},
): UseLongPressResult<T> {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Release mode only: held long enough, waiting for the finger to lift.
  const armedRef = useRef(false);
  const [guard] = useState(createTapGuard);

  // On the document, not the card: what scrolls is the carousel or the page around it, and every
  // new touch must clear the last one's verdict, wherever it lands.
  useEffect(() => {
    const onScroll = (): void => guard.scrolled(performance.now());
    const onDown = (e: PointerEvent): void => guard.down(e.clientX, e.clientY, performance.now());
    const onUp = (): void => guard.up(performance.now());
    const options = { capture: true, passive: true };
    document.addEventListener('scroll', onScroll, options);
    document.addEventListener('pointerdown', onDown, options);
    document.addEventListener('pointerup', onUp, options);
    document.addEventListener('pointercancel', onUp, options);
    return () => {
      document.removeEventListener('scroll', onScroll, options);
      document.removeEventListener('pointerdown', onDown, options);
      document.removeEventListener('pointerup', onUp, options);
      document.removeEventListener('pointercancel', onUp, options);
    };
  }, [guard]);

  const cancel = (): void => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    armedRef.current = false;
  };

  const handlers = (target: T): LongPressHandlers => ({
    onPointerDown: () => {
      armedRef.current = false;
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        window.getSelection()?.removeAllRanges();
        if (fireOnRelease) {
          armedRef.current = true;
          return;
        }
        guard.spend();
        onLongPress(target);
      }, delay);
    },
    onPointerMove: (e) => {
      if (!guard.move(e.clientX, e.clientY)) cancel();
    },
    onPointerUp: () => {
      const fire = armedRef.current;
      cancel();
      if (!fire) return;
      guard.spend();
      onLongPress(target);
    },
    onPointerLeave: cancel,
    onPointerCancel: cancel,
    onContextMenu: (e) => e.preventDefault(),
    draggable: false,
  });

  return { handlers, wasTap: () => guard.isTap(performance.now()) };
}
