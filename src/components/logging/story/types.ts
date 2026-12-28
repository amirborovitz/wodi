import { getMaxMetric } from '../../../utils/maxMetric';
import type {
  BlockResult,
  ExerciseLoggingMode,
  MovementEquipment,
  ParsedExercise,
  ParsedMovement,
  ParsedSectionType,
  ParsedWorkout,
  MeasurementUnit,
} from '../../../types';
import { boardStatesLoad, type LoadUnit } from '../../../utils/loadUnits';
import { isTeamPrescribedExercise } from '../../../services/workloadCalculation';
import { findOpenMovement, findOpenMovements, scoresOpenReps, hasMaxSet } from '../../../services/blockScore';
import { hasSameMovementsEveryRound, ladderTiers } from '../../../utils/sectionShape';
import { isRowErgName, matchesNamePattern } from '../../../utils/movementNameMatch';
import { parseTimeCapSeconds } from '../../../utils/timeCap';
import { isCoreTabataBlock } from '../../../utils/coreTabata';
import { blockCadence } from '../../../utils/blockClock';
import { asksImplementCount } from './implementQuestion';
import { boardNumbers } from '../../../services/recipe/boardNumbers';

// ─── Exercise Kind ───────────────────────────────────────────────
// Universal classification: every exercise maps to exactly ONE kind.
// This drives which edit-sheet input component is rendered.

export type ExerciseKind =
  | 'load'             // barbell/db/kb — weight input (same / range / BW)
  | 'reps'             // bodyweight reps — sets completed toggle
  | 'duration'         // holds, planks — seconds per set or total
  | 'distance'         // runs, rows, carries — meters/km
  | 'score_time'       // "for time" metcon — mm:ss completion time
  | 'score_rounds'     // AMRAP — rounds + partial reps
  // The board prescribes all its work except ONE movement, and that movement's count is the
  // score ("2 rounds of 8/8, into max burpees"). Its own kind rather than a flavour of
  // score_rounds: everything that asks "is this logged?", "what's missing?", "what noun does
  // this piece score in?" reads the KIND, so leaving it as score_rounds meant the submit check
  // still demanded a rounds count the board never had. See services/blockScore.
  | 'score_open_reps'
  | 'intervals'        // EMOM / every X:XX — cadence + sets completed
  // The block's DOSE is the whole record — there is no number the athlete could bring. A core
  // tabata is the case: the protocol fixes the four minutes, and nobody counts flutter kicks.
  // Its own kind rather than a flag, because every question downstream ("what input renders?",
  // "is this part logged?", "what's missing before save?", "what noun does it score in?") reads
  // the kind, and a flag would leave one of them still asking for reps. See utils/coreTabata.
  | 'fixed_dose'
  | 'free_score'       // unrecognized shape — user picks what they scored (time/rounds/reps/load)
  | 'note';            // fallback — free text

// ─── Load Capture Mode ──────────────────────────────────────────
// How the user wants to record weight for a "load" exercise.

/**
 * How a load was captured: one weight for every set ('same'), a build from a start to an end
 * weight ('range' — only the first and last sets carry a number), a weight for EACH set
 * ('per_set', in setWeights), or no load at all ('bodyweight').
 */
export type LoadMode = 'same' | 'range' | 'per_set' | 'bodyweight';

// ─── Story Exercise Result ──────────────────────────────────────
// One per exercise row in the WOD Story. This is the NEW logging
// data model — compact, universal, UI-friendly.
//
// The `toFirestoreExercise()` mapper converts this to the existing
// Exercise/ExerciseSet[] schema for persistence (no migration).

export interface StoryExerciseResult {
  kind: ExerciseKind;

  // ── Source reference (read-only after creation) ──
  exerciseIndex: number;              // index into ParsedWorkout.exercises[]
  exercise: ParsedExercise;           // the full parsed exercise for context

  // ── Common fields ──
  setsCompleted?: number;             // how many sets done (undefined = all)
  setsTotal: number;                  // prescribed sets
  notes?: string;                     // optional free text
  skipped?: boolean;                  // user explicitly skipped (no data entered)

  // ── Kind-specific values ──

  // load
  weight?: number;                    // single weight (same mode) or start weight (range mode)
  weightEnd?: number;                 // end weight (range mode only)
  loadMode?: LoadMode;                // how weight was captured
  /**
   * The weight of each set, in order — per_set mode only. weight / weightEnd still hold the first
   * and last, so everything that reads a start → end keeps working.
   */
  setWeights?: number[];
  implementCount?: 1 | 2;            // single or pair (KB/DB)
  // Reps completed in a MAX set. Two shapes share this one field: a loaded [8-6-4-2-max]
  // scheme (with maxRepsWeight), and a skill practice whose board asks for a max-effort test
  // ("max unbroken toes to bar") — see getMaxRepsMovement.
  maxReps?: number;
  /**
   * The open count window by window, when the block repeats on an interval clock — the four
   * numbers behind "[2:00 AMRAP] x4 … into max burpees". `maxReps` stays the sum, so every
   * existing consumer keeps working; this is the texture the poster tells the story with
   * ("14 · 12 · 11 · 9" says the piece fell apart in window 3, which a bare 46 cannot).
   *
   * Rough by design — the logging screen asks for a recollection, not a tally, which is why the
   * poster marks the total it derives from these with "~" (see formatApproximate).
   */
  maxRepsPerInterval?: number[];
  maxRepsWeight?: number;             // weight used for the "max" set

  // reps
  repsPerSet?: number;                // if all sets same
  repsTotal?: number;                 // if single-set or total

  // duration
  durationSeconds?: number;           // per-set or total hold time

  // distance
  distanceValue?: number;             // raw number
  distanceUnit?: MeasurementUnit;     // 'm' | 'km' | 'mi'

  // score_time
  timeSeconds?: number;               // completion time in seconds

  // score_rounds
  rounds?: number;                    // full rounds completed
  partialReps?: number;               // extra reps in incomplete round (legacy / derived)
  partialMovements?: string[];        // movement names completed in partial round (social-ready)

  // ladder AMRAP (score_rounds + ladderReps on exercise)
  // Single continuous ladder — you pick up where you left off across intervals.
  // A partial climb into the next rung uses the shared partialMovements/partialReps
  // fields above (the same "which moves did you finish?" checklist as AMRAP rounds).
  ladderStep?: number;                // how many rungs completed (e.g., 3 = completed through rung index 2)

  // partner work split between athletes: the fraction of it this athlete did (0.4 = 40%), when they
  // said. Unset is the even split the board implies (the part's share).
  ownShare?: number;
  // a block repeated as far as the athletes get that the score does not count (a runner's laps, the
  // set done while off the bike): how many times THIS athlete did it, by its recipe place.
  loopCounts?: Record<string, number>;

  // intervals
  intervalsCompleted?: number;        // how many intervals done
  intervalsTotal?: number;            // prescribed intervals
  intervalWeight?: number;            // weight used (if loaded interval)

  // free_score — which score the athlete chose to log for an unrecognized shape.
  // The value itself lands in the matching field above (timeSeconds / rounds / repsTotal / weight).
  freeScoreType?: 'time' | 'rounds' | 'reps' | 'load';

