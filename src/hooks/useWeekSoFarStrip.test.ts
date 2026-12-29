import { describe, expect, it } from 'vitest';
import { buildWeekSoFarStrip } from './useWeekSoFarStrip';
import { weekWork, type WeekWorkWorkout } from '../data/weekWork';

const BW = 80;
const work = (ws: WeekWorkWorkout[], history: readonly WeekWorkWorkout[] = ws) => weekWork(ws, { history, bodyweight: BW });
const week = (sessions: number, metconMinutes: number, ws: WeekWorkWorkout[]) =>
  buildWeekSoFarStrip({ sessions, metconMinutes, kcal: 1100, work: work(ws) });
const lift = (name: string, reps: number, weight?: number, extra: object = {}): WeekWorkWorkout =>
  ({ workloadBreakdown: { movements: [{ name, totalReps: reps, ...(weight ? { weight, unit: 'kg' } : {}), ...extra }] } });

// Dec 8 2026, EMOM 20 — the owner's real board.
const emom: WeekWorkWorkout = {
  duration: 23,
  workloadBreakdown: { movements: [
    { name: 'Russian Twist', totalReps: 128 },
    { name: 'Alternating Goblet Lunge', totalReps: 56, weight: 16, unit: 'kg' },
    { name: 'Alternating Dumbbell Hang Clean and Jerk', totalReps: 48, weight: 17.5, unit: 'kg' },
    { name: 'Burpee', totalReps: 48 },
    { name: 'Romanian Deadlift', totalReps: 21, weight: 70, weightProgression: [70, 87.5], unit: 'kg' },
    { name: 'Echo Bike', totalCalories: 48 },
  ] },
};

describe('"This week" on Today', () => {
  it('says the sessions, which kind of strength work led, roughly what it cost, the metcon time and the top strength move', () => {
    const s = week(1, 23, [emom]);
    // Sessions only — a CrossFit class is an hour; the week's total time says nothing (owner, 2026-12-16).
    expect(s.summary).toBe('1 SESSION');
    expect(s.headlineLabel).toBe('Lower body');
    expect(s.segments.map((x) => x.group)).toEqual(['lower', 'core', 'upper']);
    expect(s.segments.reduce((n, x) => n + x.share, 0)).toBeCloseTo(1);
    // A share of the week's muscle work, in whole percents that add up to 100.
    expect(s.segments.every((x) => /^\d+%$/.test(x.amount))).toBe(true);
    expect(s.segments.reduce((n, x) => n + parseInt(x.amount, 10), 0)).toBe(100);
    expect(s.kcal).toBe('~1,100 kcal');
    // The metcons' whole time — the engine can't be split from the moves inside them.
    expect(s.metcon).toBe('23 MIN');
    expect(s.topMove?.measure).toMatch(/@ /);
  });

  it('writes a long week of metcons in hours', () => {
    const s = week(4, 130, [emom]);
    expect([s.summary, s.metcon]).toEqual(['4 SESSIONS', '2H10']);
  });

  it('a bench week and a squat week read differently', () => {
    const fiveByFive = (weight: number) => [{ sets: Array.from({ length: 5 }, () => ({ actualReps: 5, weight })) }];
    const bench = week(1, 40, [{ duration: 40, exercises: fiveByFive(80), workloadBreakdown: { movements: [{ name: 'Bench Press', exerciseIndex: 0, totalReps: 25, weight: 80 }, { name: 'Air Squat', totalReps: 30 }] } }]);
    const squat = week(1, 40, [{ duration: 40, exercises: fiveByFive(100), workloadBreakdown: { movements: [{ name: 'Back Squat', exerciseIndex: 0, totalReps: 25, weight: 100 }, { name: 'Push-up', totalReps: 30 }] } }]);
    expect(bench.headline).toBe('upper');
    expect(squat.headline).toBe('lower');
    expect(squat.topMove).toEqual({ name: 'Back Squat', measure: '5×5 @ 100 kg' });
  });

  // 30 Dec 2026: 10 with the empty bar, then 8-8-6-6-4-4 from 70 to 100, read "2×23 @ 100 kg" — the
  // start and the finish were counted as two sets.
  it('a lift whose sets differ says its reps and its top weight, never made-up sets', () => {
    const squat = (sets: { actualReps: number; weight?: number }[], weightProgression?: number[]) => week(1, 0, [{
      duration: 20, exercises: [{ sets }],
      workloadBreakdown: { movements: [{ name: 'Back Squat', exerciseIndex: 0, totalReps: sets.reduce((n, x) => n + x.actualReps, 0), weight: 100, weightProgression }] },
    }]).topMove?.measure;
    const reps = [10, 8, 8, 6, 6, 4, 4];
    expect(squat(reps.map((actualReps, i) => ({ actualReps, weight: i === 1 ? 70 : i === 6 ? 100 : undefined })), [70, 100])).toBe('46 reps · top 100 kg');
    // One weight, after an empty bar: not all of the reps were at it.
    expect(squat(reps.map((actualReps, i) => ({ actualReps, weight: i > 0 ? 100 : undefined })))).toBe('46 reps · top 100 kg');
    // The same reps every set, climbing.
    expect(squat([70, 80, 90, 95, 100].map((weight) => ({ actualReps: 5, weight })), [70, 80, 90, 95, 100])).toBe('5×5 · top 100 kg');
  });

  it('a bike-only week shows the top move, no headline and no bar', () => {
    const s = week(1, 30, [{ duration: 30, workloadBreakdown: { movements: [{ name: 'Echo Bike', totalCalories: 120 }] } }]);
    expect([s.headline, s.segments]).toEqual([null, []]);
    expect(s.metcon).toBe('30 MIN');
    expect(s.topMove).toEqual({ name: 'Echo Bike', measure: '120 cal' });
  });

  it('one strength kind is one solid bar', () => {
    const s = week(1, 0, [{ duration: 20, workloadBreakdown: { movements: [{ name: 'Deadlift', totalReps: 25, weight: 120 }] } }]);
    expect(s.segments.map((x) => [x.group, x.amount])).toEqual([['lower', '90%'], ['core', '10%']]);
    expect(s.metcon).toBeNull();
  });

  it('a week with no metcon has no cardio', () => {
    expect([week(2, 0, []).summary, week(2, 0, []).metcon]).toEqual(['2 SESSIONS', null]);
  });
});

