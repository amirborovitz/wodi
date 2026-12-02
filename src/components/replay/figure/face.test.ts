import { describe, expect, it } from 'vitest';
import { faceBox, readCartoon, replayFace } from './face';

const CARTOON = 'https://firebasestorage.googleapis.com/v0/b/x/o/users%2Fu%2Fcartoon%2F1.png?alt=media&token=t';
const PHOTO = 'https://lh3.googleusercontent.com/a/abc=s96-c';

describe('the face the replay athlete wears', () => {
  it('their cartoon first, else their photo, else the plain head', () => {
    expect(replayFace(CARTOON, PHOTO)).toEqual({ url: CARTOON, kind: 'cartoon' });
    expect(replayFace(undefined, PHOTO)).toEqual({ url: PHOTO, kind: 'photo' });
    expect(replayFace(undefined, undefined)).toBeUndefined();
  });

  it('is drawn bigger than the plain head, centred on it', () => {
    for (const kind of ['cartoon', 'photo'] as const) {
      const box = faceBox(kind, 13);
      expect(box.width).toBeGreaterThan(26);
      expect(box.dx).toBe(-box.width / 2);
    }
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
