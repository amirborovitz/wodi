import { describe, expect, it } from 'vitest';
import { roundEnergy, sessionEnergy, type EnergyWorkout } from './sessionEnergy';

const BW = 70;
const mid = (w: EnergyWorkout, bw = BW): number => roundEnergy(sessionEnergy(w, bw).mid);

// The owner's real boards (Dec 2026), 70 kg.
const emomWithStrength: EnergyWorkout = {
  duration: 23,
  exercises: [
    { type: 'strength', loggingMode: 'strength' },
    { type: 'wod', loggingMode: 'emom', workDuration: 1200, restDuration: 10, intervalCount: 20, intervalSeconds: 60, intervalRestSeconds: 10 },
  ],
};
const longMetcon: EnergyWorkout = { duration: 39, exercises: [{ type: 'wod', loggingMode: 'for_time' }] };

describe('sessionEnergy — roughly what a class cost', () => {
  // Owner, 2026-12-13: a regular WOD with strength is about 450–600; a longer metcon is higher.
  it('a regular class with a strength part lands in 450–600', () => {
    const e = mid(emomWithStrength);
    expect(e).toBeGreaterThanOrEqual(450);
    expect(e).toBeLessThanOrEqual(600);
  });

  it('a long metcon lands higher', () => {
    expect(mid(longMetcon)).toBeGreaterThan(600);
  });

  it('a 30-minute metcon costs more than an easy 30-minute run (~350 kcal at 70 kg)', () => {
    expect(sessionEnergy({ duration: 30, exercises: [{ type: 'wod' }] }, BW).low).toBeGreaterThan(350);
  });

  it('a strength part saved without a clock still counts as a block of work', () => {
    const withLift = sessionEnergy({ duration: 14, exercises: [{ type: 'strength' }, { type: 'wod', loggingMode: 'amrap', workDuration: 840 }] }, BW);
    const metconOnly = sessionEnergy({ duration: 14, exercises: [{ type: 'wod', loggingMode: 'amrap', workDuration: 840 }] }, BW);
    expect(withLift.mid).toBeGreaterThan(metconOnly.mid);
  });

  it('a for-time part counts the athlete\'s finish, not the cap', () => {
    const fast = sessionEnergy({ exercises: [{ type: 'strength' }, { type: 'wod', loggingMode: 'for_time', workDuration: 1200, sets: [{ id: 's', setNumber: 1, completed: true, time: 600 }] }] }, BW);
    const capped = sessionEnergy({ exercises: [{ type: 'strength' }, { type: 'wod', loggingMode: 'for_time', workDuration: 1200 }] }, BW);
    expect(fast.mid).toBeLessThan(capped.mid);
  });

  it('scales with body weight', () => {
    expect(mid(emomWithStrength, 90)).toBeGreaterThan(mid(emomWithStrength, 60));
  });

  it('is a band, low under high', () => {
    const e = sessionEnergy(emomWithStrength, BW);
    expect(e.low).toBeLessThan(e.mid);
    expect(e.mid).toBeLessThan(e.high);
  });
});
