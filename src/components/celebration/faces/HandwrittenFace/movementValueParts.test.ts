import { describe, expect, it } from 'vitest';
import { getMovementValueParts, loadIsOneOf, ownRx } from './PosterComponents';
import type { PosterLine, PosterWod } from './posterData';

/**
 * A loaded movement in a part shows the athlete's weight at the right of its line, and the
 * board's prescription under it only when the athlete went off it (owner's design, 2026-11-28:
 * "Put the weight on the movement it belongs to. Show Rx under it only when the athlete scaled").
 */
const wod = { type: 'FOR TIME' } as PosterWod;
const line = (rx: string, mine: string): PosterLine =>
  ({ kind: 'line', rx, load: '', mine, team: '' }) as PosterLine;

describe('the weight sits on its movement', () => {
  it('a scaled weight shows the board’s Rx under it', () => {
    const parts = getMovementValueParts(wod, line('16 American KB Swings @ 12/20kg', '16kg'));
    expect(parts.movName).toBe('16 American KB Swings');
    expect(parts.team).toBe('16kg');
    expect(parts.me).toBe('Rx 12/20kg');
    expect(parts.meIsLoad).toBe(true);
  });

  it('a weight the board prescribed shows alone', () => {
    const parts = getMovementValueParts(wod, line('16 Goblet Lunges @ 12/20kg', '20kg'));
    expect(parts.movName).toBe('16 Goblet Lunges');
    expect(parts.single).toBe('20kg');
    expect(parts.team).toBeNull();
    expect(parts.me).toBeNull();
  });

  it('with no weight entered, the board’s Rx stays on the line', () => {
    const parts = getMovementValueParts(wod, line('16 American KB Swings @ 12/20kg', ''));
    expect(parts.movName).toBe('16 American KB Swings @ 12/20kg');
  });
});

describe('the athlete’s own Rx', () => {
  const rxLoad = { female: 40, male: 60, unit: 'kg' };
  const own = (sex?: 'male' | 'female') => ({ type: 'FOR TIME', athleteSex: sex }) as PosterWod;
  const row = { ...line('7 Deadlifts @ 40/60kg', '45kg'), rxLoad } as PosterLine;

  it('states only their side on their own poster', () => {
    expect(getMovementValueParts(own('male'), row).me).toBe('Rx 60\u00a0kg');
    expect(getMovementValueParts(own('female'), row).me).toBe('Rx 40\u00a0kg');
  });

  it('keeps the pair when the poster does not know whose it is (a feed poster)', () => {
    expect(getMovementValueParts(own(undefined), row).me).toBe('Rx 40/60kg');
  });

  it('says nothing more when they lifted their own Rx', () => {
    const rx = getMovementValueParts(own('male'), { ...row, mine: '60kg' });
    expect(rx.single).toBe('60kg');
    expect(rx.me).toBeNull();
  });

  it('writes a pair of implements the way the load beside it is written', () => {
    expect(ownRx({ female: 15, male: 22.5, unit: 'kg', implements: 2 }, 'male')).toBe('2x22.5\u00a0kg');
  });
});

describe('loadIsOneOf', () => {
  it('matches either side of a pair, ignoring the implement count', () => {
    expect(loadIsOneOf('20kg', '12/20kg')).toBe(true);
    expect(loadIsOneOf('16kg', '12/20kg')).toBe(false);
    expect(loadIsOneOf('2×15kg', '2x12.5/20kg')).toBe(false);
    expect(loadIsOneOf('2×12.5kg', '2x12.5/20kg')).toBe(true);
  });

  it('never matches across units', () => {
    expect(loadIsOneOf('20kg', '20/14lb')).toBe(false);
  });
});