  /**
   * The kind this part WOULD have been logged as, kept aside while the athlete logs it flat.
   *
   * Its presence is what "flattened" means — there is no second boolean to disagree with it.
   * Flattening does not delete the AI's reading, it declines to use it, which is the whole reason
   * the trip back is one tap and needs no re-parse: `kind` goes back to what is parked here.
   *
   * Why park it rather than derive it again: `createBlankResult` reads a dozen fields to decide a
   * kind, and re-deciding on the way back would let the answer drift from the one the athlete
   * actually turned down.
   */
  structuredKind?: ExerciseKind;

  // Per-block scores, indexed by section index — set only on a piece whose blocks are scored
  // separately (exercise.sections[i].scoreType present). The wizard gives each such block its
  // own page and writes its score here; save copies each entry into sections[i].result.
  // Sparse on purpose: an index is undefined until the athlete logs that block.
  blockScores?: (BlockResult | undefined)[];

  // Superset / multi-movement support
  movementResults?: MovementResult[]; // per-movement overrides for supersets
}

// Per-movement result within a superset or complex exercise
export interface MovementResult {
  movementKey: string;                // unique key (name or name::index)
  movement: ParsedMovement;           // reference to parsed movement
  kind: ExerciseKind;                 // this movement's kind (may differ from parent)
  weight?: number;
  weightEnd?: number;
  loadMode?: LoadMode;
  /** The weight of each set, in order — per_set mode only (see LoadMode). */
  setWeights?: number[];
  reps?: number;
  /** The reps of each set, in order, when they said a different number for each ("8, 8, 6, 6"); `reps` is their typical set. */
  setReps?: number[];
  distance?: number;
  distanceUnit?: MeasurementUnit;
  calories?: number;
  durationSeconds?: number;
  implementCount?: 1 | 2;
  /**
   * This movement's prescribed quantity in EACH tier of a per-movement ladder — [800, 600, 400]
   * for a run that descends, [40, 30, 20] for thrusters, [15, 15, 15] for a constant add-on.
   *
   * A ladder collapses to ONE row per distinct movement (one weight, one swap decision), so
   * without this the row can only show tier 1's number: a board writing three runs of 800/600/400
   * rendered as a lone "RUN", which reads as a single run. The row states the whole scheme
   * instead — the same story the poster's ladder row tells, from the same ladderTiers() source.
   */
  prescribedScheme?: number[];
  // Section grouping (populated when exercise has sections)
  sectionType?: ParsedSectionType;  // 'buy_in' | 'rounds' | 'cash_out'
  sectionRounds?: number;           // how many times this section repeats
  sectionIndex?: number;            // which section (0, 1, 2...) for display grouping
  // Substitution state (null = no sub, undefined = not yet considered)
  substitution?: import('../../../types').MovementSubstitution | null;
}

// ─── Movement → Kind classification ─────────────────────────────
// Classifies a single ParsedMovement into an ExerciseKind.
// Mirrors the rescue logic from getMovementInputType() in AddWorkoutScreen —
// AI sometimes marks all superset movements as inputType: 'none', so we
// pattern-match the name to rescue clearly weighted movements.

const WEIGHTED_NAME_PATTERNS = [
  'carry', 'walk', 'goblet', 'kettlebell', 'kb', 'dumbbell', 'db', 'barbell', 'bb',
  'press', 'deadlift', 'clean', 'snatch', 'thruster', 'front rack', 'overhead',
  'squat', 'lunge', 'curl', 'row', 'swing',
];

const BODYWEIGHT_NAME_PATTERNS = [
  'pull-up', 'pullup', 'pull up',
  'push-up', 'pushup', 'push up',
  'burpee', 'air squat', 'airsquat',
  'sit-up', 'situp', 'sit up',
  'v-up', 'vup',
  'toes to bar', 't2b', 'ttb',
  'knees to elbow', 'k2e',
  'muscle-up', 'muscleup', 'muscle up',
  'handstand push-up', 'hspu',
  'handstand walk', 'hs walk',
  'pistol', 'box jump', 'box step',
  'double under', 'du', 'single under',
  'hollow', 'plank', 'l-sit',
  'ring dip', 'ring row',
  'strict dip', 'kipping',
  'chest to bar', 'c2b', 'ctb',
];

// The rower is not listed: isRowErgName owns what "row" means.
const CARDIO_MACHINE_PATTERNS = [
  'echo bike', 'assault bike', 'air bike', 'airbike', 'airdyne',
  'ski erg', 'skierg', 'bike erg', 'bikeerg',
  'bike',  // plain "Bike" = cardio machine (Echo/Assault/Air)
];

const DISTANCE_CARDIO_PATTERNS = [
  'run', 'running', 'sprint', 'swim', 'swimming',
  'sled push', 'sled pull', 'sled drag',
];

function classifyMovementName(name: string): 'weight' | 'bodyweight' | 'cardio_machine' | 'distance_cardio' | 'unknown' {
  const n = name.toLowerCase();
  if (matchesNamePattern(n, CARDIO_MACHINE_PATTERNS) || isRowErgName(n)) return 'cardio_machine';
  // Implement prefix (dumbbell/db/kettlebell/kb) means always weighted — even if the movement
  // name also contains a bodyweight word (e.g., "Dumbbell Burpee to Deadlift").
  if (/\b(dumbbell|dumbell|db|kettlebell|kb)\s+\w/i.test(n)) return 'weight';
  // Explicit "weighted" modifier means load even if the base movement is normally bodyweight
  // (e.g., "weighted box step up", "weighted pull-up", "weighted vest lunges").
  if (/\bweighted\b/i.test(n)) return 'weight';
  // Check bodyweight BEFORE weighted (e.g., "chest to bar" shouldn't match "bar")
  if (matchesNamePattern(n, BODYWEIGHT_NAME_PATTERNS)) return 'bodyweight';
  if (/\bbanded?\b|band\b|rotation|hold\b/i.test(n)) return 'bodyweight';
  if (matchesNamePattern(n, DISTANCE_CARDIO_PATTERNS)) return 'distance_cardio';
  if (matchesNamePattern(n, WEIGHTED_NAME_PATTERNS)) return 'weight';
  return 'unknown';
}

