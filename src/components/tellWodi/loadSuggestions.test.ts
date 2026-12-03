import { describe, expect, it } from 'vitest';
import type { ParsedExercise, Workout } from '../../types';
import { createBlankResult } from '../logging/story/types';
import { buildLastLoadMap, recentLoads } from '../../utils/lastLoadHistory';
import { buildLoadSuggestions } from './loadSuggestions';

const workout = (date: string, movements: Workout['workloadBreakdown'] extends infer B ? B extends { movements: infer M } ? M : never : never, extra: Partial<Workout> = {}): Workout => ({
  id: date, userId: 'u', date: new Date(date), title: 'W', type: 'for_time',
  exercises: [], workloadBreakdown: { movements } as Workout['workloadBreakdown'],
  ...extra,
} as Workout);

describe('last loads — only what the athlete logged', () => {
  const history = [
    workout('2026-09-22', [{ name: 'Alt DB Snatch', totalReps: 72, weight: 17.5, unit: 'kg' }]),
    workout('2026-09-10', [{ name: 'Dumbbell Snatch', totalReps: 40, weight: 22.5, unit: 'kg' }]),
    workout('2026-09-05', [{ name: 'Back Squat', totalReps: 16, weightProgression: [100, 110], unit: 'kg' }]),
  ];

  it('takes the newest log and treats name variants as one movement', () => {
    const last = buildLastLoadMap(history);
    const snatch = last.get('dumbbell snatch');
    expect(snatch?.load).toBe('17.5kg');
    expect(snatch?.date.toISOString().slice(0, 10)).toBe('2026-09-22');
  });

  it('keeps a build as a build', () => {
    expect(buildLastLoadMap(history).get('squat|back')?.load).toBe('100→110kg');
    expect(buildLastLoadMap(history).get('squat|front')).toBeUndefined();
  });

  it('carries the load as the numbers an answer takes — first set, top set, per hand', () => {
    const last = buildLastLoadMap([
      workout('2026-09-12', [{ name: 'Bench Press', totalReps: 21, weight: 62.5, weightProgression: [60, 65], unit: 'kg' }]),
      workout('2026-09-11', [{ name: 'DB Thruster', totalReps: 30, weight: 45, implementCount: 2, unit: 'kg' }]),
    ]);
    expect([...last.values()].find((l) => l.load === '60→65kg')).toMatchObject({ start: 60, peak: 65, unit: 'kg' });
    // The row stores the pair's total; the answer is per dumbbell, as the board writes it.
    expect([...last.values()].find((l) => l.load === '2×22.5kg')).toMatchObject({ start: 22.5, unit: 'kg' });
    expect([...last.values()].find((l) => l.load === '2×22.5kg')).not.toHaveProperty('peak');
  });

  it('never quotes a test log', () => {
    const last = buildLastLoadMap([
      workout('2026-09-25', [{ name: 'Alt DB Snatch', totalReps: 10, weight: 40, unit: 'kg' }], { isTest: true }),
      ...history,
    ]);
    expect(last.get('dumbbell snatch')?.load).toBe('17.5kg');
  });
});

describe('suggestions before a workout', () => {
  const board = {
    name: 'For time', type: 'wod', loggingMode: 'for_time', prescription: 'For time',
    asks: [{ type: 'time', covers: [], optional: false, question: '' }, { type: 'weight', covers: ['Alt Dumbbell Snatch'], optional: false, question: '' }, { type: 'weight', covers: ['Wall Ball'], optional: false, question: '' }],
    movements: [
      { name: 'Alt Dumbbell Snatch', reps: 8, rxWeights: { male: 22.5, female: 15, unit: 'kg' }, inputType: 'weight', equipment: 'dumbbell' },
      { name: 'Wall Ball', reps: 20, rxWeights: { male: 9, female: 6, unit: 'kg' }, inputType: 'weight', equipment: 'medicine_ball' },
      { name: 'Toes to Bar', reps: 8, inputType: 'none', equipment: 'none' },
    ],
  } as unknown as ParsedExercise;

  it('lists each weighted movement with the last load and the Rx — and nothing unweighted', () => {
    const results = [createBlankResult(board, 0, 'for_time', 'male', undefined, true, { blankAnswers: true })];
    const last = buildLastLoadMap([workout('2026-09-22', [{ name: 'Alt DB Snatch', totalReps: 72, weight: 17.5, unit: 'kg' }])]);
    const suggestions = buildLoadSuggestions(results, last);
    expect(suggestions.map((s) => s.movement)).toEqual(['Alt Dumbbell Snatch', 'Wall Ball']);
    expect(suggestions[0]).toMatchObject({ rx: '15/22.5kg', last: { load: '17.5kg' } });
    expect(suggestions[1].last).toBeUndefined();
  });

  it('a lift with no history of its own shows the related lifts that have some', () => {
    const cleanBoard = {
      name: '5 RFT', type: 'wod', loggingMode: 'for_time', prescription: '5 RFT: 300m run, 8 power cleans @40/60kg, 10 burpees',
      asks: [{ type: 'time', covers: [], optional: false, question: '' }, { type: 'weight', covers: ['Power Clean'], optional: false, question: '' }],
      movements: [
        { name: 'Power Clean', reps: 8, rxWeights: { male: 60, female: 40, unit: 'kg' }, inputType: 'weight', equipment: 'barbell' },
        { name: 'Burpee', reps: 10, inputType: 'none', equipment: 'none' },
      ],
    } as unknown as ParsedExercise;
    const history = [
      workout('2026-09-23', [
        { name: 'Hang Power Clean', totalReps: 56, weight: 40, unit: 'kg' },
        { name: 'Pull-up', totalReps: 48 },
      ]),
    ];
    const results = [createBlankResult(cleanBoard, 0, 'for_time', 'male', undefined, true, { blankAnswers: true })];
    const [clean] = buildLoadSuggestions(results, buildLastLoadMap(history), recentLoads(history));
    expect(clean.last).toBeUndefined();
    expect(clean.related.map((r) => `${r.movement} ${r.load}`)).toEqual(['Hang Power Clean 40kg']);
  });

  it('a lift they have done shows their own number, not a related lift beside it', () => {
    const swingBoard = {
      name: 'Intervals', type: 'wod', loggingMode: 'amrap_intervals', prescription: '16 Russian kettlebell swings @24/32kg',
      asks: [{ type: 'weight', covers: ['Russian Kettlebell Swing'], optional: false, question: '' }],
      movements: [{ name: 'Russian Kettlebell Swing', reps: 16, rxWeights: { male: 32, female: 24, unit: 'kg' }, inputType: 'weight', equipment: 'kettlebell' }],
    } as unknown as ParsedExercise;
    const history = [
      workout('2026-11-29', [{ name: 'American Kettlebell Swing', totalReps: 60, weight: 16, unit: 'kg' }]),
      workout('2026-10-15', [{ name: 'Russian Kettlebell Swing', totalReps: 144, weight: 20, unit: 'kg' }]),
    ];
    const results = [createBlankResult(swingBoard, 0, 'amrap_intervals', 'male', undefined, true, { blankAnswers: true })];
    const [swing] = buildLoadSuggestions(results, buildLastLoadMap(history), recentLoads(history));
    expect(swing.last?.load).toBe('20kg');
    expect(swing.related).toEqual([]);
  });
});

