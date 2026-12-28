import { describe, it, expect } from 'vitest';
import { buildRecaps, todayWindowStart } from './useRecapData';
import type { WorkoutWithStats } from './useWorkouts';
import type { MovementTotal } from '../types';

// Today does not load the athlete's whole history: it loads the workouts SAVED since the
// window start. This pins that everything Today shows from them — last week's, last month's
// and last season's recap, and the week-so-far strip — comes out exactly as it does from
// the whole history — but for the strip's Lower / Upper / Core split, which weighs each rep
// against the heaviest lift IN THE WINDOW, not the heaviest ever (owner, 2026-12-27).

function workout(id: string, saved: Date, movements: MovementTotal[], sourceDate?: string): WorkoutWithStats {
  return {
    id,
    userId: 'u1',
    date: saved,
    ...(sourceDate ? { sourceDate } : {}),
    title: 'WOD',
    type: 'metcon',
    exercises: [],
    totalReps: 0,
    totalVolume: 0,
    duration: 40,
    workloadBreakdown: { movements, grandTotalReps: 0, grandTotalVolume: 0 },
  } as unknown as WorkoutWithStats;
}

/** Fourteen months of training, two sessions a week, with the heaviest deadlift long ago. */
function history(): WorkoutWithStats[] {
  const out: WorkoutWithStats[] = [];
  const start = new Date(2025, 9, 1);
  for (let i = 0; i < 120; i++) {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i * 3.5);
    out.push(workout(`w${i}`, day, [
      { name: 'Deadlift', totalReps: 25, weight: i === 4 ? 200 : 100 + (i % 5) * 5, unit: 'kg' },
      { name: 'Pull-Up', totalReps: 40 },
      { name: 'Row', totalCalories: 30 },
      { name: 'Wall Ball', totalReps: 60, weight: 9, unit: 'kg' },
    ]));
  }
  // Saved a week late: trained on the Sunday, photographed the next Sunday.
  out.push(workout('late', new Date(2026, 10, 30), [{ name: 'Thruster', totalReps: 45, weight: 43, unit: 'kg' }], '2026-11-23'));
  return out;
}

const NOWS = [
  new Date(2026, 11, 27),       // late in a quarter
  new Date(2026, 9, 1, 9),      // the first morning of a quarter
  new Date(2027, 0, 1, 9),      // a new year
  new Date(2026, 10, 30, 18),   // a Monday, the day the late board was saved
  new Date(2026, 6, 15),        // mid quarter
];

describe("Today's window", () => {
  for (const now of NOWS) {
    it(`shows the same recaps and week as the whole history (${now.toDateString()})`, () => {
      const all = history().filter((w) => w.date <= now);
      const since = todayWindowStart(now);
      const recent = all.filter((w) => w.date >= since);
      expect(recent.length).toBeLessThan(all.length);

      const full = buildRecaps(all, now, 80);
      const today = buildRecaps(recent, now, 80);
      expect(today.weekRecap).toEqual(full.weekRecap);
      expect(today.monthRecap).toEqual(full.monthRecap);
      expect(today.seasonRecap).toEqual(full.seasonRecap);
      expect(today.newRecapIds).toEqual(full.newRecapIds);
      expect(today.weekSoFar && { ...today.weekSoFar, work: null }).toEqual(full.weekSoFar && { ...full.weekSoFar, work: null });
      expect(today.weekSoFar?.work.top).toEqual(full.weekSoFar?.work.top);
    });
  }
});

describe("Today's week strip", () => {
  it('weighs a rep against the heaviest lift since the window began, not one from long before', () => {
    const now = new Date(2026, 11, 27);
    const thisWeek = workout('now', new Date(2026, 11, 22), [{ name: 'Deadlift', totalReps: 25, weight: 120, unit: 'kg' }]);
    const longAgo = workout('old', new Date(2026, 0, 10), [{ name: 'Deadlift', totalReps: 5, weight: 220, unit: 'kg' }]);
    const recent = workout('recent', new Date(2026, 9, 10), [{ name: 'Deadlift', totalReps: 5, weight: 150, unit: 'kg' }]);

    const inWindow = [thisWeek, longAgo, recent].filter((w) => w.date >= todayWindowStart(now));
    const lower = buildRecaps(inWindow, now, 80).weekSoFar?.work.points.lower ?? 0;
    const withoutOld = buildRecaps([thisWeek, recent], now, 80).weekSoFar?.work.points.lower ?? 0;
    expect(inWindow.map((w) => w.id)).toEqual(['now', 'recent']);
    expect(lower).toBe(withoutOld);
  });
});
