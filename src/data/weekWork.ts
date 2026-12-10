/**
 * What kind of work a week was: its Metcon minutes, how its movements split between Lower /
 * Upper / Core, and the one movement that took the most time.
 *
 * METCON MINUTES come from the PARTS, not the movements. Nobody can say how much of an EMOM was
 * the bike and how much the clean & jerks — the metcon is the clock it ran on, whatever was in
 * it. A part is a metcon when the AI says it is one (`type` 'wod', or a 'cardio' piece like a 5k
 * row); a strength part stays strength even on a clock.
 *
 * Time, not reps: reps would let 50 air squats outweigh 5 heavy squats. Each workout's own
 * clock (`duration`) is the real number; it is shared between that workout's movements in
 * proportion to how long each one roughly takes (`FAMILY_WORK`), or by the time the athlete
 * logged for a movement when there is one. A workout with no clock keeps the rough times.
 *
 * A movement the registry can't place adds nothing and takes no share of the clock.
 */

import type { Exercise } from '../types';
import { blockClockSeconds } from '../utils/blockClock';
import { resolveMovement, type MovementFamilyId } from './movementRegistry';
import { CARDIO_FAMILIES, FAMILY_WORK, type StrengthGroup, type WorkGroup } from './workGroups';

/** Working time per set of a loaded lift — the rest between heavy sets is part of the work. */
const SECONDS_PER_LOADED_SET = 90;

interface WorkMovement {
  name?: string;
  totalReps?: number;
  totalDistance?: number;
  totalCalories?: number;
  totalTime?: number;
  weight?: number;
  weightProgression?: number[];
  unit?: string;
}

/** The fields of a saved part its metcon time is read from. */
type WorkPart = Partial<Pick<Exercise,
  'type' | 'loggingMode' | 'sets' | 'workDuration' | 'restDuration' | 'intervalCount'
  | 'intervalSeconds' | 'intervalRestSeconds' | 'partnerWorkout' | 'partnerSplit'>>;

export interface WeekWorkWorkout {
  /** Minutes on the workout's clock. */
  duration?: number;
  exercises?: readonly WorkPart[];
  workloadBreakdown?: { movements?: readonly WorkMovement[] };
}

/** The movement that took the most time this week, with what it adds up to. */
export interface TopMove {
  name: string;
  family: MovementFamilyId;
  reps: number;
  calories: number;
  metres: number;
  /** Heaviest load, when any. */
  topWeight: number | null;
  weightUnit: 'kg' | 'lb';
  /** Sets with a load, when every one was saved as its own set; else null. */
  sets: number | null;
  seconds: number;
}

export interface WeekWork {
  /** Minutes the week spent in metcons — each metcon part's own clock. */
  metconMinutes: number;
  /** The movements' time, shared out by kind; only the Lower / Upper / Core shares are shown. */
  minutes: Record<WorkGroup, number>;
  top: TopMove | null;
}

/** Rough seconds for one saved movement total, before the workout's clock is shared out. */
function roughSeconds(m: WorkMovement, family: MovementFamilyId): number {
  if (m.totalTime && m.totalTime > 0) return m.totalTime;
  const f = FAMILY_WORK[family];
  let s = 0;
  if (m.totalCalories && f.secondsPerCalorie) s += m.totalCalories * f.secondsPerCalorie;
  else if (m.totalDistance && f.secondsPerMetre) s += m.totalDistance * f.secondsPerMetre;
  else if (m.totalReps) s += m.totalReps * f.secondsPerRep;
  const sets = m.weightProgression?.length ?? 0;
  if ((m.weight ?? 0) > 0 && sets > 1) s += sets * SECONDS_PER_LOADED_SET;
  return s;
}

const isMetcon = (part: WorkPart): boolean => part.type === 'wod' || part.type === 'cardio';

/** A metcon part's time: the athlete's finish on a for-time part, else the clock the board set. */
function metconPartSeconds(part: WorkPart): number {
  const finish = part.loggingMode === 'for_time'
    ? Math.max(0, ...(part.sets ?? []).map((set) => set.time ?? 0))
    : 0;
  return finish > 0 ? finish : blockClockSeconds(part);
}

/**
 * Minutes a workout spent in metcons. A workout that is nothing but metcon is metcon for all of
 * its own time — that also covers a metcon part saved without a clock of its own.
 */
