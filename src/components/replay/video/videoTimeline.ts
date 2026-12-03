/**
 * The replay video's running order, frame by frame: the replay from its first frame to its
 * last, then the poster fades in over it and holds. Pure, so the length and the handover are
 * pinned in a test.
 */

import type { ReplayScript } from '../replayScript';

/** A phone story: 9:16 at the size story apps keep, 30 frames a second. */
export const VIDEO = { width: 1080, height: 1920, fps: 30, posterFade: 0.4, posterHold: 2.6 } as const;

export function videoFrames(script: ReplayScript): number {
  return Math.ceil((script.end + VIDEO.posterFade + VIDEO.posterHold) * VIDEO.fps);
}

export interface VideoMoment {
  /** The replay's own clock for this frame; null once the poster covers it completely. */
  replay: number | null;
  /** How much of the poster shows, 0 → 1. */
  poster: number;
}

export function videoMomentAt(script: ReplayScript, frame: number): VideoMoment {
  const t = frame / VIDEO.fps;
  const poster = Math.max(0, Math.min(1, (t - script.end) / VIDEO.posterFade));
  return { replay: poster < 1 ? Math.min(t, script.end) : null, poster };
}
