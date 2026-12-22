import { describe, expect, it } from 'vitest';
import { aiUsageIdRange, ownedStoragePrefixes } from './deleteAccount';

describe('deleteAccount reaches only the athlete\'s own data', () => {
  it('storage folders end in the uid and a slash, so "abc" never matches "abcd"', () => {
    for (const prefix of ownedStoragePrefixes('abc')) expect(prefix).toMatch(/\/abc\/$/);
  });

  it('aiUsage covers every day of this athlete and no one whose uid starts the same', () => {
    const [from, to] = aiUsageIdRange('abc');
    const inRange = (id: string): boolean => id >= from && id <= to;
    expect(inRange('abc_2026-12-22')).toBe(true);
    expect(inRange('abcd_2026-12-22')).toBe(false);
    expect(inRange('ab_2026-12-22')).toBe(false);
  });
});
