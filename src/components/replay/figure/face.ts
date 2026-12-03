/**
 * Whose face rides on the replay's athlete (docs/plans/2026-11-30-cartoon-you.md).
 *
 * The drawn cartoon head is everyone's by default. An athlete who chose "My face" in their
 * profile, and has a cartoon of themselves, wears that instead. Pure, so the rule is pinned in a
 * test.
 */

/** A cut-out cartoon head (head and neck) on a clear background. */
export interface ReplayFace {
  url: string;
  /** Already loaded (a video inlines the picture first): worn from the first frame, no waiting. */
  loaded?: true;
}

/** What the athlete picked in their profile; unset is the drawn head. */
export type ReplayFaceChoice = 'drawn' | 'mine';

export interface Cartoon { url: string; model: string; createdAt: string }

/**
 * The `cartoon` field of a user doc, or undefined. Only a picture in Wodi's own storage — the
 * `wodiCartoon` function is the one that makes them.
 */
export function readCartoon(raw: unknown): Cartoon | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const { url, model, createdAt } = raw as Record<string, unknown>;
  if (typeof url !== 'string' || !url.startsWith('https://firebasestorage.googleapis.com/')) return undefined;
  return { url, model: typeof model === 'string' ? model : '', createdAt: typeof createdAt === 'string' ? createdAt : '' };
}

export function readReplayFaceChoice(raw: unknown): ReplayFaceChoice {
  return raw === 'mine' ? 'mine' : 'drawn';
}

export function replayFace(choice: ReplayFaceChoice | undefined, cartoonUrl: string | undefined): ReplayFace | undefined {
  return choice === 'mine' && cartoonUrl ? { url: cartoonUrl } : undefined;
}

/**
 * The cartoon's size and place around the drawn head's centre, in stage units. Big on purpose —
 * a bobblehead — so the face reads on a phone and in a recorded story. It is head and neck, face
 * in its upper part, so it sits higher and its neck runs onto the torso.
 */
export function faceBox(headRadius: number): { width: number; dx: number; dy: number } {
  const width = headRadius * 3.75;
  return { width, dx: -width / 2, dy: -width * 0.42 };
}
