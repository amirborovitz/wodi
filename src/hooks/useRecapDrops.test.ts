import { describe, expect, it } from 'vitest';
import { pickRecapDrops } from './useRecapDrops';
import type { RecapData } from './useRecapData';

const recap = (id: string): RecapData => ({ id } as RecapData);
const week = recap('week-2026-11-30');
const month = recap('month-2026-10');
const season = recap('season-2026-3');

describe('which recaps sit on Today', () => {
  it("on a new month's first day: last month AND last week, month first", () => {
    // Tue 1 Dec 2026.
    expect(pickRecapDrops(new Date(2026, 11, 1), week, month, season).map(d => d.id))
      .toEqual([month.id, week.id]);
  });

  it('on a new quarter: last season beside last week (instead of the month)', () => {
    // Fri 1 Jan 2027 — the week drop is gone by Friday, the season is not.
    expect(pickRecapDrops(new Date(2027, 0, 1), week, month, season).map(d => d.id))
      .toEqual([season.id]);
  });

  it('after the first day of the month: last week only', () => {
    expect(pickRecapDrops(new Date(2026, 11, 2), week, month, season).map(d => d.id))
      .toEqual([week.id]);
  });

  it('no workouts last week: the month still shows on its own', () => {
    expect(pickRecapDrops(new Date(2026, 11, 1), null, month, null).map(d => d.id))
      .toEqual([month.id]);
  });
});

describe('how long a drop waits', () => {
  it('last week waits Monday to Wednesday', () => {
    // Dec 2026: Mon 14 … Wed 16, Thu 17.
    expect(pickRecapDrops(new Date(2026, 11, 16), week, null, null)).toEqual([week]);
    expect(pickRecapDrops(new Date(2026, 11, 17), week, null, null)).toEqual([]);
  });

  it('last month and last season wait one day, the 1st', () => {
    expect(pickRecapDrops(new Date(2027, 1, 1), null, month, null)).toEqual([month]);
    expect(pickRecapDrops(new Date(2027, 1, 2), null, month, null)).toEqual([]);
    expect(pickRecapDrops(new Date(2027, 3, 1), null, month, season)).toEqual([season]);
    expect(pickRecapDrops(new Date(2027, 3, 2), null, month, season)).toEqual([]);
  });
});
