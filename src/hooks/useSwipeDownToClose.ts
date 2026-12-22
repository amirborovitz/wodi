import { useCallback } from 'react';
import { animate, useMotionValue, useTransform, type MotionValue, type PanInfo } from 'framer-motion';

/** Past this far down, or flicked this fast, a let-go closes. Short of it, the screen springs back. */
const CLOSE_DISTANCE = 120;
const CLOSE_SPEED = 600;

export interface SwipeDownToClose {
  y: MotionValue<number>;
  opacity: MotionValue<number>;
  onDragEnd: (event: PointerEvent, info: PanInfo) => void;
}

/**
 * Pull a full-screen story down to close it, the way people close any story on a phone: it
 * follows the finger and fades, and lets go either off the bottom (closed) or back into place.
 */
export function useSwipeDownToClose(onClose: () => void): SwipeDownToClose {
  const y = useMotionValue(0);
  const opacity = useTransform(y, [0, 400], [1, 0.4]);

  const onDragEnd = useCallback((_: PointerEvent, info: PanInfo) => {
    if (info.offset.y > CLOSE_DISTANCE || info.velocity.y > CLOSE_SPEED) {
      void animate(y, window.innerHeight, { duration: 0.22, ease: 'easeIn' }).then(onClose);
    } else {
      void animate(y, 0, { type: 'spring', stiffness: 420, damping: 36 });
    }
  }, [y, onClose]);

  return { y, opacity, onDragEnd };
}
