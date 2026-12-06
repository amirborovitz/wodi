import { useLayoutEffect, useRef, type RefObject } from 'react';
import type { DockWeightChip } from './usePanelDock';

/** Each weight chip carries its place in the ladder here, so the row can bring one to the middle. */
export const LADDER_RUNG_ATTR = 'data-ladder-rung';

/** The chip the row opens on: the weight picked, else last time's, else the middle of the ladder. */
export function ladderFocus(ladder: readonly DockWeightChip[]): number {
  const on = ladder.findIndex((rung) => rung.on);
  if (on >= 0) return on;
  const last = ladder.findIndex((rung) => rung.last);
  return last >= 0 ? last : Math.floor(ladder.length / 2);
}

/**
 * The weight chips are a row you swipe. It opens with the focus chip in the middle, so both a
 * lighter and a heavier day are a short swipe away. Only when a new ladder opens (the next weight
 * asked) — a tap on a chip never moves the row under your finger.
 */
export function useLadderScroll(ladder: readonly DockWeightChip[]): RefObject<HTMLDivElement | null> {
  const rowRef = useRef<HTMLDivElement | null>(null);
  const ladderKey = ladder.map((rung) => rung.label).join('|');
  const focus = ladderFocus(ladder);
  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row || ladderKey === '') return;
    const chip = row.querySelector<HTMLElement>(`[${LADDER_RUNG_ATTR}="${focus}"]`);
    if (!chip) return;
    row.scrollLeft = chip.offsetLeft - (row.clientWidth - chip.offsetWidth) / 2;
    // A new ladder is the only trigger: the focus moving as chips are tapped must not scroll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ladderKey]);
  return rowRef;
}
