import { useCallback, useMemo, useState } from 'react';
import { isRecapViewed, type RecapData } from './useRecapData';

const DISMISSED_PREFIX = 'wodi_recap_dismissed_';

/** How long a drop waits on Today: last month's (or season's) for a new month's first week, */
const BIG_DROP_DAYS = 7;
/** last week's for the new week's first three days (Monday–Wednesday). */
const WEEK_DROP_DAYS = 3;

export interface RecapDropsResult {
  /** At most two: the month / season drop first, then last week. Unopened ones only. */
  drops: readonly RecapData[];
  dismiss: (id: string) => void;
}

/**
 * Which recaps are new on Today (spec: wodi-today-recaps-and-this-week.md §3). Last week's for
 * the first three days of the week; in the first week of a new month last month's beside it
 * (last season's on a new quarter). Each one is its own card — dismissing one never hides the other.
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
  const daysIntoWeek = (now.getDay() + 6) % 7; // Monday = 0
  if (weekRecap && daysIntoWeek < WEEK_DROP_DAYS) picked.push(weekRecap);
  return picked;
}

function isDismissed(id: string): boolean {
  if (typeof localStorage === 'undefined') return false;
  return localStorage.getItem(DISMISSED_PREFIX + id) === '1';
}

/**
 * The recaps waiting in Today's story slot. A drop leaves when it is opened or put away (×) —
 * then "This week" takes the slot back. Opened recaps stay a tap away on Me.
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
  const drops = useMemo<RecapData[]>(
    () => pickRecapDrops(new Date(), weekRecap, monthRecap, seasonRecap)
      .filter(d => !dismissedIds.includes(d.id) && !isDismissed(d.id) && !isRecapViewed(d)),
    [weekRecap, monthRecap, seasonRecap, dismissedIds],
  );

  const dismiss = useCallback((id: string) => {
    if (typeof localStorage !== 'undefined') localStorage.setItem(DISMISSED_PREFIX + id, '1');
    setDismissedIds(prev => (prev.includes(id) ? prev : [...prev, id]));
  }, []);

  return { drops, dismiss };
}
