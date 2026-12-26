import { describe, expect, it } from 'vitest';
import { collapsePosterRows, posterLineCount, rowsOf, type PosterRow, type PosterWod } from './posterData';

const line = (rx: string): PosterRow => ({ kind: 'line', rx, load: '', mine: '', team: '' });
const block = (label: string): PosterRow => ({ kind: 'block', label });
const poster = (rows: PosterRow[]): PosterWod => ({ title: 'GORILLOT', _rows: rows } as unknown as PosterWod);
const shown = (wod: PosterWod): string[] => rowsOf(wod).map((r) => (r.kind === 'line' ? r.rx : `[${r.label}]`));

// Content rules §9 step 3: a poster too tall for its fixed frame (the shared 9:16 image, Today's
// rail) folds rows into "+N MORE" — the middle of the longest block first — and never cuts the
// title, a block header or the result.
describe('a long poster folded to fit a fixed frame', () => {
  // GORILLOT, 2026-11-17: nine rows — the rail shows the first ones, then "+5 more".
  const gorillot = poster(['900m Echo Bike', '100 Alt DB Snatch', '900m Echo Bike', '100 DB Box Step-up', '900m Echo Bike', '100 Burpee', '900m Echo Bike', '100 Single DB Thruster', '900m Echo Bike'].map(line));

  it('folds the middle of the block, keeping how it starts and how it ends', () => {
    expect(shown(collapsePosterRows(gorillot, 4))).toEqual(['900m Echo Bike', '+6 MORE', '100 Single DB Thruster', '900m Echo Bike']);
    expect(posterLineCount(gorillot)).toBe(9);
  });

  it('a poster that already fits is left exactly as it is', () => {
    expect(collapsePosterRows(gorillot, 9)).toBe(gorillot);
  });

  it('folds the longest block first', () => {
    const uneven = poster([block('A'), line('Run'), line('Row'), block('B'), line('Bike'), line('Ski'), line('Swim'), line('Sled')]);
    expect(shown(collapsePosterRows(uneven, 5))).toEqual(['[A]', 'Run', 'Row', '[B]', 'Bike', '+2 MORE', 'Sled']);
  });

  it('never cuts a block header: a short block folds to its header and one line', () => {
    const twoBlocks = poster([block('A'), line('Run'), line('Row'), block('B'), line('Bike'), line('Ski')]);
    expect(shown(collapsePosterRows(twoBlocks, 2))).toEqual(['[A]', '+2 MORE', '[B]', '+2 MORE']);
  });

  it('never touches anything but the rows — the title and the result stay', () => {
    expect(collapsePosterRows(gorillot, 2).title).toBe('GORILLOT');
  });
});
