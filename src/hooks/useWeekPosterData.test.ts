import { describe, it, expect } from 'vitest';
import { buildRecaps } from './useRecapData';
import { buildWeekPosterData } from './useWeekPosterData';
import type { MovementTotal } from '../types';
import type { WorkoutWithStats } from './useWorkouts';

// The week the recap builder treats as the last COMPLETED one, given NOW below.
const IN_WEEK = new Date(2026, 6, 8);
const NOW = new Date(2026, 6, 15);

function workout(id: string, movements: MovementTotal[]): WorkoutWithStats {
  return {
    id,
    userId: 'u1',
    date: IN_WEEK,
    title: 'WOD',
    type: 'metcon',
    exercises: [],
    totalReps: 0,
    totalVolume: 0,
    duration: 40,
    workloadBreakdown: { movements, grandTotalReps: 0, grandTotalVolume: 0 },
  } as unknown as WorkoutWithStats;
}

function week(ws: WorkoutWithStats[]) {
  const recap = buildRecaps(ws, NOW).recaps.find(r => r.scope === 'week');
  if (!recap) throw new Error('expected a week recap');
  return buildWeekPosterData(recap);
}

describe('useWeekPosterData — the board keeps the week honest in both directions', () => {
  it('leads with loaded work rather than the movement with the most reps', () => {
    const poster = week([
      workout('a', [
        { name: 'Step-up', totalReps: 150 },
        { name: 'Barbell Clean', totalReps: 96 },
      ]),
    ]);
    expect(poster.moves.map(m => m.name)).toEqual(['Barbell Clean', 'Step-up']);
  });

  it('reserves the last row for bodyweight work a full board would have dropped', () => {
    // Loaded movements fill the board on their own, and a 74-rep squat would
    // otherwise take the slot from 150 step-ups — the biggest thing in the week
    // disappearing off its own poster.
    const poster = week([
      workout('a', [
        { name: 'Russian Kettlebell Swing', totalReps: 170 },
        { name: 'Dumbbell Row', totalReps: 100 },
        { name: 'Barbell Clean', totalReps: 96 },
        { name: 'Back Squat', totalReps: 74 },
        { name: 'Step-up', totalReps: 150 },
      ]),
    ]);
    expect(poster.moves.map(m => m.name)).toEqual([
      'Kettlebell Swing', 'Dumbbell Row', 'Step-up',
    ]);
  });

  it('does not spend the reserved row when bodyweight work already made the board', () => {
    const poster = week([
      workout('a', [
        { name: 'Barbell Clean', totalReps: 96 },
        { name: 'Deadlift', totalReps: 80 },
        { name: 'Step-up', totalReps: 150 },
      ]),
    ]);
    // The bodyweight row survives on merit: nothing was crowded out, so nothing is
    // swapped, and the two loaded rows rank against each other on reps.
    expect(poster.moves.map(m => m.name)).toEqual([
      'Barbell Clean', 'Barbell Deadlift', 'Step-up',
    ]);
  });

  it('fills the board with conditioning when there is no featured work above it', () => {
    const poster = week([
      workout('a', [
        { name: 'Burpee', totalReps: 120 },
        { name: 'Double Under', totalReps: 400 },
      ]),
    ]);
    expect(poster.moves.length).toBeGreaterThan(0);
  });
});

