import { describe, expect, it } from 'vitest';
import { VIDEO, videoFrames, videoMomentAt } from './videoTimeline';
import type { ReplayScript } from '../replayScript';
import { CHARACTERS } from '../figure/characters';

const script = { end: 9, beats: [], eyebrow: '', title: null, lineSize: 10, hero: null, finishAt: 7, face: null, character: CHARACTERS[4], finish: 'celebrate' } as ReplayScript;

describe('the replay video', () => {
  it('plays the whole replay, then the poster fades in and holds', () => {
    const total = videoFrames(script);
    expect(total / VIDEO.fps).toBeCloseTo(9 + VIDEO.posterFade + VIDEO.posterHold, 1);
    expect(videoMomentAt(script, 0)).toEqual({ replay: 0, poster: 0 });
    expect(videoMomentAt(script, 9 * VIDEO.fps)).toEqual({ replay: 9, poster: 0 });
    const fading = videoMomentAt(script, (9 + VIDEO.posterFade / 2) * VIDEO.fps);
    expect(fading.replay).toBe(9);
    expect(fading.poster).toBeCloseTo(0.5, 5);
    expect(videoMomentAt(script, total - 1)).toEqual({ replay: null, poster: 1 });
  });
});
