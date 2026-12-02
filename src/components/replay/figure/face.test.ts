import { describe, expect, it } from 'vitest';
import { faceBox, readCartoon, readReplayFaceChoice, replayFace } from './face';

const CARTOON = 'https://firebasestorage.googleapis.com/v0/b/x/o/users%2Fu%2Fcartoon%2F1.png?alt=media&token=t';

describe('the face the replay athlete wears', () => {
  it('is the drawn head unless the athlete chose their own and has a cartoon', () => {
    expect(replayFace('mine', CARTOON)).toEqual({ url: CARTOON });
    expect(replayFace('drawn', CARTOON)).toBeUndefined();
    expect(replayFace(undefined, CARTOON)).toBeUndefined();
    expect(replayFace('mine', undefined)).toBeUndefined();
  });

  it('reads anything but "mine" as the drawn head', () => {
    expect(readReplayFaceChoice('mine')).toBe('mine');
    expect(readReplayFaceChoice('photo')).toBe('drawn');
    expect(readReplayFaceChoice(undefined)).toBe('drawn');
  });

  it('is drawn bigger than the head, centred on it', () => {
    const box = faceBox(16);
    expect(box.width).toBeGreaterThan(32);
    expect(box.dx).toBe(-box.width / 2);
  });
});

describe('readCartoon', () => {
  it('reads a cartoon Wodi made', () => {
    expect(readCartoon({ url: CARTOON, model: 'gpt-image-2.6-sunburst', createdAt: '2026-12-01' }))
      .toEqual({ url: CARTOON, model: 'gpt-image-2.6-sunburst', createdAt: '2026-12-01' });
  });

  it('ignores anything that is not a picture in Wodi’s own storage', () => {
    expect(readCartoon({ url: 'https://example.com/x.png' })).toBeUndefined();
    expect(readCartoon('x')).toBeUndefined();
    expect(readCartoon(undefined)).toBeUndefined();
  });
});
