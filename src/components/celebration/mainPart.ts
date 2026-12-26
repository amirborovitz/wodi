import type { Exercise, WorkoutPartKind } from '../../types';
import { getMaxRepsMovement } from '../logging/story/types';
import { isStrengthPagePart } from './helpers';

/**
 * The order a session's posters are shown in. Every part gets a poster — an accessory block is
 * work the athlete did and logged, so it gets its page; it just never leads the deck.
 *
 * THE one definition. It used to exist twice — once in `useCelebrationData` and once re-typed
 * inside the poster harness (`scripts/poster-corpus.ts`) — so the harness could render pages the
 * app filtered away, and a part vanishing from the real poster still showed up green in all 35
 * fixtures. Both now import this.
 */

/**
 * Did the athlete actually record a max-effort test in this block?
 *
 * Both halves matter. The movement must be flagged as a max test AND a set must carry the logged
 * count — a practice whose max was never entered has nothing to print, and giving it a page would
 * put an empty result on the poster (poster truth standard).
 */
function hasLoggedMaxEffort(ex: Exercise): boolean {
  if (!getMaxRepsMovement(ex)) return false;
  return (ex.sets ?? []).some((s) => s.isMax === true && (s.actualReps ?? 0) > 0);
}

/**
 * Is this block a max-effort PRACTICE — a piece whose whole point is the tested number?
 *
 * A LOGGED MAX IS NOT THE SAME AS A MAX PRACTICE, and conflating them is what tagged a
 * four-window interval metcon "SKILL", stripped its AMRAP blueprint, and captioned its hero
 * "MAX REPS":
 *
 *     [02:00 min AMRAP , 02:00 min REST] x 4 rounds:
 *       2 rounds: 8 Push Press, 8 Box Jumps
 *       Into - Max Burpees Over the Bar
 *
 * That board is a metcon. It leaves one movement open, which is how it is SCORED — not what it
 * IS. A max practice ("8 min: test your max unbroken T2B") is set-structured work with nothing
 * else in it, and `isStrengthPagePart` is already THE definition of that distinction, so this
 * composes with it rather than deciding it a second way.
 *
 * The poster reads this for everything the practice framing changes: the type pill, the
 * blueprint/sub lines a practice has no use for, and the hero's caption.
 */
export function isMaxEffortPractice(ex: Exercise): boolean {
  return isStrengthPagePart(ex) && hasLoggedMaxEffort(ex);
}

/**
 * What kind of training a part is, as the parse named it when it split the board.
 *
 * Workouts saved before 2026-09-07 don't carry the kind. For those, the AI's other two verdicts
 * mark the same practice blocks: `isSecondary` (the parse sets it on every accessory part) and
 * a `skill` type — "EMOM 8 Double Under Practice" (2026-07-08) was called main, but still skill.
 * Strength vs metcon is read the way the page already renders.
 */
function posterPartKind(ex: Exercise): WorkoutPartKind {
  if (ex.partKind) return ex.partKind;
  if (ex.type === 'skill') return 'skill';
  if (ex.isSecondary === true) return 'accessory';
  return isStrengthPagePart(ex) ? 'strength' : 'metcon';
}

// Warm-up and cool-down only reach a poster from a board that is nothing else.
const POSTER_RANK: Record<WorkoutPartKind, number> = { metcon: 0, strength: 1, skill: 2, accessory: 3, warmup: 4, cooldown: 5 };

/**
 * The order a session's posters are shown in: the metcon, then strength, then practice — board
 * order within each, except metcons, where the last one written leads. Decided HERE, once. Every part is its own poster, so the posters never
 * reorder themselves; whatever shows a whole session takes the deck in this order, and a surface
 * that shows one poster takes the first.
 *
 * Reads what a part IS, never how it is scored. A practice block on a clock that left its count
 * open ("EMOM 8: 'X' double-unders") logs a max and earns a page — it is still practice, and
 * it used to open the deck ahead of the metcon because it wasn't strength and came first.
 */
export function orderPosterParts(parts: readonly Exercise[]): Exercise[] {
  const ranked = parts.map((part, index) => ({ part, index, kind: posterPartKind(part) }));
  // Warm-up and cool-down stay in the workout's details, off the posters (content rules §1) —
  // unless the board is nothing else, when they are the only work there is to show.
  const trained = ranked.filter(({ kind }) => kind !== 'warmup' && kind !== 'cooldown');
  return (trained.length > 0 ? trained : ranked)
    .sort((a, b) => POSTER_RANK[a.kind] - POSTER_RANK[b.kind]
      // Two metcons: the later one on the board leads (owner, 2026-11-19). A class builds to the
      // WOD — what comes before it on the board is the warm-up, the practice, the strength —
      // so when the parse names two parts "metcon", the last written is the day's WOD
      // (GRIND, 2026-11-18: a gymnastics block called "metcon" led its AMRAP).
      || (a.kind === 'metcon' ? b.index - a.index : a.index - b.index))
    .map(({ part }) => part);
}
