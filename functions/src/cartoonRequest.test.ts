import { describe, expect, it } from 'vitest';
import { CARTOON_STYLES, cartoonPrompt, checkCartoonRequest, chosenPhotoFolder, profilePhotoSource } from './cartoonRequest.js';

describe('checkCartoonRequest', () => {
  it('takes either of the two image models, from the profile photo by default', () => {
    expect(checkCartoonRequest({ model: 'gpt-image-2.6-sunburst' }, 'me')).toEqual({ ok: true, model: 'gpt-image-2.6-sunburst', style: 'cartoon', photoPath: null });
    expect(checkCartoonRequest({ model: 'gpt-image-2.6-flare' }, 'me')).toEqual({ ok: true, model: 'gpt-image-2.6-flare', style: 'cartoon', photoPath: null });
  });

  it('refuses any other model, or none', () => {
    expect(checkCartoonRequest({ model: 'gpt-5.5' }, 'me').ok).toBe(false);
    expect(checkCartoonRequest({}, 'me').ok).toBe(false);
    expect(checkCartoonRequest(null, 'me').ok).toBe(false);
  });

  it('takes either look, and only those', () => {
    expect(checkCartoonRequest({ model: 'gpt-image-2.6-flare', style: 'comic' }, 'me')).toMatchObject({ ok: true, style: 'comic' });
    expect(checkCartoonRequest({ model: 'gpt-image-2.6-flare', style: 'toString' }, 'me').ok).toBe(false);
    expect(checkCartoonRequest({ model: 'gpt-image-2.6-flare', style: 'anything goes' }, 'me').ok).toBe(false);
  });

  it('always asks for a flattering picture, in every look', () => {
    for (const style of Object.keys(CARTOON_STYLES)) expect(cartoonPrompt(style)).toMatch(/no wrinkles/);
  });

  it('takes a picture the athlete chose for this replay, from their own folder', () => {
    const own = `${chosenPhotoFolder('me')}1764500000000.jpg`;
    expect(checkCartoonRequest({ model: 'gpt-image-2.6-flare', photoPath: own }, 'me')).toEqual({ ok: true, model: 'gpt-image-2.6-flare', style: 'cartoon', photoPath: own });
  });

  it('never another athlete’s picture, or a path that climbs out of the folder', () => {
    const model = 'gpt-image-2.6-flare';
    expect(checkCartoonRequest({ model, photoPath: `${chosenPhotoFolder('them')}a.jpg` }, 'me').ok).toBe(false);
    expect(checkCartoonRequest({ model, photoPath: `${chosenPhotoFolder('me')}../avatar.jpg` }, 'me').ok).toBe(false);
    expect(checkCartoonRequest({ model, photoPath: `${chosenPhotoFolder('me')}x/y.jpg` }, 'me').ok).toBe(false);
    expect(checkCartoonRequest({ model, photoPath: 42 }, 'me').ok).toBe(false);
  });
});

describe('profilePhotoSource', () => {
  it('asks Google for the full-size photo, not the thumbnail', () => {
    expect(profilePhotoSource('https://lh3.googleusercontent.com/a/abc=s96-c')).toBe('https://lh3.googleusercontent.com/a/abc=s1024');
    expect(profilePhotoSource('https://lh3.googleusercontent.com/a/abc')).toBe('https://lh3.googleusercontent.com/a/abc=s1024');
  });

  it('keeps a photo the athlete uploaded to the app', () => {
    const own = 'https://firebasestorage.googleapis.com/v0/b/x/o/users%2Fu%2Favatar.jpg?alt=media&token=t';
    expect(profilePhotoSource(own)).toBe(own);
  });

  it('never fetches from anywhere else', () => {
    expect(profilePhotoSource('https://example.com/me.jpg')).toBeNull();
    expect(profilePhotoSource('http://lh3.googleusercontent.com/a/abc')).toBeNull();
    expect(profilePhotoSource('https://googleusercontent.com.evil.test/a')).toBeNull();
    expect(profilePhotoSource('not a url')).toBeNull();
    expect(profilePhotoSource(undefined)).toBeNull();
  });
});
