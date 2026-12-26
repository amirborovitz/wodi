import { useLayoutEffect, useRef, useState } from 'react';
import { collapsePosterRows, posterLineCount, type PosterWod } from './posterData';

/** Width the skin components are designed at. Everything else is a scale of it. */
export const POSTER_REFERENCE_WIDTH = 360;

export interface PosterFrame {
  frameRef: React.RefObject<HTMLDivElement | null>;
  cardRef: React.RefObject<HTMLDivElement | null>;
  /** The poster as drawn — the whole of it, or folded to fit (collapsePosterRows). */
  shown: PosterWod;
  scale: number;
  /** The frame's height on screen; 0 until measured. */
  frameHeight: number;
  /** The fixed frame's height at design width, in px — null when the frame follows the poster. */
  fixedHeight: number | null;
}

const ZOOM_STEP = 0.04;
/** Movement rows never go below this at design width (content rules §9 step 2: 13pt at 360). */
const ROW_MIN_PX = 13;

/**
 * How far the rows may step down: the size most of the rows' text is set in (the movement
 * names), brought to ROW_MIN_PX and no further. Read off the rows as drawn, so every template
 * stops at its own floor.
 */
function rowsZoomFloor(card: HTMLElement): number {
  const rows = card.querySelector<HTMLElement>('[data-poster-rows]');
  if (!rows) return 1;
  const count = new Map<number, number>();
  const walker = document.createTreeWalker(rows, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement;
    const chars = node.textContent?.trim().length ?? 0;
    if (!el || chars === 0) continue;
    const px = Number.parseFloat(window.getComputedStyle(el).fontSize);
    count.set(px, (count.get(px) ?? 0) + chars);
  }
  // The declared size, before the rows' own zoom — so the floor is the same at every step.
  const body = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
  return body ? Math.min(1, ROW_MIN_PX / body) : 1;
}

/**
 * Sizes a poster to its frame: the real skin at its design width, scaled to the frame's width.
 *
 * `maxHeightRatio` (height ÷ width) caps how tall it may be — Today's rail is 3:4. A poster
 * taller than that folds its movement rows one at a time into "+N more" until it fits, so its
 * title and its result always show (the cut picked on the "wodi Poster Carousel" canvas,
 * 2026-11-19). Without a cap the frame is as tall as the poster.
 */
export function usePosterFrame(wod: PosterWod, maxHeightRatio: number | undefined, remeasureOn: unknown): PosterFrame {
  const frameRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [frameHeight, setFrameHeight] = useState(0);
  // How far this poster has stepped down to fit — for THIS poster only; another starts whole.
  // Content rules §9, in order: the rows step down together (spacing and text with them, never
  // below ROW_MIN_PX, never the result), and only then do block middles fold into "+N MORE".
  const [fold, setFold] = useState<{ wod: PosterWod; decor: boolean; zoom: number; keep: number | null } | null>(null);
  const mine = fold?.wod === wod ? fold : null;
  const decor = mine?.decor ?? false;
  const keep = mine?.keep ?? null;
  const zoom = mine?.zoom ?? 1;
  const folded = keep == null ? wod : collapsePosterRows(wod, keep);
  const shown = zoom < 1 || decor ? { ...folded, ...(zoom < 1 ? { rowsZoom: zoom } : {}), ...(decor ? { compactDecor: true } : {}) } : folded;

  useLayoutEffect(() => {
    const frame = frameRef.current;
    const card = cardRef.current;
    if (!frame || !card) return;
    const limit = maxHeightRatio ? POSTER_REFERENCE_WIDTH * maxHeightRatio : Infinity;

    const measure = (): void => {
      // The skin's own layout height, at its design width — the scale is a transform. Its box,
      // not the card's scroll height: a tilted skin (Chalk) pokes its corners a few px past its
      // box, and counting them read every Chalk poster as too tall and cut it to one row.
      const skin = card.firstElementChild as HTMLElement | null;
      const cardHeight = skin?.offsetHeight ?? card.scrollHeight;
      if (frame.clientWidth <= 0 || cardHeight <= 0) return;
      const nextScale = frame.clientWidth / POSTER_REFERENCE_WIDTH;
      setScale(nextScale);
      // A fixed frame is its size whatever the poster — the skin fills it (PosterCard.module.css).
      // A frame that follows the poster keeps the tilted corners in view.
      setFrameHeight((Number.isFinite(limit) ? limit : card.scrollHeight) * nextScale);
      if (cardHeight <= limit + 1) return;
      // Too tall: one step down, measured again on the next render. Decoration first (§9 0b).
      if (!decor) {
        setFold({ wod, decor: true, zoom, keep });
        return;
      }
      const floor = rowsZoomFloor(card);
      if (keep == null && zoom - ZOOM_STEP >= floor - 0.001) {
        setFold({ wod, decor, zoom: zoom - ZOOM_STEP, keep: null });
        return;
      }
      const kept = keep ?? posterLineCount(wod);
      // One row always stays.
      if (kept > 1) setFold({ wod, decor, zoom, keep: kept - 1 });
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(frame);
    ro.observe(card);

    // A poster is mostly display type, and its height is whatever that type
    // happens to occupy. Measure it while the webfonts are still swapping in
    // and the number is the FALLBACK's height — off by enough to leave a gap
    // under the card or clip its footer. The observer above catches the reflow
    // on any browser that reports one, but that is not guaranteed for a text
    // reflow, so ask the font loader directly.
    let live = true;
    void document.fonts?.ready.then(() => { if (live) measure(); });

    return () => { live = false; ro.disconnect(); };
  }, [wod, decor, keep, zoom, maxHeightRatio, remeasureOn]);

  return { frameRef, cardRef, shown, scale, frameHeight, fixedHeight: maxHeightRatio ? POSTER_REFERENCE_WIDTH * maxHeightRatio : null };
}
