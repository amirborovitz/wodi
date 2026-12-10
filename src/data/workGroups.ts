/**
 * What KIND of work a movement is — Engine, Lower body, Upper body or Core — and roughly how
 * long one unit of it takes. Read off the registry FAMILY, never the name, like `bodyAreas.ts`.
 *
 * The one table "This week" on Today reads (spec: wodi-today-recaps-and-this-week.md §4).
 * A body map can't tell weeks apart — one CrossFit session touches almost every part — but
 * "mostly lower body" vs "mostly upper body" can.
 *
 * - ENGINE is kept out of the strength split: nearly every workout has some, so as a share
 *   it would win every week.
 * - Full-body lifts count half Lower, half Upper, so no lift gets an arbitrary single label.
 *
 * Times are ROUGH on purpose (owner rule: roughly, never accurate). They only decide how a
 * workout's own clock is shared out between its movements; the workout's duration is the
 * real number. A Record over every family, so a new family fails the type check until
 * someone decides what it is.
 */

import type { MovementFamilyId } from './movementRegistry';

export type WorkGroup = 'engine' | 'lower' | 'upper' | 'core';
export type StrengthGroup = Exclude<WorkGroup, 'engine'>;

export interface FamilyWork {
  /** Shares of each group, summing to 1. */
  groups: Partial<Record<WorkGroup, number>>;
  /** Seconds one rep takes, rest between reps included. */
  secondsPerRep: number;
  /** Seconds per metre and per calorie, for work measured that way. */
  secondsPerMetre?: number;
  secondsPerCalorie?: number;
}

const ENGINE = { engine: 1 };
const LOWER = { lower: 1 };
const UPPER = { upper: 1 };
const CORE = { core: 1 };
const FULL = { lower: 0.5, upper: 0.5 };

export const FAMILY_WORK: Record<MovementFamilyId, FamilyWork> = {
  // Full body: half Lower, half Upper.
  clean: { groups: FULL, secondsPerRep: 4 },
  snatch: { groups: FULL, secondsPerRep: 4 },
  clean_and_jerk: { groups: FULL, secondsPerRep: 6 },
  thruster: { groups: FULL, secondsPerRep: 3 },
  wall_ball: { groups: FULL, secondsPerRep: 3 },
  devil_press: { groups: FULL, secondsPerRep: 6 },
  man_maker: { groups: FULL, secondsPerRep: 10 },
  sumo_deadlift_high_pull: { groups: FULL, secondsPerRep: 3 },

  // Lower body.
  squat: { groups: LOWER, secondsPerRep: 3 },
  lunge: { groups: LOWER, secondsPerRep: 3, secondsPerMetre: 1.5 },
  step_up: { groups: LOWER, secondsPerRep: 3 },
  pistol: { groups: LOWER, secondsPerRep: 4 },
  deadlift: { groups: LOWER, secondsPerRep: 4 },
  swing: { groups: LOWER, secondsPerRep: 2.5 },
  good_morning: { groups: LOWER, secondsPerRep: 3 },
  hip_thrust: { groups: LOWER, secondsPerRep: 3 },

  // Upper body.
  bench_press: { groups: UPPER, secondsPerRep: 3 },
  shoulder_to_overhead: { groups: UPPER, secondsPerRep: 3 },
  push_up: { groups: UPPER, secondsPerRep: 2 },
  handstand_push_up: { groups: UPPER, secondsPerRep: 4 },
  dip: { groups: UPPER, secondsPerRep: 2.5 },
  pull_up: { groups: UPPER, secondsPerRep: 2.5 },
  muscle_up: { groups: UPPER, secondsPerRep: 5 },
  strength_row: { groups: UPPER, secondsPerRep: 3 },
  ring_row: { groups: UPPER, secondsPerRep: 2.5 },
  rope_climb: { groups: UPPER, secondsPerRep: 25 },
  curl: { groups: UPPER, secondsPerRep: 2.5 },
  shoulder_prehab: { groups: UPPER, secondsPerRep: 3 },
  handstand_walk: { groups: UPPER, secondsPerRep: 5, secondsPerMetre: 2 },
  wall_walk: { groups: UPPER, secondsPerRep: 15 },

  // Core.
  sit_up: { groups: CORE, secondsPerRep: 2 },
  toes_to_bar: { groups: CORE, secondsPerRep: 2.5 },
  core: { groups: CORE, secondsPerRep: 2 },

  // Loaded holds that are as much trunk as arms.
  carry: { groups: { upper: 0.5, core: 0.5 }, secondsPerRep: 3, secondsPerMetre: 1 },
  turkish_get_up: { groups: { upper: 0.5, core: 0.5 }, secondsPerRep: 30 },

  // Engine.
  burpee: { groups: ENGINE, secondsPerRep: 4 },
  box_jump: { groups: ENGINE, secondsPerRep: 3 },
  double_under: { groups: ENGINE, secondsPerRep: 0.6 },
  single_under: { groups: ENGINE, secondsPerRep: 0.5 },
  bike: { groups: ENGINE, secondsPerRep: 1, secondsPerMetre: 0.12, secondsPerCalorie: 4 },
  row_erg: { groups: ENGINE, secondsPerRep: 1, secondsPerMetre: 0.25, secondsPerCalorie: 3.5 },
  ski: { groups: ENGINE, secondsPerRep: 1, secondsPerMetre: 0.27, secondsPerCalorie: 4.5 },
  run: { groups: ENGINE, secondsPerRep: 1, secondsPerMetre: 0.3 },
  swim: { groups: ENGINE, secondsPerRep: 1, secondsPerMetre: 1 },
};

/** Families measured in metres and calories — their top-move measure is the distance or calories. */
export const CARDIO_FAMILIES: ReadonlySet<MovementFamilyId> = new Set(['bike', 'row_erg', 'ski', 'run', 'swim']);
