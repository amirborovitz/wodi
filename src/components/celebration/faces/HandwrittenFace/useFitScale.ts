import { useLayoutEffect, useRef, useState } from 'react';

/**
 * Scales content down (never up) so it fits entirely within its container's
 * height — used so the poster card never gets clipped when a workout has
 * many movement rows.
 *
 * Anything the caller renders off the returned scale (a "needs fit" class, say)
 * must NOT change the container's padding/height or the content's box: the
 * ResizeObserver below would re-measure against the new geometry, flip the scale
 * back, and leave the card flickering between the two states.
 *
 * `fillWidth`: the caller widens the content by 1/scale (`width: ${100 / scale}%`, origin top
 * left) so it still spans the container once scaled — smaller type, same edges. The height is
 * then always measured at the natural width, so the widening can't feed back into the scale.
 */
export function useFitScale<C extends HTMLElement, T extends HTMLElement>(
  deps: unknown[],
  { fillWidth = false }: { fillWidth?: boolean } = {},
): { containerRef: React.MutableRefObject<C | null>; contentRef: React.MutableRefObject<T | null>; scale: number } {
  const containerRef = useRef<C | null>(null);
  const contentRef = useRef<T | null>(null);
  const [scale, setScale] = useState(1);

  useLayoutEffect(() => {
    const container = containerRef.current;
    const content = contentRef.current;
    if (!container || !content) return;

    const measure = (): void => {
      const containerStyle = window.getComputedStyle(container);
      const verticalPadding =
        Number.parseFloat(containerStyle.paddingTop) +
        Number.parseFloat(containerStyle.paddingBottom);
      const containerHeight = Math.max(0, container.clientHeight - verticalPadding);
      const previousTransform = content.style.transform;
      const previousWidth = content.style.width;
      content.style.transform = 'none';
      if (fillWidth) content.style.width = '100%';
      const rectHeight = content.getBoundingClientRect().height;
      const scrollHeight = content.scrollHeight;
      content.style.transform = previousTransform;
      content.style.width = previousWidth;

      const contentHeight = Math.max(scrollHeight, rectHeight);
      if (containerHeight > 0 && contentHeight > 0) {
        setScale(Math.min(1, containerHeight / contentHeight));
      }
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(container);
    ro.observe(content);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { containerRef, contentRef, scale };
}
