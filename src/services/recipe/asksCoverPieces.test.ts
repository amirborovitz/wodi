import { describe, expect, it } from 'vitest';
import { recipeToParsedWorkout } from './toParsedWorkout';
import type { Ask, PartRecipe, RecipeItem } from './types';
import { initStoryResults } from '../../components/logging/story/types';
import { toLegacyResult } from '../../components/logging/story/legacyResult';
import { EMPTY_ANSWER, applyAnswer, openSlots } from '../../components/tellWodi/chatQuestions';
import { buildSavedExercises } from '../buildSavedExercises';

/**
 * AN ANSWER BELONGS TO THE PIECES THE AI ASKED ABOUT (owner, 29 Dec 2026).
 *
 * A part can hold the same lift more than once: an empty bar before the working sets, a max set
 * before and after them. The AI reads every piece; which pieces a question is about is its call,
 * never the app's guess from a name. Before this, "what weights for the back squats?" landed on
 * every back squat in the part, the empty bar too.
 */

const squat = (reps: number, note: string): RecipeItem => ({
  movement: { name: 'Back Squat', kind: 'reps', amount: { value: reps }, equipment: 'barbell', load: { unit: 'kg', note } },
} as RecipeItem);

/** "10 x empty bar, then every 3:00 x 6: 8 @ 70%" — one lift, two pieces (or the same two the other way round). */
const part = (weightAsk: Ask, setsFirst = false): PartRecipe => ({
  title: 'Back Squat', kind: 'strength', prescription: '10x empty bar; E3M x 6: 8 @ 70%', totals: [],
  logging: { mode: 'strength' },
  recipe: { repeat: 1, repeatBy: 'board', items: setsFirst
    ? [{ block: { id: 'sets', repeat: 6, repeatBy: 'board', clock: 'E3M', items: [squat(8, '@ 70%')] } }, squat(10, 'empty bar')]
    : [squat(10, 'empty bar'), { block: { id: 'sets', repeat: 6, repeatBy: 'board', clock: 'E3M', items: [squat(8, '@ 70%')] } }] },
  asks: [weightAsk],
  result: null,
} as PartRecipe);

/** The weights saved on each Back Squat line, in board order, after one weight answer. */
const savedWeights = (p: PartRecipe): (number[] | undefined)[] => {
  const results = initStoryResults(recipeToParsedWorkout(p, 'text'), ['strength'], 'male', undefined, { blankAnswers: true, weightUnit: 'kg' });
  const slot = openSlots(results, new Set()).find((s) => s.kind === 'weight');
  if (!slot) throw new Error('no weight question');
  const answered = applyAnswer(results, slot, { ...EMPTY_ANSWER, id: slot.id, weight: 100 }).results;
  const [saved] = buildSavedExercises([toLegacyResult(answered[0])]).builtExercises;
  const lines = saved.sections?.flatMap((s) => s.movements) ?? saved.movements ?? [];
  return lines.filter((m) => m.name === 'Back Squat').map((m) => m.loggedWeights);
};

describe('a weight answer lands on the pieces its question is about', () => {
  it('a question that names only the lift (a reading from before pieces were tagged) covers every piece of it', () => {
    const ask: Ask = { type: 'weight', covers: ['Back Squat'], optional: false, question: 'What weights for the back squats?' };
    expect(savedWeights(part(ask))).toEqual([[100], [100]]);
  });
});

describe('a question the AI points at blocks', () => {
  it('writes the weight to the working sets only: the empty bar before them keeps no weight', () => {
    const ask: Ask = { type: 'weight', covers: ['Back Squat'], blocks: ['sets'], optional: false, question: 'What weights for the working sets?' };
    expect(savedWeights(part(ask))).toEqual([undefined, [100]]);
  });

  it('the same when the piece nobody weighs comes after the working sets', () => {
    const ask: Ask = { type: 'weight', covers: ['Back Squat'], blocks: ['sets'], optional: false, question: 'What weights for the working sets?' };
    expect(savedWeights(part(ask, true))).toEqual([[100], undefined]);
  });
});
