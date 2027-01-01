import fs from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Exercise, MovementTotal } from '../../../../types';

/**
 * An EMOM where every minute is the next station (owner's design, 30 Dec 2026): numbered stations,
 * the board's range with the athlete's own count on a tag, SCALED beside an easier movement, and the reps added up as the result.
 */
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>();
  return { ...react, useMemo: (build: () => unknown) => build(), useCallback: (fn: unknown) => fn };
});
vi.mock('../../../../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'athlete', sex: 'male', weight: 70 } }) }));

const { useCelebrationData } = await import('../../../../hooks/useCelebrationData');
const { buildPosterWodPages, rowsOf } = await import('./posterData');
const { getMovementValueParts } = await import('./PosterComponents');

interface Doc { title: string; exercises: Exercise[]; workloadBreakdown: { movements: MovementTotal[] } }
const saved = (): Doc => JSON.parse(fs.readFileSync('fixtures/posters/real-endurance-station-emom-20261229.json', 'utf8')).workout;

function poster(edit: (doc: Doc) => void = () => {}) {
  const doc = saved();
  edit(doc);
  const [wod] = buildPosterWodPages(useCelebrationData('detail', undefined, { ...doc, userId: 'athlete', date: new Date('2026-12-29') } as never));
  const drawn = rowsOf(wod).flatMap((row) => {
    if (row.kind !== 'line') return [];
    const parts = getMovementValueParts(wod, row);
    const name = renderToStaticMarkup(createElement('i', null, parts.movName)).replace(/<[^>]+>/g, '|').replace(/\|+/g, '|').replace(/^\||\|$/g, '');
    return [`${name} = ${[parts.team ?? parts.single, parts.me].filter(Boolean).join(' / ')}`];
  });
  return { wod, drawn, blocks: rowsOf(wod).filter((row) => row.kind === 'block') };
}
const total = (doc: Doc, name: string): MovementTotal => doc.workloadBreakdown.movements.find((m) => m.name === name)!;

describe('one station a minute', () => {
  it('prints each station with its number, what they did, and its total', () => {
    expect(poster().drawn).toEqual([
      '1|16-20 Russian KB Swings|✓ 20 = 120 / 24\u00a0kg · Rx 32\u00a0kg',
      '2|12-16 Alternating Box Step-ups|✓ 14 = 84 / 15\u00a0kg',
      '3|100 Single Unders|SCALED|Rx: 40-60 DU = 600',
      '4|12-16 Goblet Squats|✓ 16 = 96 / 17.5\u00a0kg',
      '5|8-12 CAL Echo Bike|✓ 12 = 72 CAL',
      '6|40s Hollow Hold = 4:00',
    ]);
  });

  it('says the clock once, the rounds once, and TOTAL once', () => {
    const { wod, blocks } = poster();
    expect(wod.title).toBe('ENDURANCE');
    expect(wod.format).toBe('36 MIN · ONE STATION A MINUTE');
    expect(blocks).toEqual([expect.objectContaining({ repeat: 6, valueHeader: 'TOTAL', label: '' })]);
    expect(blocks[0]).toHaveProperty('cap', '');
  });

  it('leads with the reps added up — not the calories, not the hold', () => {
    expect(poster().wod.result).toMatchObject({ label: 'TOTAL REPS', value: '900' });
  });

  it('a count they never gave means no sum: done, never a guess', () => {
    const { wod, drawn } = poster((doc) => { delete total(doc, 'Goblet Squat').totalReps; });
    expect(wod.result).toMatchObject({ label: 'DONE' });
    expect(drawn[3]).toMatch(/^4\|12-16 Goblet Squat/);
  });

  it('rounds that differed keep the board’s range', () => {
    const { drawn } = poster((doc) => { doc.exercises[0].sets[0].actualReps = 140; });
    expect(drawn[0]).toMatch(/^1\|16-20 Russian KB Swings = 120/);
    expect(drawn[4]).toMatch(/^5\|8-12 CAL Echo Bike = 72 CAL/);
  });

  it('an easier movement with a range of its own shows that range and their count', () => {
    const { drawn } = poster((doc) => { doc.exercises[0].movements![2].alternative!.repsDisplay = '60-80'; });
    expect(drawn[2]).toBe('3|60-80 Single Unders|✓ 100|SCALED|Rx: 40-60 DU = 600');
  });

  it('a movement that is not easier is a swap, not SCALED', () => {
    const { drawn } = poster((doc) => {
      const row = doc.exercises[0].movements![2];
      Object.assign(row, { name: 'Air Squat', alternative: undefined, substitution: { ...row.substitution!, selectedName: 'Air Squat', substitutionType: 'equivalent' } });
      Object.assign(total(doc, 'Single Under'), { name: 'Air Squat' });
    });
    expect(drawn[2]).toMatch(/^3\|100 Air Squats\|\s*⇄ Double Under/);
    expect(drawn.join()).not.toContain('SCALED');
  });

  it('done as written, nothing is SCALED', () => {
    const { drawn } = poster((doc) => {
      Object.assign(doc.exercises[0].movements![2], { name: 'Double Under', reps: undefined, substitution: undefined });
      Object.assign(total(doc, 'Single Under'), { name: 'Double Under', originalMovement: undefined, wasSubstituted: undefined, totalReps: 300 });
    });
    expect(drawn[2]).toBe('3|40-60 Double Unders|✓ 50 = 300');
  });

  it('every movement in every interval is a round, not a station', () => {
    const { wod, drawn } = poster((doc) => { Object.assign(doc.exercises[0], { intervalCount: 6, intervalSeconds: 360 }); });
    expect(wod.format).not.toContain('STATION');
    expect(drawn[0]).toMatch(/^16-20 Russian KB Swings\|✓ 20/);
  });
});
