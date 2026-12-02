import { describe, expect, it } from 'vitest';
import { createMotionTracker, floorContact, squashSkeleton } from './motion';
import type { Motion } from './motion';
import { limbPath } from './puppet';
import { skeleton } from './skeleton';
import type { Point, Pose, Skeleton } from './skeleton';

const STAND: Pose = { hipX: 150, hipY: 143, torso: 180, thF: 2, shF: 2, thB: -2, shB: -2, uaF: 8, faF: 14, uaB: -6, faB: 0 };
const at = (hipY: number): Skeleton => skeleton({ ...STAND, hipY });

/** Feeds hip heights at 60 fps and returns every frame's motion. */
function run(heights: number[]): Motion[] {
  const tracker = createMotionTracker();
  return heights.map((h, i) => tracker.update(at(h), i / 60));
}

describe('the cartoon reads how the body moves', () => {
  it('is calm and unsquashed standing still', () => {
    const last = run(Array(30).fill(143)).at(-1)!;
    expect(last.mood).toBe('smile');
    expect(last.squash).toBeCloseTo(1, 2);
    expect(last.landed).toBeNull();
    expect(last.streak).toBeNull();
  });

  it('grits its teeth driving up', () => {
    const rising = Array.from({ length: 30 }, (_, i) => 180 - i * 1.5);
    expect(run(rising).at(-1)!.mood).toBe('grit');
  });

  it('kicks up dust once when the feet land from a fall', () => {
    const falling = Array.from({ length: 20 }, (_, i) => 100 + i * 4);
    const frames = run([...falling, ...Array(20).fill(176)]);
    expect(frames.filter((m) => m.landed).length).toBe(1);
    expect(Math.min(...frames.map((m) => m.squash))).toBeLessThan(0.97);
  });

  it('sweats only after the workout has gone on a while', () => {
    const frames = run(Array(60 * 8).fill(143));
    const first = frames.findIndex((m) => m.sweat);
    expect(first / 60).toBeGreaterThanOrEqual(6);
  });
});

describe('squashing keeps what is on the floor on the floor', () => {
  it('leaves the floor contact where it was', () => {
    const s = at(143);
    const pivot = floorContact(s);
    const squashed = squashSkeleton(s, 0.9, pivot);
    expect(floorContact(squashed)[1]).toBeCloseTo(pivot[1], 5);
    expect(squashed.head[1]).toBeGreaterThan(s.head[1]);
  });
});

describe('limbPath', () => {
  it('draws one closed shape with no gaps, even folded flat', () => {
    const limbs: [Point, Point, Point][] = [[[0, 0], [0, 40], [0, 80]], [[0, 0], [0, 40], [0, 0]]];
    for (const p of limbs) {
      const d = limbPath(p, [9, 7, 5], [3, 2]);
      expect(d.startsWith('M')).toBe(true);
      expect(d.endsWith('Z')).toBe(true);
      expect(d).not.toMatch(/NaN/);
    }
  });
});