export function movementToKind(mov: ParsedMovement): ExerciseKind {
  const nameClass = classifyMovementName(mov.name);
  // Hard override: "weighted" in the name always means load — the athlete explicitly
  // chose to add weight. This beats isBodyweight=true and inputType='none' from the AI,
  // which often marks "box step up" as bodyweight even when "weighted" is prefixed.
  if (/\bweighted\b/i.test(mov.name) && mov.inputType !== 'distance' && mov.inputType !== 'calories') {
    return 'load';
  }

  // Hard override: cardio machines → calories (distance-like)
  // Exception 1: AI explicitly says it's weighted.
  // Exception 2: prescribed reps with no calories/distance → weighted movement with a
  // misleading name (e.g., AI truncated "Renegade Row" to "Row").
  if (nameClass === 'cardio_machine') {
    if (mov.inputType === 'weight') return 'load';
    if (mov.reps && mov.reps > 0 && !mov.calories && !mov.distance) return 'load';
    return 'distance';
  }

  // AI-classified inputType takes priority
  if (mov.inputType === 'weight') return 'load';
  if (mov.inputType === 'calories') return 'distance';
  if (mov.inputType === 'distance') return 'distance';

  // AI said 'none' or isBodyweight — trust it. Only AI DATA (rxWeights, time, a
  // prescribed distance/calorie quantity) may refine the kind; a name pattern must never
  // override an explicit AI classification. "30 Bicycle Crunches" comes back as
  // { reps: 30, inputType: 'none' } — that is a counted movement, whatever its name
  // happens to look like to a regex.
  if (mov.inputType === 'none' || mov.isBodyweight) {
    if (mov.rxWeights) return 'load';
    if (mov.time && mov.time > 0) return 'duration';
    if ((mov.distance ?? 0) > 0 || (mov.calories ?? 0) > 0) return 'distance';
    // Nothing prescribed at all (bare "Run" / "Max Row"): no AI quantity to trust, so the
    // name is the only signal left — fallback, not override.
    if (!mov.reps && nameClass === 'distance_cardio') return 'distance';
    return 'reps';
  }

  // No inputType from AI — full fallback heuristics
  if (nameClass === 'weight' && !mov.isBodyweight) return 'load';
  if (nameClass === 'distance_cardio') {
    return 'distance'; // DistanceField handles relay-count UI when prescribedDist > 0
  }
  if (mov.distance && mov.distance > 0) return 'distance';
  if (mov.time && mov.time > 0) return 'duration';
  if (mov.calories && mov.calories > 0) return 'distance';
  if (mov.rxWeights) return 'load';
  return 'reps';
}

// ─── Row State ──────────────────────────────────────────────────
// Visual state of an ExerciseRow in the story.

export type RowState = 'empty' | 'partial' | 'filled';

// ─── Mapping helpers ────────────────────────────────────────────

const LOGGING_MODE_TO_KIND: Record<ExerciseLoggingMode, ExerciseKind> = {
  strength:         'load',
  sets:             'load',
  bodyweight:       'reps',
  cardio:           'distance',     // calories → we treat as distance-like
  cardio_distance:  'distance',
  for_time:         'score_time',
  amrap:            'score_rounds',
  amrap_intervals:  'score_rounds',
  // "X sets for time" (scoreType time_per_set) is scored by completion time,
  // same as for_time — only EMOM has no time score (fixed cadence, reps-based).
  intervals:        'score_time',
  emom:             'intervals',
  free:             'free_score',
};

export function loggingModeToKind(mode: ExerciseLoggingMode): ExerciseKind {
  return LOGGING_MODE_TO_KIND[mode] ?? 'note';
}

const BUILDING_LOAD_CUE =
  /\bbuild(?:s|ing)?\b|\bwork(?:ing)?\s+up\b|\bascend(?:ing)?\b|\badd(?:ing)?\s+(?:weight|load)\b|\bincreas(?:e|ing)\s+(?:the\s+)?(?:weight|load)\b|\bclimb(?:ing)?\b|\bheaviest\b/i;

/**
 * True when the board tells the athlete to move UP in weight across the block's sets
 * ("start at ~65% and build up weight", "add weight each set", "work up to a heavy single").
 * Such a block has TWO numbers worth logging — where it started and where it topped out — so it
 * gets the Start/Peak progression input instead of a single weight confirm.
 *
 * Read straight from AI output: the parse prompt preserves written loading cues verbatim in
 * `prescription`, and `rawText` is this exercise's own slice of the board (never a sibling's).
 */
export function prescribesBuildingLoad(exercise: ParsedExercise): boolean {
  const text = `${exercise.name || ''} ${exercise.prescription || ''} ${exercise.rawText || ''}`;
  return BUILDING_LOAD_CUE.test(text);
}

/**
 * The movement whose score is a MAX-effort test, if this exercise has one.
 *
 * A skill practice ("Toes to Bar — 8 min, test your max unbroken reps, then 4 sets at 40-60%")
 * carries exactly one number the athlete earned: that max. The board prescribes no rep count
 * for it — that's the whole point — so nothing downstream can derive it, and without an input
 * the part logs as "5/5 sets" and the poster has nothing to say about those 8 minutes.
 *
 * A metcon asks the identical question ("2 rounds of 8/8, into max burpees"), so the answer has
 * ONE owner: {@link findOpenMovement} in services/blockScore. This alias only keeps the name the
 * practice-block call sites read well under.
 */
export const getMaxRepsMovement = findOpenMovement;

/** True when the board asks for UNBROKEN reps — its word, so the label can echo it. */
export function prescribesUnbrokenMax(
  // Structural: the logging screen asks a ParsedExercise, the poster asks the saved Exercise.
  exercise: { name?: string; prescription?: string; rawText?: string },
): boolean {
  return /\bunbroken\b/i.test(`${exercise.name || ''} ${exercise.prescription || ''} ${exercise.rawText || ''}`);
}

/**
 * The hold screen (seconds per set) is for a block whose work IS holds: every movement a
 * prescribed time, nothing counted, nothing loaded. Read from the parse — the movements' own
 * `time`, quantities and kind — never from the wording of the prescription. Keying on "plank"
 * + "30s" in the summary sent a 4-station EMOM with one plank station to the hold screen on one
 * parse and not the next (2026-10-10).
 */
function getDurationOverrideKind(exercise: ParsedExercise): ExerciseKind | undefined {
  const movements = exercise.sections?.length
    ? exercise.sections.flatMap((section) => section.movements)
    : exercise.movements ?? [];
  // The movement classifier's own answer: a timed movement measured in distance or calories (a
  // 30 min bike) is cardio, a loaded one is load, and only a timed, uncounted, unloaded one is a hold.
  const isHold = (movement: ParsedMovement): boolean => movementToKind(movement) === 'duration'
    && !movement.reps;
  return movements.length > 0 && movements.every(isHold) ? 'duration' : undefined;
}

function getPrescribedDurationSeconds(exercise: ParsedExercise): number | undefined {
  const movementTime = exercise.movements?.find((movement) => (movement.time ?? 0) > 0)?.time;
  if (movementTime) return movementTime;

  const text = `${exercise.name || ''} ${exercise.prescription || ''}`;
  const match = text.match(/\b(\d+)(?:\s*[-–]\s*\d+)?\s*(sec(?:onds?)?|s\b|min(?:utes?)?)\b/i);
  if (!match) return undefined;
  const amount = parseInt(match[1], 10);
  return /^m/i.test(match[2]) ? amount * 60 : amount;
}

function shouldLogCelebrationDebug(): boolean {
  return typeof window !== 'undefined'
    && window.localStorage.getItem('wodi:debugCelebration') === '1';
}

