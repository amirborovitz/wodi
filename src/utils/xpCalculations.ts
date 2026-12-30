import { isMobilitySession } from './mobilitySession';
import type { Exercise, Workout, WorkoutType, EPBreakdown } from '../types';

// ============================================
// EP (Effort Points) Constants
// ============================================

export const EP_BASE = 10;           // Every completed workout
export const EP_METCON_RATE = 3;     // Per EFFORT minute — see effortMinutes()
export const EP_VOLUME_RATE = 0.5;   // Per (totalVolume / bodyweight) unit
export const EP_DISTANCE_RATE = 0.01; // Per meter of distance
export const EP_CALORIE_RATE = 0.3;  // Per calorie — AIR-BIKE anchor (Echo/Assault). Other
                                     // machines scale down via calorieRateForMovement().
                                     // Anchored to TIME, not distance: ~20 air-bike cal ≈ 2 min
                                     // ≈ 6 EP of time, so a cardio minute counts ~double (its
                                     // time + a roughly equal calorie bonus) without overtaking
                                     // time as the primary effort signal.
export const EP_CARRY_MULTIPLIER = 2.5; // Weighted carry multiplier
export const EP_PR_BONUS = 25;       // Per PR achieved
export const EP_BODYWEIGHT_RATE = 0.5;  // Same as volume rate, for bodyweight movements
export const EP_REST_CREDIT = 0.25;  // A minute waiting your turn mid-piece counts as this much work
export const EP_PUSH_EXPONENT = 1.15; // Beating the cap counts a little more than linearly
export const EP_PUSH_MAX = 2;        // The cap-over-finish push never counts beyond ×2
export const DEFAULT_BW = 75;        // Fallback bodyweight (kg)

// ============================================
// EP Calculations
// ============================================

const CARRY_PATTERNS = [
  'carry', 'farmer', 'suitcase', 'yoke', 'sandbag',
  'sled push', 'sled pull', 'sled drag', 'plate run',
  'weighted run', 'weighted walk', 'ruck',
];

/**
 * Check if a movement is a weighted carry (farmer walks, sled pushes, etc.)
 */
export function isWeightedCarry(movementName: string): boolean {
  const name = movementName.toLowerCase();
  return CARRY_PATTERNS.some(p => name.includes(p));
}

/**
 * Distance-EP weighting per machine. Air bikes report hugely inflated distance for the work done
 * (2 km echo in ~3:30 is little real travel), so raw-meter EP over-pays them and a distance-logged
 * bike out-scores the SAME ride logged by calories. Each machine's meters are discounted to match
 * its (time-anchored) calorie value: 2 km echo ≈ 40 cal ≈ 12 EP either way. Run/Row/SkiErg report
 * honest distance and keep the full rate.
 */
export function machineDistanceMultiplier(name: string): number {
  const n = name.toLowerCase();
  // Air bikes (Echo / Assault / generic "air bike") — most inflated distance.
  if (/echo|assault/.test(n) || (/\bair\b/.test(n) && /bike/.test(n))) return 0.6;
  // Concept2 BikeErg — also covers far more distance than the effort warrants.
  if (/erg/.test(n) && /bike/.test(n)) return 0.4;
  // Run, Row, SkiErg, and everything else: honest distance.
  return 1.0;
}

/**
 * Calculate distance EP from workout movement breakdown.
 * Weighted carries get a 2.5x multiplier; cardio machines with inflated distance readouts
 * (air bikes, bike-ergs) get discounted via machineDistanceMultiplier; everything else is 1.0x.
 */
export function calculateDistanceEP(
  movements: Array<{ name: string; totalDistance?: number; weight?: number }>
): number {
  let distanceEP = 0;
  for (const mov of movements) {
    if (!mov.totalDistance || mov.totalDistance <= 0) continue;
    const baseEP = mov.totalDistance * EP_DISTANCE_RATE;
    const isWeighted = isWeightedCarry(mov.name) || (mov.weight != null && mov.weight > 0);
    const multiplier = isWeighted ? EP_CARRY_MULTIPLIER : machineDistanceMultiplier(mov.name);
    distanceEP += baseEP * multiplier;
  }
  return Math.floor(distanceEP);
}

