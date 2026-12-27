import { describe, it, expect } from 'vitest';
import { buildResultLabel } from './posterData';
import { computeHeroResult } from '../../helpers';
import { blockCadence } from '../../../../utils/blockClock';
import type { Exercise, MovementTotal } from '../../../../types';

// The first outside athlete's board (2026-12-24, another gym): the AI read every clock right, and
// the poster overruled it three ways. These pin the rules, not that board: the clock is the AI's
// answer, the medal names its own number, and a partner piece is written like a solo one.

const holds = {
  id: 'exercise-0', name: 'Strength/Skill', type: 'skill', loggingMode: 'intervals', partKind: 'skill',
  prescription: ':30 work/:15 rest x 6 • Tuck Hold on rig',
  rawText: 'Strength/Skill: :30 work/:15 rest x 6 • Tuck Hold on rig',
  intervalSeconds: 30, intervalRestSeconds: 15, intervalCount: 6, workDuration: 180, restDuration: 15,
  movements: [{ name: 'Tuck Hold on rig', equipment: 'none', implementCount: 1, inputType: 'none', isBodyweight: true, time: 30, recipePath: '0' }],
  sets: [0, 1, 2, 3, 4, 5].map((i) => ({ id: `set-${i}`, setNumber: i + 1, completed: true, time: 30 })),
} as unknown as Exercise;
const holdTotals = [{ name: 'Tuck Hold on rig', exerciseIndex: 0, totalTime: 180, color: 'magenta' }] as MovementTotal[];

describe('the clock is the AI\'s answer', () => {
  it('work and rest both stated: the line keeps the rest, never "every <work window>"', () => {
    const hero = computeHeroResult([holds], 'intervals', 0, 0, 0, false, holdTotals, undefined, undefined, undefined, undefined, `${holds.name}\n${holds.prescription}`);
    expect(hero?.formatLine?.toUpperCase()).toBe('0:30 ON / 0:15 OFF × 6');
  });

  it('a fixed clock is never a race: prescribed holds add up to time on, not a finish time', () => {
    const hero = computeHeroResult([holds], 'intervals', 0, 0, 0, false, holdTotals, undefined, undefined, undefined, undefined, `${holds.name}\n${holds.prescription}`);
    expect({ value: hero?.value, unit: hero?.unit }).toEqual({ value: '3:00', unit: 'TIME ON' });
  });

  it('a plain AMRAP\'s clock is its work window — a partner rotation in the text is not a clock', () => {
    const amrap = { loggingMode: 'amrap', workDuration: 1500, prescription: '25 min. AMRAP 1 works/1 rests' } as unknown as Exercise;
    expect(blockCadence(amrap)).toEqual({ workSeconds: 1500 });
  });
});

describe('the medal\'s label names the number under it', () => {
  it.each([
    ['MIN', 'intervals', 'MY TIME'],
    ['ROUNDS', 'for_time', 'ROUNDS'],
    ['REPS', 'emom', 'TOTAL REPS'],
    ['LB', 'emom', 'TOP SET'],
    ['TIME ON', 'intervals', 'TIME ON'],
  ])('a %s number on a %s piece reads %s', (unit, format, label) => {
    expect(buildResultLabel(format, false, unit)).toBe(label);
  });

  it('the format speaks only for a number that carries no unit', () => {
    expect(buildResultLabel('amrap', false, undefined)).toBe('ROUNDS');
    expect(buildResultLabel('amrap_intervals', false, undefined)).toBe('TOTAL ROUNDS');
    expect(buildResultLabel('amrap', true, 'ROUNDS')).toBe('OUR ROUNDS');
  });
});