export function getPrescribedSetCount(
  exercise: ParsedExercise,
  kind?: ExerciseKind,
): number | undefined {
  const repsPerSet = exercise.suggestedRepsPerSet;
  if (repsPerSet && repsPerSet.length > 0) {
    if (shouldLogCelebrationDebug()) {
      console.log('[CelebrationDebug] prescribed count from repsPerSet', {
        exercise: exercise.name,
        kind,
        repsPerSet,
        count: repsPerSet.length,
      });
    }
    return repsPerSet.length;
  }

  const text = `${exercise.name || ''} ${exercise.prescription || ''}`.replace(/\s+/g, ' ');
  const explicitSets = text.match(/\b(\d+)\s*sets?\b/i);
  if (explicitSets) {
    const count = parseInt(explicitSets[1], 10);
    if (shouldLogCelebrationDebug()) {
      console.log('[CelebrationDebug] prescribed count from sets text', {
        exercise: exercise.name,
        kind,
        text,
        count,
      });
    }
    return count;
  }

  const canUseRoundCount =
    kind === 'intervals'
    || kind === 'score_time'
    || exercise.loggingMode === 'emom'
    || exercise.loggingMode === 'intervals'
    || exercise.loggingMode === 'for_time';

  if (!canUseRoundCount) return undefined;

  const roundsAfterMultiplier = text.match(/(?:[xX]|\u00d7)\s*(\d+)\s*(?:sets?|rounds?)\b/i);
  if (roundsAfterMultiplier) {
    const count = parseInt(roundsAfterMultiplier[1], 10);
    if (shouldLogCelebrationDebug()) {
      console.log('[CelebrationDebug] prescribed count from multiplier text', {
        exercise: exercise.name,
        kind,
        text,
        count,
      });
    }
    return count;
  }

  const rftMatch = text.match(/\b(\d+)\s*rft\b/i);
  if (rftMatch) {
    const count = parseInt(rftMatch[1], 10);
    if (shouldLogCelebrationDebug()) {
      console.log('[CelebrationDebug] prescribed count from RFT text', {
        exercise: exercise.name,
        kind,
        text,
        count,
      });
    }
    return count;
  }

  const roundsForTime = text.match(/\b(\d+)\s*rounds?\s+for\s+time\b/i);
  if (roundsForTime) {
    const count = parseInt(roundsForTime[1], 10);
    if (shouldLogCelebrationDebug()) {
      console.log('[CelebrationDebug] prescribed count from rounds-for-time text', {
        exercise: exercise.name,
        kind,
        text,
        count,
      });
    }
    return count;
  }

  if (shouldLogCelebrationDebug()) {
    console.log('[CelebrationDebug] no prescribed count override', {
      exercise: exercise.name,
      kind,
      suggestedSets: exercise.suggestedSets,
      loggingMode: exercise.loggingMode,
      text,
    });
  }

  return undefined;
}

// ─── Row state derivation ───────────────────────────────────────

function isMovementFilled(mr: MovementResult): boolean {
  switch (mr.kind) {
    case 'load':
      return (mr.weight != null && mr.weight > 0) || mr.loadMode === 'bodyweight';
    case 'reps':
      return true; // bodyweight reps are always "done" (prescription carries them)
    case 'duration':
      return mr.durationSeconds != null && mr.durationSeconds > 0;
    case 'distance':
      return (mr.distance != null && mr.distance > 0) || (mr.calories != null && mr.calories > 0);
    default:
      return true; // note, etc.
  }
}

/**
 * The per-station entries that ARE the score, on a block that leaves several movements open.
 *
 * Such a block has no single `maxReps`: the athlete answers one question per station and the
 * count lives on each movement. Anything asking "has this been logged?" has to look here, or a
 * fully-filled five-station EMOM reads as empty and the screen demands a score already given.
 * Empty for every other shape — one open movement still scores through `maxReps`.
 */
export function openStationResults(result: StoryExerciseResult): MovementResult[] {
  const open = findOpenMovements(result.exercise);
  if (open.length <= 1) return [];
  const names = new Set(open.map((m) => m.name.toLowerCase()));
  return (result.movementResults ?? []).filter((mr) => names.has(mr.movement.name.toLowerCase()));
}

/** True once any station on a multi-station block carries a number. */
export function hasOpenStationEntry(result: StoryExerciseResult): boolean {
  return openStationResults(result).some(
    (mr) => (mr.reps ?? 0) > 0 || (mr.calories ?? 0) > 0 || (mr.distance ?? 0) > 0,
  );
}

export function getRowState(result: StoryExerciseResult): RowState {
  // Scored exercises (for_time, AMRAP): primary state is always the score,
  // NOT the per-movement fill state. Movements are context, not targets.
  const isScored = result.kind === 'score_time'
    || result.kind === 'score_rounds'
    || result.kind === 'score_open_reps';

  // Superset: check movementResults (but not for scored exercises)
  if (!isScored && result.movementResults && result.movementResults.length > 0) {
    const filled = result.movementResults.filter(mr => isMovementFilled(mr)).length;
    if (filled === result.movementResults.length) return 'filled';
    if (filled > 0) return 'partial';
    return 'empty';
  }

  switch (result.kind) {
    case 'load':
      if (result.weight != null && result.weight > 0) {
        // A weight alone is not a finished max-set block — the earned reps are still missing.
        if (hasMaxSet(result.exercise) && !result.maxReps) return 'partial';
        return 'filled';
      }
      if (result.loadMode === 'bodyweight') return 'filled';
      return 'empty';

    case 'reps':
      if (result.setsCompleted != null) return 'filled';
      return 'empty';

    case 'duration':
      if (result.durationSeconds != null && result.durationSeconds > 0) return 'filled';
      return 'empty';

    case 'distance':
      if (result.distanceValue != null && result.distanceValue > 0) return 'filled';
      return 'empty';

    case 'score_time':
      if (result.timeSeconds != null && result.timeSeconds > 0) return 'filled';
      return 'empty';

    case 'score_rounds':
      // Ladder AMRAP: filled once any full rung is done; a partial climb into the
      // next rung (partialReps/partialMovements, below) counts as 'partial'.
      if (result.ladderStep != null && result.ladderStep > 0) return 'filled';
      if (result.rounds != null && result.rounds > 0) return 'filled';
      if (result.partialReps != null && result.partialReps > 0) return 'partial';
      if (result.partialMovements != null && result.partialMovements.length > 0) return 'partial';
      return 'empty';

    // The open movement's count IS the score, so `maxReps` (the sum of the per-window entries)
    // is the only thing that can fill this block. It must never fall through to the rounds
    // checks above: this board has no rounds, and asking for them is what started all of this.
    case 'score_open_reps': {
      // Several open movements: the score is spread across the stations, not summed into
      // maxReps — that field is only ever written by the single-movement per-window input.
      const stations = openStationResults(result);
      if (stations.length > 0) {
        const filled = stations.filter(
          (mr) => (mr.reps ?? 0) > 0 || (mr.calories ?? 0) > 0 || (mr.distance ?? 0) > 0,
        ).length;
        if (filled === stations.length) return 'filled';
        return filled > 0 ? 'partial' : 'empty';
      }
      if ((result.maxReps ?? 0) > 0) return 'filled';
      if ((result.maxRepsPerInterval?.some((v) => v > 0)) === true) return 'partial';
      return 'empty';
    }

    case 'intervals':
      if (result.intervalsCompleted != null && result.intervalsCompleted > 0) {
        return result.intervalsCompleted >= (result.intervalsTotal ?? 0) ? 'filled' : 'partial';
      }
      return 'empty';

    case 'free_score':
      // Filled once ANY score value is entered — whichever kind the athlete picked.
      // A bare note also counts: for an unrecognized shape, "done + note" is a valid log.
      if ((result.timeSeconds ?? 0) > 0
        || (result.rounds ?? 0) > 0
        || (result.repsTotal ?? 0) > 0
        || (result.weight ?? 0) > 0
        || (result.notes && result.notes.trim().length > 0)) return 'filled';
      return 'empty';

    case 'note':
      if (result.notes && result.notes.trim().length > 0) return 'filled';
      return 'empty';

    default:
      return 'empty';
  }
}

