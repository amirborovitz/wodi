import type { User, UserStats } from '../types';

export const DEFAULT_STATS: UserStats = {
  totalWorkouts: 0,
  currentStreak: 0,
  longestStreak: 0,
  totalVolume: 0,
};

/** What a new Wodi account starts with, wherever it is made: the app, or ChatGPT's connect page. */
export function newAccountFields(
  signIn: { email?: string | null; displayName?: string | null; photoUrl?: string | null },
): Pick<User, 'email' | 'displayName' | 'photoUrl' | 'stats'> {
  return {
    email: signIn.email || '',
    displayName: signIn.displayName || 'Athlete',
    photoUrl: signIn.photoUrl || undefined,
    stats: DEFAULT_STATS,
  };
}
