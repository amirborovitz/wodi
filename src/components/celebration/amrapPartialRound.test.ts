import { describe, it, expect } from 'vitest';
import { computeHeroResult } from './helpers';
import type { Exercise } from '../../types';

// An AMRAP that stopped part-way into a round says so on the poster, whatever the
// finished piece of that round was: reps, metres, calories, or a swapped movement.
const amrap = (partial: Partial<Exercise>): Exercise => ({
  id: 'exercise-1', name: '24 Minutes AMRAP', type: 'wod', loggingMode: 'amrap', partKind: 'metcon',
  prescription: '24 minutes AMRAP:\n400m run\n14 American Kettlebell Swing\n14 Push-up',
  rounds: 5, workDuration: 1440,
  sets: [{ id: 'set-summary', setNumber: 1, completed: true, actualReps: 140 }],
  movements: [
    { name: 'Echo Bike', reps: 0, distance: 1200, inputType: 'distance' },
    { name: 'American Kettlebell Swing', reps: 14, inputType: 'weight' },
    { name: 'Push-up', reps: 14, inputType: 'none' },
  ],
  ...partial,
} as unknown as Exercise);

const hero = (ex: Exercise) => computeHeroResult([ex], 'amrap', 0, 100, 24, false, []);

describe('AMRAP partial round on the poster', () => {
  it('shows the partial round when the finished piece was a run swapped for the bike', () => {
    const h = hero(amrap({ partialMovements: ['Run'] }));
    expect(h.value).toBe('5');
    expect(h.amrapNarrative).toBeDefined();
  });

  it('shows it when the finished piece was rep work', () => {
    expect(hero(amrap({ partialMovements: ['Echo Bike', 'American Kettlebell Swing'] })).amrapNarrative).toBeDefined();
  });

  it('shows it for a legacy partial rep count', () => {
    expect(hero(amrap({ partialReps: 9 })).amrapNarrative).toBeDefined();
  });

  it('says nothing when the last round was whole', () => {
    expect(hero(amrap({})).amrapNarrative).toBeUndefined();
  });

  // The score the AI names is the path every new AMRAP takes; the note was lost there on 29 Dec 2026.
  describe('when the AI named the score', () => {
    const named = { asks: [{ type: 'rounds_reps', covers: [] }], result: { from: [0], combine: 'as_given' } } as unknown as Partial<Exercise>;

    it('keeps the rounds as the number and says the rest in words', () => {
      expect(hero(amrap({ ...named, partialReps: 6, partialMovements: ['Pull-up'] }))).toMatchObject({ value: '5', label: 'ROUNDS', amrapNarrative: '+ some change' });
      expect(hero(amrap({ ...named, partialMovements: ['Run'] })).amrapNarrative).toBe('+ some change');
    });

    it('says nothing when the last round was whole', () => {
      expect(hero(amrap(named))).toMatchObject({ value: '5', label: 'ROUNDS' });
      expect(hero(amrap(named)).amrapNarrative).toBeUndefined();
    });
  });
});
