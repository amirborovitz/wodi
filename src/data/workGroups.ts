/**
 * What a movement does to the muscles — how its work splits between Lower body, Upper body and
 * Core, and how much one rep of it is worth — plus roughly how long one unit takes. Read off the
 * registry FAMILY, never the name, like `bodyAreas.ts`.
 *
 * The one table "This week" on Today reads: the strip says which KIND of week it was ("mostly
 * upper body"), so the athlete can pick tomorrow's WOD (owner, 2026-12-16). Effort, not time —
 * time would make 50 air squats outweigh 25 heavy back squats.
 *
 * - A rep is worth `light` unloaded or light, rising to `heavy` near the athlete's best (weekWork).
 *   `best` is a typical best as a multiple of body weight — it stands in until their own history
 *   holds a heavier one, so a light weight is never read as their max.
 * - Core is the movement's DIRECT core work. A squat or a deadlift only braces it, so it gets a
 *   small share — otherwise Core would be big every week.
 * - `conditioning` moves are mostly lungs. The bike, rower, ski, run and swim have no muscle
 *   split at all: their time is the metcon time, not a share of the muscles.
 *
 * Numbers are ROUGH on purpose (owner rule: roughly, never accurate). A Record over every
 * family, so a new family fails the type check until someone decides what it is.
 */

import type { MovementFamilyId } from './movementRegistry';

export type StrengthGroup = 'lower' | 'upper' | 'core';

export interface FamilyWork {
  /** Shares of the muscle work, summing to 1; null for the machines and the run. */
  groups: Partial<Record<StrengthGroup, number>> | null;
  /** Points for one unloaded or light rep. */
  light: number;
  /** Points for one rep at the athlete's best. */
  heavy: number;
  /** A typical best, as a multiple of body weight. */
  best: number;
  /** Mostly lungs — never the week's top strength move. */
  conditioning?: true;
  /** Seconds one rep takes, rest between reps included. */
  secondsPerRep: number;
  /** Seconds per metre and per calorie, for work measured that way. */
  secondsPerMetre?: number;
  secondsPerCalorie?: number;
}

const w = (lower: number, upper: number, core: number): FamilyWork['groups'] => ({ lower, upper, core });
const LEGS = w(0.9, 0, 0.1);

