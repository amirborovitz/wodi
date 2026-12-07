import { describe, expect, it } from 'vitest';
import { recipeToParsedWorkout } from './toParsedWorkout';
import type { Ask, PartRecipe, RecipeItem } from './types';
import { logAsWritten } from '../../../scripts/lib/asWritten';
import { describeBoardToPoster } from '../../../scripts/lib/boardToPoster';

/**
 * EVERY ROUND KEEPS ITS OWN NUMBERS — every movement's, not just the reps column's.
 *
 * 6 Dec 2026: "For time: [30-24-20-16] Calories echo bike [male: 36-29-24-19], Alt single DB devil
 * press, weighted box step up, toes to bar". The AI read it right — four rounds, the bike's own
 * calories in each, men 108 — and the saved workout said 144 cal (36 × 4), and the poster showed
 * no bike rounds.
 */

const load = { equipment: 'dumbbell' as const, implements: 1 as const, load: { women: 12.5, men: 20, unit: 'kg' as const } };
const step = (reps: number, cal: { men: number; women: number }): RecipeItem => ({
  block: {
    repeat: 1, repeatBy: 'board', note: `${reps} step`,
    items: [
      { movement: { name: 'Echo Bike', kind: 'calories', amount: cal, equipment: 'none' } },
      { movement: { name: 'Alternating Single Dumbbell Devil Press', kind: 'reps', amount: { value: reps }, ...load } },
      { movement: { name: 'Weighted Box Step-up', kind: 'reps', amount: { value: reps }, ...load } },
      { movement: { name: 'Toes to Bar', kind: 'reps', amount: { value: reps }, equipment: 'none', alternative: { name: 'V-up', kind: 'reps', amount: { value: reps } } } },
    ],
  },
});
const ask = (type: Ask['type'], question: string, covers: string[] = []): Ask => ({ type, covers, optional: false, question });

const dec6: PartRecipe = {
  title: 'For Time', kind: 'metcon',
  prescription: 'For time:\n[30-24-20-16]\nCalories echo bike [male: 36-29-24-19]\nAlt’ single Dumbbell Devil press\nWeighted box step up\nToes to Bar / V-up\nWeight: 12.5/20kg',
  logging: { mode: 'for_time', difficulty: 8 },
  recipe: {
    repeat: 1,
    items: [step(30, { men: 36, women: 30 }), step(24, { men: 29, women: 24 }), step(20, { men: 24, women: 20 }), step(16, { men: 19, women: 16 })],
  },
  totals: [
    { movement: 'Echo Bike', kind: 'calories', men: 108, women: 90, how: '30+24+20+16 women; 36+29+24+19 men', dependsOnAthlete: false },
    { movement: 'Alternating Single Dumbbell Devil Press', kind: 'reps', value: 90, how: '30+24+20+16', dependsOnAthlete: false },
    { movement: 'Weighted Box Step-up', kind: 'reps', value: 90, how: '30+24+20+16', dependsOnAthlete: false },
    { movement: 'Toes to Bar', kind: 'reps', value: 90, how: '30+24+20+16', dependsOnAthlete: false },
  ],
  asks: [
    ask('time', 'What was your time?'),
    ask('weight', 'What dumbbell weight did you use?', ['Alternating Single Dumbbell Devil Press', 'Weighted Box Step-up']),
    ask('choice', 'Did you do Toes to Bar or V-ups?', ['Toes to Bar', 'V-up']),
  ],
} as PartRecipe;

describe('a descending for-time: every movement keeps its own number in every round', () => {
  const parsed = recipeToParsedWorkout(dec6, 'text');

  const lines = describeBoardToPoster(parsed, logAsWritten(parsed));

  it('saves the bike as the board adds it up: 36+29+24+19 for a man, not 36 four times', () => {
    expect(lines).toContain('    total: Echo Bike · 108 cal');
    expect(lines).toContain('    total: Alternating Single Dumbbell Devil Press · 90 reps · @ 50 kg');
  });

  it("prints the bike's rounds on the poster, both columns as the board wrote them", () => {
    expect(lines).toContain('    30-24-20-16 / 36-29-24-19 cal Echo Bikes · 108 cal total');
  });
});
