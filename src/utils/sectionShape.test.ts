import { describe, expect, it } from 'vitest';
import { distinctPieceSections } from './sectionShape';

describe('distinctPieceSections — one lift in separate stretches', () => {
  const lift = (sectionType: 'once' | 'rounds', reps: number, piece: string, name = 'Back Squat') => (
    { sectionType, piece, movements: [{ name, reps }] }
  );

  it('keeps every stretch of the lift, even when one question is about all of them', () => {
    // 2026-12-29: "10 empty bar, then E3M x 6" under one weight question postered as "46 total" and "56 total".
    const sections = [lift('once', 10, 'asked:0'), lift('rounds', 8, 'asked:0')];
    expect(distinctPieceSections({ sections })).toEqual(sections);
  });

  it('is not a part done in one stretch, nor different lifts under one question', () => {
    expect(distinctPieceSections({ sections: [lift('rounds', 8, 'asked:0')] })).toBeNull();
    expect(distinctPieceSections({ sections: [lift('once', 10, 'asked:0', 'Deadlift'), lift('rounds', 8, 'asked:0')] })).toBeNull();
  });
});
