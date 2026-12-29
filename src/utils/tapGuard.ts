/**
 * What a finger on a card meant. The browser reports a click for more than a tap: a finger put
 * down to stop a gliding carousel, or one that drifted, "clicks" the poster under it (owner,
 * 30 Dec 2026: posters opened by accident; Spotify's carousels never do). A press is a tap only
 * when nothing was moving under it, nothing scrolled while it was down, and the finger stayed put.
 */

/** Movement (px) a finger may drift and still be a tap. */
const TAP_SLOP = 10;
/** Scrolled this recently (ms) = still gliding: the touch stops the carousel, it opens nothing. */
const GLIDE_WINDOW = 150;
/** A click this long (ms) after the finger lifted isn't its click: a keyboard or a screen reader's. */
const CLICK_WINDOW = 1000;

export interface TapGuard {
  scrolled: (now: number) => void;
  down: (x: number, y: number, now: number) => void;
  /** Returns true while the finger is still where it landed. */
  move: (x: number, y: number) => boolean;
  up: (now: number) => void;
  /** The press did something else already (a long press). */
  spend: () => void;
  /** Asked when a click arrives. */
  isTap: (now: number) => boolean;
}

export function createTapGuard(): TapGuard {
  let lastScroll = -Infinity;
  let start = { x: 0, y: 0 };
  let tap = true;
  /** When the last press ended; null while a finger is down. */
  let liftedAt: number | null = -Infinity;
  return {
    scrolled: (now) => {
      lastScroll = now;
      if (liftedAt === null) tap = false;
    },
    down: (x, y, now) => {
      start = { x, y };
      liftedAt = null;
      tap = now - lastScroll > GLIDE_WINDOW;
    },
    move: (x, y) => {
      const still = Math.abs(x - start.x) <= TAP_SLOP && Math.abs(y - start.y) <= TAP_SLOP;
      // Sliding away and back is still not a tap.
      if (!still) tap = false;
      return still;
    },
    up: (now) => { liftedAt = now; },
    spend: () => { tap = false; },
    isTap: (now) => tap || (liftedAt !== null && now - liftedAt > CLICK_WINDOW),
  };
}
