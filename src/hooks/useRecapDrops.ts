import { useCallback, useMemo, useState } from 'react';
import { isRecapViewed, type RecapData } from './useRecapData';

const DISMISSED_PREFIX = 'wodi_recap_dismissed_';

/** The first days of a month, when last month's (or last season's) drop is new. */
const BIG_DROP_DAYS = 7;

export interface RecapDrop {
  data: RecapData;
  /** Not opened yet — only then does the card announce itself as new. */
  fresh: boolean;
}

export interface RecapDropsResult {
  /** At most two: the month / season drop first (its first week only), then last week. */
  drops: readonly RecapDrop[];
  dismiss: (id: string) => void;
}

/**
 * Which recaps sit on Today. Last week's is always there; in the first week of a new
 * month last month's sits beside it (last season's on a new quarter). Each one is
 * its own card — dismissing one never hides the other.
 */
export function pickRecapDrops(
  now: Date,
  weekRecap: RecapData | null,
  monthRecap: RecapData | null,
  seasonRecap: RecapData | null,
): RecapData[] {
  const picked: RecapData[] = [];
  if (now.getDate() <= BIG_DROP_DAYS) {
    const big = (now.getMonth() % 3 === 0 && seasonRecap) || monthRecap;
    if (big) picked.push(big);
  }
  if (weekRecap) picked.push(weekRecap);
  return picked;
}

function isDismissed(id: string): boolean {
  if (typeof localStorage === 'undefined') return false;
  return localStorage.getItem(DISMISSED_PREFIX + id) === '1';
}

/**
 * Only an explicit swipe (×) puts a drop away. Opening is not dismissing: a drop read
 * on Monday is still there on Thursday until the next period replaces it.
 */
export function useRecapDrops(
  weekRecap: RecapData | null,
  monthRecap: RecapData | null,
  seasonRecap: RecapData | null,
): RecapDropsResult {
  // Ids dismissed in THIS session, so a card collapses the moment it's swiped.
  const [dismissedIds, setDismissedIds] = useState<readonly string[]>([]);

  // Re-read localStorage whenever the recaps change rather than once at mount:
  // workouts arrive after the first render.
  const drops = useMemo<RecapDrop[]>(
    () => pickRecapDrops(new Date(), weekRecap, monthRecap, seasonRecap)
      .filter(d => !dismissedIds.includes(d.id) && !isDismissed(d.id))
      .map(d => ({ data: d, fresh: !isRecapViewed(d) })),
    [weekRecap, monthRecap, seasonRecap, dismissedIds],
  );

  const dismiss = useCallback((id: string) => {
    if (typeof localStorage !== 'undefined') localStorage.setItem(DISMISSED_PREFIX + id, '1');
    setDismissedIds(prev => (prev.includes(id) ? prev : [...prev, id]));
  }, []);

  return { drops, dismiss };
}
