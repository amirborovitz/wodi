/**
 * "This week" on Today, said in words: what KIND of work the week has been so far.
 * Spec: wodi-today-recaps-and-this-week.md §4.
 *
 * A body map couldn't tell weeks apart — one CrossFit session lights almost every part —
 * so the strip says how the week's muscle work split (Lower / Upper / Core, by effort — weekWork),
 * roughly what it cost in calories, the metcons' time, and the one strength move that took the
 * most time. "Mostly upper body" — so tomorrow can be a lower-body WOD (owner, 2026-12-16).
 *
 * No total time: a CrossFit class is an hour, so it says nothing the session count doesn't
 * (owner, 2026-12-16).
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
  /** Share of the week's muscle work, 0–1. */
  share: number;
  /** "45%" — whole percents across the bar add up to 100. */
  amount: string;
}

export interface WeekSoFarStrip {
  /** "1 SESSION", "4 SESSIONS". */
  summary: string;
  /** "Lower body" — the group with the biggest share. Null when the week had no muscle work. */
  headline: StrengthGroup | null;
  headlineLabel: string | null;
  /** Biggest first; empty when there's no strength work. */
  segments: WeekStripSegment[];
  /**
   * "53 MIN" — the metcons' whole time: the engine can't be told apart from the moves inside a
   * metcon (owner, 2026-12-16). Null in a week with no metcon.
   */
  metcon: string | null;
  /** "~1,100 kcal" — the week's rough calories (`sessionEnergy.ts`), already rounded. */
  kcal: string;
  /** "Back Squat · 5×5 @ 100 kg". */
  topMove: { name: string; measure: string } | null;
}

function timeLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} MIN`;
  return `${Math.floor(minutes / 60)}H${String(minutes % 60).padStart(2, '0')}`;
}

/** Whole percents that add up to 100: rounded down, the leftover points to the largest remainders. */
function wholePercents(values: number[]): number[] {
  const sum = values.reduce((a, b) => a + b, 0);
  if (sum <= 0) return values.map(() => 0);
  const raw = values.map((v) => (v / sum) * 100);
  const out = raw.map(Math.floor);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  const short = 100 - out.reduce((a, b) => a + b, 0);
  for (let k = 0; k < short; k++) out[order[k % order.length][1]]++;
  return out;
}

export function buildWeekSoFarStrip(week: Pick<WeekSoFar, 'sessions' | 'metconMinutes' | 'kcal' | 'work'>): WeekSoFarStrip {
  const summary = `${week.sessions} ${week.sessions === 1 ? 'SESSION' : 'SESSIONS'}`;

  const { points, top } = week.work;
  const total = STRENGTH_GROUPS.reduce((s, g) => s + points[g], 0);
  const shown = total > 0
    ? STRENGTH_GROUPS.filter((g) => points[g] / total >= 0.005).sort((a, b) => points[b] - points[a])
    : [];
  const percents = wholePercents(shown.map((g) => points[g]));
  const segments: WeekStripSegment[] = shown.map((g, i) => ({
    group: g, label: GROUP_SHORT[g], share: points[g] / total, amount: `${percents[i]}%`,
  }));
  const headline = segments[0]?.group ?? null;

  return {
    summary,
    headline,
    headlineLabel: headline ? GROUP_NAME[headline] : null,
    segments,
    metcon: week.metconMinutes >= 1 ? timeLabel(week.metconMinutes) : null,
    kcal: `~${week.kcal.toLocaleString('en-US')} kcal`,
    // The poster's short names (DB, KB), so the strip and the poster call a move the same.
    topMove: top ? { name: abbreviateMovementForPoster(top.name), measure: topMoveMeasure(top) } : null,
  };
}

export function useWeekSoFarStrip(week: WeekSoFar | null): WeekSoFarStrip | null {
  return useMemo(() => (week ? buildWeekSoFarStrip(week) : null), [week]);
}
