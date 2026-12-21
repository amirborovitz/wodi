import { afterEach, describe, expect, it, vi } from 'vitest';
import { FirebaseError } from 'firebase/app';
import { askAppToSignIn, credentialFromAppResult, isInWodiApp, isWodiAppUserAgent } from './wodiApp';
import { isNativeShareSupported } from './shareUtils';

const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';
const IN_APP = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 WodiApp/1';

describe('isWodiAppUserAgent', () => {
  it('is true only inside the Wodi iPhone app', () => {
    expect(isWodiAppUserAgent(IN_APP)).toBe(true);
    expect(isWodiAppUserAgent(SAFARI)).toBe(false);
  });
});

describe('credentialFromAppResult', () => {
  it('turns a Google token into a Google credential', () => {
    const credential = credentialFromAppResult('google', { status: 'ok', idToken: 'g-id', accessToken: 'g-at', rawNonce: null });
    expect(credential.providerId).toBe('google.com');
  });

  it('turns an Apple token into an Apple credential carrying the raw nonce', () => {
    const credential = credentialFromAppResult('apple', { status: 'ok', idToken: 'a-id', accessToken: null, rawNonce: 'n' });
    expect(credential.providerId).toBe('apple.com');
    expect(credential.toJSON()).toMatchObject({ nonce: 'n' });
  });

  it('a cancel in the app reads like a closed popup', () => {
    expect(() => credentialFromAppResult('google', { status: 'cancelled' })).toThrow(FirebaseError);
    try {
      credentialFromAppResult('apple', { status: 'cancelled' });
    } catch (error) {
      expect((error as FirebaseError).code).toBe('auth/popup-closed-by-user');
    }
  });

  it('an app failure is an error, not a cancel', () => {
    expect(() => credentialFromAppResult('apple', { status: 'error', message: 'boom' })).toThrow(/boom/);
  });
});

describe('inside the app', () => {
  /** A stand-in for the iPhone app: answers each request the way wodi-app's useSiteBridge does. */
  function pretendToBeTheApp(answer: (request: Record<string, unknown>) => unknown): Record<string, unknown>[] {
    const seen: Record<string, unknown>[] = [];
    const win = new EventTarget() as EventTarget & { ReactNativeWebView?: { postMessage: (m: string) => void } };
    win.ReactNativeWebView = {
      postMessage: (message) => {
        const request = JSON.parse(message) as Record<string, unknown>;
        seen.push(request);
        const detail = { type: 'wodi:reply', requestId: request.requestId, result: answer(request) };
        setTimeout(() => win.dispatchEvent(new CustomEvent('wodi:native', { detail })), 0);
      },
    };
    vi.stubGlobal('window', win);
    vi.stubGlobal('navigator', { userAgent: IN_APP });
    return seen;
  }

  afterEach(() => vi.unstubAllGlobals());

  it('knows it is in the app only with both the user agent and the app channel', () => {
    pretendToBeTheApp(() => null);
    expect(isInWodiApp()).toBe(true);
    vi.stubGlobal('navigator', { userAgent: SAFARI });
    expect(isInWodiApp()).toBe(false);
  });

  it('asks the app to sign in and gets its answer back', async () => {
    const seen = pretendToBeTheApp(() => ({ status: 'cancelled' }));
    await expect(askAppToSignIn('apple')).resolves.toEqual({ status: 'cancelled' });
    expect(seen[0]).toMatchObject({ type: 'wodi:sign-in', provider: 'apple' });
  });

  it('every share button shows: the app opens the share sheet for any file', () => {
    pretendToBeTheApp(() => null);
    expect(isNativeShareSupported('image/png')).toBe(true);
    expect(isNativeShareSupported('video/mp4')).toBe(true);
  });
});
