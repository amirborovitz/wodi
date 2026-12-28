import { describe, it, expect } from 'vitest';
import { recipeToParsedWorkout } from '../../../services/recipe/toParsedWorkout';
import type { Ask, PartRecipe, RecipeItem } from '../../../services/recipe/types';
import { boardResults } from '../../tellWodi/boardResults';
import { openSlots, applyAnswer, EMPTY_ANSWER } from '../../tellWodi/chatQuestions';
import { buildSavedWorkoutTotals, sessionPartnerScope } from '../../../services/savedWorkout';

/**
 * THE SCORE IS THE AI'S QUESTION; THE CLOCK IS ONLY THE SCHEDULE.
 *
 * 28 Dec 2026, the owner's own Death by Burpees: the AI read "+1 burpee every minute until you
 * can't" and asked "what was your last completed round?". He answered 17. The part ran on a
 * one-minute clock, the app took the interval screen from the clock — a screen with nowhere to keep
 * a round — and the save dropped the 17. The same reading on an AMRAP clock saved 153 burpees.
 *
 * Written against the old rule first and passed; the cases marked CHANGED are the ones it got wrong.
 */

const ask = (type: Ask['type'], question: string, covers: string[] = []): Ask => ({ type, covers, optional: false, question });
const burpeeClimb: RecipeItem = { movement: { name: 'Burpee', kind: 'reps', amount: { start: 1, step: 1 }, equipment: 'none' } };
const circuit: RecipeItem[] = [
  { movement: { name: 'Burpee', kind: 'reps', amount: { value: 10 }, equipment: 'none' } },
  { movement: { name: 'Air Squat', kind: 'reps', amount: { value: 15 }, equipment: 'none' } },
];

const part = (mode: string, clock: Record<string, number>, repeatBy: 'athlete' | 'board', items: RecipeItem[], asks: Ask[], repeat = 1): PartRecipe => ({
  title: 'Metcon', kind: 'metcon', prescription: 'as written',
  logging: { mode, ...clock },
  recipe: { repeat: 1, repeatBy: 'board', items: [{ block: { repeat: repeatBy === 'board' ? repeat : null, repeatBy, items } }] },
  totals: [], asks,
} as unknown as PartRecipe);

/** Answers the part's score the way the chat does, saves, and says what was kept. */
function saved(p: PartRecipe, answer: Partial<typeof EMPTY_ANSWER>): { screen: string; reps: Record<string, number> } {
  const parsed = recipeToParsedWorkout(p, 'photo');
  let results = boardResults(parsed, { sex: 'male' });
  const slot = openSlots(results, new Set()).find((s) => ['ladder', 'rounds', 'time'].includes(s.kind));
  if (slot) results = applyAnswer(results, slot, { ...EMPTY_ANSWER, id: slot.id, ...answer }).results;
  const totals = buildSavedWorkoutTotals(parsed, results, sessionPartnerScope(parsed).partnerFactor, 'male');
  return {
    screen: results[0].kind,
    reps: Object.fromEntries(totals.breakdownFromResults.movements.map((m) => [m.name, m.totalReps ?? 0])),
  };
}

const LAST_ROUND = ask('ladder_rung', 'What was your last completed round?');
const ROUNDS = ask('rounds_reps', 'How many rounds did you get?');

describe('the score is the AI\'s question, whatever clock the part runs on', () => {
  // CHANGED: the interval screen had nowhere to keep the 17, and the save dropped it.
  it('a climb on a one-minute clock keeps the last round finished (Death by Burpees)', () => {
    expect(saved(part('emom', { intervalSeconds: 60 }, 'athlete', [burpeeClimb], [LAST_ROUND]), { count: 17, moves: [] }))
      .toEqual({ screen: 'score_rounds', reps: { Burpee: 153 } });
  });

  it('the same climb on an AMRAP clock keeps it too', () => {
    expect(saved(part('amrap', { intervalSeconds: 60 }, 'athlete', [burpeeClimb], [LAST_ROUND]), { count: 17, moves: [] }))
      .toEqual({ screen: 'score_rounds', reps: { Burpee: 153 } });
  });

  it('an AMRAP scored in rounds keeps its rounds', () => {
    expect(saved(part('amrap', { workSeconds: 720 }, 'athlete', circuit, [ROUNDS]), { count: 5 }))
      .toEqual({ screen: 'score_rounds', reps: { Burpee: 50, 'Air Squat': 75 } });
  });

  it('a fixed EMOM with no score question keeps the interval screen and the work as written', () => {
    expect(saved(part('emom', { intervalSeconds: 60, intervalCount: 10 }, 'board', circuit, [], 10), {}).screen)
      .toBe('intervals');
  });

  it('rounds for time keeps the time screen', () => {
    expect(saved(part('for_time', {}, 'board', circuit, [ask('time', 'What was your time?')], 5), { seconds: 600 }).screen)
      .toBe('score_time');
  });
});