// ─── Check if result has no user-entered data ────────────────────

/**
 * Log this part as a flat list — movements, weights and counts — with no structural claims.
 *
 * WHAT THIS IS FOR
 * The structured reading is a chain of inferences: this is an AMRAP, so it is scored in rounds, so
 * every movement repeats per round, so the totals are reps × rounds. When the chain is right it
 * gives the athlete a poster full of numbers nobody had to type. When a link is wrong every figure
 * downstream is wrong with it, and confidently so.
 *
 * Flat is the floor under that. It claims nothing about rounds, scoring or repetition; it records
 * what was lifted, how far, how many. It cannot be wrong about structure because it does not
 * describe any — which makes it the honest answer whenever the structured reading isn't trusted.
 *
 * Nothing is destroyed. `kind` becomes 'free_score' — a shape every input, save and poster path
 * already handles, so this adds no branches downstream — and the real kind waits in
 * `structuredKind` for {@link unflattenResult}.
 */
export function flattenResult(result: StoryExerciseResult): StoryExerciseResult {
  if (result.structuredKind) return result;
  return { ...result, kind: 'free_score', structuredKind: result.kind };
}

/** Undo {@link flattenResult}. The parked kind comes back exactly as it was — never re-derived. */
export function unflattenResult(result: StoryExerciseResult): StoryExerciseResult {
  if (!result.structuredKind) return result;
  const { structuredKind, ...rest } = result;
  return { ...rest, kind: structuredKind };
}

/** True while this part is being logged flat. One source of truth: the parked kind. */
export function isFlattened(result: StoryExerciseResult): boolean {
  return result.structuredKind != null;
}

export function isResultEmpty(result: StoryExerciseResult): boolean {
  return getRowState(result) === 'empty';
}

// ─── Human-readable label for what's missing ─────────────────────

export function getMissingLabel(kind: ExerciseKind): string {
  switch (kind) {
    case 'load':         return 'weight';
    case 'reps':         return 'reps';
    case 'duration':     return 'time';
    case 'distance':     return 'distance';
    case 'score_time':   return 'completion time';
    case 'score_rounds': return 'rounds';
    case 'score_open_reps': return 'reps';
    case 'intervals':    return 'intervals completed';
    case 'free_score':   return 'score';
    case 'note':         return 'notes';
    default:             return 'data';
  }
}

// ─── Trinity color for exercise kind ────────────────────────────

export function kindToTrinityColor(kind: ExerciseKind): string {
  switch (kind) {
    case 'load':         return 'var(--color-volume)';   // yellow
    case 'reps':         return 'var(--color-metcon)';   // magenta
    case 'duration':     return 'var(--color-sessions)'; // cyan
    case 'distance':     return 'var(--color-metcon)';   // magenta
    case 'score_time':   return 'var(--color-metcon)';   // magenta
    case 'score_rounds': return 'var(--color-metcon)';   // magenta
    case 'score_open_reps': return 'var(--color-metcon)'; // magenta
    case 'intervals':    return 'var(--color-sessions)'; // cyan
    case 'free_score':   return 'var(--color-metcon)';   // magenta
    case 'note':         return 'var(--color-text-secondary)';
    default:             return 'var(--color-text-secondary)';
  }
}

// ─── Weight step size ────────────────────────────────────────────
// KB movements use 2kg steps (standard jumps: 8,10,12,16,20,24…)
// Everything else (barbell/DB) uses 2.5kg (plate increments).
// An lb board steps in 5lb — the smallest pair of change plates in a pound gym, and close
// enough to the KB jumps there (35→44→53) that a second grid buys nothing.
// Steps only drive the +/− buttons — typed values are never snapped to this grid.

const KB_PATTERN = /\b(kb|kettlebell)\b/i;

export function getWeightStep(
  movementName: string,
  equipment?: MovementEquipment,
  unit: LoadUnit = 'kg',
): number {
  if (unit === 'lb') return 5;
  return equipment === 'kettlebell' || KB_PATTERN.test(movementName) ? 2 : 2.5;
}

// ─── Weight input ceiling ────────────────────────────────────────
// A stepper bound, not a rule about what a human can lift — it exists so a fat-fingered
// entry can't store a five-digit load. Scaled per unit so an lb board isn't capped at what
// is really 227kg.
export function getWeightMax(unit: LoadUnit): number {
  return unit === 'lb' ? 1100 : 500;
}

// ─── Create blank result from parsed exercise ───────────────────

/**
 * The kind implied by the AI's own `scoreType` — what the board is scored IN.
 *
 * Returns undefined when the AI didn't answer, which is the normal case: clock and score usually
 * agree, so the prompt asks for this field only when they DIFFER. An undefined here means "use
 * the format's conventional score", not "no score".
 *
 * 'reps' splits two ways, and only the movements can say which: a count the board PRESCRIBES is
 * ordinary rep work, while a count it leaves OPEN ("max burpees") is a score the athlete earns
 * and needs its own per-window input.
 */
/**
 * The part's score, as the AI asked it: its question about the WHOLE part ("what was your time?",
 * "how many rounds?", "what was your last completed round?"). That is the score, whatever clock the
 * part runs on — the clock is only the schedule. A one-minute clock "until you can't" is scored by
 * the last round finished; reading it from the clock gave it the interval screen, which has nowhere
 * to keep a round, and the save dropped the athlete's answer (28 Dec 2026). No question about the
 * whole part means the part has no single score, and the clock's screen keeps the work done.
 */
function scoreKindAsked(exercise: ParsedExercise): ExerciseKind | undefined {
  for (const ask of exercise.asks ?? []) {
    if (ask.covers.length > 0) continue;
    if (ask.type === 'time') return 'score_time';
    if (ask.type === 'rounds_reps' || ask.type === 'ladder_rung') return 'score_rounds';
  }
  return undefined;
}

function scoredKindFromAI(exercise: ParsedExercise): ExerciseKind | undefined {
  switch (exercise.scoreType) {
    case 'time': return 'score_time';
    case 'rounds': return 'score_rounds';
    case 'load': return 'load';
    case 'reps': return findOpenMovement(exercise) ? 'score_open_reps' : 'reps';
    default: return undefined;
  }
}

/**
 * How a blank result treats the athlete's own answers.
 *
 * The forms open on the board's numbers — the Rx weight for your sex, the time cap as your time,
 * every interval done — so a straight-through tap logs the workout as written. A chat has no
 * stepper for the athlete to see and correct, so a pre-filled answer there is indistinguishable
 * from one they gave: the poster that printed 17:00 (the cap) and 50kg (the heavier Rx) was a
 * form nobody changed. `blankAnswers` leaves every ANSWER empty. Prescription the block is built
 * from (its quantities, its hold time, its sets) is filled exactly as before.
 */
export interface BlankResultOptions {
  blankAnswers?: boolean;
  /** The athlete's profile unit — fills every load the board left without one (athleteLoadUnit.ts). */
  weightUnit?: LoadUnit;
}