function workoutMetconMinutes(w: WeekWorkWorkout): number {
  const parts = w.exercises ?? [];
  const metcon = parts.filter(isMetcon);
  if (metcon.length === 0) return 0;
  const minutes = metcon.reduce((s, part) => s + metconPartSeconds(part), 0) / 60;
  return metcon.length === parts.length ? Math.max(minutes, w.duration ?? 0) : minutes;
}

export function weekWork(workouts: readonly WeekWorkWorkout[]): WeekWork {
  const minutes: Record<WorkGroup, number> = { engine: 0, lower: 0, upper: 0, core: 0 };
  const moves = new Map<string, TopMove>();
  let metconMinutes = 0;

  for (const w of workouts) {
    metconMinutes += workoutMetconMinutes(w);
    const placed = (w.workloadBreakdown?.movements ?? [])
      .filter((m): m is WorkMovement & { name: string } => !!m.name)
      .map((m) => {
        const r = resolveMovement(m.name);
        return r.familyId ? { m, family: r.familyId, name: r.identity, seconds: roughSeconds(m, r.familyId) } : null;
      })
      .filter((p): p is NonNullable<typeof p> => p !== null && p.seconds > 0);
    const rough = placed.reduce((s, p) => s + p.seconds, 0);
    if (rough === 0) continue;
    // The workout's clock is the real number; the rough times only share it out.
    const scale = (w.duration ?? 0) > 0 ? ((w.duration as number) * 60) / rough : 1;

    for (const p of placed) {
      const seconds = p.seconds * scale;
      for (const [group, share] of Object.entries(FAMILY_WORK[p.family].groups) as [WorkGroup, number][]) {
        minutes[group] += (seconds * share) / 60;
      }
      const prev = moves.get(p.name);
      const sets = (p.m.weight ?? 0) > 0 && (p.m.weightProgression?.length ?? 0) > 1 ? p.m.weightProgression!.length : null;
      const weight = Math.max(p.m.weight ?? 0, ...(p.m.weightProgression ?? [])) || null;
      moves.set(p.name, {
        name: p.name,
        family: p.family,
        reps: (prev?.reps ?? 0) + (p.m.totalReps ?? 0),
        calories: (prev?.calories ?? 0) + (p.m.totalCalories ?? 0),
        metres: (prev?.metres ?? 0) + (p.m.totalDistance ?? 0),
        topWeight: Math.max(prev?.topWeight ?? 0, weight ?? 0) || null,
        weightUnit: p.m.unit === 'lb' ? 'lb' : (prev?.weightUnit ?? 'kg'),
        // Sets only say "5×5" when the week holds that lift once; twice, they'd be added across days.
        sets: prev ? null : sets,
        seconds: (prev?.seconds ?? 0) + seconds,
      });
    }
  }

  // The bike would be the top move nearly every week (11 real weeks, 2026-12-09: 10 of them),
  // so the top move is the strength move with the most time.
  // A week with no strength work at all takes its top Engine move.
  const isEngine = (m: TopMove): boolean => (FAMILY_WORK[m.family].groups.engine ?? 0) >= 1;
  let top: TopMove | null = null;
  for (const m of moves.values()) {
    if (!top || (isEngine(top) && !isEngine(m)) || (isEngine(top) === isEngine(m) && m.seconds > top.seconds)) top = m;
  }
  return { metconMinutes, minutes, top };
}

/** The top move in its natural measure: "Echo Bike · 48 cal", "Back Squat · 5×5 @ 100 kg". */
export function topMoveMeasure(top: TopMove): string {
  const cardio = CARDIO_FAMILIES.has(top.family);
  if (cardio && top.calories > 0) return `${Math.round(top.calories)} cal`;
  if (top.metres > 0 && (cardio || top.reps === 0)) {
    return top.metres >= 1000 ? `${+(top.metres / 1000).toFixed(1)} km` : `${Math.round(top.metres)} m`;
  }
  if (top.reps > 0) {
    const load = top.topWeight ? ` @ ${+top.topWeight.toFixed(1)} ${top.weightUnit}` : '';
    if (top.sets && top.reps % top.sets === 0) return `${top.sets}×${top.reps / top.sets}${load}`;
    return `${top.reps} reps${load}`;
  }
  return `${Math.round(top.seconds / 60)} min`;
}

export const STRENGTH_GROUPS: readonly StrengthGroup[] = ['lower', 'upper', 'core'];
