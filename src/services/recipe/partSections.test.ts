import { describe, expect, it } from 'vitest';
import { partSectionsQuestion, sectionedPartText } from './partSections';

// GORILLOT, 2026-12-26, as the AI split it from the photo (live, twice the same).
const lines = [
  'METCON (Long)', 'For time, In pairs:',
  '400m run (together), into:', '12 rounds, I go you go - full round (6 each):', '5 Shoulder to Overhead @40/60kg', '5 Box Jump',
  '400m run (together), into:', '12 rounds, I go you go - full round (6 each):', '5 Power Clean @40/60kg', '5 Burpee over the Bar',
  '400m run (together), into:', '120 American Kettlebell Swing @16/24kg',
];

describe('a part split into its sections from the photo', () => {
  it('numbers the part\'s own lines in the question', () => {
    expect(partSectionsQuestion(['A', 'B'])).toContain('1. A\n2. B');
  });

  it('heads each section the AI saw over the part\'s own lines', () => {
    const text = sectionedPartText(lines, { sections: [{ lines: [1, 2] }, { lines: [3, 4, 5, 6] }, { lines: [7, 8, 9, 10] }, { lines: [11, 12] }] });
    expect(text?.split('\n\n')).toEqual([
      'Section 1:\nMETCON (Long)\nFor time, In pairs:',
      'Section 2:\n400m run (together), into:\n12 rounds, I go you go - full round (6 each):\n5 Shoulder to Overhead @40/60kg\n5 Box Jump',
      'Section 3:\n400m run (together), into:\n12 rounds, I go you go - full round (6 each):\n5 Power Clean @40/60kg\n5 Burpee over the Bar',
      'Section 4:\n400m run (together), into:\n120 American Kettlebell Swing @16/24kg',
    ]);
  });

  it('one section is no split', () => {
    expect(sectionedPartText(lines, { sections: [{ lines: lines.map((_, i) => i + 1) }] })).toBeUndefined();
  });

  it('an answer that loses, repeats or reorders a line is not used', () => {
    expect(sectionedPartText(['a', 'b', 'c'], { sections: [{ lines: [1] }, { lines: [3] }] })).toBeUndefined();
    expect(sectionedPartText(['a', 'b', 'c'], { sections: [{ lines: [1, 2] }, { lines: [2, 3] }] })).toBeUndefined();
    expect(sectionedPartText(['a', 'b', 'c'], { sections: [{ lines: [2, 1] }, { lines: [3] }] })).toBeUndefined();
    expect(sectionedPartText(['a', 'b'], null)).toBeUndefined();
  });
});