export function createBlankResult(
  exercise: ParsedExercise,
  index: number,
  loggingMode: ExerciseLoggingMode,
  userSex?: 'male' | 'female' | 'other' | 'prefer_not_to_say',
  teamSize?: number,
  isSoleExercise: boolean = true,
  options: BlankResultOptions = {},
): StoryExerciseResult {
  const prefillAnswers = !options.blankAnswers;
  // The session team size divides ONLY the blocks that were actually shared. A solo strength or
  // skill block inside a partner session keeps the coach's full numbers — otherwise the athlete
  // is handed a pre-halved bar weight to log. Same gate the save path uses, so what the stepper
  // prefills and what the breakdown stores can never disagree.
  const sharedTeamSize = teamSize
    && teamSize > 1
    && isTeamPrescribedExercise(exercise, 1 / teamSize, isSoleExercise)
    ? teamSize
    : undefined;
  const baseKind = getDurationOverrideKind(exercise) ?? loggingModeToKind(loggingMode);
  // An intervals part on a FIXED clock has nothing to time — the clock decided every window — so
  // it takes the interval screen. One repeated with rest between efforts is a race each time and
  // keeps the time screen. Which one it is, is the AI's clock answer (utils/blockClock), never
  // whether the board happened to write "EMOM" or "every": ":40 on / :20 off" is a fixed clock
  // without either word, and "EMOM style, for time, rest 1:00" is a race that uses one.
  const cadenceKind = loggingMode === 'intervals' && baseKind === 'score_time' && blockCadence(exercise)
    ? 'intervals'
    : baseKind;
  // A strength block logs as a lift whatever clock it runs on: the clock is scheduling, it belongs
  // in the header (CLAUDE.md rule 2b). What decides is what the block IS — the model's `type` —
  // not which timer the board wrote. An E2MOM complex on the interval screen saved one set holding
  // a weight range; the lift screen saves one entry per set (strengthBlockRouting.test.ts).
  const strengthOnClock = exercise.type === 'strength' && (loggingMode === 'emom' || loggingMode === 'intervals');
  const clockKind = strengthOnClock ? 'load' : cadenceKind;
  // "weighted" in exercise name contradicts a 'reps' classification — override to load.
  // Guard against distance/calorie movements (e.g. "Weighted Vest Run").
  const weightedKind = (
    clockKind === 'reps'
    && /\bweighted\b/i.test(exercise.name)
    && !exercise.movements?.some(m => m.inputType === 'distance' || m.inputType === 'calories')
  ) ? 'load' : clockKind;
  // The reverse contradiction: a strength-block exercise whose movements are all
  // bodyweight (e.g. "8 Strict Toes to Bar" inside "3 sets: …") has no weight to log —
  // the block's loggingMode says 'strength' but there is nothing to put on a bar.
  // Follow the movement classification (movementToKind trusts AI isBodyweight /
  // inputType / rxWeights, so weighted or Rx'd movements are never downgraded).
  const allMovements = exercise.sections?.length
    ? exercise.sections.flatMap(s => s.movements)
    : exercise.movements ?? [];
  const isAllBodyweight = allMovements.length > 0
    // A hold is bodyweight work too: a cash-out of tibialis raises and a plank has no weight to log.
    ? allMovements.every(m => movementToKind(m) === 'reps' || movementToKind(m) === 'duration')
    : !exercise.rxWeights && classifyMovementName(exercise.name) === 'bodyweight';
  // Everything above derives a kind from the block's CLOCK — which timer it runs on. That is a
  // guess about the score, and it is the guess that categorised "2 rounds of 8/8, into max
  // burpees" as a rounds workout: an AMRAP clock conventionally scores rounds, so the app
  // assumed rounds, and then had to be talked out of it.
  const containerKind = weightedKind === 'load' && isAllBodyweight ? 'reps' : weightedKind;
  // The AI's own answer outranks it. `scoreType` is the model telling us what the board is
  // scored IN, which is the only thing that can distinguish a clock from a score — it reads the
  // whiteboard; the format map only knows a convention.
  //
  // EXCEPT on a fixed-cadence block, which `scoreType` cannot describe. Its vocabulary is the
  // four nouns a result is counted in — time, rounds, reps, load — and "this is a cadence, not a
  // score" is not among them. An EMOM's time and rounds are fixed by the clock and its loads are
  // already collected per movement on the interval screen, so those three answers can only move
  // the block off a screen that was already right.
  //
  // A count the board leaves OPEN is the one real exception: a station rotation ("EMOM 25, five
  // stations, max reps at each") earns a number at every station, and that is a score the
  // interval screen has no way to take. So an open-reps answer still wins; the rest cannot.
  //
  // This was originally written as `scoredKindFromAI(exercise) ?? …` and called purely additive,
  // which held only while the model kept leaving `scoreType` out — the clock still decided in
  // practice. Making the parse a strict schema (parseSchema.ts) turned every field into one the
  // model must answer, the fallback stopped running, and every EMOM silently changed screens.
  //
  // A single-machine cardio piece is the same case from the other side: its score is the machine's
  // reading — calories or distance — which the cardio screen takes and `scoreType` has no noun for.
  // So an open count in the machine's own unit ("30 min bike", scored as max calories) is that
  // reading, not a rep count; only an open REP count could move it.
  const aiKind = scoredKindFromAI(exercise);
  const openMovement = findOpenMovement(exercise);
  const machineReading = containerKind === 'distance' && aiKind === 'score_open_reps'
    && openMovement != null && getMaxMetric(openMovement) !== 'reps';
  const kind: ExerciseKind = scoreKindAsked(exercise)
    ?? (machineReading
    ? 'distance'
    // The same for a strength block on a clock: an EMOM's default scoreType ("reps") must not bump
    // the lift back off its screen. Only an open count moves either.
    : (containerKind === 'intervals' || (strengthOnClock && containerKind === 'load')) && aiKind !== 'score_open_reps'
    ? containerKind
    : aiKind
      ?? (containerKind === 'score_rounds' && scoresOpenReps(exercise)
        // Safety net for a parse that omitted scoreType: an open movement means the rounds are
        // prescription, whatever the clock says. Scoped to score_rounds deliberately — a skill
        // practice also carries an open max test, but it has prescribed sets to log alongside it
        // and keeps its own input.
        ? 'score_open_reps'
        : containerKind));

  const rps = exercise.suggestedRepsPerSet;
  let setsTotal = getPrescribedSetCount(exercise, kind) ?? exercise.suggestedSets ?? 1;
  // Both sources getPrescribedSetCount reads — the rep array and the words "4 sets" — describe
  // the sets the coach WROTE, and a max set is precisely the one they cannot describe. So floor
  // the total: the AI's own count, and a rep array that is one short by construction.
  if (kind === 'load' && hasMaxSet(exercise)) {
    const fromScheme = rps && rps.length > 0 ? rps.length + 1 : 0;
    setsTotal = Math.max(setsTotal, exercise.suggestedSets ?? 0, fromScheme);
  }

  // A block whose dose IS its record stops here, before any input is built. Nothing below this
  // line has a question to ask: no sets to step through, no movement tiles, no score. The
  // athlete still gets the screen (every part does) — it just states the four minutes and moves
  // on. See utils/coreTabata for why a core tabata is that block.
  if (isCoreTabataBlock(exercise)) {
    return { kind: 'fixed_dose', exerciseIndex: index, exercise, setsTotal: 1 };
  }

  const base: StoryExerciseResult = {
    kind,
    exerciseIndex: index,
    exercise,
    setsTotal,
  };

  if (shouldLogCelebrationDebug()) {
    console.log('[CelebrationDebug] createBlankResult', {
      exercise: exercise.name,
      kind,
      loggingMode,
      suggestedSets: exercise.suggestedSets,
      suggestedReps: exercise.suggestedReps,
      suggestedRepsPerSet: exercise.suggestedRepsPerSet,
      setsTotal,
      movementCount: exercise.movements?.length ?? 0,
    });
  }

  // A single lift on a hand-held implement opens on the AI's pair, exactly as a movement tile
  // does (movementResults below). Left blank, the screen showed 1× on "10 Dumbbell Bench Press"
  // while the saved movement still said 2× — the poster and the totals disagreeing about one lift.
  const pairedLift = kind === 'load' ? allMovements.find(asksImplementCount) : undefined;
  if (pairedLift?.implementCount) base.implementCount = pairedLift.implementCount;

  // Ladder AMRAP: start at the bottom of the ladder
  if (exercise.ladderReps && exercise.ladderReps.length > 0 && kind === 'score_rounds') {
    base.ladderStep = 0;
  }

  // Always initialize per-movement results when movements exist.
  // Trust the AI: each movement carries inputType, rxWeights, etc.
  // that determine what inputs the UI should render.
  //
  // When sections are available, build from sections to preserve
  // section grouping metadata (buy-in / rounds blocks / cash-out).
  const isFemale = userSex === 'female';
  const hasSections = exercise.sections && exercise.sections.length > 0;
  const movementSource: Array<{ mov: ParsedMovement; sectionType?: ParsedSectionType; sectionRounds?: number; sectionIndex?: number; prescribedScheme?: number[] }> = [];

  // A per-movement rep LADDER (the same movements every round, only reps change) is logged like the
  // flat for-time shape — ONE input per distinct movement plus the round set-selector — NOT
  // per-section. Flattening its identical sections would enumerate each movement once per round
  // (e.g. "DB Push Press · DB Push Press · DB Push Press" with "1 ROUND" dividers). Only GENUINELY
  // sequential DISTINCT blocks (Push Press THEN Push Jerk) flatten per section.
  const isPerMovementLadder = hasSections && hasSameMovementsEveryRound(exercise);

  if (isPerMovementLadder) {
    // Build from the SECTION movements (first round), not the top-level list: when sections
    // exist every downstream consumer (breakdown, poster) reads section movement names, and the
    // AI's top-level names can drift ("Push Press" vs section "Dumbbell Push Press"). Keying the
    // logged weights by the top-level name made the breakdown lookup miss and silently fall back
    // to Rx — the poster then showed Rx instead of the athlete's entered weight.
    // The first TIER, not the first `rounds` section: a per-tier lead-in (the run opening each
    // tier) belongs to the tier it leads, and reading round sections alone left it with no input
    // to log at all. Same ladderTiers() definition the poster's rows use — one shape, one answer.
    const tiers = ladderTiers(exercise)?.tiers ?? [];
    const roundMovs = tiers[0] ?? [];
    const distinct = roundMovs.length > 0 ? roundMovs : (exercise.movements ?? []);
    // Work done ONCE around the tiers — a buy-in before them, a cash-out after — is not part of
    // any tier, so folding the tiers must not fold it away. It did: The Ladder's "200 DU / 400
    // singles" cash-out had no row, so there was nothing to pick singles on, and the log saved
    // double-unders the athlete never did. A lead-in the tiers DID absorb (one per tier) stays out.
    const inTiers = new Set(tiers.flat());
    const onceOnly = (where: 'before' | 'after') => {
      const firstRounds = exercise.sections!.findIndex((s) => s.sectionType === 'rounds');
      const lastRounds = exercise.sections!.map((s) => s.sectionType).lastIndexOf('rounds');
      return exercise.sections!.flatMap((section, sIdx) => (
        section.sectionType !== 'rounds'
        && (where === 'before' ? sIdx < firstRounds : sIdx > lastRounds)
          ? section.movements
            .filter((mov) => !inTiers.has(mov))
            .map((mov) => ({ mov, sectionType: section.sectionType, sectionRounds: section.rounds ?? 1, sectionIndex: sIdx }))
          : []
      ));
    };
    movementSource.push(...onceOnly('before'));
    // Each movement's quantity across every tier, so the collapsed row can state the full scheme
    // (800-600-400m) instead of just the tier it was built from.
    const qtyOf = (m?: ParsedMovement): number | undefined => m?.reps ?? m?.calories ?? m?.distance;
    distinct.forEach((mov, j) => {
      const scheme = tiers.length > 1
        ? tiers.map((tier) => qtyOf(tier[j])).filter((q): q is number => q != null)
        : [];
      movementSource.push({
        mov,
        ...(scheme.length === tiers.length ? { prescribedScheme: scheme } : {}),
      });
    });
    movementSource.push(...onceOnly('after'));
  } else if (hasSections) {
    exercise.sections!.forEach((section, sIdx) => {
      for (const mov of section.movements) {
        movementSource.push({
          mov,
          sectionType: section.sectionType,
          sectionRounds: section.rounds ?? 1,
          sectionIndex: sIdx,
        });
      }
    });
  } else if (exercise.movements && exercise.movements.length > 0) {
    // Legacy fallback when sections are missing: use structured movement fields only.
    // Do not infer buy-in/cash-out from labels; gyms use too many names for these roles.
    const isBuyInMov = (m: typeof exercise.movements[0]) =>
      m.role === 'buy_in' || m.role === 'cash_out' || m.perRound === false;
    const hasBuyInOrCashOut = exercise.movements.some(isBuyInMov);
    // Find indices to distinguish buy-in (before core) vs cash-out (after core)
    const firstCoreIdx = exercise.movements.findIndex(m => !isBuyInMov(m));
    let sIdx = 0;
    for (let mIdx = 0; mIdx < exercise.movements.length; mIdx++) {
      const mov = exercise.movements[mIdx];
      if (hasBuyInOrCashOut && isBuyInMov(mov)) {
        // Use role field or position relative to core work to determine buy-in vs cash-out.
        const isBuyIn = mov.role === 'buy_in' ||
          (mov.role !== 'cash_out' && firstCoreIdx >= 0 && mIdx < firstCoreIdx);
        movementSource.push({
          mov,
          sectionType: isBuyIn ? 'buy_in' : 'cash_out',
          sectionRounds: 1,
          sectionIndex: sIdx++,
        });
      } else if (hasBuyInOrCashOut) {
        movementSource.push({
          mov,
          sectionType: 'rounds',
          sectionRounds: exercise.suggestedSets || 1,
          sectionIndex: sIdx,
        });
      } else {
        movementSource.push({ mov });
      }
    }
  }

  if (movementSource.length > 0) {
    const seen = new Map<string, number>();
    base.movementResults = movementSource.map(({ mov, sectionType, sectionRounds, sectionIndex, prescribedScheme }) => {
      const count = seen.get(mov.name) ?? 0;
      seen.set(mov.name, count + 1);
      const movementKey = count > 0 ? `${mov.name}::${count}` : mov.name;

      const movKind = movementToKind(mov);
      const mr: MovementResult = {
        movementKey,
        movement: mov,
        kind: movKind,
      };
      if (prescribedScheme) {
        mr.prescribedScheme = prescribedScheme;
      }
      // Attach section grouping metadata
      if (sectionType != null) {
        mr.sectionType = sectionType;
        mr.sectionRounds = sectionRounds;
        mr.sectionIndex = sectionIndex;
      }
      // Partner division: all movements are split among the team when partners share one flat
      // total ('reps' split). Each person logs their personal share (total ÷ teamSize).
      // Exception: "together" movements — everyone does the full amount.
      // Round-trade partners ('rounds' split, IGUG) never divide — whoever's up for a round does
      // the FULL prescribed amount, not a shared slice of it (see partnerSplit.ts).
      const isRoundsSplit = exercise.partnerWorkout === true && exercise.partnerSplit === 'rounds';
      const isPartner = sharedTeamSize != null && !isRoundsSplit;
      // Whether THIS movement is shared is the parse's answer (`together`, from its "share") —
      // never the movement's name. A "runs are never split" name rule here pre-filled 800 m while
      // the totals, following the parse, credited 400 m: one run, two answers (KICK START, 2026-10-14).
      const shareDivisor = (isPartner && !mov.together) ? sharedTeamSize : 1;

      // Pre-fill from prescription, using user's sex for Rx selection
      if (movKind === 'load') {
        mr.loadMode = 'same';
        const rxW = mov.rxWeights;
        if (rxW && prefillAnswers) {
          mr.weight = isFemale ? (rxW.female ?? rxW.male) : (rxW.male ?? rxW.female);
        }
        // Re-opening your own log: what YOU lifted outranks what the board asked for. Only a
        // saved movement carries `loggedWeights`, so this can only fire on an edit — a fresh
        // parse still prefills the coach's Rx.
        //
        // This used to work by accident: the save overwrote rxWeights with the entered weight,
        // so the prescription and the entry were the same field. Keeping the coach's number
        // intact means the entry needs its own way back, and an edit rewrites exercises[]
        // wholesale — so without this the wizard would offer the Rx and a straight-through save
        // would write it over the athlete's real load.
        const logged = mov.loggedWeights?.filter((w) => w > 0) ?? [];
        if (logged.length > 0) {
          const first = logged[0];
          const last = logged[logged.length - 1];
          mr.weight = first;
          if (last !== first) {
            // A build ("50→60kg") is a range, and collapsing it to one number would silently
            // flatten the progression on the way back out.
            mr.loadMode = 'range';
            mr.weightEnd = last;
          }
        }
        if (exercise.loggingMode === 'amrap_intervals' && mov.reps != null) {
          mr.reps = Math.round(mov.reps / shareDivisor);
        }
      }
      if (movKind === 'duration' && mov.time) {
        mr.durationSeconds = mov.time;
      }
      // A women/men pair the board wrote ("8/10 cal", "400/300m", "12/15 reps") starts on the
      // athlete's own column when their profile says it — and on nothing when it doesn't: the chat
      // asks with both numbers rather than assume one (services/recipe/boardNumbers).
      // A range ("10-12") starts empty too: its middle is only how the row is shown.
      const board = boardNumbers(exercise, mov);
      if (board?.pair) {
        const column = userSex === 'female' ? board.pair.women : userSex === 'male' ? board.pair.men : undefined;
        mr[board.metric] = column != null ? Math.round(column / shareDivisor) : undefined;
      } else if (board) {
        mr[board.metric] = undefined;
      } else if (movKind === 'distance') {
        if (mov.inputType === 'calories' || (mov.calories != null && mov.calories > 0)) {
          // Use sex-appropriate Rx calories if available
          const rxCal = mov.rxCalories;
          if (rxCal) {
            const baseCal = isFemale ? (rxCal.female ?? rxCal.male) : (rxCal.male ?? rxCal.female);
            mr.calories = baseCal != null ? Math.round(baseCal / shareDivisor) : undefined;
          } else if (mov.calories) {
            mr.calories = Math.round(mov.calories / shareDivisor);
          }
        } else if (mov.distance) {
          mr.distance = Math.round(mov.distance / shareDivisor);
        }
      }
      if (mov.implementCount) {
        mr.implementCount = mov.implementCount;
      }
      if (
        exercise.loggingMode === 'amrap_intervals' &&
        movKind === 'reps' &&
        mov.reps != null
      ) {
        mr.reps = Math.round(mov.reps / shareDivisor);
      }
      return mr;
    });
  }

  // Kind-specific pre-fill (works alongside movementResults)
  switch (kind) {
    case 'load':
      base.loadMode = 'same';
      if (exercise.suggestedWeight && prefillAnswers) base.weight = exercise.suggestedWeight;
      break;

    case 'reps':
      base.repsPerSet = exercise.suggestedReps;
      break;

    case 'duration':
      base.durationSeconds = getPrescribedDurationSeconds(exercise);
      break;

    case 'intervals':
      base.intervalsTotal = setsTotal;
      if (prefillAnswers) base.intervalsCompleted = setsTotal; // Default: all completed
      break;

    case 'score_time': {
      // For Time: prefill with the time cap the coach wrote, whichever notation they used
      // ("20 min cap" / "T.C - 34 MIN") — utils/timeCap.ts owns every form so this prefill
      // can't silently miss a cap the poster later displays.
      const capSeconds = parseTimeCapSeconds(exercise.prescription);
      if (capSeconds && prefillAnswers) {
        base.timeSeconds = capSeconds;
      }
      break;
    }

    // score_rounds: no prefill — an AMRAP's rounds are the athlete's SCORE. Prefilling from
    // intervalCount stamped the prescribed interval count as the result without the athlete
    // ever entering it (saved docs showed rounds=4 for "x 4" boards regardless of performance).
  }

  return base;
}

