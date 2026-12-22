import { useCallback, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';

/** Enough to cover every recap that can still be waiting (a week, a month, a season) many times over. */
const KEEP = 24;

export interface RecapSeen {
  /** Recaps the athlete has opened, on any device. */
  opened: ReadonlySet<string>;
  /** Recaps put away from Today with ×, on any device. */
  putAway: ReadonlySet<string>;
  markOpened: (id: string) => void;
  putAwayRecap: (id: string) => void;
}

/**
 * Which recaps the athlete has already seen. Kept on their account, not on the device: the
 * home-screen app and Safari have separate storage on iOS, so a device-only mark left "Your week
 * is ready" waiting in one after it was opened in the other.
 */
export function useRecapSeen(): RecapSeen {
  const { user, updateUserProfile } = useAuth();
  const openedIds = user?.recapsOpened;
  const putAwayIds = user?.recapsPutAway;
  const opened = useMemo(() => new Set(openedIds ?? []), [openedIds]);
  const putAway = useMemo(() => new Set(putAwayIds ?? []), [putAwayIds]);

  const markOpened = useCallback((id: string) => {
    if (!user || opened.has(id)) return;
    void updateUserProfile({ recapsOpened: [id, ...(openedIds ?? [])].slice(0, KEEP) }).catch(() => {});
  }, [user, opened, openedIds, updateUserProfile]);

  const putAwayRecap = useCallback((id: string) => {
    if (!user || putAway.has(id)) return;
    void updateUserProfile({ recapsPutAway: [id, ...(putAwayIds ?? [])].slice(0, KEEP) }).catch(() => {});
  }, [user, putAway, putAwayIds, updateUserProfile]);

  return { opened, putAway, markOpened, putAwayRecap };
}
