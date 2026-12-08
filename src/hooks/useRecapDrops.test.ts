import { describe, expect, it } from 'vitest';
import { pickRecapDrops } from './useRecapDrops';
import type { RecapData } from './useRecapData';

const recap = (id: string): RecapData => ({ id } as RecapData);
const week = recap('week-2026-11-30');
const month = recap('month-2026-10');
const season = recap('season-2026-3');

describe('which recaps sit on Today', () => {
  it('in a new month\'s first week: last month AND last week, month first', () => {
    expect(pickRecapDrops(new Date(2026, 11, 7), week, month, season).map(d => d.id))
      .toEqual([month.id, week.id]);
  });

  it('on a new quarter: last season beside last week (instead of the month)', () => {
    expect(pickRecapDrops(new Date(2027, 0, 4), week, month, season).map(d => d.id))
      .toEqual([season.id, week.id]);
  });

  it('after the first week: last week only', () => {
    expect(pickRecapDrops(new Date(2026, 11, 8), week, month, season).map(d => d.id))
      .toEqual([week.id]);
  });

  it('no workouts last week: the month still shows on its own', () => {
    expect(pickRecapDrops(new Date(2026, 11, 3), null, month, null).map(d => d.id))
      .toEqual([month.id]);
  });
});
