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

  // Owner's design, 30 Dec 2026: an EMOM leads with its reps added up. Only counts that are known.
  it('an EMOM the AI says has no score adds up its reps', () => {
    const p = part({
      logging: { mode: 'emom', intervalSeconds: 60, intervalCount: 16 },
      recipe: { repeat: 4, repeatBy: 'board', items: [reps('Burpee', 10), reps('Air Squat', 15)] },
      result: null,
    });
    expect(hero(p)).toBe('100 TOTAL REPS');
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

  // TOP SET is a strength word (owner, 29 Dec 2026): a kettlebell EMOM led with "24kg TOP SET".
  // What the part IS decides, never the heading over it, its clock, or what sits beside the lift.
  const loaded = (name: string, equipment: 'barbell' | 'kettlebell'): RecipeItem =>
    ({ movement: { name, kind: 'reps', amount: { value: 5 }, equipment } } as RecipeItem);
  const unscored = (kind: PartRecipe['kind'], title: string, items: RecipeItem[], mode: PartRecipe['logging']['mode'] = 'emom'): PartRecipe => part({
    kind, title,
    logging: mode === 'emom' ? { mode, intervalSeconds: 180, intervalCount: 6 } : { mode },
    recipe: { repeat: 6, repeatBy: 'board', items },
    asks: [ask('weight', 'What weight?', [(items[0] as { movement: { name: string } }).movement.name])],
    result: null,
  });

  it.each([
    ['conditioning with a kettlebell', '330 TOTAL REPS', unscored('metcon', 'Endurance', [loaded('Russian Kettlebell Swing', 'kettlebell'), reps('Double Under', 50)])],
    ['conditioning with a barbell', '60 TOTAL REPS', unscored('metcon', 'Metcon', [loaded('Power Clean', 'barbell'), reps('Burpee', 5)])],
    ['loaded accessory sets', '✓ DONE', unscored('accessory', 'Core', [loaded('Kettlebell Windmill', 'kettlebell')], 'sets')],
  ])('%s without a score is %s, not a top set', (_, said, p) => {
    expect(hero(p)).toBe(said);
  });

  it.each([
    ['strength', unscored('strength', 'Strength', [loaded('Back Squat', 'barbell')])],
    ['strength beside bodyweight work', unscored('strength', 'Strength', [loaded('Hang Power Snatch', 'barbell'), reps('Burpee', 6)])],
    ['back squats under a SKILL heading', unscored('skill', 'SKILL', [loaded('Back Squat', 'barbell')])],
    ['back squats under SKILL beside bodyweight work', unscored('skill', 'SKILL', [loaded('Back Squat', 'barbell'), reps('Toes to Bar', 5)])],
  ])('%s leads with the top set', (_, p) => {
    expect(hero(p)).toMatch(/^\d+(kg)? TOP SET$/);
  });
});
