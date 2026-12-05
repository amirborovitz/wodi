import { describe, expect, it } from 'vitest';
import { recipeToExercise, recipeToParsedWorkout } from './toParsedWorkout';
import type { Ask, PartRecipe, RecipeItem, RecipeMovement } from './types';
import { logAsWritten } from '../../../scripts/lib/asWritten';
import { describeBoardToPoster } from '../../../scripts/lib/boardToPoster';

/**
 * WHETHER A PART IS A LADDER IS THE AI'S ANSWER — never the app's reading of the recipe's shape.
 *
 * 5 Dec 2026: "18 minutes AMRAP: [4-6-8-10-12-14-16 → Alt DB snatch, single DB OH lunge, pull-up;
 * 200m run after each round". The AI answered `ladder_rung` and asked "what ladder round did you
 * finish". The app overruled it: its own test said a ladder is a part where EVERY movement climbs,
 * the run doesn't, so the chat asked "how many rounds?" and the poster lost its rung circles.
 * The same board shape worked on 13 Sep under the old reader.
 */

const climbing = (name: string, extra: Partial<RecipeMovement> = {}): RecipeItem => ({
  movement: { name, kind: 'reps', amount: { start: 4, step: 2 }, equipment: 'none', ...extra },
});
const run: RecipeItem = {
  movement: { name: 'Run', kind: 'distance', amount: { value: 200 }, distanceUnit: 'm', equipment: 'none' },
};
const ask = (type: Ask['type'], question: string, covers: string[] = []): Ask => ({ type, covers, optional: false, question });

const LADDER_ASK = ask('ladder_rung', 'What ladder round did you finish, and how far into the next round did you get?');
const ROUNDS_ASK = ask('rounds_reps', 'How many rounds did you get?');

const amrap = (items: RecipeItem[], asks: Ask[]): PartRecipe => ({
  title: '18 Minutes AMRAP', kind: 'metcon', prescription: 'as written',
  logging: { mode: 'amrap', workSeconds: 1080 },
  recipe: { repeat: 1, repeatBy: 'board', items: [{ block: { repeatBy: 'athlete', items } }] },
  totals: [], asks,
});

const dbLoad = { equipment: 'dumbbell' as const, implements: 1 as const, load: { women: 15, men: 22.5, unit: 'kg' as const } };
const dec5 = amrap([
  climbing('Alternating Dumbbell Snatch', dbLoad),
  climbing('Single Dumbbell Overhead Lunge', dbLoad),
  climbing('Pull-up'),
  run,
], [LADDER_ASK, ask('weight', 'What dumbbell weight did you use?', ['Alternating Dumbbell Snatch', 'Single Dumbbell Overhead Lunge'])]);

/** The cards the chat shows an athlete who did the part as written, in order. */
const cardsFor = (part: PartRecipe): string[] => {
  const cards: string[] = [];
  logAsWritten(recipeToParsedWorkout(part, 'text'), (text) => cards.push(text));
  return cards;
};

describe('a ladder is the AI\'s word', () => {
  it('keeps a ladder a ladder when a fixed run follows every round (5 Dec)', () => {
    const ex = recipeToExercise(dec5, 'text');
    expect(ex.ladderReps).toEqual([4, 6, 8, 10, 12, 14]);
    // The run rides along every rung; it doesn't climb.
    expect(ex.movements?.map((m) => [m.name, m.perRound])).toEqual([
      ['Alternating Dumbbell Snatch', undefined],
      ['Single Dumbbell Overhead Lunge', undefined],
      ['Pull-up', undefined],
      ['Run', false],
    ]);
  });

  it('asks which rung they reached on that board, never how many rounds', () => {
    const cards = cardsFor(dec5);
    expect(cards[0]).toBe('Which rung did you finish?');
    expect(cards.some((c) => /how many rounds/i.test(c))).toBe(false);
    // How far into the next rung offers the moves that climb — the run comes after the round.
    expect(cards[1]).toMatch(/^And into the 10s/);
  });

  it('keeps a ladder where every movement climbs (pins today\'s behaviour)', () => {
    const allClimb = amrap([climbing('Thruster', { equipment: 'barbell' }), climbing('Chest to Bar Pull-up')], [LADDER_ASK]);
    expect(recipeToExercise(allClimb, 'text').ladderReps).toEqual([4, 6, 8, 10, 12, 14]);
    expect(cardsFor(allClimb)[0]).toBe('Which rung did you finish?');
  });

  it('asks rounds when the AI says the score is rounds, even on climbing numbers', () => {
    const roundsScored = amrap([climbing('Thruster', { equipment: 'barbell' }), climbing('Chest to Bar Pull-up')], [ROUNDS_ASK]);
    expect(recipeToExercise(roundsScored, 'text').ladderReps).toBeUndefined();
    expect(cardsFor(roundsScored)[0]).toBe('How many rounds did you get?');
  });

  it('asks rounds on a plain AMRAP (pins today\'s behaviour)', () => {
    const plain = amrap([
      { movement: { name: 'Thruster', kind: 'reps', amount: { value: 10 }, equipment: 'barbell' } },
      { movement: { name: 'Pull-up', kind: 'reps', amount: { value: 15 }, equipment: 'none' } },
    ], [ROUNDS_ASK]);
    expect(recipeToExercise(plain, 'text').ladderReps).toBeUndefined();
    expect(cardsFor(plain)[0]).toBe('How many rounds did you get?');
  });
});

describe('the 5 Dec ladder, saved and postered', () => {
  it('climbs every rung for the moves that climb, runs once a rung, and posters the climb', () => {
    // The as-written athlete finishes through the 8s: 4 + 6 + 8 of each climbing move, three runs.
    const lines = describeBoardToPoster(recipeToParsedWorkout(dec5, 'text'));
    expect(lines).toContain('    total: Alternating Dumbbell Snatch · 18 reps · @ 50 kg');
    expect(lines).toContain('    total: Pull-up · 18 reps');
    expect(lines).toContain('    total: Run · 600 m');
    // One climbing track for the three moves, the run on its own row — never "6 rounds".
    expect(lines).toContain('    Alternating DB Snatches + Single DB Overhead Lunges + Pull-ups · mine 50kg');
    expect(lines).toContain('    200m Run · every round · 600 m total');
  });
});
