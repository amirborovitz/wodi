import { describe, expect, it } from 'vitest';
import { recipeToParsedWorkout } from './toParsedWorkout';
import type { Ask, PartRecipe, PartResult, RecipeItem } from './types';
import { describeBoardToPoster } from '../../../scripts/lib/boardToPoster';

/**
 * THE SCORE IS WHAT THE AI SAYS IT IS (owner, 28 Dec 2026).
 *
 * Asked plainly, with no list of score kinds, the AI named each board's score the way a coach
 * would — "total devil presses and sit-ups", "lowest round", "no score: done as written" — where
 * the app's own rules had printed "420 TOTAL REPS", added up a Tabata, and invented "72 REPS" or
 * "14.4 KM" for work nobody scored. The poster now prints the score the AI named, from the
 * athlete's answers, under the AI's own label. The app only does the arithmetic.
 */

const ask = (type: Ask['type'], question: string, covers: string[] = [], per?: Ask['per']): Ask =>
  ({ type, covers, optional: false, question, ...(per ? { per } : {}) });
const reps = (name: string, value: number | null, max = false): RecipeItem =>
  ({ movement: { name, kind: 'reps', amount: max ? { max: true } : { value: value ?? undefined }, equipment: 'none' } } as RecipeItem);

const part = (over: Partial<PartRecipe> & { result: PartResult | null }): PartRecipe => ({
  title: 'Metcon', kind: 'metcon', prescription: 'as written', totals: [], asks: [],
  logging: { mode: 'amrap' },
  recipe: { repeat: 1, repeatBy: 'board', items: [] },
  ...over,
} as PartRecipe);

/** The poster's big number for an athlete who did the part as written. */
const hero = (p: PartRecipe): string => {
  const line = describeBoardToPoster(recipeToParsedWorkout(p, 'text')).find((l) => l.includes(' · hero '));
  return line?.split(' · hero ')[1] ?? '';
};

describe('the poster leads with the score the AI named', () => {
  it('two max counts in alternating windows are one score: both added up', () => {
    const p = part({
      logging: { mode: 'amrap_intervals', intervalSeconds: 120, intervalRestSeconds: 60, intervalCount: 6 },
      recipe: { repeat: 6, repeatBy: 'board', items: [
        { block: { repeat: 1, repeatBy: 'board', items: [reps('Devil Press', null, true)] } },
        { block: { repeat: 1, repeatBy: 'board', items: [reps('Sit-up', null, true)] } },
      ] },
      asks: [ask('count', 'Devil presses each window?', ['Devil Press'], 'round'), ask('count', 'Sit-ups each window?', ['Sit-up'], 'round')],
      result: { words: 'total devil presses and sit-ups', from: [0, 1], combine: 'sum' },
    });
    expect(hero(p)).toMatch(/^\d+ TOTAL REPS$/);
  });

  it('a part the AI says has no score shows no made-up number', () => {
    const p = part({
      logging: { mode: 'emom', intervalSeconds: 60, intervalCount: 16 },
      recipe: { repeat: 4, repeatBy: 'board', items: [reps('Burpee', 10), reps('Air Squat', 15)] },
      result: null,
    });
    expect(hero(p)).toBe('✓ DONE');
  });

  it('a climb is scored by the round the AI said it is, as the athlete gave it', () => {
    const p = part({
      logging: { mode: 'emom', intervalSeconds: 60 },
      recipe: { repeat: 1, repeatBy: 'board', items: [{ block: { repeatBy: 'athlete', items: [{ movement: { name: 'Burpee', kind: 'reps', amount: { start: 1, step: 1 }, equipment: 'none' } }] } }] },
      asks: [ask('ladder_rung', 'Last full minute?')],
      result: { words: 'last full minute', from: [0], combine: 'as_given' },
    });
    expect(hero(p)).toMatch(/^\d+( \+ \d+)? ROUNDS$/);
  });

  it('a race is its finish time', () => {
    const p = part({
      logging: { mode: 'for_time' },
      recipe: { repeat: 5, repeatBy: 'board', items: [reps('Push-up', 10), reps('Air Squat', 20)] },
      asks: [ask('time', 'Finish time?')],
      result: { words: 'finish time', from: [0], combine: 'as_given' },
    });
    expect(hero(p)).toMatch(/^\d+:\d\d MY TIME$/);
  });
});
