import { describe, expect, it } from 'vitest';
import { recipeToParsedWorkout } from './toParsedWorkout';
import type { PartRecipe } from './types';
import { ATHLETE, asWritten, logAsWritten } from '../../../scripts/lib/asWritten';
import { buildPosterSnapshot } from '../../../scripts/lib/posterSnapshot';
import { EMPTY_ANSWER } from '../../components/tellWodi/chatQuestions';
import { buildSavedWorkoutTotals, buildWorkoutDocument, sessionPartnerScope } from '../savedWorkout';
import type { Exercise } from '../../types';

/**
 * The board says "20-24", the athlete says 22: the poster says both — the board's range, and 22 on
 * a small tag (owner, 1 Jan 2027).
 */

interface Told { count?: number; counts?: number[]; perSide?: boolean; stations?: boolean; minutes?: number; mode?: PartRecipe['logging']['mode'] }

const swingRow = ({ count, counts, perSide, stations, minutes, mode = 'emom' }: Told, edit: (exercise: Exercise) => Exercise = (e) => e): string => {
  const swing = { movement: { name: 'Russian Twist', kind: 'reps', amount: { low: 20, high: 24 }, equipment: 'none', ...(perSide ? { perSide } : {}) } };
  const burpee = { movement: { name: 'Burpee', kind: 'reps', amount: { value: 5 }, equipment: 'none' } };
  const station = (label: string, item: object): object => ({ block: { repeat: 1, repeatBy: 'board', label, items: [item] } });
  const parsed = recipeToParsedWorkout({
    title: 'Metcon', kind: 'metcon', prescription: 'as written', totals: [], result: null,
    logging: { mode, ...(mode === 'emom' ? { intervalSeconds: 60, intervalCount: minutes ?? (stations ? 8 : 4) } : {}) },
    recipe: { repeat: 4, repeatBy: 'board', items: stations ? [station('1', swing), station('2', burpee)] : [swing, burpee] },
    asks: count == null ? [] : [{ type: 'count', covers: ['Russian Twist'], optional: false, question: 'How many?', per: 'round' }],
  } as unknown as PartRecipe, 'text');
  const results = logAsWritten(parsed, undefined, (slot) => (slot.kind === 'count' && count != null
    ? { id: slot.id, ...EMPTY_ANSWER, count, ...(counts ? { counts } : {}) }
    : asWritten(slot)));
  const scope = sessionPartnerScope(parsed);
  const doc = buildWorkoutDocument(parsed, buildSavedWorkoutTotals(parsed, results, scope.partnerFactor, ATHLETE.sex), scope, { userId: 'a', date: new Date('2026-12-29') });
  const { posterRows } = buildPosterSnapshot({ title: doc.title, exercises: doc.exercises.map(edit), workloadBreakdown: doc.workloadBreakdown }).snapshot;
  const row = (posterRows.reward ?? posterRows.pages[0]).find((r) => r.kind === 'line' && /Twist/.test(r.rx));
  return row?.kind === 'line' ? `${row.rx}${row.did != null ? ` ✓${row.did}` : ''} | ${row.total ?? ''}` : 'no row';
};

describe('a range on the board, and the number the athlete gave', () => {
  it.each(['emom', 'sets', 'for_time', 'strength'] as const)('%s: shows the range and their 22', (mode) => {
    expect(swingRow({ count: 22, mode })).toMatch(/20-24 Russian Twists? ✓22 \| 88 total$/);
  });

  it('a count outside the range is still what they did', () => {
    expect(swingRow({ count: 18 })).toMatch(/^20-24 .* ✓18 /);
  });

  it('per side shows one side, as the board wrote it', () => {
    expect(swingRow({ count: 22, perSide: true })).toMatch(/^20-24 .* ✓22 \| 176 total$/);
  });

  it('a station shows it too', () => {
    expect(swingRow({ count: 22, stations: true })).toMatch(/^20-24 .* ✓22 \| 88 total$/);
  });

  it('a rotation with a movement each minute counts rounds, not minutes', () => {
    // The Endurance EMOM of 29 Dec 2026: every minute the next movement, so minutes ≠ rounds.
    expect(swingRow({ count: 22, minutes: 8 })).toMatch(/^20-24 .* ✓22 \| 88 total$/);
  });

  it('no answer keeps the range, and never calls it a max', () => {
    expect(swingRow({})).toMatch(/^20-24 [^✓]*$/);
    expect(swingRow({ stations: true })).toMatch(/^20-24 /);
  });

  it('rounds that differed keep the range — an average is a number nobody did', () => {
    expect(swingRow({ count: 22, counts: [24, 22, 20, 22] })).toMatch(/^20-24 [^✓]* \| 88 total$/);
  });

  it('a part saved before the recipe reader keeps the range: its total came from the middle of it', () => {
    const old = (e: Exercise): Exercise => ({ ...e, movements: e.movements?.map((m) => ({ ...m, recipePath: undefined })), sections: undefined });
    expect(swingRow({ count: 22 }, old)).toMatch(/^20-24 [^✓]*$/);
  });
});