/** One blank result per part of the workout — how every logging surface (forms, chat) starts. */
export function initStoryResults(
  workout: ParsedWorkout,
  loggingModes: ExerciseLoggingMode[],
  userSex?: 'male' | 'female' | 'other' | 'prefer_not_to_say',
  teamSize?: number,
  options: BlankResultOptions = {},
): StoryExerciseResult[] {
  return workout.exercises.map((ex, i) => {
    const mode = ex.loggingMode ?? loggingModes[i] ?? 'strength';
    const exercise = withAthleteLoadUnit(ex, options.weightUnit);
    return createBlankResult(exercise, i, mode, userSex, teamSize, workout.exercises.length === 1, options);
  });
}

/** Every movement of a part, in both places a part keeps them, passed through `fn`. */
export function mapExerciseMovements(exercise: ParsedExercise, fn: (m: ParsedMovement) => ParsedMovement): ParsedExercise {
  return {
    ...exercise,
    ...(exercise.movements ? { movements: exercise.movements.map(fn) } : {}),
    ...(exercise.sections
      ? { sections: exercise.sections.map((section) => ({ ...section, movements: section.movements.map(fn) })) }
      : {}),
  };
}

/** A load the board wrote no weight for — it's in the athlete's own unit. */
export const isSilentLoad = (m: ParsedMovement): boolean => movementToKind(m) === 'load' && !boardStatesLoad(m);

/** The profile's unit on every silent load that doesn't already carry one — how logging starts. */
export function withAthleteLoadUnit(exercise: ParsedExercise, unit: LoadUnit | undefined): ParsedExercise {
  if (!unit) return exercise;
  return mapExerciseMovements(exercise, (m) => (isSilentLoad(m) && !m.loadUnit ? { ...m, loadUnit: unit } : m));
}