describe('useWeekPosterData — one tile per machine', () => {
  it('puts a bike ridden in metres and in calories in ONE tile, both figures, the whole week counted', () => {
    const poster = week([
      workout('a', [{ name: 'Echo Bike', totalDistance: 3000 }]),
      workout('b', [{ name: 'Echo Bike', totalDistance: 2100 }]),
      workout('c', [{ name: 'Echo Bike', totalCalories: 400 }]),
    ]);
    expect(poster.tiles).toEqual([
      { parts: [{ value: '5.1', unit: 'KM' }, { value: '400', unit: 'CAL' }], source: 'ECHO BIKE · 3 SESSIONS' },
    ]);
  });

  it('counts a workout that rode the bike both ways as one session', () => {
    const poster = week([
      workout('a', [{ name: 'Echo Bike', totalDistance: 3000 }, { name: 'Echo Bike', totalCalories: 50 }]),
      workout('b', [{ name: 'Echo Bike', totalCalories: 60 }]),
    ]);
    expect(poster.tiles[0].source).toBe('ECHO BIKE · 2 SESSIONS');
  });

  it('gives a machine measured one way a plain tile', () => {
    const poster = week([
      workout('a', [{ name: 'Row', totalDistance: 6000 }]),
      workout('b', [{ name: 'Echo Bike', totalCalories: 80 }]),
    ]);
    expect(poster.tiles).toEqual([
      { parts: [{ value: '6.0', unit: 'KM' }], source: 'ROW' },
      { parts: [{ value: '80', unit: 'CAL' }], source: 'ECHO BIKE' },
    ]);
  });
});

describe('useWeekPosterData — the board says why it is in that order', () => {
  it('marks lifted and bodyweight rows, lifted first, so 70 swings above 204 lunges reads as a rule', () => {
    const poster = week([
      workout('a', [
        { name: 'Dumbbell Snatch', totalReps: 240 },
        { name: 'Russian Kettlebell Swing', totalReps: 70 },
        { name: 'Walking Lunge', totalReps: 204 },
      ]),
    ]);
    expect(poster.moves.map(m => [m.reps, m.weighted])).toEqual([[240, true], [70, true], [204, false]]);
  });

  it('carries the body the week worked, and none when nothing resolved', () => {
    expect(week([workout('a', [{ name: 'Back Squat', totalReps: 50 }])]).body?.tally.map(r => r.label)).toEqual(['Glutes', 'Quads']);
    expect(week([workout('a', [{ name: 'Zorbleflip', totalReps: 50 }])]).body).toBeNull();
  });
});

describe('weekSoFar — the week in progress, for Home', () => {
  it('counts this week only, with its time and kind of work', () => {
    const lastWeek = workout('old', [{ name: 'Deadlift', totalReps: 15 }]);
    const today = { ...workout('new', [{ name: 'Pull-up', totalReps: 60 }]), date: NOW } as WorkoutWithStats;
    const { weekSoFar } = buildRecaps([lastWeek, today], NOW);
    expect(weekSoFar?.sessions).toBe(1);
    expect(weekSoFar?.metconMinutes).toBe(40);
    expect(weekSoFar?.work.points.upper).toBeGreaterThan(0);
    expect(weekSoFar?.work.points.lower).toBe(0);
  });

  it('is absent before the week has a workout', () => {
    expect(buildRecaps([workout('old', [{ name: 'Deadlift', totalReps: 15 }])], NOW).weekSoFar).toBeNull();
  });
});

describe('useWeekPosterData — calories burned', () => {
  it("prints the week's estimate as the recap's range, never one number", () => {
    const ws = [workout('a', [{ name: 'Thruster', totalReps: 45, weight: 43, unit: 'kg' }])];
    const recap = buildRecaps(ws, NOW).recaps.find(r => r.scope === 'week');
    const poster = week(ws);
    expect(recap?.energy).not.toBeNull();
    expect(poster.burned).toEqual({ value: recap?.energy?.range, unit: 'KCAL', source: 'BURNED' });
    expect(poster.burned?.value).toMatch(/^[\d,]+–[\d,]+$/);
  });

  it('is never confused with what a machine display counted', () => {
    const poster = week([workout('a', [{ name: 'Echo Bike', totalCalories: 108 }])]);
    expect(poster.tiles.flatMap(t => t.parts).map(p => p.unit)).toEqual(['CAL']);
    expect(poster.burned?.unit).toBe('KCAL');
    expect(poster.burned?.value).not.toBe('108');
  });
});
