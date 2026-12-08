import { afterEach, describe, expect, it, vi } from 'vitest';
import { shareImage } from './shareUtils';

const blob = new Blob(['png'], { type: 'image/png' });

function phone(share: () => Promise<void>, canShare = true): void {
  vi.stubGlobal('navigator', { share, canShare: () => canShare });
}

function rejection(name: string): () => Promise<void> {
  return () => Promise.reject(Object.assign(new Error(name), { name }));
}

afterEach(() => vi.unstubAllGlobals());

describe('how a share ends — only a sheet that never opened falls back to a download', () => {
  it('done → shared', async () => {
    phone(() => Promise.resolve());
    expect(await shareImage(blob, 'poster')).toBe('shared');
  });

  it('sheet shown, then cancelled or let go when Instagram took over → dismissed, never a download', async () => {
    phone(rejection('AbortError'));
    expect(await shareImage(blob, 'poster')).toBe('dismissed');
  });

  it('the tap\'s permission ran out, so no sheet opened → unavailable', async () => {
    phone(rejection('NotAllowedError'));
    expect(await shareImage(blob, 'poster')).toBe('unavailable');
  });

  it('a browser that can\'t share files → unavailable, without calling share', async () => {
    const share = vi.fn(() => Promise.resolve());
    phone(share, false);
    expect(await shareImage(blob, 'poster')).toBe('unavailable');
    expect(share).not.toHaveBeenCalled();
  });
});
