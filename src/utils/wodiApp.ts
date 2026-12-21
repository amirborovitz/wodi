/**
 * Wodi inside the iPhone app (myapps/wodi-app): a native shell that shows this site.
 *
 * Inside the app the site asks the app for what a web view can't do well:
 * - sign-in: Google refuses its sign-in page inside an app's web view and a popup has nowhere
 *   to open, so the app shows Apple's or Google's own sheet and hands back an ID token; the
 *   site then signs in to Firebase with it.
 * - share / save a poster or replay video: the app opens the iPhone's share sheet, or puts the
 *   file straight into Photos (a web view has no downloads).
 *
 * Site → app: `window.ReactNativeWebView.postMessage(JSON.stringify(request))`, every request
 * carrying a `requestId`. App → site: a `wodi:native` event on `window` whose `detail` is
 * `{ type: 'wodi:reply', requestId, result }`.
 * Both sides are mirrored in wodi-app's src/useSiteBridge.ts — change them together.
 */
import { FirebaseError } from 'firebase/app';
import { GoogleAuthProvider, OAuthProvider, type AuthCredential } from 'firebase/auth';

export type AppSignInProvider = 'google' | 'apple';

export type AppSignInResult =
  | { status: 'ok'; idToken: string; accessToken: string | null; rawNonce: string | null }
  | { status: 'cancelled' }
  | { status: 'error'; message: string };

/** Same words as shareUtils' ShareOutcome. */
export type AppShareOutcome = 'shared' | 'dismissed' | 'unavailable';
export type AppSaveOutcome = 'saved' | 'denied' | 'failed';

interface AppFile {
  base64: string;
  fileName: string;
  mimeType: string;
}

type AppRequest =
  | { type: 'wodi:sign-in'; provider: AppSignInProvider }
  | { type: 'wodi:share-file'; file: AppFile }
  | { type: 'wodi:save-file'; file: AppFile };

interface AppReply {
  type: 'wodi:reply';
  requestId: string;
  result: unknown;
}

interface AppBridgeWindow {
  ReactNativeWebView?: { postMessage: (message: string) => void };
}

/** The app adds "WodiApp/<n>" to the user agent; nothing else does. */
export function isWodiAppUserAgent(userAgent: string): boolean {
  return /\bWodiApp\/\d+/.test(userAgent);
}

export function isInWodiApp(): boolean {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
  const bridge = (window as unknown as AppBridgeWindow).ReactNativeWebView;
  return isWodiAppUserAgent(navigator.userAgent) && typeof bridge?.postMessage === 'function';
}

/**
 * The Firebase credential for the app's answer. A cancel throws the same error a closed
 * popup does, so the sign-in screen treats both alike.
 */
export function credentialFromAppResult(provider: AppSignInProvider, result: AppSignInResult): AuthCredential {
  if (result.status === 'cancelled') {
    throw new FirebaseError('auth/popup-closed-by-user', 'Sign-in was cancelled in the app.');
  }
  if (result.status === 'error') {
    throw new FirebaseError('auth/internal-error', `App sign-in failed: ${result.message}`);
  }
  if (provider === 'google') {
    return GoogleAuthProvider.credential(result.idToken, result.accessToken ?? undefined);
  }
  return new OAuthProvider('apple.com').credential({
    idToken: result.idToken,
    rawNonce: result.rawNonce ?? undefined,
  });
}

function isReply(detail: unknown, requestId: string): detail is AppReply {
  if (typeof detail !== 'object' || detail === null) return false;
  const reply = detail as Partial<AppReply>;
  return reply.type === 'wodi:reply' && reply.requestId === requestId;
}

/** Sends one request to the app and waits for its answer (no timeout: the athlete may take a while). */
function askApp(request: AppRequest): Promise<unknown> {
  const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return new Promise((resolve) => {
    const onReply = (event: Event): void => {
      const { detail } = event as CustomEvent<unknown>;
      if (!isReply(detail, requestId)) return;
      window.removeEventListener('wodi:native', onReply);
      resolve(detail.result);
    };
    window.addEventListener('wodi:native', onReply);
    (window as unknown as AppBridgeWindow).ReactNativeWebView?.postMessage(JSON.stringify({ ...request, requestId }));
  });
}

export function askAppToSignIn(provider: AppSignInProvider): Promise<AppSignInResult> {
  return askApp({ type: 'wodi:sign-in', provider }) as Promise<AppSignInResult>;
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file'));
    reader.readAsDataURL(blob);
  });
}

async function appFile(blob: Blob, fileName: string): Promise<AppFile> {
  return { base64: await toBase64(blob), fileName, mimeType: blob.type || 'application/octet-stream' };
}

/** The iPhone's own share sheet, opened by the app. */
export async function shareInApp(blob: Blob, fileName: string): Promise<AppShareOutcome> {
  return askApp({ type: 'wodi:share-file', file: await appFile(blob, fileName) }) as Promise<AppShareOutcome>;
}

/** Straight into Photos, by the app. */
export async function saveInApp(blob: Blob, fileName: string): Promise<AppSaveOutcome> {
  return askApp({ type: 'wodi:save-file', file: await appFile(blob, fileName) }) as Promise<AppSaveOutcome>;
}
