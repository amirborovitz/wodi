import type { WorkoutWithStats } from './useWorkouts';

/** The screens a saved poster can be opened over, and so returned to after an edit. */
export type PosterOrigin = 'home' | 'history';

/**
 * A saved poster is a layer ON TOP of the screen it was opened from — Today, the Gallery or the
 * chat — never a screen of its own. That screen stays mounted underneath, so closing the poster
 * fades it away onto the screen exactly as it was left: same scroll, nothing reloads.
 */
export interface PosterLayerState {
  workout: WorkoutWithStats | null;
  /** Where an edit begun from this poster comes back to. */
  origin: PosterOrigin;
  shown: boolean;
}

export type PosterLayerAction =
  | { type: 'open'; workout: WorkoutWithStats; origin: PosterOrigin }
  | { type: 'close' }
  /** The poster's workout is being changed in the chat: hide the layer, keep the workout. */
  | { type: 'putAway' }
  /** Back from that edit (saved or not): the poster shows again, with the fresh doc if there is one. */
  | { type: 'reopen'; workout?: WorkoutWithStats };

export const initialPosterLayer: PosterLayerState = { workout: null, origin: 'history', shown: false };

export function posterLayerReducer(state: PosterLayerState, action: PosterLayerAction): PosterLayerState {
  switch (action.type) {
    case 'open':
      return { workout: action.workout, origin: action.origin, shown: true };
    case 'close':
      return { ...state, workout: null, shown: false };
    case 'putAway':
      return { ...state, shown: false };
    case 'reopen': {
      const workout = action.workout ?? state.workout;
      return workout ? { ...state, workout, shown: true } : state;
    }
  }
}
