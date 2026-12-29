/**
 * What kind of work a week was: how its muscle work split between Lower / Upper / Core, and the
 * one movement that took the most time. (How hard it was, in calories: `sessionEnergy.ts`; the
 * metcons' time: `metconMinutes`.)
 *
 * The split is EFFORT points, not time (owner, 2026-12-16): each rep earns its family's points
 * (`FAMILY_WORK`), from `light` up to `heavy` as the load nears the athlete's best — so 25
 * heavy back squats outweigh 50 light ones, and both outweigh 50 air squats. The best is the
 * heaviest the athlete has saved for that movement, or a typical best for their body weight when
 * that is heavier (a first, light session is never read as their max).
 *
 * A movement the registry can't place adds nothing.
 */

import { resolveMovement, type MovementFamilyId } from './movementRegistry';
import { CARDIO_FAMILIES, FAMILY_WORK, type FamilyWork, type StrengthGroup } from './workGroups';

/** Working time per set of a loaded lift — the rest between heavy sets is part of the work. */
const SECONDS_PER_LOADED_SET = 90;

interface WorkMovement {
  name?: string;
  /** Which of the workout's exercises the movement was done in. */
  exerciseIndex?: number;
  totalReps?: number;
  totalDistance?: number;
  totalCalories?: number;
  totalTime?: number;
  weight?: number;
  /** The different weights used (often just a start and a finish) — never one per set. */
  weightProgression?: number[];
  /** 2 = a pair (one dumbbell in each hand). */
  implementCount?: number;
  unit?: string;
}

export interface WeekWorkWorkout {
  /** Minutes on the workout's clock. */
  duration?: number;
  exercises?: readonly { sets?: readonly { actualReps?: number; weight?: number }[] }[];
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
  /** Not every rep was at `topWeight`: the lift climbed, or began with an empty bar. */
  climbed: boolean;
  /** Sets of the lift, when each was saved with the same reps; else null. */
  sets: number | null;
  seconds: number;
}

export interface WeekWork {
  /** Effort points by muscle group — only their shares mean anything. */
  points: Record<StrengthGroup, number>;
  top: TopMove | null;
}

