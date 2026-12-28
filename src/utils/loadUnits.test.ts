import { describe, it, expect } from 'vitest';
import { fromKg, periodLoadUnit, toKg } from './loadUnits';

const lbBoard = { exercises: [{ movements: [{ rxWeights: { male: 50, female: 35, unit: 'lb' as const } }] }] };
const kgBoard = { exercises: [{ movements: [{ rxWeights: { male: 24, female: 16, unit: 'kg' as const } }] }] };
const bareBoard = { exercises: [{ movements: [{}] }] };

describe('a total summed in kg is shown in the unit the boards were written in', () => {
  it('turns a kg total back into lb exactly', () => {
    // 120 dumbbell lifts at 45 lb: summed as kg for the maths, shown as the 5,400 lb it was.
    expect(Math.round(fromKg(toKg(45, 'lb') * 120, 'lb'))).toBe(5400);
    expect(fromKg(100, 'kg')).toBe(100);
  });

  it('uses the boards\' unit when they agree, and ignores boards that state no load', () => {
    expect(periodLoadUnit([lbBoard, bareBoard, lbBoard], 'kg')).toBe('lb');
    expect(periodLoadUnit([kgBoard], 'lb')).toBe('kg');
  });

  it('falls back to the athlete\'s unit when boards disagree or say nothing', () => {
    expect(periodLoadUnit([lbBoard, kgBoard], 'lb')).toBe('lb');
    expect(periodLoadUnit([bareBoard], 'lb')).toBe('lb');
    expect(periodLoadUnit([bareBoard])).toBe('kg');
  });
});
