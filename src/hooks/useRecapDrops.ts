import { useMemo } from 'react';
import type { RecapData } from './useRecapData';

/** Last week's recap sits on Today for the new week's first three days (Monday–Wednesday). */
const WEEK_DROP_DAYS = 3;
/** Last month's (or last season's) for one day: the 1st. */
const BIG_DROP_DAYS = 1;

export interface RecapDrop {
  data: RecapData;
  /** Not opened yet — only then does the card announce itself as new. */
  fresh: boolean;
}

/**
 * Which recaps sit on Today (owner, 2026-12-28). Last week's Monday to Wednesday; on the 1st of
 * a month last month's beside it (last season's on a new quarter). Opening one never takes it
 * away — it stays its days out as a quiet way back in — and there is no ✕.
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

/** The recaps on Today, each marked new until it has been opened on any device. */
export function useRecapDrops(
  weekRecap: RecapData | null,
  monthRecap: RecapData | null,
  seasonRecap: RecapData | null,
  opened: ReadonlySet<string>,
): readonly RecapDrop[] {
  return useMemo<RecapDrop[]>(
    () => pickRecapDrops(new Date(), weekRecap, monthRecap, seasonRecap)
      .map(data => ({ data, fresh: !opened.has(data.id) })),
    [weekRecap, monthRecap, seasonRecap, opened],
  );
}
