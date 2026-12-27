import { describe, expect, it } from 'vitest';
import type { WorkoutWithStats } from './useWorkouts';
import { initialPosterLayer, posterLayerReducer } from './posterLayer';

const w = (id: string): WorkoutWithStats => ({ id } as unknown as WorkoutWithStats);

describe('posterLayerReducer — a poster sits over the screen it came from', () => {
  it('opens over its origin and closes back onto it', () => {
    const open = posterLayerReducer(initialPosterLayer, { type: 'open', workout: w('a'), origin: 'home' });
    expect(open).toMatchObject({ shown: true, origin: 'home' });
    expect(open.workout?.id).toBe('a');
    const closed = posterLayerReducer(open, { type: 'close' });
    expect(closed).toMatchObject({ shown: false, workout: null, origin: 'home' });
  });

  it('an edit hides the poster and comes back to it, with the fresh doc', () => {
    let s = posterLayerReducer(initialPosterLayer, { type: 'open', workout: w('a'), origin: 'history' });
    s = posterLayerReducer(s, { type: 'putAway' });
    expect(s).toMatchObject({ shown: false, origin: 'history' });
    expect(s.workout?.id).toBe('a');
    const fresh = w('a');
    s = posterLayerReducer(s, { type: 'reopen', workout: fresh });
    expect(s.shown).toBe(true);
    expect(s.workout).toBe(fresh);
  });

  it('backing out of an edit unsaved shows the same poster again', () => {
    let s = posterLayerReducer(initialPosterLayer, { type: 'open', workout: w('b'), origin: 'home' });
    s = posterLayerReducer(s, { type: 'putAway' });
    s = posterLayerReducer(s, { type: 'reopen' });
    expect(s).toMatchObject({ shown: true });
    expect(s.workout?.id).toBe('b');
  });

  it('there is nothing to reopen once the poster was closed', () => {
    const s = posterLayerReducer(initialPosterLayer, { type: 'reopen' });
    expect(s.shown).toBe(false);
  });
});