/** What the split needs beyond the week: the athlete's history (for their bests) and body weight. */
export interface WeekWorkContext {
  history: readonly WeekWorkWorkout[];
  bodyweight: number;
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

/** The load one rep moved: the sets' average when each set was saved, both hands for a pair. */
function repLoad(m: WorkMovement): number {
  const sets = m.weightProgression?.filter((x) => x > 0) ?? [];
  const weight = sets.length ? sets.reduce((a, b) => a + b, 0) / sets.length : (m.weight ?? 0);
  return weight * (m.implementCount === 2 ? 2 : 1);
}

/** The sets a loaded lift was saved in — only when they hold exactly its reps, so they are its own. */
function savedSets(w: WeekWorkWorkout, m: WorkMovement): readonly { actualReps?: number; weight?: number }[] {
  const sets = m.exerciseIndex != null ? w.exercises?.[m.exerciseIndex]?.sets ?? [] : [];
  const reps = sets.reduce((sum, set) => sum + (set.actualReps ?? 0), 0);
  return (m.weight ?? 0) > 0 && sets.length > 1 && reps === m.totalReps ? sets : [];
}

/** The heaviest load the athlete has saved for each movement. */
function bestLoads(history: readonly WeekWorkWorkout[]): Map<string, number> {
  const best = new Map<string, number>();
  for (const w of history) {
    for (const m of w.workloadBreakdown?.movements ?? []) {
      if (!m.name) continue;
      const top = Math.max(m.weight ?? 0, ...(m.weightProgression ?? [])) * (m.implementCount === 2 ? 2 : 1);
      if (top <= 0) continue;
      const id = resolveMovement(m.name).identity;
      best.set(id, Math.max(best.get(id) ?? 0, top));
    }
  }
  return best;
}

/** Reps, or the reps a distance stands for. */
function repsOf(m: WorkMovement, f: FamilyWork): number {
  if (m.totalReps) return m.totalReps;
  if (m.totalDistance && f.secondsPerMetre) return (m.totalDistance * f.secondsPerMetre) / f.secondsPerRep;
  return 0;
}

/** Points one rep earns: light, rising to heavy as the load nears the best — cubed, so a rep at 80% is worth about four at 40%. */
function repPoints(f: FamilyWork, load: number, best: number): number {
  if (load <= 0) return f.light;
  const k = Math.min(1, load / best);
  return f.light + (f.heavy - f.light) * k ** 3;
}

export function weekWork(workouts: readonly WeekWorkWorkout[], { history, bodyweight }: WeekWorkContext): WeekWork {
  const points: Record<StrengthGroup, number> = { lower: 0, upper: 0, core: 0 };
  const moves = new Map<string, TopMove>();
  const saved = bestLoads(history);

  for (const w of workouts) {
    const placed = (w.workloadBreakdown?.movements ?? [])
      .filter((m): m is WorkMovement & { name: string } => !!m.name)
      .map((m) => {
        const r = resolveMovement(m.name);
        return r.familyId ? { m, family: r.familyId, name: r.identity, seconds: roughSeconds(m, r.familyId) } : null;
      })
      .filter((p): p is NonNullable<typeof p> => p !== null && p.seconds > 0);

    for (const { m, family, name } of placed) {
      const f = FAMILY_WORK[family];
      if (!f.groups) continue;
      const load = repLoad(m);
      const earned = repsOf(m, f) * repPoints(f, load, Math.max(saved.get(name) ?? 0, f.best * bodyweight, load));
      for (const [group, share] of Object.entries(f.groups) as [StrengthGroup, number][]) points[group] += earned * share;
    }

    const rough = placed.reduce((s, p) => s + p.seconds, 0);
    if (rough === 0) continue;
    // The top move is the one that took the most time: the workout's clock, shared out by the rough times.
    const scale = (w.duration ?? 0) > 0 ? ((w.duration as number) * 60) / rough : 1;

    for (const p of placed) {
      const seconds = p.seconds * scale;
      const prev = moves.get(p.name);
      const sets = savedSets(w, p.m);
      const sameReps = sets.length > 0 && sets.every((set) => set.actualReps === sets[0].actualReps);
      const isUneven = new Set(p.m.weightProgression ?? []).size > 1 || new Set(sets.map((set) => set.weight ?? 0)).size > 1;
      const weight = Math.max(p.m.weight ?? 0, ...(p.m.weightProgression ?? [])) || null;
      moves.set(p.name, {
        name: p.name,
        family: p.family,
        reps: (prev?.reps ?? 0) + (p.m.totalReps ?? 0),
        calories: (prev?.calories ?? 0) + (p.m.totalCalories ?? 0),
        metres: (prev?.metres ?? 0) + (p.m.totalDistance ?? 0),
        topWeight: Math.max(prev?.topWeight ?? 0, weight ?? 0) || null,
        climbed: isUneven || (prev != null && (prev.climbed || prev.topWeight !== weight)),
        weightUnit: p.m.unit === 'lb' ? 'lb' : (prev?.weightUnit ?? 'kg'),
        // Sets only say "5×5" when the week holds that lift once; twice, they'd be added across days.
        sets: !prev && sameReps ? sets.length : null,
        seconds: (prev?.seconds ?? 0) + seconds,
      });
    }
  }

  // The bike would be the top move nearly every week (11 real weeks, 2026-12-09: 10 of them),
  // so the top move is the strength move with the most time.
  // A week with no strength work at all takes its top conditioning move.
  const isEngine = (m: TopMove): boolean => FAMILY_WORK[m.family].conditioning === true;
  let top: TopMove | null = null;
  for (const m of moves.values()) {
    if (!top || (isEngine(top) && !isEngine(m)) || (isEngine(top) === isEngine(m) && m.seconds > top.seconds)) top = m;
  }
  return { points, top };
}

/** The top move in its natural measure: "Echo Bike · 48 cal", "Back Squat · 5×5 @ 100 kg", "46 reps · top 100 kg". */
export function topMoveMeasure(top: TopMove): string {
  const cardio = CARDIO_FAMILIES.has(top.family);
  if (cardio && top.calories > 0) return `${Math.round(top.calories)} cal`;
  if (top.metres > 0 && (cardio || top.reps === 0)) {
    return top.metres >= 1000 ? `${+(top.metres / 1000).toFixed(1)} km` : `${Math.round(top.metres)} m`;
  }
  if (top.reps > 0) {
    const load = top.topWeight ? `${top.climbed ? ' · top' : ' @'} ${+top.topWeight.toFixed(1)} ${top.weightUnit}` : '';
    if (top.sets) return `${top.sets}×${top.reps / top.sets}${load}`;
    return `${top.reps} reps${load}`;
  }
  return `${Math.round(top.seconds / 60)} min`;
}

export const STRENGTH_GROUPS: readonly StrengthGroup[] = ['lower', 'upper', 'core'];
