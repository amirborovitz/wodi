import { describe, it, expect } from 'vitest';
import type { ParsedExercise } from '../../../types';
import type { PartRecipe } from '../../../services/recipe/types';
import { createBlankResult } from './types';

// Which screen an INTERVALS part opens: a fixed clock (nothing to time — the interval screen) or
// a race repeated with rest (each effort timed — the time screen). It used to be decided by
// whether the board's words said "EMOM" or "every"; it is the AI's clock answer (`intervalSeconds`,
// through utils/blockClock). These were written against the old rule first and passed; the two
// marked CHANGED are the boards it got wrong.

/** A part the AI read as a recipe: its clock fields are its answer, a missing one means "none". */
const read = {} as PartRecipe;

const part = (prescription: string, over: Partial<ParsedExercise>, movements: ParsedExercise['movements']): ParsedExercise =>
  ({ name: 'Metcon', type: 'wod', loggingMode: 'intervals', prescription, movements, ...over } as ParsedExercise);
const run = (m: number): NonNullable<ParsedExercise['movements']> => [{ name: 'Run', distance: m, unit: 'm', inputType: 'distance', equipment: 'none' }] as NonNullable<ParsedExercise['movements']>;
const circuit: NonNullable<ParsedExercise['movements']> = [
  { name: 'Power Clean', reps: 8, inputType: 'weight', equipment: 'barbell' },
  { name: 'Burpee', reps: 10, inputType: 'none', equipment: 'none', isBodyweight: true },
] as NonNullable<ParsedExercise['movements']>;
const kindOf = (ex: ParsedExercise): string => createBlankResult(ex, 0, 'intervals').kind;

describe('an intervals part read by the AI', () => {
  it('a clock that restarts every 3:00 is a fixed clock', () => {
    expect(kindOf(part('Every 3:00 x 5: 200m Run, 8 Power Cleans', { recipe: read, intervalSeconds: 180, intervalCount: 5, suggestedSets: 5 }, [...run(200), ...circuit])))
      .toBe('intervals');
  });

  it('a race repeated with rest times each effort', () => {
    expect(kindOf(part('5 sets for time, rest 2:00 between: 400m Run', { recipe: read, intervalRestSeconds: 120, intervalCount: 5, suggestedSets: 5 }, run(400))))
      .toBe('score_time');
    expect(kindOf(part('6 x 400m Run, rest 1:30', { recipe: read, intervalRestSeconds: 90, intervalCount: 6, suggestedSets: 6 }, run(400))))
      .toBe('score_time');
  });

  // CHANGED: the old rule asked for a time on each of eight 40-second windows.
  it(':40 on / :20 off is a fixed clock, written without the word "every"', () => {
    expect(kindOf(part(':40 on / :20 off x 8: Burpees, Power Cleans', { recipe: read, intervalSeconds: 40, intervalRestSeconds: 20, intervalCount: 8, suggestedSets: 8 }, circuit)))
      .toBe('intervals');
  });

  // CHANGED: the old rule saw "EMOM" and took the timer away from a race.
  it('a race the coach calls "EMOM style" is still a race', () => {
    expect(kindOf(part('EMOM style: 4 rounds for time, 8 Power Cleans, 10 Burpees, rest 1:00', { recipe: read, intervalRestSeconds: 60, intervalCount: 4, suggestedSets: 4 }, circuit)))
      .toBe('score_time');
  });

  it('a hold keeps the hold screen whatever the clock', () => {
    expect(kindOf(part(':30 work/:15 rest x 6 • Tuck Hold on rig', { recipe: read, name: 'Strength/Skill', type: 'skill', intervalSeconds: 30, intervalRestSeconds: 15, intervalCount: 6 },
      [{ name: 'Tuck Hold on rig', inputType: 'none', equipment: 'none', isBodyweight: true, time: 30 }] as ParsedExercise['movements'])))
      .toBe('duration');
  });
});

describe('a part saved before the AI gave clock fields', () => {
  it('reads the clock off the board, as it always has', () => {
    expect(kindOf(part('Every 3:00 x 5: 200m Run, 8 Power Cleans', { suggestedSets: 5 }, [...run(200), ...circuit]))).toBe('intervals');
    expect(kindOf(part('5 sets for time, rest 2:00 between: 400m Run', { suggestedSets: 5 }, run(400)))).toBe('score_time');
  });
});
