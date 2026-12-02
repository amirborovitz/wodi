/**
 * Whose face rides on the replay's athlete (docs/plans/2026-11-30-cartoon-you.md).
 *
 * Their cartoon if they made one, else their profile photo cropped round, else nothing — the
 * plain yellow head. Pure, so the order is pinned in a test.
 */

export interface ReplayFace {
  url: string;
  /** A cartoon is a cut-out head on a clear background; a photo is a square cropped to a circle. */
  kind: 'cartoon' | 'photo';
}

/**
 * The `cartoon` field of a user doc, or undefined. Only a picture in Wodi's own storage — the
 * `wodiCartoon` function is the one that makes them.
 */
export function readCartoon(raw: unknown): { url: string; model: string; createdAt: string } | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const { url, model, createdAt } = raw as Record<string, unknown>;
  if (typeof url !== 'string' || !url.startsWith('https://firebasestorage.googleapis.com/')) return undefined;
  return { url, model: typeof model === 'string' ? model : '', createdAt: typeof createdAt === 'string' ? createdAt : '' };
}

export function replayFace(cartoonUrl: string | undefined, photoUrl: string | undefined): ReplayFace | undefined {
  if (cartoonUrl) return { url: cartoonUrl, kind: 'cartoon' };
  if (photoUrl) return { url: photoUrl, kind: 'photo' };
  return undefined;
}

/**
 * The face's size and place, in stage units, around the drawn head's centre. Drawn big on
 * purpose — a bobblehead — so the face reads on a phone and in a recorded story. A cartoon is
 * head and neck, face in its upper part, so it sits higher and its neck runs onto the torso.
 */
export function faceBox(kind: ReplayFace['kind'], headRadius: number): { width: number; dx: number; dy: number } {
  if (kind === 'cartoon') {
    const width = headRadius * 4.6;
    return { width, dx: -width / 2, dy: -width * 0.42 };
  }
  const width = headRadius * 2.8;
  return { width, dx: -width / 2, dy: -width / 2 };
}
