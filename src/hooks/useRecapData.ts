import { useEffect, useMemo } from 'react';
import type { PosterVibeKey, WorkoutFormat } from '../types';
import type { WorkoutWithStats } from './useWorkouts';
import {
  contributionsOf,
  getCategoryRank,
  getFamilyCategory,
  isLoadedImplement,
  isCardioFamily,
  resolveMovement,
  MOVEMENT_FAMILIES,
  type MovementCategory,
  type MovementFamilyId,
  type MovementImplement,
  type ResolvedMovement,
} from '../data/movementRegistry';
import { bodyAreaSessions, type BodyAreaSessions } from '../data/bodyAreas';
import { weekWork, type WeekWork } from '../data/weekWork';
import { flagMovement } from '../services/movementRegistryService';
import { getEffectiveWorkoutDate } from '../utils/workoutDate';
import { toKg } from '../utils/loadUnits';
import { computeWorkoutEP, DEFAULT_BW } from '../utils/xpCalculations';

/** A variant sub-line under a family row — "Russian 335", "American 216". */
export interface RecapMoveVariant {
  name: string;
  reps: number;
  /** Workouts this variant appeared in. */
  workoutCount: number;
}

export interface RecapMoveStat {
  /** Row label: implement-prefixed unless the family is pattern-first. */
  name: string;
  reps: number;
  /**
   * Seconds of work this row was measured in TIME rather than reps — core doses, holds.
   *
   * Zero on almost every row, and rows are still RANKED by reps alone: a minute and a rep have
   * no exchange rate, and pretending otherwise would let a plank out-rank a clean. What this
   * field changes is that such a row now exists at all — measured-in-time work used to be
   * dropped for having no reps. Read it through {@link moveStatMeasure} rather than formatting
   * it at each call site.
   */
  seconds: number;
  /** Null for movements the registry doesn't know. Those never headline. */
  familyId: MovementFamilyId | null;
  /** Null alongside an unknown `familyId` — an unplaced movement has no category either. */
  category: MovementCategory | null;
  /**
   * The implement carrying the most reps on this row.
   *
   * Implement-split rows have exactly one by construction. Pattern-first rows
   * merge implements on purpose (an air squat and a goblet squat are both squats),
   * so this names the one that dominated rather than the only one there was.
   */
  implement: MovementImplement;
  /** Workouts this family appeared in — the frequency axis, independent of reps. */
  workoutCount: number;
  /** Biggest first. Empty when the family had only one flavour. */
  variants: RecapMoveVariant[];
}

/**
 * One "This Month" fact.
 *
 * Every highlight names the measure it used, because that is the whole point:
 * "most reps" and "showed up in the most workouts" are different questions with
 * different answers, and a card that hides which one it asked is the raw
 * leaderboard again, wearing a hat.
 */
export interface RecapHighlight {
  kind: 'most_barbell' | 'most_kettlebell' | 'most_diverse' | 'most_frequent' | 'never_touched';
  /** "Most barbell work" */
  label: string;
  /** "Cleans" */
  subject: string;
  /** "603 reps" — always carries its unit. */
  detail: string;
}

/**
 * One of the week's two heaviest barbell moments.
 *
 * The PR flag is detected, never chosen: it is set only when the period recorded a
 * personal record for this lift AT this weight, so the badge can't appear over a
 * number that wasn't the record.
 */
export interface RecapLift {
  /** "HEAVIEST OVERHEAD" · "HEAVIEST OFF THE FLOOR" */
  label: string;
  /** "Snatch" — the lift itself, canonically named. */
  lift: string;
  kg: number;
  pr: boolean;
}

/** A movement the registry couldn't place exactly, queued for triage. */
export interface RecapUnknownMovement {
  rawName: string;
  resolved: ResolvedMovement;
  reps: number;
  workoutId: string;
}

/**
 * A cardio machine's month, in its OWN units.
 *
 * Calories and distance are never summed or converted into each other: they cover
 * DISJOINT sessions (the days you measured cal vs. the days you measured metres),
 * so a combined figure would be a fiction, and cal↔metre conversion would turn a
 * measured number into a guessed one. Both columns stay, side by side, and
 * `buildAerobicStat` decides which one leads the card.
 */
export interface RecapCardioStat {
  /**
   * The machine you were actually on — "Echo Bike", not "Bike" — whenever the
   * period only ever named one. Falls back to the family label when the period
   * mixed machines (an Echo and an Assault are not one machine) or never said.
   */
  name: string;
  calories: number;
  /** Workouts that measured this machine in calories. */
  calorieSessions: number;
  distance: number;
  /** Workouts that measured this machine in distance. */
  distanceSessions: number;
  /**
   * Workouts on this machine in either unit. Not the sum of the two above: a
   * workout that rode the bike for metres in one part and calories in another is
   * one session.
   */
  sessions: number;
}

/**
 * The engine card: every aerobic number in the period, headline first.
 *
 * Derived from `cardio` rather than replacing it — `cardio` is the honest
 * per-machine ledger, this is the one number that leads and the line that keeps
 * the rest visible. Nothing here is summed across machines or converted between
 * units; the hero is a single measured figure and `rest` names the others as
 * themselves.
 */
/**
 * One machine's total in ONE unit, formatted.
 *
 * Exists so a page can print every aerobic figure side by side without doing its
 * own unit formatting. Cells are never summed, ranked against each other, or
 * converted: a KM cell and a CAL cell measure disjoint sessions, so they sit
 * next to each other as separate facts.
 */
export interface RecapEngineCell {
  /** "Echo Bike" — the machine, not the family, when the period only named one. */
  machine: string;
  /** "5.1" · "707" */
  value: string;
  /** "KM" · "M" · "CAL" */
  unit: string;
  /**
   * Workouts this one cell was measured across.
   *
   * Two cells can name the SAME machine in different units, because calories and
   * metres cover disjoint sessions. Without this count that reads as the card
   * printing one machine twice, or double-counting it.
   */
  sessions: number;
  /** Workouts on this machine in either unit — what a tile showing both units at once counts. */
  machineSessions: number;
}

export interface RecapAerobicStat {
  /** The machine the hero number was put up on — "Echo Bike", not "Bike". */
  machine: string;
  /** "91" — formatted, because the unit it's formatted for travels with it. */
  value: string;
  /** "KM" · "M" · "CAL" */
  unit: string;
  /** "2.2 marathons, back to back" — the outsider-legible comparison. */
  compare: string;
  /**
   * "across 10 sessions" — how many workouts the hero figure was gathered from.
   *
   * The hero is a period total, not one heroic effort, and the card never said so.
   * It matters most when the runner-up line names the same machine again in the
   * other unit: those are different days, and this is what says so.
   */
  heroNote: string;
  /** "+ Run 5.1 km (5 sessions) · Echo Bike 707 cal (3 sessions)". Null when the hero was the only figure. */
  rest: string | null;
  /**
   * Every aerobic figure the period produced, hero first — the same numbers `rest`
   * names in prose, structured for pages that lay them out rather than read them.
   */
  cells: RecapEngineCell[];
}

/**
 * Energy the athlete actually expended — ESTIMATED, and never to be confused with
 * `RecapAerobicStat`.
 *
 * These are two different quantities that share a word, and conflating them is the
 * bug this card exists to end. The engine card's calories are what one fan bike's
 * display counted on the days it was set to calories: measured, one machine, a
 * subset of the period's sessions. This is the whole body across every timed
 * session, and for a real month it lands about TEN TIMES higher. A reader who
 * takes the bike figure for this one concludes they burned a single dinner in a
 * month of training.
 *
 * So it is always a range, never a point. There is no heart rate here — the same
 * 20-minute AMRAP sandbagged and emptied score identically — and the honest
 * response to that is a band wide enough to contain both, not a false precision
 * a wrist strap would embarrass.
 */
