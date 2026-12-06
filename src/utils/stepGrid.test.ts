import { describe, expect, it } from 'vitest';
import { stepOnGrid, weightRow } from './stepGrid';

describe('a −/+ press lands on a weight that exists', () => {
  it('off the grid, the first press snaps onto it — 17.5 on a kettlebell goes to 16 or 18, never 15.5', () => {
    expect(stepOnGrid(17.5, -1, 2)).toBe(16);
    expect(stepOnGrid(17.5, 1, 2)).toBe(18);
  });

  it('on the grid, every press is one step', () => {
    expect(stepOnGrid(16, -1, 2)).toBe(14);
    expect(stepOnGrid(60, 1, 2.5)).toBe(62.5);
    expect(stepOnGrid(17.5, 3, 2.5)).toBe(25);
  });

  it('a drag of several steps from off the grid: the snap, then whole steps', () => {
    expect(stepOnGrid(17.5, -3, 2)).toBe(12);
    expect(stepOnGrid(61, 2, 2.5)).toBe(65);
  });

  it('whole reps are already on a step of 1', () => {
    expect(stepOnGrid(7, 1, 1)).toBe(8);
    expect(stepOnGrid(7, -1, 1)).toBe(6);
  });
});

describe('the weights a weight answer offers', () => {
  it('seven, centred on the likeliest one, in the steps the kit comes in', () => {
    expect(weightRow(17.5, 2.5)).toEqual([10, 12.5, 15, 17.5, 20, 22.5, 25]);
    expect(weightRow(60, 5)).toEqual([45, 50, 55, 60, 65, 70, 75]);
  });

  it('an anchor off the grid is still one of them — last time is never missing', () => {
    expect(weightRow(17.5, 5)).toEqual([5, 10, 15, 17.5, 20, 25, 30]);
  });

  it('near zero the row runs heavier instead of getting shorter', () => {
    expect(weightRow(2.5, 2.5)).toEqual([2.5, 5, 7.5, 10, 12.5, 15, 17.5]);
  });

  it('kettlebells: the sizes a gym has, around the likeliest bell', () => {
    const bells = [4, 6, 8, 12, 16, 20, 24, 28, 32, 36, 40, 48];
    expect(weightRow(16, bells)).toEqual([6, 8, 12, 16, 20, 24, 28]);
    expect(weightRow(48, bells)).toEqual([20, 24, 28, 32, 36, 40, 48]);
  });

  it('a peak never offers less than its start — the row starts at the start', () => {
    expect(weightRow(60, 5, 70)).toEqual([70, 75, 80, 85, 90, 95, 100]);
    expect(weightRow(80, 5, 72.5)).toEqual([72.5, 75, 80, 85, 90, 95, 100]);
  });
});
