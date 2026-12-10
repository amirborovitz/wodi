import { describe, expect, it } from 'vitest';
import { buildWeekSoFarStrip } from './useWeekSoFarStrip';
import { weekWork, type WeekWorkWorkout } from '../data/weekWork';

const week = (sessions: number, moveMinutes: number, ws: WeekWorkWorkout[]) =>
  buildWeekSoFarStrip({ sessions, moveMinutes, work: weekWork(ws) });

// Dec 8 2026, EMOM 20 — the owner's real board.
const emom: WeekWorkWorkout = {
  duration: 23,
  exercises: [
    { type: 'strength', loggingMode: 'strength' },
    { type: 'wod', loggingMode: 'emom', workDuration: 1200, restDuration: 10, intervalCount: 20, intervalSeconds: 60, intervalRestSeconds: 10 },
  ],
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
  it('says the time and sessions, which kind of strength work led, the Metcon minutes and the top strength move', () => {
    const s = week(1, 23, [emom]);
    expect(s.summary).toBe('23 MIN · 1 SESSION');
    expect(s.headlineLabel).toBe('Lower body');
    expect(s.segments.map((x) => x.group)).toEqual(['lower', 'core', 'upper']);
    expect(s.segments.reduce((n, x) => n + x.share, 0)).toBeCloseTo(1);
    // The whole EMOM — 20 one-minute windows with 10 s between them — not the 6 minutes its
    // bike and burpees got when the clock was shared out by rough times per move.
    expect(s.metconMinutes).toBe(23);
    expect(s.topMove?.measure).toMatch(/@ /);
  });

  it('writes long weeks in hours', () => {
    expect(week(4, 130, [emom]).summary).toBe('2 H 10 · 4 SESSIONS');
  });

  it('a bench week and a squat week read differently', () => {
    const bench = week(1, 40, [{ duration: 40, workloadBreakdown: { movements: [{ name: 'Bench Press', totalReps: 25, weight: 80, weightProgression: [80, 80, 80, 80, 80] }, { name: 'Air Squat', totalReps: 30 }] } }]);
    const squat = week(1, 40, [{ duration: 40, workloadBreakdown: { movements: [{ name: 'Back Squat', totalReps: 25, weight: 100, weightProgression: [100, 100, 100, 100, 100] }, { name: 'Push-up', totalReps: 30 }] } }]);
    expect(bench.headline).toBe('upper');
    expect(squat.headline).toBe('lower');
    expect(squat.topMove).toEqual({ name: 'Back Squat', measure: '5×5 @ 100 kg' });
  });

  it('a cardio-only week shows the Metcon line and the top move, no headline and no bar', () => {
    const s = week(1, 30, [{ duration: 30, exercises: [{ type: 'cardio' }], workloadBreakdown: { movements: [{ name: 'Echo Bike', totalCalories: 120 }] } }]);
    expect([s.headline, s.segments]).toEqual([null, []]);
    expect(s.metconMinutes).toBe(30);
    expect(s.topMove).toEqual({ name: 'Echo Bike', measure: '120 cal' });
  });

  it('a week with no metcon has no Metcon line, and one strength kind is one solid bar', () => {
    const s = week(1, 20, [{ duration: 20, exercises: [{ type: 'strength' }], workloadBreakdown: { movements: [{ name: 'Deadlift', totalReps: 25, weight: 120 }] } }]);
    expect(s.metconMinutes).toBeNull();
    expect(s.segments).toEqual([{ group: 'lower', label: 'Lower', share: 1 }]);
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

describe('weekWork — Metcon minutes are each metcon part\'s own clock', () => {
  it('a for-time part counts the athlete\'s finish', () => {
    const w: WeekWorkWorkout = { duration: 30, exercises: [{ type: 'strength' }, { type: 'wod', loggingMode: 'for_time', sets: [{ id: 's', setNumber: 1, completed: true, time: 840 }] }] };
    expect(weekWork([w]).metconMinutes).toBeCloseTo(14);
  });

  it('a strength part on a clock stays strength', () => {
    const w: WeekWorkWorkout = { duration: 26, exercises: [
      { type: 'strength', workDuration: 720, intervalCount: 8, intervalSeconds: 90 },
      { type: 'wod', loggingMode: 'amrap', workDuration: 840 },
    ] };
    expect(weekWork([w]).metconMinutes).toBeCloseTo(14);
  });

  it('a workout that is all metcon is metcon for its whole time, even a part saved without a clock', () => {
    expect(weekWork([{ duration: 24, exercises: [{ type: 'wod', loggingMode: 'for_time' }] }]).metconMinutes).toBe(24);
  });

  it('adds up across the week', () => {
    expect(weekWork([emom, { duration: 18, exercises: [{ type: 'wod', loggingMode: 'amrap', workDuration: 1080 }] }]).metconMinutes).toBeCloseTo(1390 / 60 + 18);
  });
});
