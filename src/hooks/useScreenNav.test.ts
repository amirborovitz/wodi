import { describe, expect, it } from 'vitest';
import { INITIAL_SCREEN_NAV, screenNavReducer, type ScreenNavAction, type ScreenNavState } from './useScreenNav';
import type { WorkoutWithStats } from './useWorkouts';

const fran = { id: 'fran', title: 'Fran' } as WorkoutWithStats;
const franFixed = { id: 'fran', title: 'Fran (fixed)' } as WorkoutWithStats;

const run = (...actions: ScreenNavAction[]): ScreenNavState =>
  actions.reduce(screenNavReducer, INITIAL_SCREEN_NAV);

describe('screens and saved posters', () => {
  it('a poster from Today opens on top of Today, which stays underneath', () => {
    const open = run({ type: 'openPoster', workout: fran, from: 'home' });
    expect(open.screen).toBe('home');
    expect(open.poster?.workout).toBe(fran);
    const closed = screenNavReducer(open, { type: 'closePoster' });
    expect(closed.screen).toBe('home');
    expect(closed.poster).toBeNull();
  });

  it('a poster from the Gallery opens on top of the Gallery and closes back to it', () => {
    const open = run({ type: 'go', screen: 'history' }, { type: 'openPoster', workout: fran, from: 'history' });
    expect(open.screen).toBe('history');
    expect(screenNavReducer(open, { type: 'closePoster' })).toMatchObject({ screen: 'history', poster: null });
  });

  it('a poster from the chat sits on top of the chat, which stays', () => {
    const open = run({ type: 'go', screen: 'add-workout' }, { type: 'openPoster', workout: fran, from: 'chat', justLogged: true });
    expect(open.screen).toBe('add-workout');
    expect(open.poster).toMatchObject({ workout: fran, justLogged: true });
    expect(screenNavReducer(open, { type: 'closePoster' }).screen).toBe('add-workout');
  });

  it('repairing a poster opens the chat, and the repaired poster comes back', () => {
    const editing = run({ type: 'go', screen: 'history' }, { type: 'openPoster', workout: fran, from: 'history' }, { type: 'editPoster' });
    expect(editing.screen).toBe('add-workout');
    expect(editing.poster).toBeNull();
    expect(editing.editing?.workout).toBe(fran);
    const back = screenNavReducer(editing, { type: 'finishEdit', workout: franFixed });
    expect(back.poster).toMatchObject({ workout: franFixed, from: 'history' });
    expect(back.screen).toBe('history');
    expect(screenNavReducer(back, { type: 'closePoster' }).screen).toBe('history');
  });

  it('a repair begun over the chat comes back to Today', () => {
    const back = run({ type: 'go', screen: 'add-workout' }, { type: 'openPoster', workout: fran, from: 'chat' }, { type: 'editPoster' }, { type: 'finishEdit' });
    expect(back.poster).toMatchObject({ workout: fran, from: 'home' });
    expect(screenNavReducer(back, { type: 'closePoster' }).screen).toBe('home');
  });

  it('going to another screen puts the poster away and ends the edit', () => {
    const gone = run({ type: 'openPoster', workout: fran, from: 'home' }, { type: 'editPoster' }, { type: 'go', screen: 'profile' });
    expect(gone).toMatchObject({ screen: 'profile', poster: null, editing: null });
  });
});
