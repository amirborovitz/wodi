import { describe, expect, it } from 'vitest';
import type { ParsedWorkout, Workout } from '../types';
import { createBlankResult } from '../components/logging/story/types';
import { fillRounds } from '../components/logging/story/ScoreInputs';
import { toLegacyResult } from '../components/logging/story/legacyResult';
import { buildSavedExercises } from './buildSavedExercises';
import { buildWorkloadBreakdownFromResults } from './workloadFromResults';
import { removeUndefined } from '../utils/firestoreUtils';
import { workoutToParsedWorkout } from '../utils/workoutToParsed';
import { restoreStoryResults } from '../utils/restoreStoryResults';

// The 25 Nov 2026 board: five 1:00 windows of 7 deadlifts, 7 front squats, then max box jumps.
// The score is the box jumps. An edit reopened it and the athlete said "8 a round" — the saved
// total came back 2: the count was restored twice, once as the rounds and once onto the box-jump
// row (8 ÷ 5 → 2), and the stale copy on the row won the save.
const text = '[01:00 min AMRAP, 01:00 min REST] x 5 rounds:\n7 Deadlift\n7 Front Squat\nMax Box Jump';

function board(): ParsedWorkout {
  return {
    title: '01:00 AMRAP / 01:00 Rest x 5', type: 'amrap', format: 'amrap_intervals', scoreType: 'reps',
    rawText: text,
    exercises: [{
      name: '01:00 AMRAP / 01:00 Rest x 5', type: 'wod', loggingMode: 'amrap_intervals', scoreType: 'reps',
      prescription: text, rawText: text, suggestedSets: 5, intervalCount: 5, workDuration: 60, restDuration: 60,
      movements: [
        { name: 'Deadlift', reps: 7, inputType: 'weight', equipment: 'barbell', rxWeights: { male: 60, female: 40, unit: 'kg' } },
        { name: 'Front Squat', reps: 7, inputType: 'weight', equipment: 'barbell', rxWeights: { male: 60, female: 40, unit: 'kg' } },
        { name: 'Box Jump', inputType: 'none', isBodyweight: true, isMaxReps: true, maxMetric: 'reps' },
      ],
    }],
  };
}

function save(results: ReturnType<typeof toLegacyResult>[], parsed: ParsedWorkout): Workout {
  const { builtExercises } = buildSavedExercises(results);
  const workout: Workout = {
    id: 'bj', userId: 'test', title: parsed.title ?? '', type: 'amrap', status: 'completed',
    date: new Date('2026-11-25'), createdAt: new Date('2026-11-25'), updatedAt: new Date('2026-11-25'),
    format: 'amrap_intervals', rawText: text,
    exercises: builtExercises,
    workloadBreakdown: buildWorkloadBreakdownFromResults(results, parsed, 1),
  };
  return structuredClone(removeUndefined(workout));
}

const boxJumps = (w: Workout): number | undefined =>
  w.workloadBreakdown!.movements.find((m) => m.name === 'Box Jump')?.totalReps;

describe('an open count is what was earned round by round', () => {
  it('a stale number on the box-jump row never replaces it (25 Nov: 8 a round saved as 2)', () => {
    const parsed = board();
    const results = parsed.exercises.map((ex, i) => createBlankResult(ex, i, ex.loggingMode!, 'male', 5, false));
    Object.assign(results[0], fillRounds(8, 5));
    results[0].movementResults = results[0].movementResults!.map((mr) => (
      mr.movement.name === 'Box Jump' ? { ...mr, reps: 2 } : mr
    ));
    expect(boxJumps(save(results.map(toLegacyResult), parsed))).toBe(40);
  });
});

describe('an open count survives an edit', () => {
  it('"roughly 8 a round" saves 40 box jumps, first time and after every edit', () => {
    const parsed = board();
    const fresh = parsed.exercises.map((ex, i) => createBlankResult(ex, i, ex.loggingMode!, 'male', 5, false));
    expect(fresh[0].kind).toBe('score_open_reps');
    Object.assign(fresh[0], fillRounds(8, 5));
    const first = save(fresh.map(toLegacyResult), parsed);
    expect(boxJumps(first)).toBe(40);

    // Reopen and save untouched: nothing may drift.
    const reopened = workoutToParsedWorkout(first);
    const again = save(restoreStoryResults(first, reopened, 'male').map(toLegacyResult), reopened);
    expect(boxJumps(again)).toBe(40);

    // Reopen and change the answer: the new answer is the total, not an old copy of the count.
    const restored = restoreStoryResults(again, workoutToParsedWorkout(again), 'male');
    Object.assign(restored[0], fillRounds(10, 5));
    const edited = save(restored.map(toLegacyResult), workoutToParsedWorkout(again));
    expect(boxJumps(edited)).toBe(50);
  });
});
