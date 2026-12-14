import { describe, expect, it } from 'vitest';
import { buildWeekSoFarStrip } from './useWeekSoFarStrip';
import { weekWork, type WeekWorkWorkout } from '../data/weekWork';

const week = (sessions: number, moveMinutes: number, ws: WeekWorkWorkout[]) =>
  buildWeekSoFarStrip({ sessions, moveMinutes, kcal: 1100, work: weekWork(ws) });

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
  it('says the time and sessions, which kind of strength work led, roughly what it cost and the top strength move', () => {
    const s = week(1, 23, [emom]);
    expect(s.summary).toBe('23 MIN · 1 SESSION');
    expect(s.headlineLabel).toBe('Lower body');
    expect(s.segments.map((x) => x.group)).toEqual(['lower', 'core', 'upper']);
    expect(s.segments.reduce((n, x) => n + x.share, 0)).toBeCloseTo(1);
    expect(s.kcal).toBe('~1,100 kcal');
    expect(s.engineMinutes).toBeGreaterThan(0);
    expect(s.topMove?.measure).toMatch(/@ /);
  });

  it('writes long weeks in hours', () => {
    expect(week(4, 130, [emom]).summary).toBe('2H10 · 4 SESSIONS');
  });

  it('a bench week and a squat week read differently', () => {
    const bench = week(1, 40, [{ duration: 40, workloadBreakdown: { movements: [{ name: 'Bench Press', totalReps: 25, weight: 80, weightProgression: [80, 80, 80, 80, 80] }, { name: 'Air Squat', totalReps: 30 }] } }]);
    const squat = week(1, 40, [{ duration: 40, workloadBreakdown: { movements: [{ name: 'Back Squat', totalReps: 25, weight: 100, weightProgression: [100, 100, 100, 100, 100] }, { name: 'Push-up', totalReps: 30 }] } }]);
    expect(bench.headline).toBe('upper');
    expect(squat.headline).toBe('lower');
    expect(squat.topMove).toEqual({ name: 'Back Squat', measure: '5×5 @ 100 kg' });
  });

  it('a cardio-only week shows the top move, no headline and no bar', () => {
    const s = week(1, 30, [{ duration: 30, workloadBreakdown: { movements: [{ name: 'Echo Bike', totalCalories: 120 }] } }]);
    expect([s.headline, s.segments]).toEqual([null, []]);
    expect(s.engineMinutes).toBe(30);
    expect(s.topMove).toEqual({ name: 'Echo Bike', measure: '120 cal' });
  });

  it('one strength kind is one solid bar', () => {
    const s = week(1, 20, [{ duration: 20, workloadBreakdown: { movements: [{ name: 'Deadlift', totalReps: 25, weight: 120 }] } }]);
    expect(s.segments).toEqual([{ group: 'lower', label: 'Lower', share: 1 }]);
    expect(s.engineMinutes).toBeNull();
  });

  it('leads with sessions alone when no workout logged a time', () => {
    expect(week(2, 0, []).summary).toBe('2 SESSIONS');
  });
});

describe('weekWork — time, not reps', () => {
  it('shares the workout\'s own clock out between its movements', () => {
    const { minutes } = weekWork([emom]);
    const total = minutes.engine + minutes.lower + minutes.upper + minutes.core;
    expect(total).toBeCloseTo(23);
  });

  it('full-body lifts count half Lower, half Upper', () => {
    const { minutes } = weekWork([{ duration: 10, workloadBreakdown: { movements: [{ name: 'Thruster', totalReps: 50, weight: 40 }] } }]);
    expect(minutes.lower).toBeCloseTo(5);
    expect(minutes.upper).toBeCloseTo(5);
  });

  it('a movement the registry can\'t place adds nothing and takes no share of the clock', () => {
    const { minutes } = weekWork([{ duration: 10, workloadBreakdown: { movements: [{ name: 'Zorbonic Flail', totalReps: 50 }, { name: 'Sit-up', totalReps: 50 }] } }]);
    expect(minutes.core).toBeCloseTo(10);
  });

  it('the top move is a strength move even when the bike took longer', () => {
    expect(weekWork([emom]).top?.name).not.toBe('Echo Bike');
  });
});

describe('"This week" top move', () => {
  it('uses the poster\'s short names', () => {
    expect(week(1, 23, [emom]).topMove?.name).toMatch(/\bDB\b/);
  });
});