export interface RecapEnergyStat {
  /** Rounded low and high bounds, in kcal. */
  low: number;
  high: number;
  /** "11,000–15,600" — the two bounds, formatted, because it is never one number. */
  range: string;
  /** "across 46 of 47 sessions · 18 hours on the clock" — what it was computed over. */
  basis: string;
  /** Minutes the estimate covers. Untimed sessions contribute none. */
  minutes: number;
  timedWorkouts: number;
  /** Sessions with no duration logged. Their effort is missing, so the range is a floor. */
  untimedWorkouts: number;
}

export interface RecapFeltStat {
  vibe: PosterVibeKey;
  count: number;
}

/**
 * How wide a slice of training a recap covers.
 *
 * A week is not a short month: it holds three to five workouts, which is too thin
 * for the card deck and exactly right for one page. `WrappedStoryScreen` renders
 * month and season; `WeekDropPage` renders week. Every builder below stays shared.
 */
export type RecapScope = 'week' | 'month' | 'season';

export interface RecapData {
  id: string;
  scope: RecapScope;
  label: string;
  period: string;
  periodSub: string;
  tagline: string;
  verdict: string;
  tonnage: number;
  tonnageComp: string;
  /**
   * Every rep the period counted, across every non-cardio family.
   *
   * The one number that needs no context to land — a stranger who has never seen
   * a WOD understands "31,480 reps". Summed from `moves`, so it can never
   * disagree with the ledger that lists them.
   */
  totalReps: number;
  /**
   * Reps per session — the same total said as a rate.
   *
   * A five-figure number is a lump until you divide it by the times you showed
   * up; then it is a habit, which is the thing worth bragging about. It is a
   * number and not a sentence because the card sets it in condensed at 1.5x the
   * line it sits in, and a baked string cannot be typeset. Both terms are
   * counted, never estimated. Null on a single-session period, where the rate
   * would be the hero number printed twice.
   */
  repsPerSession: number | null;
  workouts: number;
  prCount: number;
  /**
   * Every workout's EP, summed through the single source of truth.
   *
   * Depends on bodyweight, which is why `buildRecaps` takes it: computing EP
   * against `DEFAULT_BW` when the user has a real weight on file produces a
   * number that silently disagrees with the one their posters showed.
   */
  epTotal: number;
  /**
   * Minutes actually spent training, summed from each workout's own `duration`.
   *
   * NOT `getTimeCapMinutes`, which answers "how much metcon" and returns 0 for
   * pure strength. `duration` is optional, so a session logged without a time
   * contributes nothing — this is a floor built from entered numbers, never an
   * estimate, and a week with no times at all reports 0 rather than a guess.
   */
  moveMinutes: number;
  /** Sessions that worked each part of the body — what the week poster's figure lights. */
  bodyAreas: BodyAreaSessions;
  heaviest: { move: string; value: string } | null;
  /**
   * The week's heaviest barbell moments, asked the way a CrossFitter asks them:
   * what went overhead, and what came off the floor.
   *
   * Two axes rather than one "heaviest", because they are different questions with
   * different answers — a 75kg snatch and a 145kg deadlift are both the best of
   * their kind, and picking one winner would bury the other. Either can be absent;
   * a week that never went overhead prints one row, not a blank one.
   *
   * This is what says the week was HARD rather than long, which a board ranked on
   * reps can never say.
   */
  lifts: RecapLift[];
  /**
   * "45kg" — the mark the PR beat, for the struck-through WAS line.
   *
   * This is what makes a modest top set read as a jump: "50kg" next to a
   * five-figure tonnage card reads small, and "50kg, was 45kg" is the same fact
   * told so a stranger can see it move. Null when no previous best was recorded,
   * or when the one on file is at or above the lift — stale data, and a WAS
   * higher than the PR is worse than silence.
   */
  prPrevious: string | null;
  /** Every non-cardio family, reps-descending — the full ledger, conditioning included. */
  moves: RecapMoveStat[];
  /** The movement that defined the period. Null when nothing resolved to a known family. */
  topMove: RecapMoveStat | null;
  /**
   * The families the period was actually about, `topMove` first.
   *
   * Strength and gymnastics only — conditioning and cardio have their own sections
   * precisely so they can't crowd these out. Capped, so the story stays a story.
   */
  families: RecapMoveStat[];
  /** High-rep conditioning in reps. Kept off the family board, never dropped. */
  conditioning: RecapMoveStat[];
  /**
   * "≈ 170 double unders a session" — one line of context for the closing card.
   *
   * A rate, not a comparison to something outside the app, because conditioning
   * numbers are already legible; what they lack is a sense of what they meant per
   * session. Null when the period is too thin for a rate to say anything.
   */
  conditioningNote: string | null;
  /** Cardio machines, busiest first. Empty when the period had no cardio. */
  cardio: RecapCardioStat[];
  /**
   * Estimated energy expended. Null when the period logged no durations at all.
   *
   * Deliberately NOT adjacent to `aerobic` on the card deck: the two carry the
   * same word and differ by an order of magnitude.
   */
  energy: RecapEnergyStat | null;
  /** The engine card. Null when the period had no aerobic work at all. */
  aerobic: RecapAerobicStat | null;
  /** "This month" facts, each measured on its own axis. */
  highlights: RecapHighlight[];
  felt: RecapFeltStat[];
  bestIds?: string[];
}

export interface UseRecapDataResult {
  /** All completed-period recaps, newest first (widest scope first on ties). */
  recaps: RecapData[];
  /** Recap for the immediately previous Monday-to-Sunday week, if it had workouts. */
  weekRecap: RecapData | null;
  /** Recap for the immediately previous calendar month, if it had workouts. */
  monthRecap: RecapData | null;
  /** Recap for the immediately previous quarter, if it had workouts. */
  seasonRecap: RecapData | null;
  /** Ids of current-drop recaps (last week / month / season) not yet opened. */
  newRecapIds: string[];
  /**
   * Every movement across every period that didn't resolve exactly. Returned
   * rather than written so `buildRecaps` stays pure and testable — the hook
   * owns the Firestore side effect.
   */
  unknownMovements: RecapUnknownMovement[];
  /** The week in progress, Monday to now. Null until the first session of the week. */
  weekSoFar: WeekSoFar | null;
}

/**
 * The current week while it is still being built — what Home shows growing until
 * Monday's recap replaces it. The same measures the finished week leads with,
 * counted the same way, so the strip and the poster can never disagree.
 */
export interface WeekSoFar {
  sessions: number;
  moveMinutes: number;
  /** What kind of work it was: Metcon minutes, the Lower / Upper / Core split and the top move. */
  work: WeekWork;
}

const MONTH_NAMES = [
  'JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
  'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER',
];

const SEASON_LABELS: Record<number, { name: string; sub: string }> = {
  0: { name: 'WINTER', sub: 'JAN — MAR' },
  1: { name: 'SPRING', sub: 'APR — JUN' },
  2: { name: 'SUMMER', sub: 'JUL — SEP' },
  3: { name: 'FALL', sub: 'OCT — DEC' },
};

