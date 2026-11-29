import { describe, expect, it } from 'vitest';
import { buildPageArtifactSections } from './helpers';
import fixture from '../../../fixtures/posters/endurance-circuit-sectioned.json';
import twoParts from '../../../fixtures/posters/two-parts-each-4-rounds-for-time.json';
import type { Exercise, MovementTotal } from '../../types';

/**
 * A board in parts ("A. 4 rounds: … B. 4 rounds: …") is drawn part by part: each part its own
 * block with its round count, one movement per row, and the saved totals once, after the last
 * part. The parts used to be one "·"-joined line each, which read as one long list and left no
 * room beside a movement for its weight (owner, 2026-11-28).
 */
function sectionsOf(source: typeof fixture | typeof twoParts) {
  const exercise = source.workout.exercises[0] as unknown as Exercise;
  const movements = source.workout.workloadBreakdown.movements as unknown as MovementTotal[];
  return buildPageArtifactSections(exercise, movements, false, source.workout.rawText);
}

describe('a board in parts is drawn part by part', () => {
  it('each part is its own block, carrying its round count', () => {
    const parts = sectionsOf(fixture).filter((section) => section.repeat != null);
    expect(parts.map((section) => section.repeat)).toEqual([5, 5]);
    expect(parts.map((section) => section.rows.length)).toEqual([3, 3]);
  });

  it('a part the board labels is named by it', () => {
    const parts = sectionsOf(twoParts).filter((section) => section.repeat != null);
    expect(parts.map((section) => section.title)).toEqual(['PART A', 'PART B']);
  });

  it('a label that only restates the round count is not printed beside the count', () => {
    const titlesFor = (labels: string[]): string[] => {
      const exercise = twoParts.workout.exercises[0] as unknown as Exercise;
      const relabelled = {
        ...exercise,
        sections: exercise.sections?.map((section, i) => ({ ...section, label: labels[i] })),
      } as Exercise;
      const movements = twoParts.workout.workloadBreakdown.movements as unknown as MovementTotal[];
      return buildPageArtifactSections(relabelled, movements, false, twoParts.workout.rawText)
        .filter((section) => section.repeat != null)
        .map((section) => section.title);
    };
    expect(titlesFor(['x4 rounds', '4 Rounds'])).toEqual(['', '']);
    // A count that differs from the part's own, and a bare part number, are names.
    expect(titlesFor(['x3', '2'])).toEqual(['X3', 'PART 2']);
  });

  it('one movement per row, the weight beside the movement that carries it', () => {
    const [partA] = sectionsOf(twoParts).filter((section) => section.repeat != null);
    expect(partA.rows.map((row) => row.primary)).toEqual([
      '640/800m Echo Bike',
      '16 American KB Swings @ 12/20kg',
      '16 Box Jumps',
    ]);
    expect(partA.rows.map((row) => !!row.suppressMine)).toEqual([true, false, true]);
  });

  it('the saved totals close the piece once, naming what they total', () => {
    const rows = sectionsOf(twoParts).flatMap((section) => section.rows);
    const totals = rows.filter((row) => row.roundLabel === 'TOTAL');
    expect(totals).toHaveLength(1);
    expect(totals[0].parts?.map((p) => p.text).join(' · ')).toBe(totals[0].primary);
    expect(totals[0].primary.startsWith('8km Echo Bike')).toBe(true);
    expect(rows.some((row) => row.roundLabel === 'RX')).toBe(false);
  });
});