/**
 * EP earned per calorie, by machine. A calorie is NOT equal across ergs: an air-bike calorie is
 * the hardest to earn, a bike-erg calorie the easiest, so a flat rate would over-pay the easy
 * machines. Each rate is anchored to the TIME that many calories takes (~2 min of hard work → a
 * calorie bonus ≈ that time's EP), so calories stay a modifier under the time backbone rather
 * than overtaking it. Mirrors the machine distance-equivalence table in exerciseDefinitions.ts.
 */
export function calorieRateForMovement(name: string): number {
  const n = name.toLowerCase();
  // Air bikes (Echo / Assault / generic "air bike") — stingiest calories, the anchor rate.
  if (/echo|assault/.test(n) || (/\bair\b/.test(n) && /bike/.test(n))) return EP_CALORIE_RATE;
  // Concept2 BikeErg — calories come fastest, so a calorie is worth the least effort.
  if (/erg/.test(n) && /bike/.test(n)) return 0.15;
  // Rower / SkiErg — cheaper than an air bike, harder than a bike-erg.
  if (/\brow|\bski/.test(n)) return 0.2;
  // Unknown cardio machine: treat like a rower, never assume the air-bike anchor.
  return 0.2;
}

/**
 * Calculate calorie EP from cardio-machine movements (Echo Bike, Row, Ski, etc.).
 * Machine calories are a direct measure of work output that the formula previously ignored
 * entirely — a 400-cal Echo Bike piece earned zero EP. Calories are the better cardio metric
 * because they track PACE where distance can't: the same 1 km burns ~20 cal at a hard pull
 * (1:39) but ~17 cal easy (1:55), so a faster effort rightly earns more.
 *
 * Each machine's rate comes from calorieRateForMovement (air bike is the anchor; rower/ski/bike-
 * erg calories are cheaper and scale down) so the same displayed calorie count isn't over-paid
 * on the machines that hand out calories easily.
 */
export function calculateCalorieEP(
  movements: Array<{ name?: string; totalCalories?: number }>
): number {
  let calorieEP = 0;
  for (const mov of movements) {
    if (!mov.totalCalories || mov.totalCalories <= 0) continue;
    calorieEP += mov.totalCalories * calorieRateForMovement(mov.name ?? '');
  }
  return Math.floor(calorieEP);
}

// ============================================
// Bodyweight Movement Difficulty Tiers
// ============================================

const BW_HIGH_TIER = [
  'burpee', 'muscle-up', 'muscle up', 'bar muscle-up', 'ring muscle-up',
  'hspu', 'handstand push-up', 'handstand push up',
  'rope climb', 'man-maker', 'manmaker', 'devil press',
];

const BW_MEDIUM_TIER = [
  'pull-up', 'pullup', 'chin-up', 'chest-to-bar', 'c2b',
  'push-up', 'pushup', 'push up',
  'box jump', 'box jump over',
  'toes-to-bar', 'ttb', 'toes to bar',
  'knee-to-elbow', 'knees-to-elbow',
  'dip', 'ring dip', 'bar dip',
  'pistol', 'pistol squat',
  'ghd sit-up', 'ghd',
];

const BW_LOW_TIER = [
  'sit-up', 'situp', 'sit up',
  'air squat', 'squat',
  'lunge', 'walking lunge',
  'plank', 'jumping jack', 'star jump',
  'mountain climber', 'flutter kick',
  'double-under', 'double under', 'du',
  'single-under', 'single under',
  'skip', 'jump rope',
];

/**
 * Get the bodyweight difficulty multiplier for a movement.
 * Returns 0 if the movement is not recognized as bodyweight.
 */
function getBodyweightTier(movementName: string): number {
  const name = movementName.toLowerCase();
  if (BW_HIGH_TIER.some(p => name.includes(p))) return 0.7;
  if (BW_MEDIUM_TIER.some(p => name.includes(p))) return 0.5;
  if (BW_LOW_TIER.some(p => name.includes(p))) return 0.3;
  return 0;
}

