import { describe, expect, it } from 'vitest';
import type { PosterLine, PosterRow, PosterWod } from '../celebration/faces/HandwrittenFace/posterData';
import { buildReplayScript, replayMomentAt } from './replayScript';
import { characterFor } from './figure/characters';
import { FINISHES, readFinish } from './figure/moves';
import { STAGE } from './figure/skeleton';

const line = (rx: string): PosterLine => ({ kind: 'line', rx, load: '', mine: '', team: '' });

function wod(rows: PosterRow[], athlete: Partial<PosterWod> = {}): PosterWod {
  const base: PosterWod = {
    type: 'FOR TIME', title: null, date: 'OCT 17 26', format: '', sub: '',
    blocks: [], result: { label: 'MY TIME', value: '9:42' }, rx: null, totals: [], ep: 100, teamSize: 1, isPartnerConfirmed: false, withPartner: false, split: 'reps',
    ...athlete,
  };
  return Object.assign(base, { _rows: rows });
}

describe('who does your Mini-me', () => {
  it('is the first athlete of your sex until you pick one, and the man when we do not know', () => {
    expect(characterFor(undefined, 'female').build).toBe('woman');
    expect(characterFor(undefined, 'male').build).toBe('man');
    expect(characterFor(undefined, undefined).build).toBe('man');
  });

  it('is the one you picked, whatever your sex — and an unknown pick falls back', () => {
    expect(characterFor('bald', 'female').id).toBe('bald');
    expect(characterFor('braid', 'male').id).toBe('braid');
    expect(characterFor('nobody', 'female').build).toBe('woman');
  });

  it('reaches the script from the poster', () => {
    expect(buildReplayScript(wod([line('15 Thruster')], { athleteCharacter: 'curls' })).character.id).toBe('curls');
  });
});

describe('how your Mini-me ends', () => {
  it('celebrates unless you chose another finish', () => {
    expect(readFinish(undefined)).toBe('celebrate');
    expect(readFinish('nonsense')).toBe('celebrate');
    for (const { id } of FINISHES) expect(readFinish(id)).toBe(id);
  });

  it('plays the finish you chose once the workout is done', () => {
    for (const { id } of FINISHES) {
      const script = buildReplayScript(wod([line('15 Thruster')], { athleteFinish: id }));
      expect(script.finish).toBe(id);
    }
  });

  it('flat on the floor ends lying down, not standing', () => {
    const script = buildReplayScript(wod([line('15 Thruster')], { athleteFinish: 'floorFlop' }));
    const { pose } = replayMomentAt(script, script.end).frame;
    expect(pose.hipY).toBeGreaterThan(STAGE.ground - 20);
    expect(Math.abs(pose.torso - 270)).toBeLessThan(10);
  });
});
