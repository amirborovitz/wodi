import { describe, expect, it } from 'vitest';
import { recipeToParsedWorkout } from './toParsedWorkout';
import type { PartRecipe } from './types';
import { ATHLETE, asWritten, logAsWritten } from '../../../scripts/lib/asWritten';
import { buildPosterSnapshot } from '../../../scripts/lib/posterSnapshot';
import { EMPTY_ANSWER } from '../../components/tellWodi/chatQuestions';
import { buildSavedWorkoutTotals, buildWorkoutDocument, sessionPartnerScope } from '../savedWorkout';

/**
 * A range ("16-20 swings") has no exact total, but the weight the athlete typed is still theirs.
 * It was dropped with the total, and the poster printed the board's Rx in its place (1 Jan 2027).
 */
const range = (name: string, equipment: string, more: object = {}): object => (
  { movement: { name, kind: 'reps', amount: { low: 12, high: 16 }, equipment, ...more } }
);

function saved() {
  const parsed = recipeToParsedWorkout({
    title: 'Metcon', kind: 'metcon', prescription: 'as written', totals: [], result: null,
    logging: { mode: 'emom', intervalSeconds: 60, intervalCount: 18 },
    recipe: { repeat: 6, repeatBy: 'board', items: [
      range('Kettlebell Swing', 'kettlebell', { load: { women: 24, men: 32, unit: 'kg' } }),
      range('Goblet Squat', 'kettlebell'),
      range('Echo Bike', 'none', { kind: 'calories' }),
    ] },
    asks: ['Kettlebell Swing', 'Goblet Squat'].map((name) => ({ type: 'weight', covers: [name], optional: false, question: 'Weight?' })),
  } as unknown as PartRecipe, 'text');
  const results = logAsWritten(parsed, undefined, (slot) => (slot.kind === 'weight'
    ? { id: slot.id, ...EMPTY_ANSWER, weight: /swing/i.test(slot.subject) ? 28 : 20 }
    : asWritten(slot)));
  const scope = sessionPartnerScope(parsed);
  const doc = buildWorkoutDocument(parsed, buildSavedWorkoutTotals(parsed, results, scope.partnerFactor, ATHLETE.sex), scope, { userId: 'a', date: new Date('2026-12-29') });
  const { posterRows } = buildPosterSnapshot({ title: doc.title, exercises: doc.exercises, workloadBreakdown: doc.workloadBreakdown }).snapshot;
  const rows = (posterRows.reward?.length ? posterRows.reward : posterRows.pages[0]).flatMap((r) => (r.kind === 'line' ? [`${r.rx} | ${r.mine}`] : []));
  return { doc, rows };
}

describe('a weight typed for a movement the board gives a range of', () => {
  it('is on the poster, never replaced by the board\'s', () => {
    const { rows } = saved();
    expect(rows[0]).toMatch(/Swing.*\| 28 ?kg$/);
    expect(rows[1]).toMatch(/Goblet Squat.*\| 20 ?kg$/);
  });

  it('is kept without guessing a total', () => {
    const { doc } = saved();
    expect(doc.workloadBreakdown.movements.find((m) => /Swing/.test(m.name))).toMatchObject({ weight: 28 });
    expect(doc.workloadBreakdown.movements.some((m) => m.totalReps != null)).toBe(false);
    expect(doc.workloadBreakdown.grandTotalVolume).toBe(0);
  });

  it('a range of calories says calories', () => {
    expect(saved().rows[2]).toMatch(/^12-16 cal Echo Bike/i);
  });
});