describe('weekWork — what the muscles did, not how long it took', () => {
  it('a heavy rep counts far more than a light one: 25 reps at 80% beat 50 at 40%, same kilos', () => {
    const history = [lift('Back Squat', 1, 150)];
    const heavy = work([lift('Back Squat', 25, 120)], history).points.lower;
    const light = work([lift('Back Squat', 50, 60)], history).points.lower;
    expect(heavy).toBeGreaterThan(light * 1.5);
  });

  it('heavy is against YOUR best: the same 80 kg counts more for someone whose best is 100 than 180', () => {
    const near = work([lift('Deadlift', 10, 80)], [lift('Deadlift', 1, 100)]).points.lower;
    const far = work([lift('Deadlift', 10, 80)], [lift('Deadlift', 1, 180)]).points.lower;
    expect(near).toBeGreaterThan(far);
  });

  it('with no history, a typical best for your body weight stands in — a light weight never reads as your max', () => {
    const light = work([lift('Back Squat', 20, 20)], []).points.lower;
    const heavy = work([lift('Back Squat', 20, 100)], []).points.lower;
    expect(heavy).toBeGreaterThan(light * 3);
  });

  it('a heavy lift outweighs many light bodyweight reps of the same pattern', () => {
    const squats = work([lift('Back Squat', 25, 100)], [lift('Back Squat', 1, 120)]).points.lower;
    const air = work([lift('Air Squat', 50)]).points.lower;
    expect(squats).toBeGreaterThan(air);
  });

  it('a pair of dumbbells is both of them', () => {
    const one = work([lift('Dumbbell Thruster', 20, 15)], []).points.upper;
    const two = work([lift('Dumbbell Thruster', 20, 15, { implementCount: 2 })], []).points.upper;
    expect(two).toBeGreaterThan(one);
  });

  it('direct core work is core; a squat only braces it', () => {
    const situps = work([lift('Sit-up', 50)]).points;
    const squat = work([lift('Back Squat', 25, 100)], [lift('Back Squat', 1, 120)]).points;
    expect(situps.core / (situps.lower + situps.upper + situps.core)).toBe(1);
    expect(squat.core / (squat.lower + squat.upper + squat.core)).toBeLessThan(0.2);
  });

  it('the bike, the rower and the run add nothing to the muscle split — they are metcon time', () => {
    expect(work([{ workloadBreakdown: { movements: [{ name: 'Echo Bike', totalCalories: 120 }, { name: 'Run', totalDistance: 5000 }] } }]).points)
      .toEqual({ lower: 0, upper: 0, core: 0 });
  });

  it('an upper-body week reads Upper, a lower-body week reads Lower', () => {
    expect(week(1, 0, [lift('Bench Press', 25, 80), lift('Strict Pull-up', 30)]).headline).toBe('upper');
    expect(week(1, 0, [lift('Deadlift', 25, 120), lift('Walking Lunge', 40)]).headline).toBe('lower');
  });

  it('a movement the registry can\'t place adds nothing', () => {
    expect(work([lift('Zorbonic Flail', 50)]).points).toEqual({ lower: 0, upper: 0, core: 0 });
  });

  it('the top move is a strength move even when the bike took longer', () => {
    expect(work([emom]).top?.name).not.toBe('Echo Bike');
  });
});

describe('"This week" top move', () => {
  it('uses the poster\'s short names', () => {
    expect(week(1, 23, [emom]).topMove?.name).toMatch(/\bDB\b/);
  });
});
