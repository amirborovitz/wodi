import html2canvas from 'html2canvas';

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
 * Downloads a blob as a file
 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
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
  ctx.drawImage(poster, at.x, at.y, at.width, at.height);
  return frame;
}

/** What can be shared: a PNG poster or an MP4 replay video. */
export type SharedFileType = 'image/png' | 'video/mp4';
const EXTENSION: Record<SharedFileType, string> = { 'image/png': 'png', 'video/mp4': 'mp4' };

/**
 * Hands a file to the phone's share sheet (Web Share API). False when the browser can't, or
 * the athlete cancelled.
 */
export async function shareImage(
  blob: Blob,
  title: string,
  text?: string,
  type: SharedFileType = 'image/png'
): Promise<boolean> {
  try {
    // Check if Web Share API is supported
    if (!navigator.share) {
      return false;
    }

    const file = new File([blob], `${title}.${EXTENSION[type]}`, { type });
    const shareData = {
      title,
      text: text || 'Check out my workout!',
      files: [file],
    };

    await navigator.share(shareData);
    return true;
  } catch (error) {
    // User cancelled or share failed
    if ((error as Error).name !== 'AbortError') {
      console.error('Share failed:', error);
    }
    return false;
  }
}

/**
 * Check if native sharing with files is supported.
 * Chrome iOS supports navigator.share but NOT file sharing,
 * so we probe canShare() with a tiny test file.
 */
export function isNativeShareSupported(type: SharedFileType = 'image/png'): boolean {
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
