import html2canvas from 'html2canvas';
import { isInWodiApp, saveInApp, shareInApp } from './wodiApp';

/**
 * Renders a DOM element to a canvas
 */
export async function elementToCanvas(
  element: HTMLElement,
  options?: { scale?: number; width?: number; height?: number }
): Promise<HTMLCanvasElement> {
  const scale = options?.scale || 2; // 2x for retina quality

  const canvas = await html2canvas(element, {
    scale,
    width: options?.width,
    height: options?.height,
    useCORS: true,
    allowTaint: true,
    backgroundColor: '#0c0d0f',
    logging: false,
    // Editing chrome (the poster date's dotted underline, its hidden calendar input) belongs to
    // the screen, never to the image the athlete shares.
    ignoreElements: (el) => el.hasAttribute('data-editor-only'),
    // The picture is the thing itself, never the screen's show around it: while Mini-me plays,
    // the poster waits at opacity 0 (and prints in, clipped, right after logging) — captured as
    // it stood, the shared video ended on an empty frame.
    onclone: (_doc, clone) => {
      clone.style.transition = 'none';
      clone.style.animation = 'none';
      clone.style.opacity = '1';
      clone.style.transform = 'none';
      clone.style.clipPath = 'none';
    },
  });

  return canvas;
}

/**
 * Converts a canvas to a Blob
 */
export function canvasToBlob(
  canvas: HTMLCanvasElement,
  format: 'png' | 'jpeg' = 'png',
  quality = 0.95
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('Failed to create blob from canvas'));
        }
      },
      `image/${format}`,
      quality
    );
  });
}

/**
 * Downloads a blob as a file. Inside the iPhone app, which has no downloads, the app puts it
 * straight into Photos instead.
 */