/**
 * Calculate bodyweight EP from unweighted movements in the breakdown.
 * Only counts movements that have reps but no weight.
 */
export function calculateBodyweightEP(
  movements: Array<{ name: string; totalReps?: number; weight?: number }>
): number {
  let virtualVolume = 0;
  for (const mov of movements) {
    if (!mov.totalReps || mov.totalReps <= 0) continue;
    // Skip weighted movements — they're already counted in volume EP
    if (mov.weight && mov.weight > 0) continue;
    const tier = getBodyweightTier(mov.name);
    if (tier <= 0) continue;
    virtualVolume += mov.totalReps * tier;
  }
  return Math.floor(virtualVolume * EP_BODYWEIGHT_RATE);
}

/**
 * How long, and how hard, the athlete actually worked — in minutes of solo, at-the-cap effort.
 *
 * One idea where there used to be two (time from the cap + a separate intensity bonus that only
 * the post-log screen ever saw, so one workout had two EP numbers):
 *
 * - The minutes are YOURS: a for-time finish, not the cap. Not finishing counts as the cap.
 * - The push is the cap over your finish (30 cap, done in 20 → ×1.5, at most ×2). It counts a
 *   little more than linearly, so the faster athlete earns slightly MORE than the one who used the
 *   whole cap — shorter, but harder. An AMRAP or EMOM is its length for everyone: push ×1.
 * - On a team, you work your share of the clock (`activeShare`, the AI's read of how the work is
 *   arranged — one at a time, overlapping, side by side) and the rest is not nothing: waiting for
 *   your turn mid-piece counts at EP_REST_CREDIT. A team of 4 on a 20-minute clock, one at a
 *   time: 20 × (¼ + ¾ × ¼) ≈ 8.75 minutes — a bit more than 20 / 4.
 *
 * Pinned with worked examples in xpCalculations.test.ts.
 */
export interface EffortClock {
  /** The cap, or the clock's length. 0 when the piece has none. */
  clockMinutes: number;
  /** A for-time finish, when there is one. */
  finishMinutes?: number;
  /** Share of the clock this athlete works — 1 alone or side by side. */
  activeShare?: number;
  /** The whole session is mobility: moving, never working against a clock. */
  gentle?: boolean;
}

export function effortMinutes({ clockMinutes, finishMinutes, activeShare, gentle }: EffortClock): number {
  const finished = finishMinutes != null && finishMinutes > 0 && (clockMinutes <= 0 || finishMinutes < clockMinutes)
    ? finishMinutes
    : undefined;
  const minutes = finished ?? clockMinutes;
  if (!(minutes > 0)) return 0;
  // An easy hour of yoga is an hour of what a rest mid-piece is worth, not an hour of metcon.
  if (gentle) return minutes * EP_REST_CREDIT;
  const push = finished != null && clockMinutes > 0 ? Math.min(clockMinutes / finished, EP_PUSH_MAX) : 1;
  const share = activeShare != null && activeShare > 0 ? Math.min(activeShare, 1) : 1;
  const worked = share + (1 - share) * EP_REST_CREDIT;
  return minutes * worked * push ** EP_PUSH_EXPONENT;
}

/**
 * Calculate EP breakdown for a single workout.
 *
 * @param totalVolume      Total weight moved (kg)
 * @param effortMins       How long and how hard the athlete worked — see {@link effortMinutes}
 * @param bodyweight       Athlete bodyweight in kg (uses DEFAULT_BW if 0 / not set)
 * @param isPR             Whether this workout includes a PR
 * @param movements        Optional movement breakdown for distance EP calculation
 * @param difficultyLevel  The board's difficulty 1–10, when known
 */
