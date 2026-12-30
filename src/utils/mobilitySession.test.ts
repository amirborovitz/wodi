import { describe, expect, it, vi } from 'vitest';
import type { Exercise, WorkoutPartKind } from '../types';

/**
 * "Today's workout was 60 minutes of Yoga" (a real session, 29 Dec 2026) was postered FOR TIME with
 * MY TIME 1:00:00 and earned 160 EP — more than a hard metcon. A session that is only care for the
 * body is mobility: no race, no score, and gentle minutes.
 */
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>();
  return { ...react, useMemo: (build: () => unknown) => build(), useCallback: (fn: unknown) => fn };
});
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'a', sex: 'male', weight: 75 } }) }));

const { useCelebrationData } = await import('../hooks/useCelebrationData');
const { buildPosterWodPages, rowsOf } = await import('../components/celebration/faces/HandwrittenFace/posterData');
const { computeWorkoutEP, metconMinutes } = await import('./xpCalculations');

const part = (partKind: WorkoutPartKind | undefined, over: Partial<Exercise> = {}): Exercise => ({
  id: 'exercise-0', asks: [], isSecondary: true, loggingMode: 'free', name: 'Yoga', partKind, partnerWorkout: false,
  prescription: '60 minutes of Yoga', rawText: '60 minutes of Yoga', type: 'wod', suggestedSets: 1, workDuration: 3600,
  movements: [{ name: 'Yoga', equipment: 'none', implementCount: 1, inputType: 'none', isBodyweight: true, recipePath: '0', time: 3600 }],
  sets: [{ id: 'set-0', setNumber: 1, completed: true, time: 3600 }],
  ...over,
} as Exercise);
const session = (exercises: Exercise[]) => ({
  id: 'x', userId: 'a', title: 'Yoga', type: 'for_time', format: 'for_time', status: 'completed',
  date: new Date('2026-12-29'), createdAt: new Date('2026-12-29'), updatedAt: new Date('2026-12-29'),
  difficultyLevel: 1, duration: 60, durationSeconds: 3600, rawText: 'today’s workout was 60 minutes of Yoga', exercises,
  workloadBreakdown: { grandTotalReps: 0, grandTotalVolume: 0, movements: [{ name: 'Yoga', color: 'magenta', exerciseIndex: 0, totalTime: 3600 }] },
});
const poster = (exercises: Exercise[]) => {
  const data = useCelebrationData('detail', undefined, session(exercises) as never);
  const [wod] = buildPosterWodPages(data);
  return { wod, lines: rowsOf(wod).flatMap((row) => (row.kind === 'line' ? [row.rx] : [])) };
};
const ep = (exercises: Exercise[]): number => computeWorkoutEP(session(exercises) as never, { bodyweight: 75 }).total;

describe('a session that is only care for the body', () => {
  it('wears MOBILITY and says how long, never a race', () => {
    const { wod } = poster([part('cooldown')]);
    expect(wod).toMatchObject({ type: 'MOBILITY', title: 'YOGA', result: { label: 'TIME', value: '60min' } });
  });

  it('says yoga and the hour once', () => {
    expect(poster([part('cooldown')]).lines).toEqual([]);
  });

  it('keeps the rows that say something more', () => {
    const { lines } = poster([part('cooldown', { prescription: '10 Cat Cows\n60 sec Pigeon Pose', rawText: '10 Cat Cows\n60 sec Pigeon Pose' })]);
    expect(lines.join(' ')).toMatch(/Pigeon Pose/);
  });

  it('gives no time when none was told', () => {
    const { wod } = poster([part('warmup', { workDuration: undefined, sets: [{ id: 's', setNumber: 1, completed: true }] })]);
    expect(wod.result).toMatchObject({ label: 'DONE', value: '✓' });
  });

  it('earns gentle minutes: a quarter of the clock', () => {
    // (10 base + 60 × 0.25 × 3 = 45) = 55 × 0.84 for difficulty 1 = 46. It was 160.
    expect(ep([part('cooldown')])).toBe(46);
    expect(metconMinutes(session([part('cooldown')]) as never)).toBe(0);
  });

  it('beside training it changes nothing', () => {
    const metcon = part('metcon', { name: 'Metcon' });
    expect(ep([part('warmup'), metcon])).toBe(160);
    expect(ep([metcon])).toBe(160);
    expect(ep([part(undefined)])).toBe(160);
    expect(metconMinutes(session([metcon]) as never)).toBe(60);
  });
});
