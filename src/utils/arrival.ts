import { isHomeScreenApp } from './homeScreenApp';
import { isInWodiApp } from './wodiApp';

/**
 * Where a person came from, and what they are using Wodi on.
 *
 * Google Analytics can't tell the Wodi iPhone app from Safari, and it files a link
 * tapped in WhatsApp or ChatGPT as "direct". So the app keeps its own note:
 *
 * - **arrival** — the first visit on this device: the site that sent them, any campaign
 *   tag on the link, and the page they landed on. Kept in localStorage until the account
 *   is created, then written once onto `users/{uid}.arrival`.
 * - **surface** — what this session runs in: the iPhone app, the home-screen icon, or a
 *   browser on a phone or a computer. Every surface an account has used is kept in
 *   `users/{uid}.surfaces`.
 *
 * ChatGPT is a source, not a surface: the ChatGPT connect page links here with
 * `?utm_source=chatgpt`, and the connection itself stamps `chatgptConnectedAt`.
 */

export type Surface = 'iphone_app' | 'home_screen' | 'mobile_web' | 'desktop_web';

export interface Arrival {
  /** utm_source, else the ad network a click id names, else the referring site, else 'direct'. */
  source: string;
  medium?: string;
  campaign?: string;
  /** Host of the page that linked here, when the browser passed one on. */
  referrer?: string;
  /** Path and query of the first page, click ids dropped. */
  landing: string;
  surface: Surface;
  /** ISO time of the first visit. */
  at: string;
}

const STORAGE_KEY = 'wodi:arrival';
const OWN_HOSTS = /(^|\.)wodi\.fit$|^wodboard-17f3d\.(web\.app|firebaseapp\.com)$|^localhost$/;
/** Click ids an ad network appends; each one names its network. */
const CLICK_IDS: ReadonlyArray<[param: string, source: string]> = [
  ['fbclid', 'facebook'], ['gclid', 'google_ads'], ['ttclid', 'tiktok'], ['msclkid', 'bing_ads'],
];

export function surfaceOf(env: { inWodiApp: boolean; homeScreen: boolean; userAgent: string }): Surface {
  if (env.inWodiApp) return 'iphone_app';
  if (env.homeScreen) return 'home_screen';
  return /Mobi|iPhone|iPad|Android/i.test(env.userAgent) ? 'mobile_web' : 'desktop_web';
}

export function currentSurface(): Surface {
  if (typeof window === 'undefined') return 'desktop_web';
  return surfaceOf({ inWodiApp: isInWodiApp(), homeScreen: isHomeScreenApp(), userAgent: navigator.userAgent });
}

export function readArrival(pageUrl: string, referrer: string, surface: Surface, now: Date): Arrival {
  const url = new URL(pageUrl);
  const params = url.searchParams;
  const referrerHost = hostOf(referrer);
  const outsideReferrer = referrerHost && !OWN_HOSTS.test(referrerHost) ? referrerHost : undefined;
  const clickSource = CLICK_IDS.find(([param]) => params.has(param))?.[1];

  for (const [param] of CLICK_IDS) params.delete(param);
  const query = params.toString();

  return {
    source: params.get('utm_source') || clickSource || outsideReferrer || 'direct',
    medium: params.get('utm_medium') || undefined,
    campaign: params.get('utm_campaign') || undefined,
    referrer: outsideReferrer,
    landing: (url.pathname + (query ? `?${query}` : '')).slice(0, 300),
    surface,
    at: now.toISOString(),
  };
}

function hostOf(href: string): string | undefined {
  try { return href ? new URL(href).hostname.replace(/^www\./, '') : undefined; } catch { return undefined; }
}

/** Call once at boot: notes the first visit on this device, and never overwrites it. */
export function rememberArrival(): void {
  try {
    if (localStorage.getItem(STORAGE_KEY)) return;
    const arrival = readArrival(window.location.href, document.referrer, currentSurface(), new Date());
    localStorage.setItem(STORAGE_KEY, JSON.stringify(arrival));
  } catch { /* storage blocked — the account simply has no arrival note */ }
}

/** The first visit noted on this device, for the account being created. */
export function storedArrival(): Arrival | undefined {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Arrival) : undefined;
  } catch { return undefined; }
}