export function calculateWorkoutEP(
  totalVolume: number,
  effortMins: number,
  bodyweight: number,
  isPR: boolean = false,
  movements?: Array<{ name: string; totalReps?: number; totalDistance?: number; totalCalories?: number; weight?: number }>,
  difficultyLevel?: number
): EPBreakdown {
  const bw = bodyweight > 0 ? bodyweight : DEFAULT_BW;
  const time = Math.floor(effortMins * EP_METCON_RATE);
  const volume = totalVolume > 0
    ? Math.floor((totalVolume / bw) * EP_VOLUME_RATE)
    : 0;
  const bwEP = movements ? calculateBodyweightEP(movements) : 0;
  const distance = movements ? calculateDistanceEP(movements) : 0;
  const calories = movements ? calculateCalorieEP(movements) : 0;

  const pr = isPR ? EP_PR_BONUS : 0;

  // Difficulty multiplier: 1.0 at level 5, ±4% per level away from 5.
  // Range: level 1 → 0.84×, level 5 → 1.00×, level 8 → 1.12×, level 10 → 1.20×
  const subtotal = EP_BASE + time + volume + bwEP + distance + calories + pr;
  let difficulty = 0;
  if (difficultyLevel && difficultyLevel >= 1 && difficultyLevel <= 10) {
    const multiplier = 1.0 + (difficultyLevel - 5) * 0.04;
    difficulty = Math.round(subtotal * multiplier) - subtotal;
  }

  return {
    base: EP_BASE,
    time,
    volume,
    bodyweight: bwEP,
    distance,
    calories,
    pr,
    difficulty,
    total: subtotal + difficulty,
  };
}

// The workout fields EP derivation reads. EP is NOT persisted — it is recomputed from the
// stored workout every time it's shown. Keeping the input shape narrow lets stats/tests build
// a workout stub without a full Firestore doc.
export type EPWorkout = Pick<
  Workout,
  'type' | 'timeCap' | 'duration' | 'format' | 'difficultyLevel' | 'workloadBreakdown' | 'teamSize'
> & {
  isPR?: boolean;
  exercises?: Array<Pick<Exercise, 'loggingMode' | 'sets' | 'partnerWorkout' | 'activeShare' | 'partKind'>>;
};

/**
 * The clock a workout's effort is measured against, read off the saved workout itself — so the
 * screen after logging, the poster and every total compute the same number from the same doc.
 */
export function effortClockOf(workout: EPWorkout): EffortClock {
  const exercises = workout.exercises ?? [];
  // A for-time finish is the athlete's own logged time on the part that runs on the clock.
  const finishSeconds = Math.max(0, ...exercises
    .filter((ex) => ex.loggingMode === 'for_time')
    .flatMap((ex) => (ex.sets ?? []).map((set) => set.time ?? 0)));
  // The partnered part's arrangement. A part saved before activeShare existed is read as one at a
  // time — the commonest team shape, and what the old flat team split assumed.
  const partnered = exercises.find((ex) => ex.partnerWorkout === true);
  const teamSize = workout.teamSize ?? 1;
  const activeShare = partnered
    ? partnered.activeShare ?? (teamSize > 1 ? 1 / teamSize : 1)
    : 1;
  return {
    clockMinutes: getTimeCapMinutes(workout),
    ...(finishSeconds > 0 ? { finishMinutes: finishSeconds / 60 } : {}),
    activeShare,
    ...(isMobilitySession(exercises) ? { gentle: true } : {}),
  };
}

/**
 * Minutes the workout spent on the metcon clock: a for-time finish (the cap when it went past
 * it), else the clock; none for pure strength or a mobility session. Plain time — no rest credit or pace, which are
 * effort's (above) — and the whole clock for a partner piece: you were on it.
 */
export function metconMinutes(workout: EPWorkout): number {
  const { clockMinutes, finishMinutes, gentle } = effortClockOf(workout);
  if (gentle) return 0;
  if (finishMinutes == null) return clockMinutes;
  return clockMinutes > 0 ? Math.min(finishMinutes, clockMinutes) : finishMinutes;
}

/**
 * THE single source of truth for a workout's EP — after logging, on the poster, in every total.
 *
 * Every consumer must call this so the number is identical everywhere. Because EP is recomputed
 * (never stored), the old bugs were separate call sites passing different inputs: Profile/weekly
 * dropped the PR and difficulty terms, and the intensity bonus only ever existed on the screen
 * right after logging (RELAY, 2026-10-15: 273 there, 257 on its poster). Effort minutes read the
 * finish off the saved workout, so there is nothing left to pass in.
 */