export function downloadBlob(blob: Blob, filename: string): void {
  if (isInWodiApp()) {
    void saveInApp(blob, filename).catch((error: unknown) => console.error('Save in app failed:', error));
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // Not straight away: iOS opens the file from this link after the click returns, and a
  // link already thrown away comes back as an empty page.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Renders an element straight to a PNG blob.
 *
 * Capture is slow enough (hundreds of ms on a poster) that it must NOT sit
 * between a tap and `navigator.share`: Safari expires the transient activation
 * while html2canvas runs and rejects the share. Callers capture ahead of the
 * tap that shares, and this is the one call they need to do it.
 */
export async function captureBlob(element: HTMLElement): Promise<Blob> {
  // Drawn at least as wide as it will sit in the story frame, so it is shrunk to fit, never
  // blown up into a blur.
  const fill = (STORY_FRAME.width - STORY_FRAME.margin * 2) / Math.max(1, element.offsetWidth);
  const canvas = await elementToCanvas(element, { scale: Math.max(2, Math.ceil(fill)) });
  return canvasToBlob(onStoryFrame(canvas), 'png');
}

/** A phone story's frame (Instagram, WhatsApp, Snapchat): 9:16, at the size they're stored. */
export const STORY_FRAME = { width: 1080, height: 1920, margin: 72, background: '#0c0d0f' } as const;

/**
 * Where a poster of this size sits in the story frame: as large as fits inside the margins,
 * centred, never cropped.
 */
export function storyPlacement(posterWidth: number, posterHeight: number): { x: number; y: number; width: number; height: number } {
  const { width, height, margin } = STORY_FRAME;
  const fit = Math.min((width - margin * 2) / posterWidth, (height - margin * 2) / posterHeight);
  const w = Math.round(posterWidth * fit);
  const h = Math.round(posterHeight * fit);
  return { x: Math.round((width - w) / 2), y: Math.round((height - h) / 2), width: w, height: h };
}

/**
 * The poster on a story-shaped canvas. A story app fills its 9:16 screen with whatever it is
 * given, so a poster-shaped image was stretched until its sides fell off — "3 ROUNDS", the
 * totals and wodi.fit cut at the edges (owner, 2026-11-30). Framed, the whole poster shows.
 */
function onStoryFrame(poster: HTMLCanvasElement): HTMLCanvasElement {
  const frame = document.createElement('canvas');
  frame.width = STORY_FRAME.width;
  frame.height = STORY_FRAME.height;
  const ctx = frame.getContext('2d');
  if (!ctx) return poster;
  ctx.fillStyle = STORY_FRAME.background;
  ctx.fillRect(0, 0, frame.width, frame.height);
  const at = storyPlacement(poster.width, poster.height);
  ctx.imageSmoothingQuality = 'high';
  // Keep the invitation in the frame, outside every poster skin and its results.
  const y = Math.min(at.y, frame.height - at.height - 120);
  ctx.drawImage(poster, at.x, y, at.width, at.height);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 36px Barlow, sans-serif';
  ctx.fillStyle = '#f5c200';
  ctx.fillText('Try Wodi in ChatGPT', frame.width / 2, y + at.height + 46);
  return frame;
}

/** What can be shared: a PNG poster or an MP4 replay video. */
export type SharedFileType = 'image/png' | 'video/mp4';
const EXTENSION: Record<SharedFileType, string> = { 'image/png': 'png', 'video/mp4': 'mp4' };

/**
 * How a share ended:
 * - `shared` — the share sheet finished.
 * - `dismissed` — the sheet opened and closed without "done": the athlete cancelled, or the
 *   phone gave up on the promise once the target app (Instagram) took over. Never a reason
 *   to download — the athlete already had the sheet in hand.
 * - `unavailable` — no sheet could open at all (no file sharing, or the tap's permission ran
 *   out). Only then does the caller fall back to saving the file.
 */
export type ShareOutcome = 'shared' | 'dismissed' | 'unavailable';

/**
 * Hands a file to the phone's share sheet (Web Share API).
 *
 * A download after the sheet was shown is what sent a home-screen app on iPhone to a full-screen
 * image and then an empty page after sharing to Instagram (owner, 2026-12-07): iOS opens a
 * downloaded blob in the app's own window, with no way back, and the link is gone by return.
 */
export async function shareImage(
  blob: Blob,
  title: string,
  text?: string,
  type: SharedFileType = 'image/png'
): Promise<ShareOutcome> {
  const fileName = `${title}.${EXTENSION[type]}`;
  if (isInWodiApp()) return shareInApp(new Blob([blob], { type }), fileName).catch(() => 'unavailable' as const);
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return 'unavailable';
  const file = new File([blob], fileName, { type });
  const shareData = { title, text: text || 'Check out my workout!', files: [file] };
  if (typeof navigator.canShare === 'function' && !navigator.canShare(shareData)) return 'unavailable';
  try {
    await navigator.share(shareData);
    return 'shared';
  } catch (error) {
    const name = error instanceof Error ? error.name : 'unknown';
    // The sheet never opened: the tap's permission expired, or the browser refuses this file.
    if (name === 'NotAllowedError' || name === 'TypeError') return 'unavailable';
    if (name !== 'AbortError') console.error('Share failed:', error);
    return 'dismissed';
  }
}

/**
 * Check if native sharing with files is supported.
 * Chrome iOS supports navigator.share but NOT file sharing,
 * so we probe canShare() with a tiny test file.
 */
export function isNativeShareSupported(type: SharedFileType = 'image/png'): boolean {
  // Inside the iPhone app the app opens the share sheet itself, for any file.
  if (isInWodiApp()) return true;
  try {
    if (
      typeof navigator === 'undefined' ||
      typeof navigator.share !== 'function' ||
      typeof navigator.canShare !== 'function'
    ) {
      return false;
    }
    const testFile = new File([new Uint8Array(1)], `test.${EXTENSION[type]}`, { type });
    return navigator.canShare({ files: [testFile] });
  } catch {
    return false;
  }
}
