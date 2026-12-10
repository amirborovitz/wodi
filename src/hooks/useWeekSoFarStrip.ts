/**
 * "This week" on Today, said in words: what KIND of work the week has been so far.
 * Spec: wodi-today-recaps-and-this-week.md §4.
 *
 * A body map couldn't tell weeks apart — one CrossFit session lights almost every part —
 * so the strip says which kind of strength work led (Lower / Upper / Core), the Metcon
 * minutes beside it, and the one strength move that took the most time.
 *
 * No-guilt: nothing here compares with another week or names a goal. A part of the strip
 * with nothing to say is left out, never shown as zero.
 */

import { useMemo } from 'react';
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
  /** "23 MIN · 1 SESSION", "2 H 10 · 4 SESSIONS". */
  summary: string;
  /** "Lower body" — the strength group with the most time. Null when the week had no strength work. */
  headline: StrengthGroup | null;
  headlineLabel: string | null;
  /** Biggest first; empty when there's no strength work. */
  segments: WeekStripSegment[];
  /** Metcon minutes, rounded; null when under a minute. */
  metconMinutes: number | null;
  /** "Back Squat · 5×5 @ 100 kg". */
  topMove: { name: string; measure: string } | null;
}

function timeLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} MIN`;
  return `${Math.floor(minutes / 60)} H ${String(minutes % 60).padStart(2, '0')}`;
}

export function buildWeekSoFarStrip(week: WeekSoFar): WeekSoFarStrip {
  const sessions = `${week.sessions} ${week.sessions === 1 ? 'SESSION' : 'SESSIONS'}`;
  const summary = week.moveMinutes > 0 ? `${timeLabel(week.moveMinutes)} · ${sessions}` : sessions;

  const { metconMinutes, minutes, top } = week.work;
  const strength = STRENGTH_GROUPS.reduce((s, g) => s + minutes[g], 0);
  const segments: WeekStripSegment[] = strength > 0
    ? STRENGTH_GROUPS
      .filter((g) => minutes[g] > 0)
      .map((g) => ({ group: g, label: GROUP_SHORT[g], share: minutes[g] / strength }))
      .sort((a, b) => b.share - a.share)
    : [];
  const headline = segments[0]?.group ?? null;
  const metcon = Math.round(metconMinutes);

  return {
    summary,
    headline,
    headlineLabel: headline ? GROUP_NAME[headline] : null,
    segments,
    metconMinutes: metcon >= 1 ? metcon : null,
    topMove: top ? { name: top.name, measure: topMoveMeasure(top) } : null,
  };
}

export function useWeekSoFarStrip(week: WeekSoFar | null): WeekSoFarStrip | null {
  return useMemo(() => (week ? buildWeekSoFarStrip(week) : null), [week]);
}
