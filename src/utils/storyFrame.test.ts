import { describe, expect, it } from 'vitest';
import { STORY_FRAME, storyPlacement } from './shareUtils';

/**
 * A shared poster goes into a story app, which fills its 9:16 screen with the image it is given.
 * A poster-shaped image was stretched until its sides fell off (owner, 2026-11-30), so the poster
 * is placed whole on a story-shaped frame.
 */
describe('a poster on the story frame', () => {
  const inside = (p: ReturnType<typeof storyPlacement>): boolean =>
    p.x >= STORY_FRAME.margin - 1 && p.y >= STORY_FRAME.margin - 1
    && p.x + p.width <= STORY_FRAME.width - STORY_FRAME.margin + 1
    && p.y + p.height <= STORY_FRAME.height - STORY_FRAME.margin + 1;

  it('a typical poster fills the width between the margins, centred top to bottom', () => {
    const p = storyPlacement(720, 1040);
    expect(p.width).toBe(STORY_FRAME.width - STORY_FRAME.margin * 2);
    expect(p.x).toBe(STORY_FRAME.margin);
    expect(Math.abs(p.y - (STORY_FRAME.height - p.y - p.height))).toBeLessThanOrEqual(1);
    expect(inside(p)).toBe(true);
  });

  it('a very long poster fits by its height, never cropped', () => {
    const p = storyPlacement(720, 2400);
    expect(p.height).toBe(STORY_FRAME.height - STORY_FRAME.margin * 2);
    expect(inside(p)).toBe(true);
  });

  it('keeps the poster\'s own shape', () => {
    const p = storyPlacement(720, 1040);
    expect(p.width / p.height).toBeCloseTo(720 / 1040, 2);
  });
});
