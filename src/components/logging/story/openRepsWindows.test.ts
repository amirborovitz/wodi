import { describe, it, expect } from 'vitest';
import { fillRounds, roughCountPerRound } from './ScoreInputs';

// An open count inside timed rounds ("[1:00 AMRAP / 1:00 rest] x5 … max Box Jump") is ONE rough
// number a round, never a box per round: asking for every round tells the athlete we want an
// accuracy nobody has mid-workout (owner, 2026-11-29).
describe('an open count across timed rounds', () => {
  it('saves one round’s number on every round, and the app multiplies', () => {
    expect(fillRounds(8, 5)).toEqual({ maxRepsPerInterval: [8, 8, 8, 8, 8], maxReps: 40 });
    // A 25-minute EMOM is still one number, not twenty-five.
    expect(fillRounds(12, 25).maxReps).toBe(300);
  });

  it('zero clears the score; out-of-range numbers are clamped', () => {
    expect(fillRounds(0, 5).maxReps).toBeUndefined();
    expect(fillRounds(4000, 1)).toEqual({ maxRepsPerInterval: [999], maxReps: 999 });
  });

  it('re-opening a workout shows its rough count a round', () => {
    expect(roughCountPerRound([8, 8, 8, 8, 8])).toBe(8);
    // Saved round by round before this screen asked one number: shown as their average.
    expect(roughCountPerRound([14, 12, 11, 9])).toBe(12);
    expect(roughCountPerRound(undefined)).toBeUndefined();
    expect(roughCountPerRound([0, 0, 0])).toBeUndefined();
  });
});
