import { describe, expect, it } from 'vitest';
import names from '../../fixtures/movement-names.json';
import { resolveMovement, spellingKey } from './movementRegistry';

/**
 * Every movement name we have seen — from athletes' saved workouts and the test boards — and the
 * one movement each is. Records, PRs, stats and the Mini-me all key on this identity, so a name
 * that splits off from its movement starts a second record for the same lift.
 */
describe('movement names', () => {
  it('each known name resolves to the movement it was, and no other', async () => {
    const table = Object.fromEntries(names.map((n) => {
      const r = resolveMovement(n);
      return [n, r.familyId ? `${r.familyId} · ${r.identity}` : `? · ${r.identity}`];
    }));
    // A change here moves records between buckets: read the diff, then update with `vitest -u`.
    await expect(JSON.stringify(table, null, 1)).toMatchFileSnapshot('../../fixtures/movement-names.snap.json');
  });

  it('spellings of one movement share one identity', () => {
    const byKey = new Map<string, Map<string, string[]>>();
    for (const n of names) {
      const r = resolveMovement(n);
      // "Dumbbell / Kettlebell Thruster" is a choice between two lifts; which record it was is
      // what the athlete lifted, not how the board spelled it.
      if (!r.familyId || n.includes('/')) continue;
      const ids = byKey.get(spellingKey(n)) ?? new Map<string, string[]>();
      ids.set(r.identity, [...(ids.get(r.identity) ?? []), n]);
      byKey.set(spellingKey(n), ids);
    }
    const split = [...byKey.values()].filter((ids) => ids.size > 1).map((ids) => Object.fromEntries(ids));
    expect(split).toEqual([]);
  });
});
