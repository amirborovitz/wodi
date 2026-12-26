import { describe, expect, it } from 'vitest';
import { readArrival, surfaceOf } from './arrival';

const NOW = new Date('2026-12-26T10:00:00Z');
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

describe('readArrival', () => {
  it('a link with no referrer and no tag is direct', () => {
    const a = readArrival('https://wodi.fit/', '', 'mobile_web', NOW);
    expect(a).toEqual({ source: 'direct', medium: undefined, campaign: undefined, referrer: undefined, landing: '/', surface: 'mobile_web', at: NOW.toISOString() });
  });

  it('a campaign tag names the source, even with a referrer', () => {
    const a = readArrival('https://wodi.fit/?utm_source=chatgpt&utm_medium=connect', 'https://chatgpt.com/', 'mobile_web', NOW);
    expect(a.source).toBe('chatgpt');
    expect(a.medium).toBe('connect');
    expect(a.referrer).toBe('chatgpt.com');
  });

  it('an ad click id names its network and is dropped from the landing page', () => {
    const a = readArrival('https://wodi.fit/wods/fran?fbclid=IwZXh0bgNhZW0', 'https://m.facebook.com/', 'mobile_web', NOW);
    expect(a.source).toBe('facebook');
    expect(a.landing).toBe('/wods/fran');
  });

  it('an outside site that linked here is the source', () => {
    expect(readArrival('https://wodi.fit/', 'https://www.google.com/', 'desktop_web', NOW).source).toBe('google.com');
  });

  it("Wodi's own pages are not a source", () => {
    const a = readArrival('https://wodi.fit/', 'https://wodboard-17f3d.web.app/', 'desktop_web', NOW);
    expect(a.source).toBe('direct');
    expect(a.referrer).toBeUndefined();
  });
});

describe('surfaceOf', () => {
  it('the iPhone app wins over everything', () => {
    expect(surfaceOf({ inWodiApp: true, homeScreen: true, userAgent: IPHONE })).toBe('iphone_app');
  });
  it('the home-screen icon', () => {
    expect(surfaceOf({ inWodiApp: false, homeScreen: true, userAgent: IPHONE })).toBe('home_screen');
  });
  it('a phone browser and a computer browser', () => {
    expect(surfaceOf({ inWodiApp: false, homeScreen: false, userAgent: IPHONE })).toBe('mobile_web');
    expect(surfaceOf({ inWodiApp: false, homeScreen: false, userAgent: MAC })).toBe('desktop_web');
  });
});
