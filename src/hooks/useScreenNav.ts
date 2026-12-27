import { useReducer } from 'react';
import type { Screen } from '../types';
import type { WorkoutWithStats } from './useWorkouts';

/** Where a poster was opened from — the screen it closes back to. */
export type PosterOrigin = 'home' | 'history' | 'chat';

export interface OpenPoster {
  workout: WorkoutWithStats;
  from: PosterOrigin;
  /** Fresh off the chat's save: its poster performs itself once. */
  justLogged: boolean;
}

export interface ScreenNavState {
  screen: Screen;
  /** The saved poster on show, if any. */
  poster: OpenPoster | null;
  /** The poster whose workout is being repaired in the chat — it reopens when that ends. */
  editing: OpenPoster | null;
}

export type ScreenNavAction =
  | { type: 'go'; screen: Screen }
  | { type: 'openPoster'; workout: WorkoutWithStats; from: PosterOrigin; justLogged?: boolean }
  | { type: 'closePoster' }
  | { type: 'editPoster' }
  | { type: 'finishEdit'; workout?: WorkoutWithStats };

export const INITIAL_SCREEN_NAV: ScreenNavState = { screen: 'home', poster: null, editing: null };

/**
 * THE app's way between screens and saved posters. Any screen change puts a poster away and ends
 * an edit. A poster always opens ON TOP of the screen it came from, which stays as it was — same
 * scroll, nothing reloaded — so pulling the poster away shows that screen behind it, like any
 * polished app. Repairing a poster's workout opens the chat, and the poster comes back when it's done.
 */
export function screenNavReducer(state: ScreenNavState, action: ScreenNavAction): ScreenNavState {
  switch (action.type) {
    case 'go':
      return { ...state, screen: action.screen, poster: null, editing: null };
    case 'openPoster':
      return { ...state, poster: { workout: action.workout, from: action.from, justLogged: action.justLogged ?? false } };
    case 'closePoster':
      return state.poster ? { ...state, poster: null } : state;
    case 'editPoster':
      return state.poster ? { ...state, editing: state.poster, poster: null, screen: 'add-workout' } : state;
    case 'finishEdit': {
      if (!state.editing) return state;
      // The chat it came from was replaced by the repair's own chat: it reopens over Today.
      const from: PosterOrigin = state.editing.from === 'history' ? 'history' : 'home';
      return {
        ...state,
        editing: null,
        poster: { workout: action.workout ?? state.editing.workout, from, justLogged: false },
        screen: from,
      };
    }
  }
}

export function useScreenNav(): [ScreenNavState, (action: ScreenNavAction) => void] {
  return useReducer(screenNavReducer, INITIAL_SCREEN_NAV);
}
