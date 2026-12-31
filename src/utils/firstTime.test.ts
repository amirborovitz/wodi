import { describe, expect, it } from 'vitest';
import { examplesFor, knownPhase, NEW_HERE, QUESTION_EXAMPLES, WORKOUT_EXAMPLES } from './firstTime';

describe('first time on Today', () => {
  it('someone with a workout is never new, whatever the device remembers', () => {
    expect(knownPhase(3, null)).toBe('returning');
    expect(knownPhase(3, NEW_HERE)).toBe('returning');
  });

  it('no workouts counted and nothing remembered: the account is read before anything is shown', () => {
    expect(knownPhase(0, null)).toBe('checking');
    expect(examplesFor('checking', null)).toEqual([]);
  });

  it('the workout examples stay until the first poster, also with the tiles put away', () => {
    expect(knownPhase(0, NEW_HERE)).toBe('first');
    expect(examplesFor('first', NEW_HERE)).toBe(WORKOUT_EXAMPLES);
    expect(examplesFor('first', { ...NEW_HERE, tilesHidden: true })).toBe(WORKOUT_EXAMPLES);
  });

  it('after the first poster one question shows for three visits, then nothing', () => {
    const shown = [1, 2, 3, 4].map((visitsSincePoster) => examplesFor('returning', { tilesHidden: false, visitsSincePoster }));
    expect(shown).toEqual([QUESTION_EXAMPLES, QUESTION_EXAMPLES, QUESTION_EXAMPLES, []]);
  });

  it('an athlete who was never new on this device sees no examples', () => {
    expect(examplesFor('returning', null)).toEqual([]);
  });
});