export function computeWorkoutEP(
  workout: EPWorkout,
  opts: { bodyweight?: number } = {},
): EPBreakdown {
  const totalVolume = workout.workloadBreakdown?.grandTotalVolume ?? 0;
  const movements = workout.workloadBreakdown?.movements;
  // Difficulty multiplier applies to metcon-style work only, never pure strength (mirrors save).
  const difficultyLevel = workout.format === 'strength' ? undefined : workout.difficultyLevel;
  return calculateWorkoutEP(
    totalVolume,
    effortMinutes(effortClockOf(workout)),
    opts.bodyweight ?? DEFAULT_BW,
    workout.isPR ?? false,
    movements,
    difficultyLevel,
  );
}


/**
 * Get time-cap minutes for EP calculation.
 * Uses persisted timeCap when available, otherwise falls back to duration.
 */
export function getTimeCapMinutes(workout: Pick<Workout, 'type' | 'timeCap' | 'duration'>): number {
  const { type, timeCap, duration } = workout;

  // Explicit timeCap always wins — even strength-typed workouts may have a metcon component
  if (timeCap && timeCap > 0) {
    return timeCap / 60;
  }

  // No explicit timeCap: pure strength has no time component; others fall back to duration
  if (type === 'strength') return 0;
  return duration || 0;
}

/**
 * Format EP for display
 */
export function formatEP(ep: number): string {
  if (ep >= 1000) {
    return `${(ep / 1000).toFixed(1)}k`;
  }
  return ep.toString();
}

// ============================================
// Legacy XP functions (deprecated)
// ============================================

/**
 * Calculate metcon minutes for a workout based on type and duration
 */
export function calculateMetconMinutes(workout: Workout): number {
  const { type, duration, scores } = workout;

  // Strength workouts don't count as metcon
  if (type === 'strength') return 0;

  // AMRAP and EMOM use the programmed time cap
  if (type === 'amrap' || type === 'emom') {
    return duration || 0;
  }

  // For time workouts use actual completion time (capped at time cap)
  if (type === 'for_time') {
    const actualTime = scores?.effort ? Math.round(scores.effort * (duration || 20) / 100) : duration;
    const timeCap = duration || 20;
    return Math.min(actualTime || 0, timeCap);
  }

  // Mixed and metcon types use duration
  return duration || 0;
}

/** @deprecated Use calculateWorkoutEP instead */
export function calculateWorkoutXP(
  totalVolume: number,
  metconMinutes: number,
  isPR: boolean = false
): EPBreakdown {
  const base = 20;
  const volume = Math.floor(totalVolume / 100);
  const time = Math.floor(metconMinutes * 2);
  const pr = isPR ? 25 : 0;

  return {
    base,
    time,
    volume,
    bodyweight: 0,
    distance: 0,
    calories: 0,
    pr,
    difficulty: 0,
    total: base + volume + time + pr,
  };
}

/** @deprecated Use formatEP instead */
export const formatXP = formatEP;

/**
 * Get workout type multiplier for intensity calculations
 */
export function getWorkoutTypeMultiplier(type: WorkoutType): number {
  const multipliers: Record<WorkoutType, number> = {
    amrap: 1.3,
    for_time: 1.25,
    emom: 1.2,
    metcon: 1.15,
    mixed: 1.1,
    strength: 1.0,
  };
  return multipliers[type] || 1.0;
}

/** @deprecated Use calculateWorkoutEP with getTimeCapMinutes instead */
export function calculateWeeklyXP(
  workouts: Array<{ totalVolume: number; type: WorkoutType; duration?: number }>,
  prCount: number = 0
): number {
  let totalXP = 0;

  for (const workout of workouts) {
    const metconMinutes = workout.type === 'strength' ? 0 : (workout.duration || 0);
    const xp = calculateWorkoutXP(workout.totalVolume, metconMinutes, false);
    totalXP += xp.total;
  }

  // Add PR bonuses
  totalXP += prCount * 25;

  return totalXP;
}
