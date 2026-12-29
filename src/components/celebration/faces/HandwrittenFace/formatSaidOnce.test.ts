import { describe, it, expect } from 'vitest';
import { buildPosterWod, buildPosterWodFromPage, rowsOf } from './posterData';
import { buildPageArtifactSections, computeHeroResult } from '../../helpers';
import type { CelebrationData } from '../../../../hooks/useCelebrationData';
import type { Exercise, MovementTotal, WorkoutFormat } from '../../../../types';

// Spec (wodi-today-recaps-and-this-week.md §6): every poster states its format ONCE — the pill
// says the type, the title the name or structure, rounds go on the block. Both cases are the
// owner's real posters of Dec 2026.

function data(ex: Exercise, breakdown: MovementTotal[], format: WorkoutFormat, minutes: number, carousel: boolean): CelebrationData {
  const sections = buildPageArtifactSections(ex, breakdown, false, undefined, undefined);
  const hero = computeHeroResult([ex], format, 0, 0, 0, false, breakdown, undefined, undefined, undefined, undefined,
    `${ex.name}\n${ex.prescription}`);
  return {
    exercises: [ex],
    workoutFormat: format,
    artifactSections: sections,
    heroResult: hero,
    durationMinutes: minutes,
    rewardDisplayTitle: ex.name,
    workoutDate: new Date('2026-12-08T10:00:00Z'),
    totalReps: 0,
    totalDistance: 0,
    totalCalories: 0,
    isCarousel: carousel,
    carouselPageData: [{ exercise: ex, movements: breakdown, isStrength: false }],
    perPageSections: [sections],
    perPageHeroResults: [hero],
  } as unknown as CelebrationData;
}

// Dec 8: EMOM (50:10) for 20 minutes, 5 stations, 4 rounds.
const EMOM = {
  id: 'exercise-1', name: 'EMOM 20', type: 'wod', partKind: 'metcon', loggingMode: 'emom',
  prescription: 'EMOM (50:10) for 20 minutes (4 rounds):\n1. Calories Echo Bike (8-12)\n2. Burpee (8-12 reps)',
  rawText: 'METCON\nEMOM (50:10) for 20 minutes (4 rounds)',
  sets: [1, 2, 3, 4].map((n) => ({ id: `s${n}`, setNumber: n, completed: true, actualReps: 24 })),
  movements: [
    { name: 'Echo Bike', equipment: 'none', repsDisplay: '8-12', unit: 'cal', inputType: 'calories', isBodyweight: true },
    { name: 'Burpee', equipment: 'none', repsDisplay: '8-12', inputType: 'none', isBodyweight: true },
  ],
  rounds: 4, intervalCount: 20, workDuration: 1200, restDuration: 10, intervalSeconds: 60, intervalRestSeconds: 10,
} as unknown as Exercise;
const EMOM_TOTALS = [
  { name: 'Echo Bike', exerciseIndex: 0, totalCalories: 48, unit: 'cal' },
  { name: 'Burpee', exerciseIndex: 0, totalReps: 48 },
] as MovementTotal[];

// Dec 10: 12 rounds: 1200 m Echo Bike then 10 Push Press, for time.
const TWELVE = {
  id: 'exercise-0', name: '12 Rounds', type: 'wod', partKind: 'metcon', loggingMode: 'for_time',
  prescription: '12 rounds: 1200 m Echo Bike then 10 Push Press',
  rawText: '12 rounds 1200 m Echo Bike then 10 Push Press',
  sets: [{ id: 's', setNumber: 1, completed: true, actualReps: 120, weight: 35, time: 2340 }],
  movements: [
    { name: 'Echo Bike', equipment: 'none', distance: 1200, unit: 'm', inputType: 'distance', isBodyweight: true },
    { name: 'Push Press', equipment: 'barbell', reps: 10, inputType: 'weight', loadUnit: 'kg', loggedWeights: [35] },
  ],
  rounds: 12,
} as unknown as Exercise;
const TWELVE_TOTALS = [
  { name: 'Push Press', exerciseIndex: 0, totalReps: 120, weight: 35, unit: 'kg' },
  { name: 'Echo Bike', exerciseIndex: 0, totalDistance: 14400, unit: 'm' },
] as MovementTotal[];

const headerText = (w: ReturnType<typeof buildPosterWod>): string[] =>
  [w.title ?? '', w.format, w.sub, ...rowsOf(w).filter((r) => r.kind === 'block').map((r) => r.label ?? '')]
    .filter((s) => s.trim() !== '');

describe('a poster states its format once', () => {
  it('the clock is said once, on the structure line, with no title over it ("20 × EVERY 1:00")', () => {
    const w = buildPosterWodFromPage(data(EMOM, EMOM_TOTALS, 'emom', 23, true), 0);
    expect(w.title).toBeNull();
    expect(w.format).toBe('1:00 ON / 0:10 OFF × 20');
  });

  it('an unnamed "12 ROUNDS" headline is not repeated by its block', () => {
    const w = buildPosterWod(data(TWELVE, TWELVE_TOTALS, 'for_time', 39, false));
    const said = headerText(w).map((s) => s.toUpperCase());
    expect(said.filter((s) => s === '12 ROUNDS')).toHaveLength(1);
  });
});
