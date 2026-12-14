/**
 * "This week" on Today, said in words: what KIND of work the week has been so far.
 * Spec: wodi-today-recaps-and-this-week.md §4.
 *
 * A body map couldn't tell weeks apart — one CrossFit session lights almost every part —
 * so the strip says which kind of strength work led (Lower / Upper / Core), roughly what it cost in
 * calories, and the one strength move that took the most time.
 *
 * No-guilt: nothing here compares with another week or names a goal. A part of the strip
 * with nothing to say is left out, never shown as zero.
 */

import { useMemo } from 'react';
import { abbreviateMovementForPoster } from '../components/celebration/helpers';
import { STRENGTH_GROUPS, topMoveMeasure } from '../data/weekWork';
import type { StrengthGroup } from '../data/workGroups';
import type { WeekSoFar } from './useRecapData';

const GROUP_NAME: Record<StrengthGroup, string> = { lower: 'Lower body', upper: 'Upper body', core: 'Core' };
const GROUP_SHORT: Record<StrengthGroup, string> = { lower: 'Lower', upper: 'Upper', core: 'Core' };

export interface WeekStripSegment {
  group: StrengthGroup;
  label: string;
  /** Share of the strength work, 0–1. */
  share: number;
}

export interface WeekSoFarStrip {
  /** "23 MIN · 1 SESSION", "2H10 · 4 SESSIONS" — short, so the session count is never cut off. */
  summary: string;
  /** "Lower body" — the strength group with the most time. Null when the week had no strength work. */
  headline: StrengthGroup | null;
  headlineLabel: string | null;
  /** Biggest first; empty when there's no strength work. */
  segments: WeekStripSegment[];
  /** Minutes on Engine movements (bike, run, burpees…), rounded; null when under a minute. */
  engineMinutes: number | null;
  /** "~1,100 kcal" — the week's rough calories (`sessionEnergy.ts`), already rounded. */
  kcal: string;
  /** "Back Squat · 5×5 @ 100 kg". */
  topMove: { name: string; measure: string } | null;
}

function timeLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} MIN`;
  return `${Math.floor(minutes / 60)}H${String(minutes % 60).padStart(2, '0')}`;
}

export function buildWeekSoFarStrip(week: Pick<WeekSoFar, 'sessions' | 'moveMinutes' | 'kcal' | 'work'>): WeekSoFarStrip {
  const sessions = `${week.sessions} ${week.sessions === 1 ? 'SESSION' : 'SESSIONS'}`;
  const summary = week.moveMinutes > 0 ? `${timeLabel(week.moveMinutes)} · ${sessions}` : sessions;

  const { minutes, top } = week.work;
  const strength = STRENGTH_GROUPS.reduce((s, g) => s + minutes[g], 0);
  const segments: WeekStripSegment[] = strength > 0
    ? STRENGTH_GROUPS
      .filter((g) => minutes[g] > 0)
      .map((g) => ({ group: g, label: GROUP_SHORT[g], share: minutes[g] / strength }))
      .sort((a, b) => b.share - a.share)
    : [];
  const headline = segments[0]?.group ?? null;
  const engine = Math.round(minutes.engine);

  return {
    summary,
    headline,
    headlineLabel: headline ? GROUP_NAME[headline] : null,
    segments,
    engineMinutes: engine >= 1 ? engine : null,
    kcal: `~${week.kcal.toLocaleString('en-US')} kcal`,
    // The poster's short names (DB, KB), so the strip and the poster call a move the same.
    topMove: top ? { name: abbreviateMovementForPoster(top.name), measure: topMoveMeasure(top) } : null,
  };
}

export function useWeekSoFarStrip(week: WeekSoFar | null): WeekSoFarStrip | null {
  return useMemo(() => (week ? buildWeekSoFarStrip(week) : null), [week]);
}
