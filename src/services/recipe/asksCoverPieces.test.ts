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

/** One lift written as `blocks` of sets, one after another. */
const inBlocks = (blocks: { id: string; sets: number; reps: number; load: { value?: number; unit: 'kg'; note?: string } }[], asks: Ask[]): PartRecipe => ({
  ...part(asks[0]),
  recipe: { repeat: 1, repeatBy: 'board', items: blocks.map(({ id, sets, reps, load }) => ({
    block: { id, repeat: sets, repeatBy: 'board', items: [{ movement: { name: 'Back Squat', kind: 'reps', amount: { value: reps }, equipment: 'barbell', load } }] },
  })) },
  asks,
} as PartRecipe);

/** The reps and the weight of every set saved, in board order, after one weight answer of 100. */
const savedSets = (p: PartRecipe): { reps: (number | undefined)[]; weights: (number | undefined)[] } => {
  const results = initStoryResults(recipeToParsedWorkout(p, 'text'), ['strength'], 'male', undefined, { blankAnswers: true, weightUnit: 'kg' });
  const slot = openSlots(results, new Set()).find((s) => s.kind === 'weight');
  const answered = slot ? applyAnswer(results, slot, { ...EMPTY_ANSWER, id: slot.id, weight: 100 }).results : results;
  const [saved] = buildSavedExercises([toLegacyResult(answered[0])]).builtExercises;
  return { reps: saved.sets.map((s) => s.actualReps), weights: saved.sets.map((s) => s.weight) };
};

describe('every set the board writes is saved, whatever the questions are about', () => {
  const working: Ask = { type: 'weight', covers: ['Back Squat'], blocks: ['c'], optional: false, question: 'What weight for the working sets?' };

  it('sets nobody is asked about, beside the same lift asked about', () => {
    const p = inBlocks([
      { id: 'a', sets: 2, reps: 10, load: { unit: 'kg', note: 'empty bar' } },
      { id: 'b', sets: 2, reps: 8, load: { unit: 'kg', value: 40 } },
      { id: 'c', sets: 5, reps: 5, load: { unit: 'kg', note: '75%' } },
    ], [working]);
    expect(savedSets(p)).toEqual({
      reps: [10, 10, 8, 8, 5, 5, 5, 5, 5],
      weights: [undefined, undefined, 40, 40, 100, 100, 100, 100, 100],
    });
  });

  it('a set done once beside a set list of the same lift', () => {
    const p = inBlocks([
      { id: 'a', sets: 1, reps: 10, load: { unit: 'kg', note: 'empty bar' } },
      { id: 'c', sets: 2, reps: 8, load: { unit: 'kg', note: '70%' } },
      { id: 'd', sets: 2, reps: 6, load: { unit: 'kg', note: '80%' } },
    ], [{ ...working, blocks: ['c', 'd'] }]);
    expect(savedSets(p)).toEqual({ reps: [10, 8, 8, 6, 6], weights: [undefined, 100, 100, 100, 100] });
  });

  it('sets at a climbing percentage that no question covers stay one list', () => {
    const p = inBlocks([
      { id: 'a', sets: 1, reps: 8, load: { unit: 'kg', note: '50%' } },
      { id: 'b', sets: 1, reps: 6, load: { unit: 'kg', note: '70%' } },
      { id: 'c', sets: 2, reps: 4, load: { unit: 'kg', note: '85%' } },
    ], []);
    expect(savedSets(p).reps).toEqual([8, 6, 4, 4]);
    expect(recipeToParsedWorkout(p, 'text').exercises[0].suggestedRepsPerSet).toEqual([8, 6, 4, 4]);
  });

  it('two stretches the AI sets apart as parts, each with its own question', () => {
    // "Build to a heavy 3, then 3 x 6": the last three sets were saved with no reps.
    const p = inBlocks([
      { id: 'a', sets: 1, reps: 3, load: { unit: 'kg', note: 'heavy' } },
      { id: 'c', sets: 3, reps: 6, load: { unit: 'kg', note: '80%' } },
    ], [{ ...working, blocks: ['a'] }, working]);
    p.recipe.items.forEach((item) => { if ('block' in item) item.block.role = 'part'; });
    expect(savedSets(p).reps).toEqual([3, 6, 6, 6]);
  });

  it('sets of one lift written line after line are a set each, never one set of them all', () => {
    // "Empty bar x 15, 5 @ 40%, 3 @ 60%, then 4 x 4": saved as a single set of every rep.
    const lines = [squat(15, 'empty bar'), squat(5, '40%'), squat(3, '60%')];
    const ask: Ask = { type: 'weight', covers: ['Back Squat'], optional: false, question: 'What weights?' };
    const withSets: PartRecipe = { ...part(ask), recipe: { repeat: 1, repeatBy: 'board', items: [...lines, { block: { id: 'c', repeat: 2, repeatBy: 'board', items: [squat(4, '75%')] } }] } };
    expect(savedSets(withSets).reps).toEqual([15, 5, 3, 4, 4]);
    const linesOnly: PartRecipe = { ...part(ask), recipe: { repeat: 1, repeatBy: 'board', items: lines } };
    expect(savedSets(linesOnly).reps).toEqual([15, 5, 3]);
  });

  it('a set list whose sets have different board weights claims none of them for the whole list', () => {
    const p = inBlocks([
      { id: 'a', sets: 1, reps: 10, load: { unit: 'kg', value: 40 } },
      { id: 'c', sets: 1, reps: 8, load: { unit: 'kg', value: 50 } },
    ], [{ ...working, blocks: ['a', 'c'] }]);
    const [exercise] = recipeToParsedWorkout(p, 'text').exercises;
    expect(exercise.suggestedRepsPerSet).toEqual([10, 8]);
    expect(exercise.movements?.[0].rxWeights).toBeUndefined();
  });
});
