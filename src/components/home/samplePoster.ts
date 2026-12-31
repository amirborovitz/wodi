import type { WorkoutWithStats } from '../../hooks/useWorkouts';

const DAY = new Date(2026, 0, 1);

/**
 * The poster someone new sees before they have one. It lives only here: it has no owner, is never
 * written anywhere, and no count, record or share can reach it.
 */
export const SAMPLE_WORKOUT: WorkoutWithStats = {
  id: 'sample',
  userId: '',
  date: DAY,
  createdAt: DAY,
  updatedAt: DAY,
  title: 'Fran',
  type: 'for_time',
  format: 'for_time',
  status: 'completed',
  duration: 4.2,
  posterSkin: 'sun',
  rawText: 'Fran\nFor time\n21-15-9\nThrusters 42.5 kg\nPull-ups',
  exercises: [{
    id: 'sample-0',
    name: 'Fran',
    wodName: 'Fran',
    type: 'wod',
    prescription: '21-15-9 for time',
    rawText: 'For time\n21-15-9\nThrusters 42.5 kg\nPull-ups',
    rounds: 3,
    suggestedRepsPerSet: [21, 15, 9],
    sets: [{ id: 'sample-set', setNumber: 1, completed: true, actualReps: 90, weight: 42.5, time: 252 }],
    movements: [
      { name: 'Thruster', reps: 45, inputType: 'weight', implementCount: 1, countingMode: 'once', rxWeights: { male: 42.5, female: 42.5, unit: 'kg' } },
      { name: 'Pull-up', reps: 45, inputType: 'none', countingMode: 'once' },
    ],
  }],
  workloadBreakdown: {
    movements: [
      { name: 'Thruster', exerciseIndex: 0, totalReps: 45, weight: 42.5, unit: 'kg', implementCount: 1 },
      { name: 'Pull-up', exerciseIndex: 0, totalReps: 45 },
    ],
    grandTotalReps: 90,
    grandTotalVolume: 1912.5,
  },
  totalReps: 90,
  totalVolume: 1912.5,
};