/**
 * Tonnage as an object you can picture.
 *
 * The low end matters more than the high end. A week is a short period, so a
 * two-session week lands here routinely — and the old floor, "more than you
 * think", is a shrug that reads as a consolation prize. Every rung now names
 * something, because a light week has to get a real line or the page quietly
 * becomes a scoreboard again.
 */
function tonnageComp(kg: number): string {
  if (kg >= 200000) return 'the Statue of Liberty';
  if (kg >= 100000) return 'a blue whale';
  if (kg >= 40000) return 'a Boeing 737';
  if (kg >= 20000) return 'a loaded cement truck';
  if (kg >= 8000) return 'a T-rex off the floor';
  if (kg >= 3000) return 'a small car — fully loaded';
  if (kg >= 1000) return 'a baby elephant';
  if (kg >= 400) return 'a grand piano';
  if (kg >= 150) return 'a vending machine';
  if (kg > 0) return 'a washing machine';
  return 'every rep that counted';
}

/** A format's intensity band, in METs. Never a single value — see `RecapEnergyStat`. */
interface MetBand {
  low: number;
  high: number;
}

/**
 * How hard each format is, in METs — multiples of sitting still.
 *
 * Keyed by `WorkoutFormat` rather than by anything inferred, so the union stays
 * exhaustive: adding a format to the type breaks this table until it is rated,
 * which is the only way a new format can't silently inherit someone else's number.
 *
 * The spread within each band is the intensity we cannot see. Formats with rest
 * written into them (EMOM, intervals) sit lower than formats that run continuously
 * (for time, tabata); strength sits lowest because most of a strength session is
 * spent standing next to a barbell rather than moving it.
 */
const FORMAT_MET: Record<WorkoutFormat, MetBand> = {
  for_time: { low: 9, high: 13 },
  tabata: { low: 9, high: 13 },
  amrap: { low: 9, high: 12 },
  intervals: { low: 8, high: 11 },
  amrap_intervals: { low: 8, high: 11 },
  emom: { low: 7, high: 10 },
  strength: { low: 4, high: 6 },
};

/** Mixed training — for a session saved before `format` was stored, or without one. */
const MIXED_MET: MetBand = { low: 8, high: 11 };

/**
 * The standard MET equation: one MET is 3.5 ml of oxygen per kg per minute, and
 * 200 ml of oxygen is about one kilocalorie.
 *
 * The 3.5 baseline is a population average, so it runs slightly generous for
 * smaller and for female athletes — one more reason the output is a band.
 */
function kcalPerMinute(met: number, bodyweight: number): number {
  return (met * 3.5 * bodyweight) / 200;
}

/**
 * Round to a precision the model can actually support.
 *
 * A four-significant-figure calorie estimate would be claiming to know something
 * this model has no way of knowing.
 */
function roundEnergy(kcal: number): number {
  return kcal >= 1000 ? Math.round(kcal / 100) * 100 : Math.round(kcal / 10) * 10;
}

/**
 * The period's energy expenditure, as a range.
 *
 * Only timed sessions contribute — an untimed one has no minutes to rate, so it
 * adds nothing and the total is a floor. `untimedWorkouts` is carried out so the
 * card can say so rather than quietly reporting low.
 */
function buildEnergyStat(ws: WorkoutWithStats[], bodyweight: number): RecapEnergyStat | null {
  let low = 0;
  let high = 0;
  let minutes = 0;
  let timedWorkouts = 0;
  let untimedWorkouts = 0;

  for (const w of ws) {
    const mins = w.duration ?? 0;
    if (mins <= 0) {
      untimedWorkouts += 1;
      continue;
    }
    const band = w.format ? FORMAT_MET[w.format] : MIXED_MET;
    low += kcalPerMinute(band.low, bodyweight) * mins;
    high += kcalPerMinute(band.high, bodyweight) * mins;
    minutes += mins;
    timedWorkouts += 1;
  }

  if (timedWorkouts === 0) return null;

  const lowRounded = roundEnergy(low);
  const highRounded = roundEnergy(high);
  const sessions = untimedWorkouts > 0
    ? `${timedWorkouts} of ${timedWorkouts + untimedWorkouts}`
    : String(timedWorkouts);
  const hours = Math.round(minutes / 60);

  return {
    low: lowRounded,
    high: highRounded,
    range: `${lowRounded.toLocaleString()}–${highRounded.toLocaleString()}`,
    basis: `across ${sessions} sessions · ${hours} ${hours === 1 ? 'hour' : 'hours'} on the clock`,
    minutes: Math.round(minutes),
    timedWorkouts,
    untimedWorkouts,
  };
}

function monthRecapId(year: number, month: number): string {
  return `month-${year}-${String(month + 1).padStart(2, '0')}`;
}

function seasonRecapId(year: number, quarter: number): string {
  return `season-${year}-q${quarter + 1}`;
}

const MONTH_ABBR = MONTH_NAMES.map(m => m.slice(0, 3));

/** Midnight on the Monday of `d`'s week. Weeks run Monday to Sunday. */
function startOfWeek(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = x.getDay(); // 0 = Sunday, which belongs to the week that began six days earlier
  x.setDate(x.getDate() + (day === 0 ? -6 : 1 - day));
  return x;
}

/**
 * Keyed on the Monday's calendar date rather than an ISO week number, so a week
 * straddling New Year can't collide with week 1 of the neighbouring year. The
 * week number is a label; this is an identity.
 */
function weekRecapId(monday: Date): string {
  const m = String(monday.getMonth() + 1).padStart(2, '0');
  const d = String(monday.getDate()).padStart(2, '0');
  return `week-${monday.getFullYear()}-${m}-${d}`;
}