export const FAMILY_WORK: Record<MovementFamilyId, FamilyWork> = {
  // Full body.
  clean: { groups: w(0.55, 0.35, 0.1), light: 0.3, heavy: 2, best: 1, secondsPerRep: 4 },
  snatch: { groups: w(0.5, 0.4, 0.1), light: 0.3, heavy: 2, best: 0.8, secondsPerRep: 4 },
  clean_and_jerk: { groups: w(0.5, 0.4, 0.1), light: 0.4, heavy: 2.4, best: 1, secondsPerRep: 6 },
  thruster: { groups: w(0.55, 0.35, 0.1), light: 0.3, heavy: 1.6, best: 0.8, secondsPerRep: 3 },
  wall_ball: { groups: w(0.6, 0.35, 0.05), light: 0.25, heavy: 0.6, best: 0.15, secondsPerRep: 3 },
  devil_press: { groups: w(0.4, 0.5, 0.1), light: 0.5, heavy: 1.4, best: 0.4, secondsPerRep: 6 },
  man_maker: { groups: w(0.35, 0.5, 0.15), light: 0.8, heavy: 2, best: 0.4, secondsPerRep: 10 },
  sumo_deadlift_high_pull: { groups: w(0.55, 0.4, 0.05), light: 0.25, heavy: 1, best: 0.6, secondsPerRep: 3 },

  // Lower body.
  squat: { groups: LEGS, light: 0.15, heavy: 2, best: 1.4, secondsPerRep: 3 },
  lunge: { groups: LEGS, light: 0.2, heavy: 1.6, best: 0.8, secondsPerRep: 3, secondsPerMetre: 1.5 },
  step_up: { groups: LEGS, light: 0.2, heavy: 1.2, best: 0.5, secondsPerRep: 3 },
  pistol: { groups: LEGS, light: 0.6, heavy: 1.6, best: 0.5, secondsPerRep: 4 },
  deadlift: { groups: LEGS, light: 0.2, heavy: 2, best: 1.8, secondsPerRep: 4 },
  swing: { groups: w(0.75, 0.15, 0.1), light: 0.2, heavy: 0.8, best: 0.5, secondsPerRep: 2.5 },
  good_morning: { groups: w(0.8, 0, 0.2), light: 0.2, heavy: 1.4, best: 0.8, secondsPerRep: 3 },
  hip_thrust: { groups: w(1, 0, 0), light: 0.2, heavy: 1.4, best: 1.5, secondsPerRep: 3 },

  // Upper body.
  bench_press: { groups: w(0, 0.95, 0.05), light: 0.25, heavy: 2, best: 1, secondsPerRep: 3 },
  shoulder_to_overhead: { groups: w(0, 0.85, 0.15), light: 0.25, heavy: 1.8, best: 0.65, secondsPerRep: 3 },
  push_up: { groups: w(0, 0.9, 0.1), light: 0.25, heavy: 0.8, best: 0.3, secondsPerRep: 2 },
  handstand_push_up: { groups: w(0, 0.9, 0.1), light: 0.8, heavy: 1.2, best: 0.3, secondsPerRep: 4 },
  dip: { groups: w(0, 0.95, 0.05), light: 0.4, heavy: 1.2, best: 0.3, secondsPerRep: 2.5 },
  pull_up: { groups: w(0, 0.9, 0.1), light: 0.5, heavy: 1.4, best: 0.3, secondsPerRep: 2.5 },
  muscle_up: { groups: w(0, 0.85, 0.15), light: 1.2, heavy: 2, best: 0.2, secondsPerRep: 5 },
  strength_row: { groups: w(0, 0.85, 0.15), light: 0.25, heavy: 1.4, best: 0.8, secondsPerRep: 3 },
  ring_row: { groups: w(0, 0.9, 0.1), light: 0.2, heavy: 0.6, best: 0.2, secondsPerRep: 2.5 },
  rope_climb: { groups: w(0, 0.85, 0.15), light: 3, heavy: 4, best: 0.2, secondsPerRep: 25 },
  curl: { groups: w(0, 1, 0), light: 0.15, heavy: 0.8, best: 0.35, secondsPerRep: 2.5 },
  shoulder_prehab: { groups: w(0, 1, 0), light: 0.1, heavy: 0.3, best: 0.1, secondsPerRep: 3 },
  handstand_walk: { groups: w(0, 0.85, 0.15), light: 0.6, heavy: 1, best: 0.2, secondsPerRep: 5, secondsPerMetre: 2 },
  wall_walk: { groups: w(0, 0.8, 0.2), light: 1.5, heavy: 2, best: 0.2, secondsPerRep: 15 },

  // Core — direct work.
  sit_up: { groups: w(0, 0, 1), light: 0.2, heavy: 0.6, best: 0.3, secondsPerRep: 2 },
  toes_to_bar: { groups: w(0, 0.3, 0.7), light: 0.4, heavy: 1, best: 0.2, secondsPerRep: 2.5 },
  core: { groups: w(0, 0, 1), light: 0.2, heavy: 0.6, best: 0.3, secondsPerRep: 2 },

  // Loaded holds that are as much trunk as arms.
  carry: { groups: w(0.3, 0.35, 0.35), light: 0.3, heavy: 1.2, best: 0.6, secondsPerRep: 3, secondsPerMetre: 1 },
  turkish_get_up: { groups: w(0.2, 0.4, 0.4), light: 2, heavy: 4, best: 0.3, secondsPerRep: 30 },

  // Conditioning: muscles a little, lungs a lot.
  burpee: { groups: w(0.45, 0.4, 0.15), light: 0.4, heavy: 0.8, best: 0.2, conditioning: true, secondsPerRep: 4 },
  box_jump: { groups: w(0.95, 0, 0.05), light: 0.25, heavy: 0.5, best: 0.3, conditioning: true, secondsPerRep: 3 },
  double_under: { groups: w(1, 0, 0), light: 0.05, heavy: 0.1, best: 0.1, conditioning: true, secondsPerRep: 0.6 },
  single_under: { groups: w(1, 0, 0), light: 0.02, heavy: 0.05, best: 0.1, conditioning: true, secondsPerRep: 0.5 },
  bike: { groups: null, light: 0, heavy: 0, best: 1, conditioning: true, secondsPerRep: 1, secondsPerMetre: 0.12, secondsPerCalorie: 4 },
  row_erg: { groups: null, light: 0, heavy: 0, best: 1, conditioning: true, secondsPerRep: 1, secondsPerMetre: 0.25, secondsPerCalorie: 3.5 },
  ski: { groups: null, light: 0, heavy: 0, best: 1, conditioning: true, secondsPerRep: 1, secondsPerMetre: 0.27, secondsPerCalorie: 4.5 },
  run: { groups: null, light: 0, heavy: 0, best: 1, conditioning: true, secondsPerRep: 1, secondsPerMetre: 0.3 },
  swim: { groups: null, light: 0, heavy: 0, best: 1, conditioning: true, secondsPerRep: 1, secondsPerMetre: 1 },
};

/** Families measured in metres and calories — their top-move measure is the distance or calories. */
export const CARDIO_FAMILIES: ReadonlySet<MovementFamilyId> = new Set(['bike', 'row_erg', 'ski', 'run', 'swim']);
