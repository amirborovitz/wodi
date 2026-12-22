import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { installReplay, restoreOpenAI } from '../../../scripts/aiReplay';
import { boardResults } from './boardResults';
import { applyAnswer, EMPTY_ANSWER, nextQuestion, openSlots, scaledChips, type ChatSlot } from './chatQuestions';
import { substitutedFromName } from '../celebration/movementResolution';
import type { StoryExerciseResult } from '../logging/story/types';
import type { MovementTotal, ParsedWorkout } from '../../types';
import { toLegacyResult } from '../logging/story/legacyResult';
import { buildWorkloadBreakdownFromResults, type ExerciseResult } from '../../services/workloadFromResults';

// Whatever an athlete changes on a movement — another movement, a version of it, another amount —
// is said in the chat and saved as what they did. 2026-12-20: "do we support all?" (owner).
describe('did it differently', () => {
  let workout: ParsedWorkout;
  const load = async (board: string): Promise<StoryExerciseResult[]> => {
    const fixture = JSON.parse(fs.readFileSync(`fixtures/wods/${board}.json`, 'utf8'));
    process.env.OPENAI_API_KEY ||= 'replay-only';
    installReplay(fixture.aiResponses);
    try {
      const { parseWorkoutSession } = await import('../../services/openai');
      workout = await parseWorkoutSession(fixture.rawText);
      return boardResults(workout, { sex: 'male', weightUnit: 'kg' });
    } finally {
      restoreOpenAI();
    }
  };
  const swapOf = (slots: ChatSlot[], movement: string): ChatSlot =>
    slots.find((s) => s.kind === 'swap' && s.id.endsWith(`.swap.${movement}`))!;
  const subOf = (results: StoryExerciseResult[], movement: string) =>
    results.flatMap((r) => r.movementResults ?? []).find((mr) => mr.movement.name.toLowerCase() === movement)?.substitution;

  it('is offered on a part\'s question, and its follow-up is about that part\'s movements', async () => {
    const results = await load('board-amrap-cal-row-gendered');
    const slots = openSlots(results, new Set());
    const question = nextQuestion(slots, results)!;
    const [chip] = scaledChips(slots, question);
    expect(chip.label).toBe('Did it differently?');
    expect(chip.then!.slotIds.every((id) => slots.find((s) => s.id === id)?.kind === 'swap')).toBe(true);
    expect(chip.then!.slotIds.length).toBeGreaterThan(0);
    // Never on its own follow-up.
    expect(scaledChips(slots, chip.then!)).toEqual([]);
  });

  it('a version of the movement keeps what made it theirs', async () => {
    const results = await load('board-amrap-cal-row-gendered');
    const slots = openSlots(results, new Set());
    const box = swapOf(slots, 'box jump');
    const out = applyAnswer(results, box, { id: box.id, ...EMPTY_ANSWER, swapTo: 'Box Jump, 20 in' });
    expect(out.closed).toBe(true);
    expect(subOf(out.results, 'box jump')?.selectedName).toBe('Box Jump, 20 in');
  });

  it('a plain name for a movement is saved by its one name', async () => {
    const results = await load('board-chipper-descending');
    const slots = openSlots(results, new Set());
    const du = slots.find((s) => s.kind === 'swap' && /double/.test(s.id))!;
    const out = applyAnswer(results, du, { id: du.id, ...EMPTY_ANSWER, swapTo: 'singles' });
    expect(subOf(out.results, du.movementNames![0].toLowerCase())?.selectedName).toBe('Single-under');
  });

  it('another amount of the same movement is its number, with no swap arrow', async () => {
    const results = await load('board-chipper-descending');
    const slots = openSlots(results, new Set());
    const burpee = slots.find((s) => s.kind === 'swap' && /burpee/.test(s.id))!;
    const out = applyAnswer(results, burpee, { id: burpee.id, ...EMPTY_ANSWER, swapTo: 'Burpee', swapAmount: 10, swapUnit: 'reps' });
    const sub = subOf(out.results, burpee.movementNames![0].toLowerCase());
    expect(sub?.adjustedValue).toBe(10);
    // Saved as what they did: 10 burpees, under the board's own name.
    const saved = buildWorkloadBreakdownFromResults([toLegacyResult({ ...out.results[0], timeSeconds: 900 })] as unknown as ExerciseResult[], workout, 1);
    expect(saved.movements.find((m) => /burpee/i.test(m.name))?.totalReps).toBe(10);
    const total = { name: 'Burpee', originalMovement: 'Burpees', wasSubstituted: true } as MovementTotal;
    expect(substitutedFromName(total)).toBeUndefined();
    expect(substitutedFromName({ ...total, name: 'Step-up', originalMovement: 'Box Jump' } as MovementTotal)).toBe('Box Jump');
  });
});