/** ISO-8601 week number — the week owns whichever year its Thursday falls in. */
function isoWeekNumber(monday: Date): number {
  const thursday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 3);
  const yearStart = new Date(thursday.getFullYear(), 0, 1);
  return Math.ceil(((thursday.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

/** "AUG 11 — 17", or "AUG 28 — SEP 3" when the week crosses a month. */
function weekSubLabel(monday: Date): string {
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  const to = monday.getMonth() === sunday.getMonth()
    ? String(sunday.getDate())
    : `${MONTH_ABBR[sunday.getMonth()]} ${sunday.getDate()}`;
  return `${MONTH_ABBR[monday.getMonth()]} ${monday.getDate()} — ${to}`;
}

function buildRecap(
  ws: WorkoutWithStats[],
  scope: RecapScope,
  id: string,
  period: string,
  periodSub: string,
  year: number,
  unknowns: RecapUnknownMovement[],
  bodyweight: number,
): RecapData {
  const totalVolume = ws.reduce((s, w) => s + (w.totalVolume ?? 0), 0);
  const prCount = ws.filter(w => w.isPR).length;
  const epTotal = ws.reduce((s, w) => s + computeWorkoutEP(w, { bodyweight }).total, 0);
  // `duration` is a float (see the duration-minutes note); round the SUM once rather
  // than each term, so a week of half-minutes doesn't drift by several minutes.
  const moveMinutes = Math.round(ws.reduce((s, w) => s + (w.duration ?? 0), 0));

  const moves = buildMoveStats(ws, unknowns);
  const totalReps = moves.reduce((s, m) => s + m.reps, 0);
  const topMove = pickTopMove(moves);
  const families = pickFamilies(moves, topMove);
  const conditioning = moves.filter(m => m.category === 'conditioning');
  const cardio = buildCardioStats(ws);
  const aerobic = buildAerobicStat(cardio);
  const energy = buildEnergyStat(ws, bodyweight);
  const highlights = buildHighlights(moves, topMove);

  // felt aggregation — count by posterVibe
  const feltMap = new Map<PosterVibeKey, number>();
  for (const w of ws) {
    if (w.posterVibe) {
      feltMap.set(w.posterVibe, (feltMap.get(w.posterVibe) ?? 0) + 1);
    }
  }
  const felt: RecapFeltStat[] = [...feltMap.entries()]
    .map(([vibe, count]) => ({ vibe, count }))
    .sort((a, b) => b.count - a.count);

  // Heaviest PR from workout achievements. The previous best travels with it:
  // "50kg" next to a 96,389kg tonnage card reads small, and "up from 45kg" is
  // what turns the same number back into the jump it actually was.
  let heaviest: { move: string; value: string } | null = null;
  let previousBest: number | null = null;
  let maxWeight = 0;
  for (const w of ws) {
    for (const a of w.achievements ?? []) {
      if (a.type === 'pr' && typeof a.value === 'number' && a.movement && a.value > maxWeight) {
        maxWeight = a.value;
        heaviest = { move: a.movement, value: `${a.value}kg` };
        // Only when it beats the lift — a "previous best" at or above the PR is
        // stale data, and "up from 55kg" under a 50kg PR is worse than silence.
        previousBest = typeof a.previousBest === 'number' && a.previousBest < a.value
          ? a.previousBest
          : null;
      }
    }
  }

  const prPrevious = previousBest !== null ? `${previousBest}kg` : null;

  // The two heaviest barbell moments, read off the stored breakdown where every
  // weight is one the athlete entered. `weightProgression` carries the per-set loads
  // when they climbed, and the top of a climb is the whole point of climbing.
  //
  // Records first, so a lift can be checked against the weight it was set at: a PR
  // badge over a number that wasn't the record would be the poster lying about the
  // proudest thing on it.
  const prByFamily = new Map<MovementFamilyId, number>();
  for (const w of ws) {
    for (const a of w.achievements ?? []) {
      if (a.type !== 'pr' || !a.movement || typeof a.value !== 'number') continue;
      const familyId = resolveMovement(a.movement).familyId;
      if (!familyId) continue;
      const kg = Math.round(a.value);
      if (kg > (prByFamily.get(familyId) ?? 0)) prByFamily.set(familyId, kg);
    }
  }

  const bestLift = new Map<LiftAxis, { lift: string; kg: number; familyId: MovementFamilyId }>();
  for (const w of ws) {
    for (const m of w.workloadBreakdown?.movements ?? []) {
      if (!m.name) continue;
      const resolved = resolveMovement(m.name);
      const axis = resolved.familyId === null ? undefined : LIFT_AXIS[resolved.familyId];
      if (!axis || resolved.familyId === null) continue;
      const peak = Math.max(m.weight ?? 0, ...(m.weightProgression ?? []));
      if (peak <= 0) continue;
      const kg = Math.round(toKg(peak, m.unit === 'lb' ? 'lb' : 'kg'));
      const best = bestLift.get(axis);
      // The canonical name, not the ledger's family label: this row names the lift
      // itself ("Push Press"), where the board's label would flatten it to
      // "Shoulder to Overhead" and prefix an implement 75 KG has already implied.
      if (!best || kg > best.kg) bestLift.set(axis, { lift: resolved.identity, kg, familyId: resolved.familyId });
    }
  }

  const lifts: RecapLift[] = LIFT_ROWS.flatMap(({ axis, label }) => {
    const best = bestLift.get(axis);
    if (!best) return [];
    return [{ label, lift: best.lift, kg: best.kg, pr: prByFamily.get(best.familyId) === best.kg }];
  });

  const workoutWord = ws.length === 1 ? 'workout' : 'workouts';
  // "Your week 33 in the box" reads like a filing reference; a week says "week".
  const periodPhrase = scope === 'week' ? 'week' : period.toLowerCase();
  const verdict = prCount > 0
    ? `${ws.length} ${workoutWord}. ${prCount} ${prCount === 1 ? 'PR' : 'PRs'}. Your ${periodPhrase} in the box.`
    : `${ws.length} ${workoutWord}. You showed up.`;

  const SCOPE_LABEL: Record<RecapScope, string> = {
    week: 'THE WEEK',
    month: 'THE MONTH',
    season: 'THE SEASON',
  };
  const tagline = scope === 'season'
    ? `season ${year}`
    : scope === 'month' ? 'your month, felt' : 'your week';

  return {
    id,
    scope,
    label: SCOPE_LABEL[scope],
    period,
    periodSub,
    tagline,
    verdict,
    tonnage: Math.round(totalVolume),
    tonnageComp: tonnageComp(totalVolume),
    totalReps,
    repsPerSession: ws.length > 1 && totalReps > 0 ? Math.round(totalReps / ws.length) : null,
    workouts: ws.length,
    prCount,
    epTotal: Math.round(epTotal),
    moveMinutes,
    bodyAreas: bodyAreaSessions(ws),
    heaviest,
    lifts,
    prPrevious,
    moves,
    topMove,
    families,
    conditioning,
    conditioningNote: buildConditioningNote(conditioning),
    cardio,
    energy,
    aerobic,
    highlights,
    felt,
    bestIds: ws.map(w => w.id).slice(0, 4),
  };
}

/**
 * Roll every movement up to its registry family and rank by reps.
 *
 * A recap names the movement you'd brag about, so Push Press, Push Jerk and
 * Strict Press land on one "Barbell Shoulder to Overhead" row rather than
 * splitting your top move three ways. The implement is part of that row's
 * identity — a kettlebell snatch is not a barbell snatch — except in
 * pattern-first families, where an air squat and a goblet squat are both squats.
 *
 * Variants keep their own sub-line, so the row can say 551 swings AND
 * "Russian 335 · American 216" without choosing between them.
 *
 * Cardio is excluded here: metres and calories don't belong in a rep ledger.
 * `buildCardioStats` tells that half of the story in its own units.
 */
function buildMoveStats(
  ws: WorkoutWithStats[],
  unknowns: RecapUnknownMovement[],
): RecapMoveStat[] {
  interface VariantBucket {
    reps: number;
    workouts: Set<string>;
  }
  interface Bucket {
    name: string;
    reps: number;
    /**
     * Work this row was measured in TIME rather than reps — a core tabata's four minutes, a
     * plank hold's ninety seconds. Kept beside `reps` rather than converted into them: there is
     * no exchange rate between a minute of hollow hold and a rep of anything, and inventing one
     * is how a row starts out-ranking work it has nothing in common with.
     *
     * Ranking stays on reps alone for exactly that reason. A time-measured row simply reports
     * what it is, which before this was reported as nothing at all — the loop below used to
     * skip any entry with no reps, so every hold and every core dose fell out of the recap.
     */
    seconds: number;
    familyId: MovementFamilyId | null;
    /** Counted as a set of ids: a WOD with three squat legs is ONE squat workout. */
    workouts: Set<string>;
    repsByImplement: Map<MovementImplement, number>;
    variants: Map<string, VariantBucket>;
  }
  const buckets = new Map<string, Bucket>();

  for (const w of ws) {
    for (const m of w.workloadBreakdown?.movements ?? []) {
      const reps = m.totalReps ?? 0;
      const seconds = m.totalTime ?? 0;
      // A row earns its place with EITHER measure. Reps alone was the test, which quietly
      // dropped everything the athlete did on a clock instead of a counter.
      if (!m.name || (reps <= 0 && seconds <= 0)) continue;

      const resolved = resolveMovement(m.name);
      if (isCardioFamily(resolved.familyId)) continue;

      if (resolved.match !== 'exact') {
        unknowns.push({ rawName: m.name, resolved, reps, workoutId: w.id });
      }

      // Usually one family. A compound lands under each of its components — a
      // thruster is a squat AND a shoulder to overhead, and belongs on both rows.
      for (const contribution of contributionsOf(resolved)) {
        // Key off the LABEL, not the family: an implement-split family renders one
        // row per implement, and keying on `familyId` alone would collapse
        // Kettlebell Clean into Barbell Clean under whichever label arrived first.
        // Pattern-first families share a label across implements, so they still
        // merge — which is the point. Unknowns are namespaced so a cleaned-up
        // unknown name can never collide with a real family label.
        const key = `${contribution.familyId === null ? '?' : ''}${contribution.label.toLowerCase()}`;
        const bucket = buckets.get(key) ?? {
          name: contribution.label,
          reps: 0,
          seconds: 0,
          familyId: contribution.familyId,
          workouts: new Set<string>(),
          repsByImplement: new Map<MovementImplement, number>(),
          variants: new Map<string, VariantBucket>(),
        };
        bucket.reps += reps;
        bucket.seconds += seconds;
        bucket.workouts.add(w.id);
        bucket.repsByImplement.set(
          resolved.implement,
          (bucket.repsByImplement.get(resolved.implement) ?? 0) + reps,
        );
        if (contribution.variant) {
          const variant = bucket.variants.get(contribution.variant) ?? { reps: 0, workouts: new Set<string>() };
          variant.reps += reps;
          variant.workouts.add(w.id);
          bucket.variants.set(contribution.variant, variant);
        }
        buckets.set(key, bucket);
      }
    }
  }

  return [...buckets.values()]
    .filter(b => b.reps > 0 || b.seconds > 0)
    .map(b => ({
      name: b.name,
      reps: b.reps,
      seconds: b.seconds,
      familyId: b.familyId,
      category: getFamilyCategory(b.familyId),
      implement: dominantImplement(b.repsByImplement),
      workoutCount: b.workouts.size,
      variants: [...b.variants.entries()]
        .map(([name, v]) => ({ name, reps: v.reps, workoutCount: v.workouts.size }))
        // A lone variant covering the whole row says nothing the row doesn't.
        .filter(v => b.variants.size > 1 || v.reps < b.reps)
        .sort((a, b2) => b2.reps - a.reps || a.name.localeCompare(b2.name)),
    }))
    .sort((a, b) => b.reps - a.reps || a.name.localeCompare(b.name));
}

/** The implement that carried the most reps. Ties break alphabetically, for determinism. */
function dominantImplement(repsByImplement: Map<MovementImplement, number>): MovementImplement {
  let best: MovementImplement = 'bodyweight';
  let bestReps = -1;
  for (const [implement, reps] of [...repsByImplement.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (reps > bestReps) {
      best = implement;
      bestReps = reps;
    }
  }
  return best;
}

/**
 * The categories allowed on the family board, in the order they rank.
 *
 * Conditioning is deliberately absent. 4,250 double-unders is a real number and it
 * gets its own section — but a rep is not a rep, and letting skipping compete with
 * cleans on rep count is the exact failure this board exists to end. Accessory and
 * unplaced movements are absent for the opposite reason: nobody's month was
 * defined by face pulls.
 *
 * Core IS here — it was real work and hiding it would be its own lie — but it can
 * never lead, because `getCategoryRank` sorts it behind every barbell and
 * gymnastics family whatever the rep counts say.
 */
const FEATURED_CATEGORIES: readonly MovementCategory[] = ['strength', 'gymnastics', 'core'];

/** Enough to describe a month, few enough to stay a story rather than a spreadsheet. */
const MAX_FAMILIES = 6;

/**
 * The lifts a CrossFitter measures a training block by. Used only to notice an
 * ABSENCE — "you never touched a deadlift in July" is a fact about a month that no
 * board built from what you DID can ever surface.
 */
const STAPLE_FAMILIES: readonly MovementFamilyId[] = [
  'shoulder_to_overhead', 'squat', 'clean', 'deadlift',
];

type LiftAxis = 'overhead' | 'floor';

/**
 * Which of the two barbell questions each family answers.
 *
 * CrossFit vocabulary, not a taxonomy: "what did you get overhead" and "what did
 * you pull off the floor" are the two things anyone asks about a heavy week. A
 * clean & jerk is overhead even though it starts on the ground, because the finish
 * is what the lift is named for. A back squat comes off a rack and answers neither,
 * which is why it isn't here — this map is deliberately partial.
 */
const LIFT_AXIS: Partial<Record<MovementFamilyId, LiftAxis>> = {
  snatch: 'overhead',
  clean_and_jerk: 'overhead',
  shoulder_to_overhead: 'overhead',
  thruster: 'overhead',
  deadlift: 'floor',
  clean: 'floor',
  sumo_deadlift_high_pull: 'floor',
};

/** Fixed order: overhead reads first, the way a board is written. */
const LIFT_ROWS: readonly { axis: LiftAxis; label: string }[] = [
  { axis: 'overhead', label: 'HEAVIEST OVERHEAD' },
  { axis: 'floor', label: 'HEAVIEST OFF THE FLOOR' },
];

function isFeatured(m: RecapMoveStat): boolean {
  return m.category !== null && FEATURED_CATEGORIES.includes(m.category);
}

/** Loaded work sorts ahead of unloaded work inside a category. */
function loadRank(implement: MovementImplement): number {
  return isLoadedImplement(implement) ? 0 : 1;
}

/**
 * Category first, then load, then reps — the ordering the whole recap turns on.
 *
 * Sorting by reps alone is what put 605 sit-ups above 603 barbell cleans and gave
 * Core the screen time the barbell earned.
 *
 * The category rung alone wasn't enough, because it is coarser than it looks: the
 * registry files Step-up, Wall Ball and a bodyweight Squat as `strength` alongside
 * Clean and Deadlift. They belong there — they ARE strength patterns — but 150
 * step-ups then outranked 96 barbell cleans on rep count, which is the same defect
 * one rung down, and the thing an athlete means when they say the recap shows the
 * easy movements.
 *
 * So load breaks the category tie before reps do: something you picked up outranks
 * something you didn't. Reps only decide between two families doing the same KIND
 * of work with the same KIND of implement.
 */
function byCategoryThenReps(a: RecapMoveStat, b: RecapMoveStat): number {
  return getCategoryRank(a.category) - getCategoryRank(b.category)
    || loadRank(a.implement) - loadRank(b.implement)
    || b.reps - a.reps
    || a.name.localeCompare(b.name);
}

function repsLabel(reps: number): string {
  return `${reps.toLocaleString()} reps`;
}

/**
 * What a movement row's number IS, in the unit that row was actually measured in.
 *
 * One helper rather than a `reps`/`seconds` decision at each call site, because the two are not
 * interchangeable and a site that guessed wrong would print "0 reps" over four minutes of core
 * work. Reps win a tie: a row with both was mostly counted, and its minutes are a detail.
 */
export function moveStatMeasure(stat: Pick<RecapMoveStat, 'reps' | 'seconds'>): string {
  const { value, unit } = moveStatValue(stat);
  return unit ? `${value.toLocaleString()} ${unit}` : repsLabel(value);
}

/**
 * The same answer, split for the places that print the number BIG and the unit small.
 *
 * `unit` is absent on a rep row because every card that shows one already says "reps" in its
 * own voice — a suffix there would be the third copy. It is present on a time row because
 * nothing else on the card would tell the reader those are minutes.
 */
export function moveStatValue(
  stat: Pick<RecapMoveStat, 'reps' | 'seconds'>,
): { value: number; unit?: 'min' } {
  if (stat.reps > 0) return { value: stat.reps };
  return { value: Math.max(1, Math.round(stat.seconds / 60)), unit: 'min' };
}

/**
 * The movement that headlines the recap.
 *
 * It must be a family the registry actually knows: an unrecognised name is as
 * likely to be a mis-parse as a movement ("St + Ing Straddle Good Mornings" is in
 * the live data), and crowning one would put garbage on the card. Unknowns still
 * earn their row on the ledger; they just never lead.
 *
 * Conditioning and core headline only when there was nothing else — a month of
 * nothing but burpees and sit-ups is still that month, and an empty headline would
 * be a worse lie than naming them. The category ladder decides which of them gets
 * the slot; reps only break a tie inside one category.
 */
function pickTopMove(moves: RecapMoveStat[]): RecapMoveStat | null {
  const eligible = moves.filter(m => isFeatured(m) || m.category === 'conditioning');
  return [...eligible].sort(byCategoryThenReps)[0] ?? null;
}

/**
 * The family board: the headline, then the next biggest featured families.
 *
 * Rows stay at the ledger's own grain — a Barbell Clean and a Dumbbell Clean are
 * two rows, same as everywhere else — so a family line is never a total that
 * exists nowhere else in the app.
 */
function pickFamilies(moves: RecapMoveStat[], topMove: RecapMoveStat | null): RecapMoveStat[] {
  const rest = moves.filter(m => isFeatured(m) && m !== topMove).sort(byCategoryThenReps);
  return (topMove ? [topMove, ...rest] : rest).slice(0, MAX_FAMILIES);
}

/**
 * The "This Month" facts.
 *
 * Each is measured on a DIFFERENT axis — frequency, variety, implement — which is
 * what stops the section collapsing back into one leaderboard. Facts are deduped
 * by subject so a dominant family can't win every line and turn five insights into
 * one repeated one.
 *
 * The top move is excluded outright. It usually wins reps, frequency AND its own
 * implement axis, so left in it would fill this card with the headline it already
 * got three slides earlier at hero scale — which is how the section became a
 * near-empty slide restating facts the deck had already made.
 */
function buildHighlights(moves: RecapMoveStat[], topMove: RecapMoveStat | null): RecapHighlight[] {
  const candidates: RecapHighlight[] = [];
  // Unknowns are excluded throughout: a mis-parse must never headline a fact.
  const known = moves.filter(m => m.familyId !== null);

  // Frequency, not volume: the movement you kept coming back to. A different
  // question from "most reps", and often a different answer — which is the point.
  const mostFrequent = [...known].sort(
    (a, b) => b.workoutCount - a.workoutCount || b.reps - a.reps || a.name.localeCompare(b.name),
  )[0];
  if (mostFrequent && mostFrequent.workoutCount > 1) {
    candidates.push({
      kind: 'most_frequent',
      label: 'You kept coming back to',
      subject: mostFrequent.name,
      detail: `${mostFrequent.workoutCount} workouts`,
    });
  }

  const mostDiverse = [...known].sort(
    (a, b) => b.variants.length - a.variants.length || b.reps - a.reps || a.name.localeCompare(b.name),
  )[0];
  if (mostDiverse && mostDiverse.variants.length > 1) {
    candidates.push({
      kind: 'most_diverse',
      label: 'Most ways to do one thing',
      subject: mostDiverse.name,
      detail: `${mostDiverse.variants.length} variations`,
    });
  }

  // Implement is its own axis and the registry already carries it, so "most
  // barbell work" needs no second barbell/kettlebell taxonomy. `known` is
  // reps-descending, so the first match is the biggest.
  const topBarbell = known.find(m => m.implement === 'barbell');
  if (topBarbell) {
    candidates.push({
      kind: 'most_barbell',
      label: 'Most barbell work',
      subject: topBarbell.name,
      detail: repsLabel(topBarbell.reps),
    });
  }

  const topKettlebell = known.find(m => m.implement === 'kettlebell');
  if (topKettlebell) {
    candidates.push({
      kind: 'most_kettlebell',
      label: 'Most kettlebell work',
      subject: topKettlebell.name,
      detail: repsLabel(topKettlebell.reps),
    });
  }

  const untouched = STAPLE_FAMILIES.find(id => !moves.some(m => m.familyId === id));
  if (untouched) {
    candidates.push({
      kind: 'never_touched',
      label: 'Never touched',
      subject: MOVEMENT_FAMILIES[untouched].label,
      detail: 'not once',
    });
  }

  // Seeded with the headline, so no axis can smuggle it back onto this card.
  const seen = new Set<string>(topMove ? [topMove.name] : []);
  return candidates
    .filter(h => {
      if (seen.has(h.subject)) return false;
      seen.add(h.subject);
      return true;
    })
    .slice(0, 5);
}

/**
 * Roll cardio up per machine, keeping calories and distance in separate columns.
 *
 * Sessions are counted per unit rather than per machine because that's what decides
 * which unit leads the card — and because "8 sessions in cal, 3 in metres" is the
 * only honest way to describe a month measured two ways.
 */
function buildCardioStats(ws: WorkoutWithStats[]): RecapCardioStat[] {
  const map = new Map<string, RecapCardioStat>();
  // Specific machine names seen per family — "Echo Bike" but not the bare "Bike".
  // Bucketing still keys on the family label; this only decides what to CALL the row.
  const machines = new Map<string, Set<string>>();

  for (const w of ws) {
    // Per workout, not per movement row: a WOD with three bike legs is one bike session.
    const calorieHits = new Set<string>();
    const distanceHits = new Set<string>();

    for (const m of w.workloadBreakdown?.movements ?? []) {
      if (!m.name) continue;
      const resolved = resolveMovement(m.name);
      if (!isCardioFamily(resolved.familyId)) continue;
      const family = resolved.familyLabel;

      const calories = m.totalCalories ?? 0;
      const distance = m.totalDistance ?? 0;
      if (calories <= 0 && distance <= 0) continue;

      const entry = map.get(family) ?? {
        name: family,
        calories: 0, calorieSessions: 0,
        distance: 0, distanceSessions: 0,
        sessions: 0,
      };
      entry.calories += calories;
      entry.distance += distance;
      if (calories > 0) calorieHits.add(family);
      if (distance > 0) distanceHits.add(family);
      map.set(family, entry);

      if (resolved.canonicalName !== family) {
        const seen = machines.get(family) ?? new Set<string>();
        seen.add(resolved.canonicalName);
        machines.set(family, seen);
      }
    }

    for (const family of calorieHits) map.get(family)!.calorieSessions += 1;
    for (const family of distanceHits) map.get(family)!.distanceSessions += 1;
    for (const family of new Set([...calorieHits, ...distanceHits])) map.get(family)!.sessions += 1;
  }

  return [...map.values()]
    .map(entry => {
      // Name the machine only when the period was unambiguous about it. Two
      // different bikes under one row is a family, not a machine, and calling
      // that mix "Echo Bike" would put work on a machine you never touched.
      const seen = machines.get(entry.name);
      return { ...entry, name: seen?.size === 1 ? [...seen][0] : entry.name };
    })
    // Ranked by how often you were on the machine — the only measure that compares
    // across machines when one is logged in cal and another in metres.
    .sort((a, b) =>
      (b.calorieSessions + b.distanceSessions) - (a.calorieSessions + a.distanceSessions)
      || a.name.localeCompare(b.name)
    );
}

// ── The engine card ──────────────────────────────────────────────────────────

/** One machine's total in ONE unit. Never combined with another entry. */
interface AerobicEntry {
  machine: string;
  unit: 'distance' | 'calories';
  amount: number;
  value: string;
  label: string;
  /** Workouts that measured THIS machine in THIS unit. */
  sessions: number;
  /** Workouts on this machine in either unit. */
  machineSessions: number;
}

/** "3 sessions" · "1 session" — the count, never bare. */
function sessionCount(n: number): string {
  return `${n} ${n === 1 ? 'session' : 'sessions'}`;
}

/**
 * Which aerobic figure leads the card.
 *
 * A distance in kilometres is the only aerobic number that means something to
 * someone who has never touched an erg — "91 km" lands, "707" needs the Echo Bike
 * attached to it before it's even a quantity. So kilometres lead whenever the
 * period has them, calories lead when it doesn't, and a sub-kilometre distance
 * loses to a calorie figure because "600 m" is not the flex the card is for.
 */
function heroRank(entry: AerobicEntry): number {
  if (entry.unit === 'distance') return entry.amount >= 1000 ? 0 : 2;
  return 1;
}

function formatDistance(metres: number): { value: string; unit: string } {
  if (metres < 1000) return { value: String(Math.round(metres)), unit: 'M' };
  const km = metres / 1000;
  return { value: km >= 10 ? String(Math.round(km)) : km.toFixed(1), unit: 'KM' };
}

const MARATHON_KM = 42.195;

/**
 * The comparison under the hero number. Decoration, not data — the measured
 * figure is stated above it in its own unit, and this only says how far that is.
 * Scaled in marathons because it's the one distance a non-athlete still knows.
 */
function distanceComp(metres: number): string {
  const km = metres / 1000;
  if (km >= MARATHON_KM * 2) return `${(km / MARATHON_KM).toFixed(1)} marathons, back to back`;
  if (km >= MARATHON_KM) return 'a marathon, and then some';
  if (km >= 21.1) return 'further than a half marathon';
  if (km >= 10) return 'a 10k, and then some';
  if (km >= 5) return 'a solid 5k';
  return 'every metre earned';
}

/**
 * The comparison under a calorie hero. Says something about the MACHINE — never
 * about the athlete's body, their food, or the period as a whole.
 *
 * This figure is what one fan bike's display counted on the days it happened to be
 * set to calories. It excludes every barbell rep, every run, and every session on
 * that same machine logged in metres instead. An earlier ladder compared it to
 * meals ("a full day's food, gone"), which quietly promised a scope it has never
 * had: a reader takes the line at face value and concludes they burned a single
 * dinner across a month of training. Energy actually expended is a different
 * quantity, an order of magnitude larger, and it is not this number.
 */
function calorieComp(calories: number): string {
  if (calories >= 5000) return 'the fan never cooled down';
  if (calories >= 2000) return 'the fan earned its keep';
  if (calories >= 500) return 'and the fan never forgave you';
  return 'every calorie earned';
}

/**
 * Roll every aerobic number in the period into ONE card, headline first.
 *
 * Previously the month's biggest figure lived as a footnote under the conditioning
 * card — 91km on the bike, in 11px, beneath a caption apologising for it. Aerobic
 * volume is a flex, so it gets hero scale; it just gets it in its own units, on its
 * own card, where it isn't competing with a rep count it was never comparable to.
 */
function buildAerobicStat(cardio: RecapCardioStat[]): RecapAerobicStat | null {
  const entries: AerobicEntry[] = [];
  for (const stat of cardio) {
    if (stat.distance > 0) {
      const { value, unit } = formatDistance(stat.distance);
      entries.push({
        machine: stat.name, unit: 'distance', amount: stat.distance,
        value, label: unit, sessions: stat.distanceSessions, machineSessions: stat.sessions,
      });
    }
    if (stat.calories > 0) {
      entries.push({
        machine: stat.name, unit: 'calories', amount: stat.calories,
        value: Math.round(stat.calories).toLocaleString(), label: 'CAL',
        sessions: stat.calorieSessions, machineSessions: stat.sessions,
      });
    }
  }
  if (entries.length === 0) return null;

  entries.sort((a, b) =>
    heroRank(a) - heroRank(b)
    || b.amount - a.amount
    || a.machine.localeCompare(b.machine),
  );

  const [hero, ...rest] = entries;
  return {
    machine: hero.machine,
    value: hero.value,
    unit: hero.label,
    compare: hero.unit === 'distance' ? distanceComp(hero.amount) : calorieComp(hero.amount),
    // Each runner-up keeps its own machine and its own unit. Adding a calorie
    // total to a distance one, or converting between them, would turn measured
    // numbers into a guess — so the line lists them, it never totals them.
    heroNote: `across ${sessionCount(hero.sessions)}`,
    rest: rest.length > 0
      ? `+ ${rest.map(e => `${e.machine} ${e.value} ${e.label.toLowerCase()} (${sessionCount(e.sessions)})`).join(' · ')}`
      : null,
    cells: entries.map(e => ({
      machine: e.machine, value: e.value, unit: e.label, sessions: e.sessions, machineSessions: e.machineSessions,
    })),
  };
}

/**
 * The conditioning card's one line of context.
 *
 * Derived from the two numbers the row already shows, so it states nothing that
 * wasn't measured. Suppressed below two sessions (a "rate" over one session is
 * the total again, wearing a hat) and below ten a session, where the rate is too
 * small to be the flex the line exists to be.
 */
function buildConditioningNote(conditioning: RecapMoveStat[]): string | null {
  const lead = conditioning[0];
  if (!lead || lead.workoutCount < 2) return null;
  const perSession = Math.round(lead.reps / lead.workoutCount);
  if (perSession < 10) return null;
  return `≈ ${perSession.toLocaleString()} ${lead.name.toLowerCase()}s a session`;
}

/** "3rd". Used where a count is read as a position, not a quantity. */
export function ordinal(n: number): string {
  const teen = n % 100;
  if (teen >= 11 && teen <= 13) return `${n}th`;
  const last = n % 10;
  return `${n}${last === 1 ? 'st' : last === 2 ? 'nd' : last === 3 ? 'rd' : 'th'}`;
}

/**
 * Who the period made you, read off the vibe you tapped most.
 *
 * Every persona celebrates. None of them grades — there is no "scaled", no
 * "room to improve", and no name that would sting to screenshot. `sub` is the
 * handwritten line under the stamp, so it has to sound like a friend saying it.
 */
const PERSONAS: Record<PosterVibeKey, { name: string; sub: string }> = {
  cooked:  { name: 'certified cooked', sub: 'you left it all on the floor' },
  smoked:  { name: 'the redliner',     sub: 'you lived in the pain cave' },
  wrecked: { name: 'fully send',       sub: 'no such thing as too much' },
  sweaty:  { name: 'the furnace',      sub: 'you ran hot all period' },
  solid:   { name: 'the machine',      sub: 'steady, relentless, repeatable' },
  chill:   { name: 'the cruiser',      sub: 'smooth is fast' },
};

export interface RecapPersona {
  /** Lowercase, always — it is set in Caveat as often as it is stamped. */
  name: string;
  sub: string;
  vibe: PosterVibeKey;
  /** Sessions that ended on this vibe. 0 when nothing was tagged. */
  count: number;
}

/**
 * The one persona path. The story stamp, the Me hero and every thumbnail read
 * this — two tables would eventually disagree about who you were that month.
 */
export function getPersona(data: RecapData): RecapPersona {
  const dominant = data.felt[0];
  if (!dominant) {
    return { name: 'you showed up', sub: "that's the whole flex", vibe: 'solid', count: 0 };
  }
  return { ...PERSONAS[dominant.vibe], vibe: dominant.vibe, count: dominant.count };
}

const RECAP_VIEWED_PREFIX = 'wodi_recap_viewed_';

export function isRecapViewed(data: RecapData): boolean {
  if (typeof localStorage === 'undefined') return false;
  return localStorage.getItem(RECAP_VIEWED_PREFIX + data.id) === '1';
}

export function markRecapViewed(data: RecapData): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(RECAP_VIEWED_PREFIX + data.id, '1');
}

/**
 * Pure recap builder. `now` is injected rather than read from the clock so the
 * period boundaries are testable — every recap question is "which side of a month
 * or quarter line does this fall on".
 */
export function buildRecaps(
  workouts: WorkoutWithStats[],
  now: Date = new Date(),
  bodyweight: number = DEFAULT_BW,
): UseRecapDataResult {
  const curMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const curQuarter = Math.floor(now.getMonth() / 3);
  const curQuarterStart = new Date(now.getFullYear(), curQuarter * 3, 1);
  const curWeekStart = startOfWeek(now);

  // Bucket workouts into every completed week / month / quarter (current period excluded).
  // Filed by the day the workout was TRAINED, not the day it was logged — Sunday's
  // session logged on Monday belongs to Sunday's month, and a whole week of boards
  // caught up in one sitting still lands on the days they were actually done.
  const weekBuckets = new Map<string, { monday: Date; ws: WorkoutWithStats[] }>();
  const monthBuckets = new Map<string, { y: number; m: number; ws: WorkoutWithStats[] }>();
  const seasonBuckets = new Map<string, { y: number; q: number; ws: WorkoutWithStats[] }>();
  const thisWeek: WorkoutWithStats[] = [];
  for (const w of workouts) {
    const trained = getEffectiveWorkoutDate(w);
    if (trained >= curWeekStart) thisWeek.push(w);
    const y = trained.getFullYear();
    const m = trained.getMonth();
    if (trained < curWeekStart) {
      const monday = startOfWeek(trained);
      const key = weekRecapId(monday);
      const bucket = weekBuckets.get(key) ?? { monday, ws: [] };
      bucket.ws.push(w);
      weekBuckets.set(key, bucket);
    }
    if (trained < curMonthStart) {
      const key = monthRecapId(y, m);
      const bucket = monthBuckets.get(key) ?? { y, m, ws: [] };
      bucket.ws.push(w);
      monthBuckets.set(key, bucket);
    }
    if (trained < curQuarterStart) {
      const q = Math.floor(m / 3);
      const key = seasonRecapId(y, q);
      const bucket = seasonBuckets.get(key) ?? { y, q, ws: [] };
      bucket.ws.push(w);
      seasonBuckets.set(key, bucket);
    }
  }

  const entries: { data: RecapData; end: number }[] = [];
  // Months alone cover every workout exactly once; weeks and seasons re-walk the
  // same workouts, so collecting from more than one tier would multiply the flag
  // queue by the number of tiers.
  const unknownMovements: RecapUnknownMovement[] = [];
  for (const { monday, ws } of weekBuckets.values()) {
    const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
    entries.push({
      data: buildRecap(
        ws, 'week', weekRecapId(monday),
        `WEEK ${isoWeekNumber(monday)}`, weekSubLabel(monday),
        monday.getFullYear(), [], bodyweight,
      ),
      end: sunday.getTime(),
    });
  }
  for (const { y, m, ws } of monthBuckets.values()) {
    entries.push({
      data: buildRecap(ws, 'month', monthRecapId(y, m), MONTH_NAMES[m], String(y), y, unknownMovements, bodyweight),
      end: new Date(y, m + 1, 0).getTime(),
    });
  }
  for (const { y, q, ws } of seasonBuckets.values()) {
    const info = SEASON_LABELS[q];
    entries.push({
      data: buildRecap(ws, 'season', seasonRecapId(y, q), info.name, `${info.sub} ${y}`, y, [], bodyweight),
      end: new Date(y, q * 3 + 3, 0).getTime(),
    });
  }
  // Newest first; on a tie the widest scope leads, so a season sits above the month
  // that closed with it and a month above its final week.
  const SCOPE_RANK: Record<RecapScope, number> = { season: 0, month: 1, week: 2 };
  entries.sort((a, b) => b.end - a.end || SCOPE_RANK[a.data.scope] - SCOPE_RANK[b.data.scope]);
  const recaps = entries.map(e => e.data);

  // Current drops: the immediately previous week / month / quarter only
  const lastMonday = new Date(curWeekStart.getFullYear(), curWeekStart.getMonth(), curWeekStart.getDate() - 7);
  const lastMonthNum = now.getMonth() === 0 ? 11 : now.getMonth() - 1;
  const lastMonthYear = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
  const lastQ = curQuarter === 0 ? 3 : curQuarter - 1;
  const lastQYear = curQuarter === 0 ? now.getFullYear() - 1 : now.getFullYear();
  const weekRecap = recaps.find(r => r.id === weekRecapId(lastMonday)) ?? null;
  const monthRecap = recaps.find(r => r.id === monthRecapId(lastMonthYear, lastMonthNum)) ?? null;
  const seasonRecap = recaps.find(r => r.id === seasonRecapId(lastQYear, lastQ)) ?? null;

  const newRecapIds = [weekRecap, monthRecap, seasonRecap]
    .filter((d): d is RecapData => d !== null && !isRecapViewed(d))
    .map(d => d.id);

  const weekSoFar: WeekSoFar | null = thisWeek.length === 0 ? null : {
    sessions: thisWeek.length,
    // Same rule as the finished week's `moveMinutes`: round the sum once.
    moveMinutes: Math.round(thisWeek.reduce((s, w) => s + (w.duration ?? 0), 0)),
    work: weekWork(thisWeek),
  };

  return { recaps, weekRecap, monthRecap, seasonRecap, newRecapIds, unknownMovements, weekSoFar };
}

/**
 * Normalized names already reported this session. The flag queue counts
 * occurrences, so re-reporting the same movement on every re-render would
 * inflate the very number triage ranks by.
 */
const flaggedThisSession = new Set<string>();

export function useRecapData(
  workouts: WorkoutWithStats[],
  userId?: string,
  /**
   * The athlete's bodyweight, for the EP sum. Left at `DEFAULT_BW` when the user
   * hasn't set one — but a caller that HAS the real weight must pass it, or the
   * recap's EP disagrees with the posters the same workouts already showed.
   */
  bodyweight?: number,
): UseRecapDataResult {
  const result = useMemo(
    () => buildRecaps(workouts, new Date(), bodyweight ?? DEFAULT_BW),
    [workouts, bodyweight],
  );

  useEffect(() => {
    if (!userId) return;
    for (const unknown of result.unknownMovements) {
      const key = unknown.resolved.canonicalName.toLowerCase();
      if (flaggedThisSession.has(key)) continue;
      flaggedThisSession.add(key);
      void flagMovement(unknown.rawName, unknown.resolved, {
        userId,
        workoutId: unknown.workoutId,
        reps: unknown.reps,
      });
    }
  }, [result, userId]);

  return result;
}
