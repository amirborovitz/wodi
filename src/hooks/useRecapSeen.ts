import { useCallback, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';

/** Enough to cover every recap that can still be waiting (a week, a month, a season) many times over. */
const KEEP = 24;

export interface RecapSeen {
  /** Recaps the athlete has opened, on any device. */
  opened: ReadonlySet<string>;
  markOpened: (id: string) => void;
}

/**
 * Which recaps the athlete has already seen. Kept on their account, not on the device: the
 * home-screen app and Safari have separate storage on iOS, so a device-only mark left "Your week
 * is ready" waiting in one after it was opened in the other.
 */
export function useRecapSeen(): RecapSeen {
  const { user, updateUserProfile } = useAuth();
  const openedIds = user?.recapsOpened;
  const opened = useMemo(() => new Set(openedIds ?? []), [openedIds]);

  const markOpened = useCallback((id: string) => {
    if (!user || opened.has(id)) return;
    void updateUserProfile({ recapsOpened: [id, ...(openedIds ?? [])].slice(0, KEEP) }).catch(() => {});
  }, [user, opened, openedIds, updateUserProfile]);

  return { opened, markOpened };
}
