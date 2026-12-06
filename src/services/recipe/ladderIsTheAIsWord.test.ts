import { describe, expect, it } from 'vitest';
import { recipeToExercise, recipeToParsedWorkout } from './toParsedWorkout';
import type { Ask, PartRecipe, RecipeItem, RecipeMovement } from './types';
import { asWritten, logAsWritten } from '../../../scripts/lib/asWritten';
import { describeBoardToPoster } from '../../../scripts/lib/boardToPoster';
import { readAnswerLocally } from '../../components/tellWodi/chatQuestions';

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
    expect(cards[0]).toBe('Which level did you finish?');
    expect(cards.some((c) => /how many rounds/i.test(c))).toBe(false);
    // How far into the next rung offers the moves that climb — the run comes after the round.
    expect(cards[1]).toMatch(/^And into the next level \(10\)/);
  });

  it('keeps a ladder where every movement climbs (pins today\'s behaviour)', () => {
    const allClimb = amrap([climbing('Thruster', { equipment: 'barbell' }), climbing('Chest to Bar Pull-up')], [LADDER_ASK]);
    expect(recipeToExercise(allClimb, 'text').ladderReps).toEqual([4, 6, 8, 10, 12, 14]);
    expect(cardsFor(allClimb)[0]).toBe('Which level did you finish?');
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

describe('a ladder climbs as far as the athlete did', () => {
  // 5 Dec: the buttons stopped at 20, and an athlete who reached further had no way to say it.
  const reachedThe = (said: string): number | undefined => {
    let rungsOffered: number[] = [];
    const results = logAsWritten(recipeToParsedWorkout(dec5, 'text'), undefined, (slot) => {
      if (slot.kind !== 'ladder') return null;
      rungsOffered = slot.rungs ?? [];
      return readAnswerLocally(slot, said);
    });
    expect(rungsOffered.at(-1)).toBeGreaterThanOrEqual(30);
    return results[0]?.ladderStep;
  };

  it('offers levels well past the board, and takes a typed one past every button', () => {
    expect(reachedThe('10')).toBe(4); // 4, 6, 8, 10
    expect(reachedThe('40')).toBe(19); // 4 … 40, typed
  });

  it('turns down a number that is not a level of this climb', () => {
    expect(reachedThe('11')).toBe(0); // not saved — the question stays open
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

describe('the level they didn\'t finish can start on any move', () => {
  // 5 Dec: the run comes "after each round" on the board, but people start a round on any move —
  // so the run was missing from "which moves did you finish?" and couldn't be counted.
  it('offers the run too, and counts it once more when ticked', () => {
    const parsed = recipeToParsedWorkout(dec5, 'text');
    let offered: string[] = [];
    const results = logAsWritten(parsed, undefined, (slot) => {
      if (slot.kind === 'ladder') return readAnswerLocally(slot, '14'); // through the 14s: 6 levels
      if (slot.kind === 'partial') {
        offered = slot.options ?? [];
        return { ...asWritten(slot)!, moves: ['Run', 'Alternating Dumbbell Snatch'] };
      }
      return asWritten(slot);
    });
    expect(offered).toContain('Run');
    const lines = describeBoardToPoster(parsed, results);
    // 4+6+…+14 = 54 a move, and 16 more snatches; six runs and the seventh.
    expect(lines).toContain('    total: Alternating Dumbbell Snatch · 70 reps · @ 50 kg');
    expect(lines).toContain('    total: Pull-up · 54 reps');
    expect(lines).toContain('    total: Run · 1400 m');
  });
});

describe('a weight for each move, unless they are one bar', () => {
  // 6 Dec, owner: "lets ask separately unless the user select same weight for all". The AI asked one
  // dumbbell weight for the snatches and the lunges; they are not a complex, so each is asked — on
  // one card, "Same weight for all" one tap on the pad.
  const parsed = recipeToParsedWorkout(dec5, 'text');

  it('asks every move its own weight, on one card, and saves each', () => {
    const cards: string[] = [];
    const weights: string[][] = [];
    const results = logAsWritten(parsed, (text) => cards.push(text), (slot) => {
      if (slot.kind !== 'weight') return asWritten(slot);
      const names = slot.movementNames ?? [];
      weights.push(names);
      return { ...asWritten(slot)!, weight: /snatch/i.test(names[0]) ? 15 : 22.5 };
    });
    expect(weights).toEqual([['Alternating Dumbbell Snatch'], ['Single Dumbbell Overhead Lunge']]);
    expect(cards.filter((c) => /weights? did you use/.test(c))).toEqual(['What weights did you use?']);
    const lines = describeBoardToPoster(parsed, results);
    expect(lines).toContain('    total: Alternating Dumbbell Snatch · 18 reps · @ 15 kg');
    expect(lines).toContain('    total: Single Dumbbell Overhead Lunge · 18 reps · @ 22.5 kg');
  });
});

describe('the level card: the level and the next level\'s moves in one answer', () => {
  // 6 Dec: "the same design we had" — the form's level picker on one card in the chat.
  const parsed = recipeToParsedWorkout(dec5, 'text');
  const withCard = (moves: string[]) => {
    const cards: string[] = [];
    const results = logAsWritten(parsed, (text) => cards.push(text), (slot) => (
      slot.kind === 'ladder' ? { ...asWritten(slot)!, count: 14, moves } : asWritten(slot)
    ));
    return { cards, lines: describeBoardToPoster(parsed, results), results };
  };

  it('saves the level and the moves, and never asks the moves again', () => {
    const { cards, lines } = withCard(['Run', 'Alternating Dumbbell Snatch']);
    expect(cards.some((c) => /which moves did you finish/.test(c))).toBe(false);
    expect(lines).toContain('    total: Alternating Dumbbell Snatch · 70 reps · @ 50 kg');
    expect(lines).toContain('    total: Pull-up · 54 reps');
    expect(lines).toContain('    total: Run · 1400 m');
  });

  it('"none of it" is an answer too', () => {
    const { cards, lines } = withCard([]);
    expect(cards.some((c) => /which moves did you finish/.test(c))).toBe(false);
    expect(lines).toContain('    total: Pull-up · 54 reps');
    expect(lines).toContain('    total: Run · 1200 m');
  });

  it('every move of the next level is that level finished', () => {
    const { results } = withCard(['Alternating Dumbbell Snatch', 'Single Dumbbell Overhead Lunge', 'Pull-up', 'Run']);
    expect(results[0].ladderStep).toBe(7);
  });
});
