/**
 * Pure computation helpers for the celebration screen.
 * No React, no hooks, no JSX — only TypeScript + domain types.
 *
 * Previously exported from WorkoutScreen.tsx and imported by useCelebrationData.
 * Now these live here; WorkoutScreen re-exports them for backward compat during migration.
 */

import { resolveMovement, type MovementFamilyId } from '../../data/movementRegistry';
import { getLadderRungValue } from '../../utils/ladderRungs';
import { pluralizeMovementLabel } from '../../utils/movementPlural';
import type { Ask, PartResult } from '../../services/recipe/types';
import type {
  Exercise,
  ExerciseSet,
  MovementTotal,
  WorkoutFormat,
  ParsedSection,
  ParsedSectionType,
  ParsedMovement,
} from '../../types';
import type {
  ArtifactRow,
  ArtifactSection,
  HeroResult,
  HighlightStampData,
  LinePart,
  RxLoad,
  StoryMovementLine,
} from './types';
import {
  isBwVolumeMovement,
  statedOccurrenceCount,
} from '../../services/workloadCalculation';
import {
  formatMaxMetricValue,
  getMaxMetric,
  type MaxMetric,
} from '../../utils/maxMetric';
// Partner scope — the ONE owner of what a team's number means for one athlete. Nothing in this
// file multiplies a per-round quantity by a round count without going through it.
import {
  isEmptyQuantity,
  movementTotals,
  perRoundQuantity,
  prescribesOwnRest,
  splitRounds,
  type MovementQuantity,
} from '../../services/partnerScope';
// Block score — the ONE owner of "what does this piece count?", read from the block rather than
// from its format name. A clock is not a score.
import { hasIndependentBlocks, independentlyScoredSections, loggedBlockScores, resolveBlockScore, scoresOpenReps, sectionRoundsCompleted, statesMaxEffort, earnsRoundCount } from '../../services/blockScore';
import {
  DEFAULT_CELEBRATION_STICKER_CONFIG,
  type CelebrationStickerConfig,
} from '../../services/celebrationStickerConfig';
import { detectPartnerSplit, buildRoundLedger, type PartnerSplitInfo } from './partnerSplit';
import { boardLineName, boardLineOfTotal, findMovementTotal, movementsForParts, createSubstitutionResolver, resolveOccurrenceLoad, getExercisePeakLoad, formatPeakLoadValue, substitutedFromName, scaledFromName } from './movementResolution';
import { distinctPieceSections, hasSameMovementsEveryRound, hasSequentialBlocks, ladderTiers, roundTemplateTiers, sectionsEnumerateIntervals, sequentialBlockSetCount } from '../../utils/sectionShape';
import { timeCapLabelFromText } from '../../utils/timeCap';
import { blockCadence, formatCadenceClock } from '../../utils/blockClock';
import { exerciseLoadUnit, movementLoadUnit, rxLoadUnit } from '../../utils/loadUnits';
import { readRepsDisplay } from '../../utils/repsDisplay';
import { boardNest, type BoardNest } from '../../services/recipe/boardNumbers';
import { FORMAT_BY_MODE } from '../../services/recipe/toParsedWorkout';
import { isCoreTabataBlock, coreTabataDoseSeconds, doseMinutes, TABATA_PROTOCOL_LABEL } from '../../utils/coreTabata';
import { namesAPair, sameMovementName, stripMovementRolePrefix } from '../../utils/movementNameMatch';
import { boardDistanceLabel, movementMetres } from '../../utils/distanceUnits';
import { isBodyCarePart } from '../../utils/mobilitySession';
import { wasReadAsRecipe } from '../../services/recipe/wasReadAsRecipe';


// Prescription↔breakdown joins live in movementResolution.ts; re-exported here because
// downstream consumers (useCelebrationData, WorkoutScreen) import all helpers from this module.
export { findMovementTotal } from './movementResolution';

// ─── Formatting helpers ───────────────────────────────────────────────────────
// Pure formatters live in ./posterFormatters; re-exported here so existing consumers that
// import them from './helpers' keep working, and imported below for internal use.
export * from './posterFormatters';
import {
  formatDistanceSplit,
  formatDistanceValue,
  formatDurationFromSeconds,
  normalizeIntervalNotation,
  formatAmrapRounds,
  fmtTimeSocial,
  formatStampLoad,
  normalizeBlueprint,
  extractEveryXCadence,
  formatLoggedLoad,
  formatPosterLoad,
} from './posterFormatters';

// ─── Debug ───────────────────────────────────────────────────────────────────

export function shouldLogCelebrationDebug(): boolean {
  return typeof window !== 'undefined'
    && window.localStorage.getItem('wodi:debugCelebration') === '1';
}

// ─── Round / prescription helpers ────────────────────────────────────────────

export function getPrescribedRoundCount(exercises: Exercise[], rawText?: string): number | undefined {
  // Parts read as a recipe have answered this — the AI's set count — so the words are not read:
  // a session's text also holds its sibling parts' numbers, and "x 6" from one part landed on
  // another's poster. Several parts give one count only when they agree.
  if (exercises.length > 0 && exercises.every(wasReadAsRecipe)) {
    const answered = new Set(exercises.map((exercise) => exercise.suggestedSets).filter((n): n is number => typeof n === 'number' && n > 1));
    if (answered.size === 1) return [...answered][0];
    return athleteRoundCount(exercises);
  }
  const candidates = [
    rawText,
    ...exercises.flatMap((exercise) => [exercise.name, exercise.prescription]),
  ].filter(Boolean).join('\n');
  const normalized = normalizeIntervalNotation(candidates).replace(/(\d+)\.(\d{2})/g, '$1:$2');
  const intervalMatch = normalized.match(/(?:every\s+)?\d+(?::\d{2})?\s*(?:min(?:ute)?s?)?\s*[x×]\s*(\d+)\s*(?:sets?|rounds?|intervals?)\b/i);
  if (intervalMatch) return parseInt(intervalMatch[1], 10);
  const rftMatch = normalized.match(/\b(\d+)\s*rft\b/i);
  if (rftMatch) return parseInt(rftMatch[1], 10);
  const roundsForTimeMatch = normalized.match(/\b(\d+)\s*rounds?\s+for\s+time\b/i);
  if (roundsForTimeMatch) return parseInt(roundsForTimeMatch[1], 10);
  return athleteRoundCount(exercises);
}

/** The rounds the athlete logged, when every part that has some agrees. */
function athleteRoundCount(exercises: Exercise[]): number | undefined {
  const exerciseRounds = exercises
    .map((exercise) => exercise.rounds)
    .filter((rounds): rounds is number => typeof rounds === 'number' && rounds > 0);
  if (exerciseRounds.length === 1) return exerciseRounds[0];
  if (exerciseRounds.length > 1 && new Set(exerciseRounds).size === 1) return exerciseRounds[0];
  return undefined;
}

export function getPrescriptionRepeatCount(exercise: Exercise): number | undefined {
  // A part read as a recipe answered this (see getPrescribedRoundCount); its words are not read.
  if (wasReadAsRecipe(exercise)) {
    if (exercise.suggestedSets && exercise.suggestedSets > 1) return exercise.suggestedSets;
    return loggedRepeatCount(exercise);
  }
  const text = `${exercise.name || ''} ${exercise.prescription || ''}`.replace(/\s+/g, ' ');
  const setsMatch = text.match(/\b(\d+)\s*sets?\b/i);
  if (setsMatch) return parseInt(setsMatch[1], 10);
  const multiplierMatch = text.match(/(?:[xX]|×)\s*(\d+)\s*(?:sets?|rounds?)\b/i);
  if (multiplierMatch) return parseInt(multiplierMatch[1], 10);
  const rftMatch = text.match(/\b(\d+)\s*rft\b/i);
  if (rftMatch) return parseInt(rftMatch[1], 10);
  const roundsMatch = text.match(/\b(\d+)\s*rounds?\b/i);
  if (roundsMatch) return parseInt(roundsMatch[1], 10);
  return loggedRepeatCount(exercise);
}

/** A part's set list, or what the athlete logged against it. */
function loggedRepeatCount(exercise: Exercise): number | undefined {
  if (exercise.suggestedRepsPerSet && exercise.suggestedRepsPerSet.length > 0) {
    return exercise.suggestedRepsPerSet.length;
  }
  return exercise.rounds
    || exercise.sets?.filter((set) => set.completed).length
    || exercise.sets?.length
    || undefined;
}

function getNestedRoundsOfMultiplier(exercise?: Exercise | null): number | undefined {
  const text = `${exercise?.prescription || ''} ${exercise?.rawText || ''}`.replace(/\s+/g, ' ');
  const match = text.match(/\b(\d+)\s*rounds?\s+of\b/i);
  if (!match) return undefined;
  const rounds = parseInt(match[1], 10);
  return rounds > 1 ? rounds : undefined;
}

function formatNestedRoundBlueprint(base: string, exercise?: Exercise | null): string {
  const nestedRounds = getNestedRoundsOfMultiplier(exercise);
  if (!nestedRounds || nestedRounds <= 1) return base;
  return `${base} · ${nestedRounds} rounds of`;
}

// "N rounds of" is a repeat MULTIPLIER only when it nests inside a distinct outer layer —
// an explicit sets count ("5 sets: 2 rounds of …") or an interval cadence ("Every 4:00 …
// 2 rounds of …"). A plain "8 rounds of:" board has no outer layer: the base repeat count
// was parsed from that same phrase, and multiplying squares it (8 rounds → 64 repeats → a
// 2000m bike "repaired" to 128km).
function hasOuterRepeatLayer(exercise?: Exercise | null): boolean {
  const text = `${exercise?.name || ''} ${exercise?.prescription || ''} ${exercise?.rawText || ''}`.replace(/\s+/g, ' ');
  return /\b\d+\s*sets?\b/i.test(text) || extractEveryXCadence(text) !== undefined;
}

function getEffectiveMovementRepeatCount(
  exercise: Exercise | null | undefined,
  baseRepeatCount?: number,
): number | undefined {
  const nestedRounds = hasOuterRepeatLayer(exercise) ? getNestedRoundsOfMultiplier(exercise) : undefined;
  const completedSets = exercise?.sets?.filter((set) => set.completed).length || undefined;
  const plannedSets = exercise?.sets?.length || undefined;
  const candidates = [
    baseRepeatCount && nestedRounds ? baseRepeatCount * nestedRounds : undefined,
    completedSets,
    plannedSets,
    baseRepeatCount,
  ].filter((value): value is number => typeof value === 'number' && value > 0);
  return candidates.length > 0 ? Math.max(...candidates) : undefined;
}

export function inferRoundCountFromMovements(
  exercise: Exercise,
  movements: MovementTotal[],
): number | undefined {
  for (const pMov of (exercise.movements || [])) {
    const name = pMov.name.toLowerCase();
    const actual = movements.find((m) => m.name.toLowerCase() === name);
    if (pMov.reps && pMov.reps > 0 && actual?.totalReps && actual.totalReps > 0) {
      const ratio = actual.totalReps / pMov.reps;
      if (Number.isInteger(ratio) && ratio >= 2 && ratio <= 50) return ratio;
    }
    if (pMov.distance && pMov.distance > 0 && actual?.totalDistance && actual.totalDistance > 0) {
      const ratio = actual.totalDistance / pMov.distance;
      if (Number.isInteger(ratio) && ratio >= 2 && ratio <= 50) return ratio;
    }
  }
  return undefined;
}

// How many rounds of a teamSize>1 round-trade WOD were actually completed — for the round
// ledger's filled-vs-pending split. Unlike inferRoundCountFromMovements (which requires a clean
// 2-50 integer ratio, since it's backfilling a missing round count), this floors and clamps, so
// a time-capped WOD that stopped mid-round never reads as having completed its final round.
// actual.totalReps already reflects only what was actually logged, never a full-prescription
// assumption, so this generalizes to any capped/partial finish, not just a complete one.
export function inferCompletedRounds(
  totalRounds: number,
  exercise: Exercise,
  movements: MovementTotal[],
): number {
  let best = 0;
  for (const pMov of exercise.movements || []) {
    const actual = movements.find((m) => m.name.toLowerCase() === pMov.name.toLowerCase());
    if (pMov.reps && pMov.reps > 0 && actual?.totalReps) {
      best = Math.max(best, Math.floor(actual.totalReps / pMov.reps));
    }
  }
  return best > 0 ? Math.min(totalRounds, best) : totalRounds;
}

export function getSectionedMovementRepeatCounts(exercise?: Exercise | null): Map<string, number> | undefined {
  if (!exercise?.sections?.length) return undefined;
  const repeatCounts = new Map<string, number>();
  for (const section of exercise.sections) {
    const repeats = section.sectionType === 'rounds' ? (section.rounds ?? 1) : 1;
    for (const movement of section.movements || []) {
      const key = movement.name.toLowerCase();
      repeatCounts.set(key, (repeatCounts.get(key) || 0) + repeats);
    }
  }
  return repeatCounts.size > 0 ? repeatCounts : undefined;
}

/**
 * True when the exercise's sections carry no structure a flat occurrence list can't express:
 * ONE section, run once. The AI writes a plain chipper both ways — sometimes as flat
 * `movements[]`, sometimes as a lone single-pass `rounds` section holding the same lines — and
 * which one it picks is non-deterministic. The poster has to tell the same story either way, so
 * a single-pass section is treated as the flat list it is. Anything more (a second block, a
 * section that repeats, a buy-in) is real structure the sectioned builders own.
 */
function isSinglePassSection(exercise: Exercise): boolean {
  const sections = exercise.sections ?? [];
  if (sections.length !== 1) return false;
  const [only] = sections;
  return only.sectionType === 'rounds' && (only.rounds ?? 1) <= 1;
}

// True when a movement name appears more than once in a single-pass per-round movement list —
// e.g. a run interleaved between every other movement, or a chipper's repeated lines. That
// repetition is real structure the AI preserved on purpose and must not be collapsed into a
// single aggregated row.
function hasIntraRoundRepeat(movements: ParsedMovement[]): boolean {
  const seen = new Set<string>();
  for (const movement of movements) {
    const key = boardLineName(movement).toLowerCase();
    if (seen.has(key)) return true;
    seen.add(key);
  }
  return false;
}

function getSectionedRoundTradeCount(exercise?: Exercise | null): number | undefined {
  if (!exercise?.sections?.length) return undefined;
  const repeatedRoundTotal = exercise.sections.reduce((sum, section) => {
    const rounds = section.sectionType === 'rounds' ? (section.rounds ?? 1) : 0;
    return rounds > 1 ? sum + rounds : sum;
  }, 0);
  if (repeatedRoundTotal > 1) return repeatedRoundTotal;

  const total = exercise.sections.reduce((sum, section) => (
    section.sectionType === 'rounds' ? sum + (section.rounds ?? 1) : sum
  ), 0);
  return total > 1 ? total : undefined;
}

function inferPartnerRoundLedgerCompletedRounds(totalRounds: number, exercise: Exercise, movements: MovementTotal[]): number {
  const hasFinishedTime = exercise.sets?.some((set) => set.completed && (set.time ?? 0) > 0);
  if (hasFinishedTime) return totalRounds;
  return inferCompletedRounds(totalRounds, exercise, movements);
}

export function getSectionedForTimeLabel(exercise?: Exercise | null): string | undefined {
  const roundSections = exercise?.sections?.filter((section) => section.sectionType === 'rounds') || [];
  if (roundSections.length <= 1) return undefined;

  const isProgressive = roundSections.every((s) => (s.rounds ?? 1) === 1)
    && roundSections.some((s, i) => i > 0 && (s.movements ?? []).length !== (roundSections[i - 1].movements ?? []).length);
  if (isProgressive) return `progressive ${roundSections.length}-round chipper`;

  const movCounts = roundSections.map((s) => (s.movements ?? []).length);
  const isPyramid = roundSections.every((s) => (s.rounds ?? 1) === 1)
    && movCounts[0] > 0
    && movCounts.every((c) => c === movCounts[0])
    && roundSections.some((s, i) => i > 0 && (s.movements ?? []).some((mov, j) => {
      const prevMov = (roundSections[i - 1].movements ?? [])[j];
      return !!prevMov && (mov.reps !== prevMov.reps || mov.distance !== prevMov.distance || mov.calories !== prevMov.calories);
    }));
  if (isPyramid) return `${roundSections.length}-round pyramid for time`;

  const roundCounts = roundSections
    .map((section) => section.rounds)
    .filter((rounds): rounds is number => typeof rounds === 'number' && rounds > 0);
  // "2 x 4 rounds" reads as one count multiplied out; what the athlete did is two parts, each
  // gone round four times — say it that way (owner's design, 2026-11-28). The FOR TIME tag
  // already names the format.
  if (roundCounts.length === roundSections.length && new Set(roundCounts).size === 1) {
    return `${roundSections.length} parts · ${roundCounts[0]} ${roundCounts[0] === 1 ? 'round' : 'rounds'} each`;
  }
  // Tiers of different lengths are written the way coaches write them: "3-2-1 rounds for time".
  // "3 sections for time" is the app's word for the structure, and no board has ever said it.
  if (roundCounts.length === roundSections.length) return `${roundCounts.join('-')} rounds for time`;
  return `${roundSections.length} sections for time`;
}

// ─── Ladder helpers ───────────────────────────────────────────────────────────

export { getLadderRungValue };

// Total reps across the laddered movements — the same figure the logging screen leads with
// (Σ completed rungs (+ partial) × scaling-movement count). Prefers the logged combined total
// stamped on sets[0].actualReps; recomputes from the rungs only as a fallback.
function ladderTotalReps(exercise: Exercise): number {
  const logged = exercise.sets?.[0]?.actualReps;
  if (logged && logged > 0) return logged;
  const reps = exercise.ladderReps ?? [];
  const step = exercise.ladderStep ?? 0;
  if (reps.length === 0 || step <= 0) return 0;
  const scalingCount = splitLadderMovements(exercise).scaling.length || 1;
  let sum = 0;
  for (let j = 0; j < step; j++) sum += getLadderRungValue(reps, j);
  // Partial climb into the next rung. New docs stamp the already-summed
  // partialReps; legacy docs stored a per-movement uniform ladderPartial.
  const partialTotal = exercise.partialReps ?? ((exercise.ladderPartial ?? 0) * scalingCount);
  return sum * scalingCount + partialTotal;
}

/**
 * Per-implement weight to display — what was actually logged, over the prescribed Rx, since this
 * is the "what I did" layer. Every movement row reads it (ladder and plain alike); the Rx is only
 * the fallback for a movement the athlete entered no weight for.
 *
 * MovementTotal.weight for a twin-implement movement is the EFFECTIVE weight used for volume math
 * (per-implement × 2), so it's divided back down to the per-dumbbell/kettlebell value that was
 * actually entered. Whether it was a pair is the athlete's (the total's implementCount — they can
 * answer "1×" to a board that wrote two) before the board's.
 */
function deriveDisplayWeight(
  prescribed: { weight?: number; implementCount?: 1 | 2 } | undefined,
  actual: MovementTotal | undefined,
): number | undefined {
  if (actual?.weight && actual.weight > 0) {
    return (actual.implementCount ?? prescribed?.implementCount) === 2 ? actual.weight / 2 : actual.weight;
  }
  return prescribed?.weight && prescribed.weight > 0 ? prescribed.weight : undefined;
}

/**
 * Ascending-ladder AMRAP section: ONE bar-chart track (rendered by the poster skin — see
 * ArtifactRow.ladderTrack) showing the climb, with the scaling movement names + weight listed
 * once beside it — never the movement names repeated once per round, and never a flat "2→12"
 * range that hides the per-round climb. The fixed per-round add-on (e.g. burpees) gets its own
 * normal row via buildCelebrationMovementRow, exactly like any other movement on the poster.
 */
function splitLadderMovements(exercise: Exercise): { scaling: ParsedMovement[]; fixed: ParsedMovement[] } {
  return {
    scaling: (exercise.movements ?? []).filter((m) => m.perRound !== false),
    fixed: (exercise.movements ?? []).filter((m) => m.perRound === false),
  };
}

function buildLadderRows(exercise: Exercise, movements: MovementTotal[]): ArtifactRow[] | undefined {
  const ladderReps = exercise.ladderReps;
  if (!ladderReps || ladderReps.length === 0) return undefined;

  const { scaling: scalingMovements, fixed: fixedMovements } = splitLadderMovements(exercise);
  if (scalingMovements.length === 0) return undefined;

  let weight: number | undefined;
  let unit = 'kg';
  let implementCount = 1;
  for (const mov of scalingMovements) {
    const actual = findMovementTotal(movements, mov.name);
    const prescribedWeight = mov.rxWeights?.male || mov.rxWeights?.female;
    const w = deriveDisplayWeight({ weight: prescribedWeight, implementCount: mov.implementCount }, actual);
    if (w != null) {
      weight = w;
      unit = actual?.unit === 'lb' ? 'lb' : movementLoadUnit(mov);
      implementCount = mov.implementCount ?? 1;
      break;
    }
  }
  // Twin implement → "2×16kg" (the app-wide convention), never the softer "16kg each" that
  // doesn't read clearly as a double, and never the doubled total.
  const loadNote = weight != null
    ? (implementCount > 1 ? `${implementCount}×${weight}${unit}` : `${weight}${unit}`)
    : undefined;

  const step = exercise.ladderStep ?? 0;
  // Partial climb into the next rung: new docs list which movements were finished
  // (a truthful "done/total" ghost label); legacy docs kept a per-movement rep count.
  // Only the climbing moves count toward the track's "done/total" — a finished add-on (the run)
  // is on its own row, never "4/3".
  const finished = new Set((exercise.partialMovements ?? []).map((name) => name.toLowerCase()));
  const partialDone = scalingMovements.filter((m) => finished.has(m.name.toLowerCase())).length;
  const legacyPartial = exercise.ladderPartial ?? 0;

  // Per-round increment — stated explicitly so the climb rule is read, not guessed.
  const cadence = ladderReps.length >= 2 ? ladderReps[1] - ladderReps[0] : undefined;
  const cadenceLabel = cadence != null ? `+${cadence} REPS EVERY ROUND` : undefined;

  // How often an add-on happened is the AI's `countingMode`, read for its VALUE: once per
  // interval, or once per rung CLIMBED — the athlete's own logged number. The total itself is the
  // saved one (buildLadderAddOnRow); what's asked here is only whether a count stands behind it.
  // A per-interval add-on on a doc that never recorded its interval count has no count at all,
  // and prints no total rather than a guessed one.
  const rungsClimbed = step > 0 ? step : undefined;
  const fixedRows: ArtifactRow[] = fixedMovements.map((mov) => {
    const perInterval = mov.countingMode === 'per_interval';
    const count = statedOccurrenceCount(mov, rungsClimbed)
      ?? (perInterval ? exercise.intervalCount : rungsClimbed);
    return buildLadderAddOnRow(mov, movements, {
      suppressTotal: count == null || count <= 0,
      placementLabel: mov.placement === 'between_sets' ? 'between sets'
        : perInterval ? 'every interval' : 'every round',
    });
  });

  const trackRow: ArtifactRow = {
    primary: '',
    name: scalingMovements.map((m) => formatRepMovementNameForPoster(m.name, m.reps ?? ladderReps[0])).join(' + '),
    loadNote,
    accent: 'yellow',
    ladderTrack: {
      reps: ladderReps,
      step,
      cadence: cadenceLabel,
      ...(partialDone > 0
        ? { partialMoves: { done: partialDone, total: scalingMovements.length } }
        : legacyPartial > 0
          ? { partial: legacyPartial }
          : {}),
    },
  };

  return [trackRow, ...fixedRows];
}

/**
 * Recover what the board said about a movement written outside the main scheme, for docs saved
 * BEFORE the parser captured it structurally.
 *
 * The footnote that names the movement carries both facts: "* 200m run in between sets (5 total)"
 * states the count and the placement. Reading them back is not a heuristic — they are the coach's
 * own explicit words, the same ones the parser now records, and recovering them beats re-parsing
 * every saved workout to learn a number the athlete can already read on their own whiteboard.
 *
 * Returns only what the board actually says; a footnote that states neither yields neither.
 */
function boardStatedFacts(
  exercise: Exercise,
  movementName: string,
): { occurrences?: number; placement?: 'between_sets' } {
  const footnote = (exercise.rawText ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^\*+\s*\S/.test(line))
    .find((line) => line.toLowerCase().includes(movementName.toLowerCase()));
  if (!footnote) return {};

  const total = footnote.match(/\(\s*(\d+)\s*(?:total|times|x)\s*\)/i)
    ?? footnote.match(/\b(\d+)\s*(?:total|times)\b/i);
  const occurrences = total ? Number(total[1]) : undefined;
  const placement = /\bin[-\s]?between\b|\bbetween\s+(?:sets|rounds)\b/i.test(footnote)
    ? 'between_sets' as const
    : undefined;

  return {
    ...(occurrences && occurrences > 0 ? { occurrences } : {}),
    ...(placement ? { placement } : {}),
  };
}

/**
 * A movement that rides ALONGSIDE a ladder instead of climbing it — the run between tiers, the
 * burpees after every rung. One builder for both ladder directions, going through the same
 * buildCelebrationMovementRow every other page path uses; each direction only answers whether
 * the count behind the saved total is one the poster can stand behind.
 */
function buildLadderAddOnRow(
  movement: ParsedMovement,
  movements: MovementTotal[],
  options: {
    /** The count behind the total is unknown, so the total is a guess — print none. */
    suppressTotal: boolean;
    placementLabel: string | undefined;
  },
): ArtifactRow {
  const { suppressTotal, placementLabel } = options;
  // The SAVED total, never one counted here: the breakdown is the single truth the recap, stats
  // and EP read, and a poster that recounted would print one number while they printed another.
  // (It did — every ladder saved before 13 Sep 2026 stored its add-on × the board's rung count,
  // and the poster's own recount hid that until the backfill of 14 Sep 2026 corrected them.)
  const stored = findMovementTotal(movements, movement.name);
  // A run has no reps: a stored rep count on one is the ladder's rep sum glued to a movement that
  // never contributed a single rep. With no count to stand behind, no total may print in any
  // unit — "25 total" burpees is as much a guess as 1.20km of running.
  const actual = stored && (suppressTotal || !(movement.reps != null && movement.reps > 0))
    ? {
        ...stored,
        totalReps: undefined,
        ...(suppressTotal ? { totalDistance: undefined, totalCalories: undefined } : {}),
      }
    : stored;
  const row = buildCelebrationMovementRow({
    movementName: movement.name,
    prescribed: {
      reps: movement.reps,
      repsDisplay: movement.repsDisplay,
      inCalories: movement.unit === 'cal',
      distance: movementMetres(movement),
      distanceLabel: boardDistanceLabel(movement.distance, movement.unit),
      calories: movement.calories,
      time: movement.time,
      weight: movement.rxWeights?.male ?? movement.rxWeights?.female,
      implementCount: movement.implementCount,
      relay: movement.relay,
      alternative: movement.alternative,
    },
    actual,
  });
  // Suppressing the total is only half the job: the poster layer resolves this row's "mine"
  // value from the SAME breakdown entry via mineKey, so the number we just declined to print
  // reappeared on the right of the line ("200m Runs … 1.20km"). A figure we won't stand behind
  // must not reach the poster by either route — the board's own footnote carries the story instead.
  const guarded = suppressTotal ? { ...row, suppressMine: true } : row;
  // WHERE this sits in the workout, carried on the row's own line — "200m Run · between sets".
  // Without it the line is a bare quantity floating under the ladder and an outside viewer cannot
  // tell whether the run is done once, every round, or between them, which is the whole point of
  // the prescription layer.
  //
  // It rides on the NAME rather than the subNote because the poster layer keeps only the
  // "… total" half of a subNote and drops the rest — the qualifier would never have reached the
  // card. `mineKey` is a separate field, so the athlete-value lookup is unaffected by the longer
  // label. The label is derived from the structural value, never prose stored beside it, so the
  // words can never drift from the number the math used.
  return placementLabel ? { ...guarded, name: `${guarded.name} · ${placementLabel}` } : guarded;
}

function buildDescendingLadderRows(
  exercise: Exercise,
  movements: MovementTotal[],
  reps: number[],
  completed: number,
): ArtifactRow[] {
  const prescribedMovements = exercise.sections?.length
    ? exercise.sections.flatMap((section) => section.movements || [])
    : (exercise.movements || []);
  const ladderMovements = prescribedMovements.filter((movement) =>
    movement.reps != null && movement.distance == null && movement.calories == null,
  );
  const rowMovements = ladderMovements.length > 0 ? ladderMovements : prescribedMovements;
  const names = rowMovements
    .map((movement) => formatRepMovementNameForPoster(movement.name, reps[0] ?? movement.reps))
    .filter(Boolean);

  const weightedMovement = rowMovements.find((movement) => movement.inputType === 'weight' || movement.rxWeights);
  const weightedTotal = weightedMovement
    ? movements.find((movement) =>
        normalizeStampMovementName(movement.name) === normalizeStampMovementName(weightedMovement.name)
        || normalizeStampMovementName(movement.originalMovement ?? '') === normalizeStampMovementName(weightedMovement.name),
      )
    : undefined;
  // The load the poster's one rule prints — per implement, a pair as "2×16kg", never the summed
  // figure the breakdown keeps for volume. The athlete's own weight, else the board's Rx.
  const rxWeight = weightedMovement?.rxWeights?.male ?? weightedMovement?.rxWeights?.female;
  const implementCount = weightedTotal?.implementCount ?? weightedMovement?.implementCount ?? 1;
  const loadNote = (weightedTotal?.weight ?? 0) > 0
    ? formatPosterLoad({ ...weightedTotal, implementCount })
    : rxWeight ? formatLoggedLoad([rxWeight], movementLoadUnit(weightedMovement), implementCount) : '';

  // The scheme's own sum — 14+12+10+8+6+4 = 54 — which is the one number a ladder row otherwise
  // never states, even though every other ladder layout prints it. Only claimed when EVERY
  // movement on the row actually climbs the scheme: the row combines movements that share a rep
  // scheme, but the filter above admits any rep movement, and a fixed-rep movement riding along
  // would make "each" a lie. One movement reads "total"; several read "each", never a sum across
  // them (a combined figure belongs to no single movement on the line).
  const allFollowScheme = rowMovements.length > 0
    && rowMovements.every((movement) => movement.reps === reps[0]);
  // The figure is the SAVED one — the single truth the recap and EP read — and "each" is only
  // claimed when every movement on the line saved the same count. Never the scheme's own sum,
  // which would keep printing 54 over a breakdown that said something else.
  const savedCounts = rowMovements.map((movement) => findMovementTotal(movements, movement.name)?.totalReps ?? 0);
  const savedCount = savedCounts[0];
  const totalNote = allFollowScheme && savedCount > 0 && savedCounts.every((count) => count === savedCount)
    ? `${savedCount} ${rowMovements.length > 1 ? 'each' : 'total'}`
    : undefined;

  const trackRow: ArtifactRow = {
    primary: reps.join('-'),
    name: names.join(' + ') || exercise.name,
    loadNote: loadNote || undefined,
    // totalNote ONLY — never subNote. The poster layer routes a subNote without the word "total"
    // into the Rx-load slot (isRxLoad), which printed "54 each" where the barbell weight belongs.
    totalNote,
    accent: loadNote ? 'yellow' : 'magenta',
    ladderTrack: { reps, step: completed, complete: true },
  };

  // Everything the ladder filter excluded — a run between tiers, a cash-out, any movement that
  // doesn't climb the scheme. Correctly kept OFF the track line, but still part of the workout:
  // the coach wrote it, so the poster shows it. Rendered through the same
  // buildCelebrationMovementRow every other page path uses, so this builder cannot be the one
  // place a prescribed movement silently disappears. The ascending twin (buildLadderRows) has
  // always emitted these as `fixedRows`; this path only ever returned the track row, which is
  // how "[14-12-10-8-6-4] front squat / burpees / * 200m run in between sets" lost its run.
  const nonLadderRows: ArtifactRow[] = ladderMovements.length > 0
    ? prescribedMovements
        .filter((movement) => !ladderMovements.includes(movement))
        .map((prescribed) => {
          // Fill in what the board states but this doc never captured, so a legacy doc and a
          // freshly parsed one render identically from here on. Structured fields always win —
          // this only supplies what is missing.
          const recovered = boardStatedFacts(exercise, prescribed.name);
          const movement: ParsedMovement = {
            ...prescribed,
            occurrences: prescribed.occurrences ?? recovered.occurrences,
            placement: prescribed.placement ?? recovered.placement,
          };
          // Once the board has answered the count — a written total, or a placement the count
          // follows from — the saved total stands on it and prints like any other written number.
          // Without either, `per_interval` falls back to the tier count, which overcounts every
          // between-tiers movement by exactly one (6 × 200m for 5 runs), so the total is omitted
          // rather than asserted. Poster truth standard: never a number we can't stand behind.
          const statedCount = statedOccurrenceCount(movement, reps.length);
          return buildLadderAddOnRow(movement, movements, {
            suppressTotal: statedCount == null && movement.countingMode === 'per_interval',
            placementLabel: movement.placement === 'between_sets' ? 'between sets' : undefined,
          });
        })
    : [];

  return [trackRow, ...nonLadderRows];
}

export function parseDescLadderScheme(
  exercise: Exercise,
  /** Shared workout-level rawText — only safe when the caller knows this exercise IS the whole
   * workout. Prefer exercise.rawText (this block's own scoped slice) whenever it's present;
   * for a multi-exercise workout, callers should pass undefined here rather than the shared
   * blob, so one part's bracket notation can never match against a sibling part. */
  rawText?: string,
): number[] | undefined {
  if (exercise.suggestedRepsPerSet && exercise.suggestedRepsPerSet.length >= 3) {
    return exercise.suggestedRepsPerSet;
  }
  const scopedRawText = exercise.rawText || rawText;
  const searchText = [scopedRawText, exercise.prescription, exercise.name].filter(Boolean).join(' ');
  const match = searchText.match(/\[(\d+(?:\s*[-–]\s*\d+){2,})\]/);
  if (!match) return undefined;
  const nums = match[1].split(/\s*[-–]\s*/).map(Number).filter((n) => n > 0);
  return nums.length >= 3 ? nums : undefined;
}

// ─── Barbell complex detection ────────────────────────────────────────────────

/** Reps that change from round to round: down (21-15-9), up, or up and back down (2-4-6-4-2). */
export function isClimbingScheme(reps: number[] | undefined): reps is number[] {
  return !!reps && reps.length >= 3 && new Set(reps).size > 1;
}

function parseForTimeRepScheme(
  exercise: Exercise,
  rawText?: string,
): number[] | undefined {
  const parsed = parseDescLadderScheme(exercise, rawText);
  if (parsed) return parsed;

  const scopedRawText = exercise.rawText || rawText;
  const searchText = [scopedRawText, exercise.prescription, exercise.name].filter(Boolean).join(' ');
  const matches = Array.from(searchText.matchAll(/\b(\d+(?:\s*[-\u2013]\s*\d+){2,})\b/g));
  for (const match of matches) {
    const nums = match[1].split(/\s*[-\u2013]\s*/).map(Number).filter((n) => n > 0);
    const isMonotonic = nums.every((n, i) => i === 0 || n < nums[i - 1])
      || nums.every((n, i) => i === 0 || n > nums[i - 1]);
    if (nums.length >= 3 && isMonotonic) return nums;
  }
  return undefined;
}

export const BARBELL_PATTERNS = ['clean', 'jerk', 'snatch', 'press', 'deadlift', 'squat', 'thruster', 'pull'];

const BARBELL_ABBREVS: Record<string, string> = {
  'power clean': 'PC', 'hang power clean': 'HPC', 'squat clean': 'SC',
  'hang clean': 'HC', 'clean': 'CL', 'push jerk': 'PJ', 'split jerk': 'SJ',
  'push press': 'PP', 'strict press': 'SP', 'shoulder press': 'SP',
  'power snatch': 'PS', 'hang snatch': 'HS', 'snatch': 'SN',
  'overhead squat': 'OHS', 'front squat': 'FS', 'back squat': 'BS',
  'deadlift': 'DL', 'sumo deadlift': 'SDL', 'thruster': 'THR',
};

function abbreviateBarbellName(name: string): string {
  const lower = name.toLowerCase();
  for (const [pattern, abbr] of Object.entries(BARBELL_ABBREVS)) {
    if (lower === pattern || lower.endsWith(pattern) || lower.startsWith(pattern)) return abbr;
  }
  return name.split(/\s+/).map((w) => w[0]?.toUpperCase() ?? '').join('');
}

export interface BarbellComplex {
  complexName: string;
  abbreviatedName: string;
  weight: number;
  weightEnd?: number;
  weightProgression?: number[];
  unit: string;
  repsPerRound: number;
  totalRounds: number;
}

/**
 * The part's movements as ONE barbell complex, when the AI said the part is one (`Exercise.complex`,
 * saved since 2026-09-07). Never guessed from names and loads: the guess read "Band Pull Apart" as
 * a barbell lift ("pull") and, at an equal logged load, postered bench sets with pull-aparts
 * between them as a "BPA+BP COMPLEX".
 */
export function detectBarbellComplex(movements: MovementTotal[], rounds: number, isComplex: boolean): BarbellComplex | null {
  if (!isComplex || movements.length < 2) return null;
  if (!movements.every((m) =>
    (m.color === 'yellow' || (m.weight && m.weight > 0) || (m.weightProgression && m.weightProgression.length > 0))
    && !m.totalCalories
    && !m.totalDistance,
  )) return null;

  const weights = movements.map((m) => m.weight || (m.weightProgression?.length ? Math.max(...m.weightProgression) : 0));
  const baseWeight = weights.find((w) => w > 0) ?? 0;
  if (baseWeight <= 0) return null;
  const tolerance = movements[0].unit === 'lb' ? 5 : 2.5;
  if (!weights.every((w) => w <= 0 || Math.abs(w - baseWeight) <= tolerance)) return null;

  const effectiveRounds = rounds > 1 ? rounds : 1;
  const perRoundReps = movements.map((m) => {
    const totalReps = m.totalReps || 0;
    return effectiveRounds > 1 ? Math.round(totalReps / effectiveRounds) : totalReps;
  });
  const maxPerRound = Math.max(...perRoundReps);
  if (maxPerRound === 0) return null;

  const progSource = movements.find((m) => m.weightProgression && m.weightProgression.length > 1);
  const weightProg = progSource?.weightProgression;
  const startWeight = weightProg ? weightProg[0] : baseWeight;
  const peakWeight = weightProg ? Math.max(...weightProg) : baseWeight;

  return {
    complexName: movements.map((m) => m.name).join(' + '),
    abbreviatedName: movements.map((m) => abbreviateBarbellName(m.name)).join('+'),
    weight: startWeight,
    weightEnd: peakWeight !== startWeight ? peakWeight : undefined,
    weightProgression: weightProg,
    unit: movements[0].unit === 'lb' ? 'lb' : 'kg',
    repsPerRound: perRoundReps[0],
    totalRounds: rounds > 1 ? rounds : (movements[0].totalReps || rounds),
  };
}

// ─── Vibe / format labels ─────────────────────────────────────────────────────

export function getRewardVibeLabel(
  format: WorkoutFormat | undefined,
  totalReps: number,
  durationMinutes: number,
  totalDistance: number,
  totalCalories: number,
  hasLadder?: boolean,
): string {
  if (hasLadder) return 'THE CLIMB';
  if (format === 'strength') return 'STRENGTH';
  if (durationMinutes > 0 && durationMinutes <= 12) return 'SPRINT';
  if (totalCalories >= 80 || totalDistance >= 2000) return 'ENGINE';
  if (totalReps >= 220 || format === 'amrap') return 'GRIND';
  if (format === 'intervals' || format === 'emom' || format === 'amrap_intervals') return 'SURGE';
  return 'LOCKED IN';
}

// Logging modes that name a workout format directly. cardio/cardio_distance/bodyweight/sets/
// free don't map to one — those fall through to the text/type inference below.
export function inferWorkoutFormatForExercise(ex: Exercise, globalFormat?: WorkoutFormat): WorkoutFormat | undefined {
  // The AI's loggingMode is the answer — it is answered on every part, so neither a regex nor
  // the session's format (a sibling metcon's FOR TIME) may stand in for it. The text regexes
  // below are only for parts saved before loggingMode existed.
  if (ex.loggingMode) return FORMAT_BY_MODE[ex.loggingMode];
  const rx = normalizeIntervalNotation(`${ex.name || ''} ${ex.prescription || ''}`).toLowerCase();
  if (ex.type === 'strength') return 'strength';
  if (/\b(?:teams?\s+of|i\s*go\s*y(?:ou|o?u?)\s*go|igug|partner|in\s+pairs?)\b/i.test(rx)) return 'intervals';
  if (/amrap/i.test(rx) && /every\s+\d+:\d+|e\d+mom|emom/i.test(rx)) return 'amrap_intervals';
  if (/amrap/i.test(rx)) return 'amrap';
  if (/for\s*time|\brft\b|\d+\s*rounds?\s*for\s*time/i.test(rx)) return 'for_time';
  if (/every\s+\d+:\d+|e\d+mom|emom/i.test(rx)) return 'emom';
  if (/intervals?/i.test(rx)) return 'intervals';
  return globalFormat;
}

/**
 * THE format of one part, decided once — the poster page's badge and label, its hero number and
 * its sticker all read this. A strength part is strength (the same predicate that routes it to a
 * strength page); otherwise the part's own reading. Two resolvers used to disagree here: a 4-set
 * bodyweight part was badged "TOP SET" by one while the other let it inherit its sibling AMRAP's
 * format and heroed its 4 sets as "4 rounds".
 */
export function partFormat(ex: Exercise, sessionFormat?: WorkoutFormat): WorkoutFormat | undefined {
  if (isStrengthPagePart(ex)) return 'strength';
  return inferWorkoutFormatForExercise(ex, sessionFormat);
}

export function inferTeamSizeFromText(text?: string): number | undefined {
  if (!text) return undefined;
  const teamOf = text.match(/\bteams?\s+of\s+(\d+)\b/i)
    || text.match(/\bgroups?\s+of\s+(\d+)\b/i)
    || text.match(/\b(\d+)[-\s]*(?:person|people|athlete)\b/i);
  if (teamOf) {
    const size = parseInt(teamOf[1], 10);
    if (size > 1 && size <= 12) return size;
  }
  if (/\b(?:in\s+pairs?|partner)\b/i.test(text)) return 2;
  return undefined;
}

// ─── Engine / sticker stamps ──────────────────────────────────────────────────

// ─── Aerobic significance ────────────────────────────────────────────────────

const RUN_PATTERN = /\b(run|running|sprint)\b/i;
const ROW_PATTERN = /\b(row|rowing|rower|rowerg)\b/i;
const BIKE_PATTERN = /bike|cycling|cycle|echo|assault|airbike|erg bike/i;

/** Calories at which a cardio leg is the story rather than a component of one. */
const AEROBIC_HERO_MIN_CALORIES = 50;

/**
 * Reps a cadenced piece must total before they can outrank a cardio leg that fell short of its own
 * bar. Under this, the reps are a handful per interval — incidental beside the machine, not a
 * score anyone would quote. Above it they're the work: 80 reps of barbell and box beside a 200m
 * run per round is a rep workout with a run in it, not a running workout.
 */
const REP_HERO_MIN_BESIDE_CARDIO = 50;

/**
 * Distance at which a cardio leg becomes the headline instead of the reps around it.
 *
 * Modality-scaled, because the same number of metres is not the same effort: a bike covers ground
 * several times faster than legs do, so 5 km on it is the moment a run or row reaches at 2 km.
 * Below the bar the leg is part of the workout, not its result — a 200m run inside "every 3:00 x
 * 5: run + power cleans + box jumps" must not push 80 reps of barbell and box off the poster.
 */
function aerobicHeroMinMeters(movementName: string): number {
  if (BIKE_PATTERN.test(movementName)) return 5000;
  // Run, row, ski, and anything else moved under the athlete's own power.
  return 2000;
}

/** True when some cardio leg clears its own bar and deserves the hero slot. */
function hasImpressiveAerobic(movements: MovementTotal[]): boolean {
  return movements.some((m) =>
    (m.totalDistance ?? 0) >= aerobicHeroMinMeters(m.name)
    || (m.totalCalories ?? 0) >= AEROBIC_HERO_MIN_CALORIES,
  );
}

export function getEngineThresholdStamp(
  movements: MovementTotal[],
  config: CelebrationStickerConfig,
): HighlightStampData | null {
  const running = [...movements]
    .filter((m) => RUN_PATTERN.test(m.name) && (m.totalDistance || 0) > config.runDistanceStickerMinMeters)
    .sort((a, b) => (b.totalDistance || 0) - (a.totalDistance || 0))[0];
  if (running) {
    return { title: 'RUN DISTANCE', value: formatDistanceValue(running.totalDistance || 0).toUpperCase(), note: running.name.toUpperCase(), color: 'yellow', rotation: -2 };
  }

  const rowing = [...movements]
    .filter((m) => ROW_PATTERN.test(m.name) && (m.totalDistance || 0) > config.rowDistanceStickerMinMeters)
    .sort((a, b) => (b.totalDistance || 0) - (a.totalDistance || 0))[0];
  if (rowing) {
    return { title: 'ROW DISTANCE', value: formatDistanceValue(rowing.totalDistance || 0).toUpperCase(), note: rowing.name.toUpperCase(), color: 'yellow', rotation: -2 };
  }

  const biking = [...movements]
    .filter((m) => BIKE_PATTERN.test(m.name) && (m.totalDistance || 0) > config.bikeDistanceStickerMinMeters)
    .sort((a, b) => (b.totalDistance || 0) - (a.totalDistance || 0))[0];
  if (biking) {
    return { title: 'BIKE DISTANCE', value: formatDistanceValue(biking.totalDistance || 0).toUpperCase(), note: biking.name.toUpperCase(), color: 'yellow', rotation: -2 };
  }

  const calories = [...movements]
    .filter((m) => (m.totalCalories || 0) > config.calorieStickerMinCalories)
    .sort((a, b) => (b.totalCalories || 0) - (a.totalCalories || 0))[0];
  if (calories) {
    return { title: 'CAL BURN', value: `${calories.totalCalories} CAL`, note: calories.name.toUpperCase(), color: 'yellow', rotation: -2 };
  }

  return null;
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

function normalizeStampMovementName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function getPrescribedMovementsInOrder(exercise: Exercise | null | undefined): ParsedMovement[] {
  if (!exercise) return [];
  return exercise.sections?.length
    ? exercise.sections.flatMap((section) => section.movements || [])
    : (exercise.movements || []);
}

function findPrescribedMovementIndex(movement: MovementTotal, prescribedOrder: string[]): number {
  // The board line first: a swap that landed on a movement the board already has shares its
  // done name with that line, and only the original says which line it was logged against.
  const candidates = [movement.originalMovement, movement.name]
    .filter((name): name is string => Boolean(name))
    .map(normalizeStampMovementName)
    .filter(Boolean);

  for (const candidate of candidates) {
    const exact = prescribedOrder.findIndex((name) => name === candidate);
    if (exact >= 0) return exact;
  }

  for (const candidate of candidates) {
    const partial = prescribedOrder.findIndex((name) => name.includes(candidate) || candidate.includes(name));
    if (partial >= 0) return partial;
  }

  return Number.MAX_SAFE_INTEGER;
}

function orderMovementTotalsByPrescription(exercise: Exercise | null | undefined, movements: MovementTotal[]): MovementTotal[] {
  const prescribed = getPrescribedMovementsInOrder(exercise)
    .map((movement) => ({ movement, key: normalizeStampMovementName(boardLineName(movement)) }))
    .filter((entry) => Boolean(entry.key));
  const prescribedOrder = prescribed.map((entry) => entry.key);
  if (prescribedOrder.length === 0) return movements;
  // Nothing logged against the part at all — a practice done as written, a hold with no clock on
  // it. The board is the whole page then, by name, exactly as the fill-in below does for one
  // unlogged movement among logged ones.
  if (movements.length === 0) return prescribed.map((entry) => ({ name: entry.movement.name } as MovementTotal));
  if (prescribedOrder.length === 1) return movements;

  const withOrder = movements.map((movement, index) => ({
    movement,
    index,
    order: findPrescribedMovementIndex(movement, prescribedOrder),
  }));

  if (!withOrder.some((entry) => entry.order !== Number.MAX_SAFE_INTEGER)) return movements;

  // A movement the board wrote that no breakdown row matched is still part of the workout, and
  // the poster's first layer is the PRESCRIPTION — what the coach put up — not a list of what
  // produced a number. The station path has always known this (it falls back to `{ name }` for a
  // station nobody logged); the flat path only ever REORDERED the breakdown, so a movement with
  // nothing to total silently left the board.
  //
  // "➔ Max Sit-up" is the shape that makes it obvious: an open movement carries no prescribed
  // count by definition, so if the athlete doesn't type one it has no reps, no distance, no
  // calories and no weight — the save path drops it, and a reader of the poster is shown a
  // three-movement couplet the coach never wrote.
  const claimed = new Set(withOrder.map((entry) => entry.order));
  const unlogged = prescribed
    .map((entry, order) => ({ ...entry, order }))
    .filter((entry) => !claimed.has(entry.order))
    .map((entry) => ({
      // Name only. Every quantity on the row comes from the prescription lookup downstream, so
      // there is nothing to invent here — and nothing logged to overstate (truth standard).
      movement: { name: entry.movement.name } as MovementTotal,
      index: Number.MAX_SAFE_INTEGER,
      order: entry.order,
    }));

  return [...withOrder, ...unlogged]
    .sort((a, b) => (a.order - b.order) || (a.index - b.index))
    .map((entry) => entry.movement);
}

type ExerciseWithMovementResultMaps = Exercise & {
  movementWeights?: Record<string, number>;
  implementCounts?: Record<string, number>;
};

function lookupMovementResultMapValue<T>(
  map: Record<string, T> | undefined,
  movementName: string,
): T | undefined {
  if (!map) return undefined;
  return map[movementName]
    ?? map[normalizeStampMovementName(movementName)]
    ?? Object.entries(map).find(([key]) =>
      normalizeStampMovementName(key) === normalizeStampMovementName(movementName),
    )?.[1];
}

function resolveMovementEnteredLoad(
  movement: MovementTotal,
  exercises: Exercise[],
): { weight: number; unit?: string } | null {
  const movementKey = normalizeStampMovementName(movement.name);
  const originalKey = movement.originalMovement
    ? normalizeStampMovementName(movement.originalMovement)
    : undefined;

  for (const exercise of exercises as ExerciseWithMovementResultMaps[]) {
    const parsedMovements = exercise.sections?.length
      ? exercise.sections.flatMap((section) => section.movements || [])
      : (exercise.movements || []);

    const parsed = parsedMovements.find((candidate) => {
      const candidateKey = normalizeStampMovementName(candidate.name);
      return candidateKey === movementKey || candidateKey === originalKey;
    });
    if (!parsed) continue;

    const enteredWeight = lookupMovementResultMapValue(exercise.movementWeights, parsed.name)
      ?? lookupMovementResultMapValue(exercise.movementWeights, movement.name);
    const prescribedWeight = parsed.rxWeights?.male ?? parsed.rxWeights?.female;
    const perImplementWeight = enteredWeight ?? prescribedWeight;
    if (!perImplementWeight || perImplementWeight <= 0) continue;

    const enteredImplementCount = lookupMovementResultMapValue(exercise.implementCounts, parsed.name)
      ?? lookupMovementResultMapValue(exercise.implementCounts, movement.name);
    const implementCount = enteredImplementCount
      ?? movement.implementCount
      ?? parsed.implementCount
      ?? 1;

    return {
      weight: implementCount > 1 ? perImplementWeight * implementCount : perImplementWeight,
      unit: movement.unit ?? parsed.loadUnit ?? parsed.rxWeights?.unit,
    };
  }

  return null;
}

export function getFlexHighlightStamp(
  movements: MovementTotal[],
  achievements?: Array<{ type: string; movement?: string; value?: number }>,
  exercises: Exercise[] = [],
  format?: WorkoutFormat,
  durationMinutes: number = 0,
  isMetconContext?: boolean,
  stickerConfig: CelebrationStickerConfig = DEFAULT_CELEBRATION_STICKER_CONFIG,
): HighlightStampData | null {
  if (!movements || movements.length === 0) return null;

  const prAchievement = achievements?.find((a) =>
    a.type === 'pr' && a.movement && a.value
    && (() => {
      const achievementName = normalizeStampMovementName(a.movement!);
      return movements.some((m) => {
        const movName = normalizeStampMovementName(m.name);
        return movName === achievementName || movName.includes(achievementName) || achievementName.includes(movName);
      });
    })(),
  );
  if (prAchievement?.movement && prAchievement.value) {
    return { title: '★ NEW PR ★', value: formatStampLoad(prAchievement.value), note: prAchievement.movement.toUpperCase(), color: 'yellow', rotation: -3 };
  }

  const emomStickerHasCardio = format === 'emom'
    && movements.some((m) => (m.totalCalories || 0) > 0 || (m.totalDistance || 0) > 0);
  const isConditioningStickerContext = isMetconContext
    || emomStickerHasCardio
    || format === 'amrap'
    || format === 'amrap_intervals'
    || format === 'for_time'
    || format === 'intervals'
    || format === 'tabata';
  if (isConditioningStickerContext) {
    const conditioningEngineThreshold = getEngineThresholdStamp(movements, stickerConfig);
    if (conditioningEngineThreshold) return conditioningEngineThreshold;
  }

  const peakWeight = (m: MovementTotal) => {
    const movementLoad = resolveMovementEnteredLoad(m, exercises);
    if (movementLoad) return movementLoad.weight;
    if (isConditioningStickerContext) return m.weight || 0;
    return m.weightProgression && m.weightProgression.length > 0
      ? Math.max(...m.weightProgression)
      : (m.weight || 0);
  };
  const peakUnit = (m: MovementTotal) =>
    resolveMovementEnteredLoad(m, exercises)?.unit ?? m.unit;

  const heaviest = [...movements]
    .filter((m) => peakWeight(m) > 0)
    .sort((a, b) => peakWeight(b) - peakWeight(a))[0];
  const hasStrengthBlock = !isMetconContext && (format === 'strength' || format === 'emom' || exercises.some((e) => e.type === 'strength'));
  if (!isConditioningStickerContext && !isMetconContext && heaviest && (peakWeight(heaviest) >= 60 || hasStrengthBlock)) {
    const stampRounds = exercises.length === 1
      ? (exercises[0]?.sets?.filter((s) => s.completed)?.length || exercises[0]?.sets?.length || 1)
      : 1;
    const complex = detectBarbellComplex(movements, stampRounds, exercises.some((e) => e.complex === true));
    if (complex) {
      const complexMovementNames = complex.complexName.toLowerCase();
      const complexPR = achievements?.find((a) =>
        a.type === 'pr' && a.movement && complexMovementNames.includes(a.movement.toLowerCase()),
      );
      const peakW = complex.weightEnd ?? complex.weight;
      const peakLabel = formatStampLoad(peakW, complex.unit);
      if (complexPR) {
        return { title: '★ NEW PR ★', value: `${peakLabel} COMPLEX`, note: complex.abbreviatedName, color: 'magenta', rotation: 2, variant: 'complex' };
      }
      const weightLabel = complex.weightEnd
        ? `${formatStampLoad(complex.weight, complex.unit)}→${peakLabel}`
        : peakLabel;
      return { title: 'HEAVIEST HIT', value: `${weightLabel} COMPLEX`, note: complex.abbreviatedName, color: 'magenta', rotation: 2, variant: 'complex' };
    }
    return { title: 'HEAVIEST HIT', value: formatStampLoad(peakWeight(heaviest), peakUnit(heaviest)), note: heaviest.name.toUpperCase(), color: 'yellow', rotation: -3 };
  }

  const engineThreshold = getEngineThresholdStamp(movements, stickerConfig);
  if (engineThreshold) return engineThreshold;

  const workhorseScore = (m: MovementTotal): number => {
    const wtReps = (m.totalReps || 0) * Math.max(1, m.weight || 0);
    const calEq = (m.totalCalories || 0) * 10;
    const distEq = (m.totalDistance || 0) * 0.5;
    return Math.max(wtReps, calEq, distEq);
  };

  const workhorse = [...movements]
    .filter((m) => workhorseScore(m) > 0)
    .sort((a, b) => workhorseScore(b) - workhorseScore(a))[0];

  if (workhorse) {
    const value = workhorse.totalCalories
      ? `${workhorse.totalCalories} CAL`
      : workhorse.totalDistance
        ? formatDistanceValue(workhorse.totalDistance).toUpperCase()
        : `${workhorse.totalReps} REPS`;
    return { title: 'WORKHORSE', value, note: workhorse.name.toUpperCase(), color: 'magenta', rotation: 2.5 };
  }

  const distanceBased = [...movements]
    .filter((m) => (m.totalDistance || 0) > 0)
    .sort((a, b) => (b.totalDistance || 0) - (a.totalDistance || 0))[0];
  const calorieFallback = [...movements]
    .filter((m) => (m.totalCalories || 0) > 0)
    .sort((a, b) => (b.totalCalories || 0) - (a.totalCalories || 0))[0];
  const pureEngine = movements.every((m) =>
    (m.totalDistance || 0) > 0 || (m.totalCalories || 0) > 0 || (m.totalTime || 0) > 0,
  );
  if (pureEngine || distanceBased || calorieFallback || durationMinutes > 0) {
    if (format === 'for_time' && durationMinutes > 0) return null;
    const sprintLabel = durationMinutes > 0 && durationMinutes <= 12;
    return {
      title: sprintLabel ? 'SPRINT' : 'THE GRIND',
      value: durationMinutes > 0
        ? fmtTimeSocial(Math.max(0, Math.round(durationMinutes * 60)))
        : calorieFallback
          ? `${calorieFallback.totalCalories} CAL`
          : formatDistanceValue(distanceBased?.totalDistance || 0).toUpperCase(),
      note: durationMinutes > 0
        ? (format === 'for_time' ? 'RFT' : 'UNBROKEN')
        : (calorieFallback?.name || distanceBased?.name || 'ENGINE').toUpperCase(),
      color: 'magenta',
      rotation: -2,
    };
  }

  return null;
}

// ─── Pair-paced structure note ────────────────────────────────────────────────

// "in pairs · swap each 200m run" — the poster sub-line for pair-paced AMRAPs, built from the
// relay-flagged pacer movement so the swap structure is read off the data, never AI prose.
function buildPairPacerNote(mov: ParsedMovement): string {
  const qty = (mov.distance ?? 0) > 0
    ? `${boardDistanceLabel(mov.distance, mov.unit) ?? `${mov.distance}m`} `
    : (mov.calories ?? 0) > 0
      ? `${mov.calories} cal `
      : (mov.reps ?? 0) > 0
        ? `${mov.reps} `
        : '';
  return `in pairs · swap each ${qty}${mov.name.toLowerCase()}`;
}

// ─── Celebration movement row builder ────────────────────────────────────────

/**
 * `siblingsJoinedByCaller`: the caller is ALREADY printing this movement's neighbours on the
 * same line (the complex collapse joins them with " + "). The compound-suffix recovery below
 * reads the board's own "a + b" and splices the neighbour onto this name, which then gets
 * printed a second time by the join — "1 Squat Clean + 1 Front Squat + Push Jerk + 1 Push Jerk"
 * off a board that said "1 squat clean + 1 front squat + push jerk". Recovery exists for a name
 * the AI TRUNCATED ("Hang Clean" ← "Hang Clean to Jerk"); inside a complex the neighbour is its
 * own movement, so there is nothing to recover and everything to duplicate.
 */
function getMovementDisplayNameFromContext(
  movement: Pick<ParsedMovement, 'name' | 'implementCount' | 'equipment'>,
  contextText?: string,
  siblingsJoinedByCaller = false,
): string {
  const name = movement.name;
  // The implement is the model's answer, and a blank is an answer: a movement it says takes no
  // dumbbell or kettlebell never borrows one from a neighbour's clause — "6 DB thrusters x2 and
  // 6 box jumps" printed "DB Box Jumps" (THRUST, 2026-10-02). The text read below is for docs
  // saved before the parse classified equipment.
  const ownsHandImplement = movement.equipment == null
    || movement.equipment === 'dumbbell'
    || movement.equipment === 'kettlebell';
  if (!contextText || /\b(?:db|dumbbell|kb|kettlebell|twin|double)\b/i.test(name)) {
    return name;
  }
  const nameWords = name.toLowerCase().split(/\s+/).filter(Boolean);
  const clauses = contextText.split(/[\n,;]+/).map((c) => c.trim()).filter(Boolean);
  const matchingClause = clauses.find((clause) => {
    const lower = clause.toLowerCase();
    return nameWords.every((word) => new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?\\b`).test(lower));
  });
  if (!matchingClause) return name;
  const escapedName = nameWords
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('\\s+');
  const compoundMatch = siblingsJoinedByCaller
    ? null
    : matchingClause.match(new RegExp(`\\b(${escapedName})(\\s*(?:&|\\+|and|to)\\s+[a-z][a-z\\s-]*)`, 'i'));
  if (compoundMatch) {
    const suffix = compoundMatch[2]
      .replace(/\s+(?:@|\d+(?:\.\d+)?\s*(?:kg|lb|lbs)?|rx|tc|cap).*$/i, '')
      .trim();
    if (suffix) {
      const displaySuffix = suffix
        .toLowerCase()
        .replace(/\b[a-z]/g, (char) => char.toUpperCase())
        .replace(/\bAnd\b/g, 'and')
        .replace(/\bTo\b/g, 'to');
      return `${name} ${displaySuffix}`.replace(/\s+/g, ' ').trim();
    }
  }
  const source = matchingClause.toLowerCase();
  const hasDb = /\b(?:db'?s?|dumbbells?)\b/i.test(source);
  const hasKb = /\b(?:kb'?s?|kettlebells?)\b/i.test(source);
  if (!ownsHandImplement || (!hasDb && !hasKb)) return name;
  const isPair = movement.implementCount === 2 || namesAPair(source);
  const equipment = hasDb ? 'DB' : 'KB';
  const prefix = isPair ? `Twin ${equipment}` : equipment;
  return `${prefix} ${name}`;
}

/**
 * The single source of truth for a flat-share ('reps') partner poster: each partner's share of
 * one movement's team total, computed from the MOVEMENT DATA (per-round reps/distance/calories),
 * never by re-parsing a rendered display string. Both the sectioned partner builder
 * (`buildMultiSectionForTimeSections`) and the standard/sequential builders
 * (`buildCelebrationMovementRow`) route through here, so the split rule can't drift between paths.
 *
 * Two shapes are NEVER split:
 * - `together` movements — both athletes do the full amount side by side (e.g. "600m run
 *   (together)"). Dividing them would erase work each partner actually did.
 * - per-round values (`isPerRoundValue`, i.e. a row that repeats over rounds>1) — the number is
 *   already what one athlete does in one round; splitting again double-discounts it.
 */
function computeMovementTeamShare(params: {
  perRoundReps?: number;
  perRoundDistance?: number;
  perRoundCalories?: number;
  teamSize?: number;
  together?: boolean;
  isPerRoundValue?: boolean;
}): string | undefined {
  const { perRoundReps, perRoundDistance, perRoundCalories, teamSize, together, isPerRoundValue } = params;
  if (!teamSize || teamSize <= 1) return undefined;
  // Both are DISPLAY vetoes, not arithmetic. partnerScope would correctly answer "mine equals the
  // team's" for (together) work, but printing that number a second time beside a row whose text
  // already states it is noise — the poster shows a share only where one is news.
  if (together || isPerRoundValue) return undefined;
  // The division itself belongs to partnerScope — this function only decides that a share is
  // worth showing here, and formats it.
  const { mine } = movementTotals({
    perRound: { reps: perRoundReps, distance: perRoundDistance, calories: perRoundCalories },
    rounds: splitRounds(1, 1 / teamSize),
  });
  return formatMovementQuantity(mine);
}

/**
 * One scope's quantity as the poster's value column prints it. The flat share above and the
 * rounds-traded share (buildMultiSectionForTimeSections) both route through here, so a partner's
 * number can never render in two different notations on the same poster.
 */
function formatMovementQuantity(params: MovementQuantity): string | undefined {
  const { reps, distance, calories } = params;
  if (reps && reps > 0) return `${Math.round(reps)}`;
  if (calories && calories > 0) return `${Math.round(calories)} cal`;
  if (distance && distance > 0) {
    return distance >= 1000 ? `${(distance / 1000).toFixed(2)}km` : `${Math.round(distance)}m`;
  }
  return undefined;
}

/**
 * A strength piece whose every set is ONE movement — a build-up ("6-6-5-4-3" on a deadlift).
 * The rep story belongs to the PIECE there, not to any row: it renders once as the poster's
 * reps sequence (formatPosterStrengthRepsSequence) and the row carries only the load.
 *
 * A piece that puts several movements in one set — a complex, or a circuit ("20 Squats /
 * 15 Pull-ups / 45s Hollow") — has no piece-wide scheme to hoist: actualReps is their SUM, a
 * number no coach wrote. Each movement owns its own prescribed count, so every row must state
 * it. The two consumers of this fact (the reps sequence, and the strength row's load-only
 * primary) must agree, or the poster suppresses the sequence AND drops the per-row counts and
 * the board's quantities vanish entirely.
 */
export function prescribesSingleMovement(exercise: Exercise): boolean {
  const names = new Set(
    [
      ...(exercise.sections?.flatMap((section) => section.movements ?? []) ?? []),
      ...(exercise.movements ?? []),
    ].map((movement) => movement.name.toLowerCase()),
  );
  return names.size <= 1;
}

/** A count the board left as a range ("20-24"), low end first — a ladder ("21-15-9") is not one. */
interface OwnRange { board: string; did: number }

/** A range that arrives folded over the repeats inside a round, back to one of them. */
function oneTimeOf({ board, did }: OwnRange, times: number): OwnRange | undefined {
  const [low, high] = board.split(/\s*[-–]\s*/).map((end) => Number(end) / times);
  return [low, high, did / times].every(Number.isInteger) ? { board: `${low}-${high}`, did: did / times } : undefined;
}

function isRepRange(text: string | undefined): boolean {
  const ends = /^(\d+)\s*[-–]\s*(\d+)$/.exec(text ?? '');
  return ends != null && Number(ends[1]) < Number(ends[2]);
}

/** The board's range for the movement this line records: a swapped line's is the one it gave that option. */
function rangeOfLine({ substitution, alternative, repsDisplay }: ParsedMovement): string | undefined {
  const text = !substitution ? repsDisplay
    : alternative && sameMovementName(alternative.name, substitution.selectedName) ? alternative.repsDisplay : undefined;
  return isRepRange(text) ? text : undefined;
}

/**
 * What the athlete did each round where the board wrote a range: "20-24", and they said 22.
 * The poster says both: the range, and their number on a small tag (owner, 1 Jan 2027).
 *
 * Read from their saved total, which exists for a range only once they gave a number. A part saved
 * before the recipe reader totalled the range's middle by itself, so there the board's words stay.
 * Rounds that differed have no one number, and keep the range too — never an average.
 */
function ownRange(
  exercise: Exercise,
  movement: ParsedMovement,
  total: number | undefined,
  rounds: number | undefined,
): OwnRange | undefined {
  const board = rangeOfLine(movement);
  // A line that recorded a swap holds the athlete's own number; on any other, a number is the board's.
  const isFixed = !movement.substitution && (movement.reps || movement.calories);
  if (!board || !total || !rounds || isFixed || !wasReadAsRecipe(exercise)) return undefined;
  if (new Set((exercise.sets ?? []).map((set) => set.actualReps)).size > 1) return undefined;
  const each = total / rounds / (movement.perSide ? 2 : 1);
  return Number.isInteger(each) ? { board, did: each } : undefined;
}

/**
 * A rotation with one movement each interval — "min 1 swings, min 2 step-ups…" — and how many
 * times it goes round. Known by the board's own arithmetic: as many intervals as movements ×
 * rounds. Where every movement is done in every interval, there are only as many as rounds.
 */
function stationRotation(exercise: Exercise): { rounds: number } | undefined {
  const movements = exercise.sections?.length
    ? exercise.sections.flatMap((section) => section.movements ?? [])
    : (exercise.movements ?? []);
  const rounds = exercise.suggestedSets ?? exercise.rounds ?? exercise.sets?.length;
  if (movements.length < 2 || !rounds || rounds < 2) return undefined;
  // An open effort is a tally per visit ("5 × 11 cal"), which the station rows below state.
  if (movements.some((m) => m.isMaxReps)) return undefined;
  // Labels, where the board wrote them, must agree: a station holding two movements is no rotation of one.
  const labels = new Set(movements.map((m) => m.stationLabel).filter(Boolean));
  if (labels.size > 0 && labels.size !== movements.length) return undefined;
  return exercise.intervalCount === movements.length * rounds ? { rounds } : undefined;
}

function buildCelebrationMovementRow(params: {
  movementName: string;
  prescribed?: { reps?: number; repsDisplay?: string; /** the written count is calories */ inCalories?: boolean; /** metres */ distance?: number; /** the board's own words when not metres ("1 mile") */ distanceLabel?: string; calories?: number; time?: number; weight?: number; implementCount?: 1 | 2; relay?: boolean; alternative?: ParsedMovement['alternative'] };
  actual?: MovementTotal;
  repeatCount?: number;
  /** How many times this movement is written in the piece this row belongs to. */
  occurrenceCount?: number;
  isLadder?: boolean;
  isStrength?: boolean;
  /**
   * Strength only: this row must state its OWN prescribed rep count, because the piece has no
   * single rep scheme to tell elsewhere (a circuit/complex — see prescribesSingleMovement).
   * Without it a weighted movement renders its load in the quantity slot and the coach's count
   * ("20 x Squats") is lost, while its unweighted siblings still show theirs.
   */
  statesOwnReps?: boolean;
  suppressCalorieTotal?: boolean;
  suppressDistanceTotal?: boolean;
  partnerSplit?: 'reps' | 'rounds';
  teamSize?: number;
  together?: boolean;
  /** The board prescribed no count — the athlete's own max effort IS the quantity. */
  isMaxEffort?: boolean;
  /** The board's range and their own count in it — see ownRange. */
  range?: OwnRange;
  /** What the board wrote when the athlete did something else — see swapFacts. */
  swap?: SwapFacts;
  /**
   * The row sits inside a repeat nested in the round (boardNest). Its prescription arrives
   * multiplied out; the row states the board's own number and runs over the outer rounds × times.
   */
  nest?: BoardNest;
}): ArtifactRow {
  const { movementName, actual, occurrenceCount, isStrength, statesOwnReps, suppressCalorieTotal, suppressDistanceTotal, isLadder, partnerSplit, teamSize, together, isMaxEffort, swap, nest } = params;
  const times = nest?.times ?? 1;
  const range = params.range && times > 1 ? oneTimeOf(params.range, times) : params.range;
  const unfold = (value: number | undefined): number | undefined => (value != null ? value / times : undefined);
  const prescribed = nest && params.prescribed
    ? {
        ...params.prescribed,
        reps: unfold(params.prescribed.reps),
        distance: unfold(params.prescribed.distance),
        calories: unfold(params.prescribed.calories),
        time: unfold(params.prescribed.time),
        // The board's notation describes the multiplied-out number; the row now states the
        // board's own, so the multiplied spelling would contradict it.
        repsDisplay: undefined,
        distanceLabel: undefined,
      }
    : params.prescribed;
  const repeatCount = nest ? (params.repeatCount ?? 1) * times : params.repeatCount;
  // The breakdown is a totals table keyed by movement NAME, so a movement the board writes more
  // than once merges into ONE entry. That merged figure belongs to no single occurrence — printing
  // it on each turns "80 C&J … 160 total" into a line that reads as if it alone were 160. The
  // occurrence's own quantity is already its primary value; the piece total lives in the totals
  // block, not here (poster truth standard: omit rather than assert).
  const isMergedAcrossOccurrences = (occurrenceCount ?? 1) > 1;
  // What the athlete lifted, per implement — never the board's Rx while they logged a weight.
  // This used to print the Rx first for any pair of dumbbells, which went unseen while every
  // pair was logged at Rx: 15kg dumbbells on a 20kg board read "20kg each" (THRUST, 2026-10-02).
  const weight = deriveDisplayWeight(prescribed, actual);
  const weightEachSuffix = (actual?.weight ? actual.implementCount ?? prescribed?.implementCount : prescribed?.implementCount) === 2
    ? ' each'
    : '';
  const unit = actual?.unit === 'lb' ? 'lb' : 'kg';
  const unitUpper = unit.toUpperCase();
  const hasWeight = (weight || 0) > 0;
  // A weight that climbed is a start and a finish, which no single figure says: `mine` prints both.
  const climbed = (actual?.weightProgression?.length ?? 0) > 1;
  let accent: ArtifactRow['accent'] = hasWeight ? 'yellow' : (actual?.color || 'magenta');
  const subNoteParts: string[] = [];
  const totalLabel = (value: number, u?: string) => `${value}${u ? ` ${u}` : ''} total`;

  const perRoundReps = prescribed?.reps || (
    isMergedAcrossOccurrences ? undefined
      : !isLadder && repeatCount && repeatCount > 1 && actual?.totalReps
        ? Math.round(actual.totalReps / repeatCount)
        : !isLadder ? actual?.totalReps : undefined
  );
  // A substituted movement divides by the round count like every other row. It used to be
  // exempted because the save path stored one round's entry as the whole total, so dividing
  // would have shrunk an already-too-small number; with that fixed at the source, the exemption
  // printed the 9-round total as the per-round prescription ("72 CAL Echo Bike").
  // A relay leg still keeps its own per-trip figure through `distancePerRep`.
  const perRoundDistance = prescribed?.distance
    || (!isMergedAcrossOccurrences ? actual?.distancePerRep : undefined)
    || (
      isMergedAcrossOccurrences ? undefined : repeatCount && repeatCount > 1 && actual?.totalDistance
        ? Math.round(actual.totalDistance / repeatCount)
        : actual?.totalDistance
    );
  const perRoundCalories = prescribed?.calories || (
    repeatCount && repeatCount > 1 && actual?.totalCalories
      ? Math.round(actual.totalCalories / repeatCount)
      : actual?.totalCalories
  );

  // Prescription × rounds is the PAIR's work. `actual` (the breakdown) is this athlete's, so the
  // fallback below has to be scoped the same way or the row silently swaps scope mid-column: a
  // partner movement the breakdown happened to miss — a substitution whose name drifted, a row
  // dropped at save — printed the team's number where every sibling printed the athlete's.
  // `partnerSplit` is already the per-block gate here (it is set only for a confirmed partner
  // block), and (together) work is never divided.
  const fallbackRounds = splitRounds(
    repeatCount ?? 1,
    partnerSplit && teamSize && teamSize > 1 && !together ? 1 / teamSize : 1,
  );
  const prescribedTotals = movementTotals({
    perRound: { reps: perRoundReps, distance: perRoundDistance, calories: perRoundCalories },
    rounds: fallbackRounds,
  }).mine;

  const totalReps = isMergedAcrossOccurrences
    ? undefined
    : actual?.totalReps
      || (repeatCount && repeatCount > 1 ? prescribedTotals.reps : undefined);
  const totalDistance = isMergedAcrossOccurrences ? undefined : actual?.totalDistance && actual.totalDistance > 0
    ? actual.totalDistance
    : (repeatCount && repeatCount > 1 ? prescribedTotals.distance : perRoundDistance);
  const totalCalories = isMergedAcrossOccurrences ? undefined : actual?.totalCalories
    || (repeatCount && repeatCount > 1 ? prescribedTotals.calories : undefined);

  // Nothing to count: the line is the movement's name alone, never a placeholder dash.
  let primary = '';
  if (isMaxEffort) {
    // A max-effort test has no per-round quantity to state — the board wrote "max", and the
    // athlete's reps are the result, not the prescription. Rendered exactly like the station
    // rows do it: "Max Toes to Bar" as the line, the logged count as the total alongside.
    // Dividing the total by the set count (the default per-round path) would have printed "4"
    // against 18 reps done in ONE set.
    primary = 'Max';
    if (totalReps && totalReps > 0) subNoteParts.push(totalLabel(totalReps));
  } else if (perRoundDistance && perRoundDistance > 0) {
    const hasPrescribedDist = (prescribed?.distance ?? 0) > 0;
    const relayCount = hasPrescribedDist && totalDistance && totalDistance > perRoundDistance
      ? Math.round(totalDistance / perRoundDistance)
      : 0;
    // Trip-count rendering ("5×"): relay-flagged pacers (pair-paced AMRAPs) and substituted
    // relay legs, where the logged total is trips × per-trip rather than rounds × per-round.
    const isCleanRelay = (actual?.wasSubstituted || prescribed?.relay) && relayCount >= 2
      && Math.abs(relayCount * perRoundDistance - (totalDistance ?? 0)) < 1;
    primary = isCleanRelay ? `${relayCount}×` : prescribed?.distanceLabel ?? `${perRoundDistance}m`;
    if (!suppressDistanceTotal && totalDistance && totalDistance !== perRoundDistance) {
      subNoteParts.push(`${formatDistanceValue(totalDistance).toLowerCase()} total`);
    }
    accent = 'magenta';
  } else if (perRoundCalories && perRoundCalories > 0) {
    // A range whose rounds differed keeps the board's words: an average is a number nobody did.
    primary = `${range?.board ?? (isRepRange(prescribed?.repsDisplay) ? prescribed?.repsDisplay : perRoundCalories)} CAL`;
    if (!suppressCalorieTotal && totalCalories && totalCalories !== perRoundCalories) {
      subNoteParts.push(totalLabel(totalCalories, 'cal'));
    }
    accent = 'magenta';
  } else if ((prescribed?.time ?? actual?.totalTime ?? 0) > 0) {
    // Prescribed timed hold (plank, wall sit, hollow hold): the per-round duration IS the
    // quantity — never reps. Cyan, matching the skill/core Trinity color.
    const perRoundTime = prescribed?.time
      ?? (actual?.totalTime && repeatCount && repeatCount > 1 && actual.totalTime % repeatCount === 0
        ? actual.totalTime / repeatCount
        : actual?.totalTime);
    primary = formatHoldDuration(perRoundTime as number);
    accent = 'cyan';
  } else if (isStrength && hasWeight && !(statesOwnReps && (perRoundReps ?? 0) > 0)) {
    // The load IS the quantity on a lone lift: its rep scheme is told once by the poster's reps
    // sequence, so a count here would restate it. On a multi-movement piece that sequence is
    // deliberately suppressed (its per-set number is a meaningless sum), so the count has nowhere
    // else to live — the row falls through to the reps branch below and the load rides in the
    // load column like every other strength row.
    // ...but the load that goes in the PRESCRIPTION slot is the COACH'S. Reading the athlete's
    // build here put "50→65KG" in front of the movement name AND again in their own column —
    // the same number twice on one line, one of them asserting a prescription the board never
    // made. This block's board reads "1 Power Clean + 1 Hang Power Clean — start at ~60% and
    // build up": no weight at all, so the slot stays empty and the name carries the line.
    const prescribedWeight = prescribed?.weight;
    primary = (prescribedWeight ?? 0) > 0 ? `${prescribedWeight}${unitUpper}` : '';
    if (totalReps && totalReps > 0) subNoteParts.push(totalLabel(totalReps));
    accent = 'yellow';
  } else if (perRoundReps && perRoundReps > 0) {
    // The coach's own notation ("10-12", "10 (alt')") is what the athlete was asked to do — the
    // midpoint in `reps` only feeds totals. Read through readRepsDisplay so a doc saved before
    // the parser validated the field can't print its either/or echo ("4 / 8") as a rep count.
    primary = range?.board
      ?? readRepsDisplay({ repsDisplay: prescribed?.repsDisplay, alternative: prescribed?.alternative }) ?? `${perRoundReps}`;
    // Carrying a load decides this row's COLOUR. It must not also decide whether the row states
    // a total: a total equal to the per-round count is the same number printed twice, and a
    // kettlebell row is no more in need of that repetition than a burpee row beside it. A
    // one-round chipper ("50 Burpees / 50 KB SDHP / 50 Goblet Squats") printed "50 TOTAL" on the
    // two weighted lines and nothing on the burpee — the same fact, told inconsistently.
    if (totalReps && totalReps !== perRoundReps) subNoteParts.push(totalLabel(totalReps));
    if (hasWeight) accent = 'yellow';
  } else if (readRepsDisplay({ repsDisplay: prescribed?.repsDisplay, alternative: prescribed?.alternative })) {
    // A count the coach wrote only as notation ("25-30" sec, "10-12") — no single number to
    // read. It is shown as written; ranges are never resolved for the athlete.
    primary = `${readRepsDisplay({ repsDisplay: prescribed?.repsDisplay, alternative: prescribed?.alternative })}${prescribed?.inCalories ? ' CAL' : ''}`;
  } else if (hasWeight) {
    primary = `${weight}${unitUpper}`;
    accent = 'yellow';
  }

  const baseDisplayName = actual?.wasSubstituted && actual.name ? actual.name : movementName;
  // A max row's count lives in the total, not in front of the name — so it never gets
  // pluralized against a rep count the coach never wrote.
  const pluralName = !isMaxEffort && perRoundReps && perRoundReps !== 1 && !isStrength
    ? pluralizeMovementLabel(baseDisplayName)
    : baseDisplayName;
  // The board's either/or is NOT printed here. The athlete did one of the two, and this row is
  // the record of what they did — a menu ("4 Bar Muscle-ups / 8 Chest to Bar Pull-ups") states a
  // prescription nobody performed. The choice still matters upstream: it moves the row's number
  // when the athlete takes it, and it keeps `repsDisplay` from echoing the slash as a rep count.
  // No "(together)": the PARTNER pill says it is partner work, and a row the pair split carries
  // its own share line — a row without one was done in full by each (content rules §1).
  const displayName = pluralName;
  const hasLoggedWeight = (actual?.weight || 0) > 0;
  const hasPrescribedDistForRelay = (prescribed?.distance ?? 0) > 0 && (perRoundDistance ?? 0) > 0;
  const relayCountForName = hasPrescribedDistForRelay && totalDistance && perRoundDistance && totalDistance > perRoundDistance
    ? Math.round(totalDistance / perRoundDistance)
    : 0;
  const isRelayRow = (actual?.wasSubstituted || prescribed?.relay) && relayCountForName >= 2
    && perRoundDistance != null
    && Math.abs(relayCountForName * perRoundDistance - (totalDistance ?? 0)) < 1;
  const relayDistLabel = isRelayRow && perRoundDistance != null
    ? (perRoundDistance >= 1000 ? `${(perRoundDistance / 1000).toFixed(1)}km` : `${perRoundDistance}m`)
    : null;
  const nameWithLoad = relayDistLabel != null
    ? `${relayDistLabel} ${displayName}`
    : hasLoggedWeight && (perRoundReps ?? 0) > 0 && !isStrength && !climbed
      ? `${displayName} @ ${weight}${unit}${weightEachSuffix}`
      : undefined;

  const result = {
    primary,
    name: displayName,
    nameWithLoad,
    // Strength rows must resolve their weight through `mine` (the mineMap-backed lookup that
    // correctly shows a multi-set progression, e.g. "60-75kg") — never through loadNote/
    // loadSuffix, which artifactRowToPosterLine treats as a higher-priority override of `mine`.
    // `weight` here is `actual.weight`, an average across sets, so setting loadNote here for a
    // strength row always won-and-silently-replaced the correct progression with that average.
    loadNote: hasWeight && !isStrength && !climbed ? `${weight}${unit}${weightEachSuffix}` : undefined,
    subNote: subNoteParts.slice(0, 1).join(' · ') || undefined,
    totalNote: subNoteParts.find((part) => /\btotal\b/i.test(part)),
    // The entry's board line: two lines can share a done name (a run swapped onto the board's
    // own bike), and only the line says which entry this row speaks for.
    mineKey: actual ? boardLineOfTotal(actual) : movementName,
    // The board's movement when this row is a substitute for it. The row already DISPLAYS the
    // substitute (baseDisplayName above); this is what says so out loud.
    ...(swap ?? { substitutedFrom: substitutedFromName(actual, prescribed?.alternative) }),
    ...(range && primary.startsWith(range.board) ? { did: range.did } : {}),
    accent,
    repeatCount,
    partnerSplit,
    // Flat-share partner split resolved from movement data (never a display-string regex). Skipped
    // for (together) work and per-round values by computeMovementTeamShare's own guards.
    teamShare: partnerSplit === 'reps'
      ? computeMovementTeamShare({
          perRoundReps,
          perRoundDistance,
          perRoundCalories,
          teamSize,
          together: !!together,
          isPerRoundValue: (repeatCount ?? 0) > 1,
        })
      : undefined,
    // A (together) movement's full amount already shows in the value column via `primary`; a
    // second, identical "mine" readout is redundant noise. Weighted work keeps mine (the load).
    ...((!!together || isMergedAcrossOccurrences) && !hasWeight ? { suppressMine: true } : {}),
    // Pair-paced pacer rows get a SWAP chip: the run/bike is the swap task between AMRAP
    // turns, not a movement inside the round — the chip keeps the story readable.
    ...(prescribed?.relay ? { roundLabel: 'SWAP' } : {}),
    ...(nest ? { nest } : {}),
  };

  if (shouldLogCelebrationDebug()) {
    console.log('[CelebrationDebug:buildCelebrationMovementRow]', {
      movementName,
      weight,
      hasWeight,
      actualWeight: actual?.weight,
      prescribedWeight: prescribed?.weight,
      isStrength,
      perRoundReps,
      totalReps,
      result,
    });
  }

  return result;
}

// ─── Progressive chipper helpers ─────────────────────────────────────────────

/**
 * True when this exercise's blocks each carry their OWN score (an A/B/C interval AMRAP).
 *
 * Such a piece is never a chipper of any kind, however chipper-shaped its sections look: the
 * blocks are separately-scored AMRAPs, not tiers the athlete runs through on one clock for one
 * total time. Both chipper detectors below match purely on section SHAPE — several one-round
 * sections whose reps differ — which an A/B/C AMRAP satisfies exactly, and would then be
 * labelled "3-ROUND PYRAMID FOR TIME": a format the athlete never did, on a poster whose own
 * badge says AMRAP.
 */
function hasBlockScoredSections(exercise: Exercise | null | undefined): boolean {
  return (exercise?.sections ?? []).some((section) => section.scoreType != null);
}

/**
 * The one structural fact a block-scored piece's own header has to carry: the rest between its
 * blocks.
 *
 * Everything else about the structure is already on the card and cannot be said again without
 * repeating itself — the scheme is the poster title, each block's clock is that block's header,
 * and the number of blocks is how many headers there are. The rest is the only part with nowhere
 * else to live, and it matters: "6 min AMRAP × 2" back-to-back is a different workout from the
 * same thing with two minutes between.
 *
 * Number-of-blocks agnostic: it reads the piece's own cadence fields, not a block count.
 */
function buildBlockScoredStructureLine(exercise: Exercise): string | undefined {
  const restSeconds = blockCadence(exercise)?.restSeconds;
  if (!restSeconds) return undefined;
  return `${formatCadenceClock(restSeconds)} rest between`;
}

function isProgressiveChipper(exercise: Exercise | null | undefined): boolean {
  if (!exercise?.sections?.length) return false;
  if (hasBlockScoredSections(exercise)) return false;
  const roundSections = exercise.sections.filter((s) => s.sectionType === 'rounds');
  if (roundSections.length < 2) return false;
  if (!roundSections.every((s) => (s.rounds ?? 1) === 1)) return false;
  const counts = roundSections.map((s) => (s.movements ?? []).length);
  return counts.some((c, i) => i > 0 && c !== counts[i - 1]);
}

function isPyramidChipper(exercise: Exercise | null | undefined): boolean {
  if (!exercise?.sections?.length) return false;
  if (hasBlockScoredSections(exercise)) return false;
  const roundSections = exercise.sections.filter((s) => s.sectionType === 'rounds');
  if (roundSections.length < 2) return false;
  if (!roundSections.every((s) => (s.rounds ?? 1) === 1)) return false;
  // Tiers, not raw round sections: a per-tier lead-in belongs to the tier it leads, and the
  // ladder rows below can only render a tier. A once-only section this renderer cannot place
  // (a lone buy-in before ALL tiers) is declined outright — the sectioned renderer states those
  // as their own BUY-IN/CASH-OUT blocks, where claiming the shape here would just drop them.
  const shape = ladderTiers(exercise);
  if (!shape?.foldsCleanly) return false;
  const counts = shape.tiers.map((tier) => tier.length);
  if (counts[0] === 0 || counts.some((c) => c !== counts[0])) return false;
  return shape.tiers.some((tier, i) => {
    if (i === 0) return false;
    const prev = shape.tiers[i - 1];
    return tier.some((mov, j) => {
      const prevMov = prev[j];
      return !!prevMov && (mov.reps !== prevMov.reps || mov.distance !== prevMov.distance || mov.calories !== prevMov.calories);
    });
  });
}

/**
 * The gym's own short names — the ONE table (wodi-poster-content-rules.md §4). The full name stays
 * on the workout details screen; a poster, the week strip and a hero label use these.
 *
 * `tight` entries are shorthand a reader still knows but that reads as jargon in a roomy row
 * ("100 SU"), so they are used only where the space is short.
 */
const POSTER_SHORT_NAMES: ReadonlyArray<{ pattern: RegExp; short: string; tight?: true }> = [
  // One dumbbell is what "DB" already means: "Single Dumbbell Clean and Jerk" → "DB Clean & Jerk".
  { pattern: /\bSingle[- ](?:Dumbbell|DB)\b/gi, short: 'DB' },
  { pattern: /\bDumbbell\b/gi, short: 'DB' },
  { pattern: /\bKettlebell\b/gi, short: 'KB' },
  { pattern: /\bHandstand Push-?ups?\b/gi, short: 'HSPU' },
  { pattern: /\bToes[- ]to[- ]Bar\b/gi, short: 'T2B' },
  { pattern: /\bChest[- ]to[- ]Bar\b/gi, short: 'C2B' },
  { pattern: /\bClean and Jerk/gi, short: 'Clean & Jerk' },
  { pattern: /\bClean & Jerk/gi, short: 'C&J', tight: true },
  { pattern: /\bBurpees? Over Bar\b/gi, short: 'BOB', tight: true },
  { pattern: /\bBent Over Rows?\b/gi, short: 'BOR', tight: true },
  { pattern: /\bDouble Unders?\b/gi, short: 'DU', tight: true },
  { pattern: /\bSingle Unders?\b/gi, short: 'SU', tight: true },
];

/** `tight`: the place is short of room (a long name, a one-line totals strip, a hero label). */
export function abbreviateMovementForPoster(name: string, { tight = false }: { tight?: boolean } = {}): string {
  return POSTER_SHORT_NAMES.reduce(
    (text, entry) => (entry.tight && !tight ? text : text.replace(entry.pattern, entry.short)),
    name,
  );
}

const MAX_FULL_POSTER_MOVEMENT_NAME_LENGTH = 24;

function formatRepMovementNameForPoster(name: string, reps?: number, many = false): string {
  const plural = many || (reps != null && reps !== 1);
  const fullName = plural ? pluralizeMovementLabel(name) : name;
  if (fullName.length <= MAX_FULL_POSTER_MOVEMENT_NAME_LENGTH) return fullName;

  const abbreviated = abbreviateMovementForPoster(name, { tight: true });
  return plural ? pluralizeMovementLabel(abbreviated) : abbreviated;
}

function formatProgressiveMovementData(
  movements: ParsedMovement[],
  prevNames: Set<string>,
  diffOnly: boolean,
  plusPrefix: boolean = false,
): { movement: string; weight?: string; parts: LinePart[] } {
  const toShow = diffOnly ? movements.filter((m) => !prevNames.has(m.name.toLowerCase())) : movements;
  if (toShow.length === 0) return { movement: '', parts: [] };

  const parts = toShow.map((m): LinePart => {
    const qty = m.reps ? `${m.reps}` : m.calories ? `${m.calories}cal` : m.distance ? boardDistanceLabel(m.distance, m.unit) ?? `${m.distance}m` : '';
    const name = formatRepMovementNameForPoster(m.name, m.reps || undefined);
    return { text: qty ? `${qty} ${name}` : name, movement: m.name };
  });

  const weightedMov = toShow.find((m) => m.rxWeights?.male != null);
  const weight = weightedMov?.rxWeights?.male != null
    ? `${weightedMov.rxWeights.male}${rxLoadUnit(weightedMov)}`
    : undefined;

  return { movement: (plusPrefix ? '+ ' : '') + parts.map((p) => p.text).join(' · '), weight, parts };
}

function buildProgressiveChipperRows(
  exercise: Exercise,
  breakdown: MovementTotal[],
  showAllMovements = false,
): ArtifactRow[] {
  const sections = exercise.sections ?? [];
  // A movement repeats across most chipper sections, so the resolver only renames a
  // substituted movement — quantities stay prescription-driven (round-diff logic below).
  const resolveSubstitution = createSubstitutionResolver(exercise, breakdown);
  const rows: ArtifactRow[] = [];
  let roundIndex = 1;
  let prevMovNames: Set<string> = new Set();
  const totalRounds = sections.filter((s) => s.sectionType === 'rounds').length;

  for (const section of sections) {
    const movements = (section.movements ?? []).map(
      (m) => resolveSubstitution(m, section.rounds ?? 1).movement,
    );
    if (section.sectionType === 'buy_in') {
      const { movement, weight, parts } = formatProgressiveMovementData(movements, new Set(), false);
      rows.push({ roundLabel: 'BUY-IN', name: 'buy-in', primary: movement, subNote: weight, accent: 'yellow', parts });
    } else if (section.sectionType === 'cash_out') {
      const { movement, weight, parts } = formatProgressiveMovementData(movements, new Set(), false);
      rows.push({ roundLabel: 'CASH-OUT', name: 'cash-out', primary: movement, subNote: weight, accent: 'yellow', parts });
    } else if (section.sectionType === 'once') {
      // Done once, where the board put it: only a name the board wrote, and never a round.
      const { movement, weight, parts } = formatProgressiveMovementData(movements, new Set(), false);
      const label = formatPartLabel(section);
      rows.push({ ...(label ? { roundLabel: label } : {}), name: 'once', primary: movement, subNote: weight, accent: 'yellow', parts });
    } else {
      const isFirst = roundIndex === 1;
      const isLast = roundIndex === totalRounds;
      // Building chipper: R1 full, R2…R(n-1) diff with + prefix, Rn full cumulative
      // Pyramid chipper (showAllMovements): always show full movements per section
      const diffOnly = !showAllMovements && !isFirst && !isLast;
      const { movement, weight, parts } = formatProgressiveMovementData(movements, prevMovNames, diffOnly, diffOnly);
      rows.push({ roundLabel: `R${roundIndex}`, name: `round-${roundIndex}`, primary: movement, subNote: weight, accent: 'magenta', parts });
      prevMovNames = new Set(movements.map((m) => m.name.toLowerCase()));
      roundIndex++;
    }
  }
  return rows;
}

/** A saved total as the totals line states it: "72 DB Snatches", "5.4km Echo Bike". */
function formatBlockTotalPart(total: MovementTotal): string {
  const distance = total.totalDistance ?? 0;
  const qty = distance > 0 ? (distance >= 1000 ? `${Math.round(distance / 100) / 10}km` : `${Math.round(distance)}m`)
    : (total.totalCalories ?? 0) > 0 ? `${total.totalCalories} cal`
    : (total.totalReps ?? 0) > 0 ? `${total.totalReps}`
    : '';
  if (!qty) return '';
  const shortName = abbreviateMovementForPoster(stripMovementRolePrefix(total.name), { tight: true });
  const name = distance === 0 && (total.totalCalories ?? 0) === 0 && total.totalReps !== 1
    ? pluralizeMovementLabel(shortName)
    : shortName;
  return `${qty} ${name}`;
}

/**
 * What the whole piece added up to, stated once: "TOTAL  8km Echo Bike · 64 KB Swings · …".
 *
 * The SAVED totals — the single truth the recap, stats and EP read — never prescription × rounds
 * re-derived here. A movement the board states in two parts is one entry ("8km Echo Bike"), which
 * is the number a reader wants and the one no single part's row can give. `withLoads` puts each
 * movement's weight beside its total, for layouts whose rows don't already carry it.
 */
function buildSavedTotalsRow(
  exercise: Exercise,
  movements: MovementTotal[],
  withLoads: boolean,
): ArtifactRow | undefined {
  const totals = orderMovementTotalsByPrescription(exercise, movements);
  const parts = totals
    .map((total): LinePart => {
      const part = formatBlockTotalPart(total);
      const load = withLoads ? formatPosterLoad(total) : '';
      return { text: part && load ? `${part} @ ${load}` : part, movement: stripMovementRolePrefix(total.name) };
    })
    .filter((part) => part.text);
  if (parts.length === 0) return undefined;
  return {
    roundLabel: 'TOTAL',
    name: '',
    primary: parts.map((part) => part.text).join(' · '),
    suppressMine: true,
    accent: 'yellow',
    parts,
  };
}

/**
 * "In each 3:00 window, in order" — the one line that says the round template is a template.
 *
 * Without it the collapsed rows read as a single pass through the movements, and the four windows
 * the athlete actually worked disappear from the card entirely.
 */
function windowScheduleLabel(exercise: Exercise): string {
  const scheme = blockCadence(exercise);
  const window = scheme ? formatCadenceClock(scheme.workSeconds) : undefined;
  return window
    ? `in each ${window} window, in order`
    : 'each round, in order';
}

// Board-faithful render for a ladder where the same movements recur each round with their OWN rep
// scheme: ONE row per movement showing its scheme exactly as the coach wrote it (air squats
// 50-40-30, DB push press 30-20-10, box jumps a flat 15) — NOT expanded into Round 1/2/3, NOT
// collapsed into a single shared 50-40-30. A movement whose reps are constant every round shows
// that single value.
function buildPerMovementLadderRows(
  exercise: Exercise,
  breakdown: MovementTotal[],
  // Tiers, not raw round sections — a per-tier lead-in is part of the tier it leads. Reading
  // `rounds` sections alone is what dropped the run a board opens each tier with.
  tiers: ParsedMovement[][] = ladderTiers(exercise)?.tiers ?? [],
): ArtifactRow[] {
  const resolveSubstitution = createSubstitutionResolver(exercise, breakdown);
  const first = tiers[0] ?? [];
  return first.map((_, j): ArtifactRow => {
    const resolved = tiers.map((tier) => resolveSubstitution(tier[j], 1));
    const perRound = resolved.map((r) => r.movement);
    const m0 = perRound[0];
    // A women/men calorie pair ("36-29-24-19 men, 30-24-20-16 women") is the pass's number when
    // no single one is written — the line kept the coach's pair, and the poster doesn't pick a side.
    const calPair = (m?: ParsedMovement) => (m?.reps == null && !m?.calories && ((m?.rxCalories?.female ?? 0) > 0 || (m?.rxCalories?.male ?? 0) > 0)
      ? m!.rxCalories
      : undefined);
    const isCal = (m?: ParsedMovement) => m?.reps == null && ((m?.calories ?? 0) > 0 || calPair(m) != null);
    const isDist = (m?: ParsedMovement) => m?.reps == null && !isCal(m) && (m?.distance ?? 0) > 0;
    const isHold = (m?: ParsedMovement) => m?.reps == null && !isCal(m) && !isDist(m) && (m?.time ?? 0) > 0;
    const qtyOf = (m?: ParsedMovement) => m?.reps ?? (m?.calories || undefined)
      ?? (calPair(m) ? Math.max(calPair(m)!.female ?? 0, calPair(m)!.male ?? 0) : undefined)
      ?? m?.distance ?? m?.time ?? 0;
    // Each pass in the coach's own notation: a range stays "20-25" (its midpoint only feeds
    // totals), a hold reads "25s".
    const passText = (m: ParsedMovement): string => (
      isHold(m) ? formatHoldDuration(m.time ?? 0)
        : m.reps != null ? (readRepsDisplay(m) ?? `${m.reps}`)
        : `${qtyOf(m)}`
    );
    // Saved tiers contain final logged quantities; no conversion belongs in the poster.
    const seq = perRound.map(qtyOf);
    const texts = perRound.map(passText);
    const allSame = texts.every((text) => text === texts[0]);
    const suffix = isCal(m0) ? ' cal' : isDist(m0) ? 'm' : '';
    // A movement the board leaves OPEN has no scheme to print — its emptiness IS the
    // prescription ("max V-ups in the time remaining"), and its total is the athlete's own count,
    // never a sum of prescribed reps. Printed as a blank row with no number before this.
    const isOpen = statesMaxEffort(m0);
    // Every pass a pair: both columns as the board wrote them — "30-24-20-16 / 36-29-24-19 cal".
    const pairs = perRound.map(calPair);
    const column = (side: 'female' | 'male'): string => {
      const values = pairs.map((p) => p?.[side] ?? 0);
      return values.every((v) => v === values[0]) ? `${values[0]}` : values.join('-');
    };
    const pairScheme = pairs.every((p) => p != null && (p.female ?? 0) > 0 && (p.male ?? 0) > 0)
      ? (column('female') === column('male') ? column('female') : `${column('female')} / ${column('male')}`)
      : undefined;
    const schemeStr = isOpen ? 'Max'
      : pairScheme ? `${pairScheme}${suffix}`
      : seq.every(value => value > 0) ? (allSame ? `${texts[0]}${suffix}` : `${texts.join('-')}${suffix}`)
      : '';
    const bd = breakdown.find((b) => b.name.toLowerCase() === m0.name.toLowerCase());
    // The SAVED total — the single truth the recap and EP read — in the unit the row counts. Never
    // the scheme's own sum: that is what hid 232 stored thrusters behind a poster reading 58.
    // An open (max) movement is the athlete's own count, and lands here the same way.
    const total = isCal(m0) ? (bd?.totalCalories ?? 0)
      : isDist(m0) ? (bd?.totalDistance ?? 0)
      : isHold(m0) ? (bd?.totalTime ?? 0)
      : isOpen ? (bd?.totalReps ?? bd?.totalCalories ?? bd?.totalDistance ?? 0)
      : (bd?.totalReps ?? 0);
    // Load tag = the athlete's LOGGED weight when one exists (breakdown = movementWeights truth),
    // Rx only as fallback (poster-truth standard). Shown per-implement — un-double a twin DB/KB
    // breakdown total so a twin-DB press logged at 15 reads "15kg ea", never the doubled "30kg"
    // and never the Rx "20kg" the athlete didn't enter.
    const implementCount = m0.implementCount ?? bd?.implementCount ?? 1;
    const rxW = m0.rxWeights?.male ?? m0.rxWeights?.female;
    const loggedPerImplement = bd?.weight && bd.weight > 0
      ? Math.round((bd.weight / (implementCount > 1 ? implementCount : 1)) * 10) / 10
      : undefined;
    const perImplementW = loggedPerImplement ?? (rxW && rxW > 0 ? rxW : undefined);
    const unit = (loggedPerImplement != null ? (bd?.unit ?? movementLoadUnit(m0)) : rxLoadUnit(m0)).toUpperCase();
    const hasWeight = (perImplementW ?? 0) > 0;
    const totalUnitLabel = isCal(m0) ? ' cal' : isDist(m0) ? 'm' : '';
    return {
      primary: schemeStr,
      // A hold is held, not counted — "Front Raise Hold", never "Front Raise Holds".
      name: formatRepMovementNameForPoster(m0.name, isHold(m0) ? undefined : Math.max(...seq)),
      ...(hasWeight ? { subNote: implementCount > 1 ? `${implementCount}×${perImplementW}${unit}` : `${perImplementW}${unit}` } : {}),
      totalNote: total > 0
        ? (isHold(m0) ? `${formatHoldDuration(total)} total` : `${total}${totalUnitLabel} total`)
        : undefined,
      mineKey: m0.name,
      ...swapFacts(bd, m0),
      accent: hasWeight ? 'yellow' : (bd?.color ?? 'magenta'),
    };
  });
}

// ─── Multi-section For Time renderer ─────────────────────────────────────────

function hasBodyweightPrescription(exercise: Exercise, movement: ParsedMovement): boolean {
  if (movement.isBodyweight) return true;
  const targetWords = normalizeStampMovementName(movement.name).split(/\s+/).filter(Boolean);
  if (targetWords.length === 0) return false;
  const source = `${exercise.rawText || ''}\n${exercise.prescription || ''}`;
  const clauses = source.split(/[\n,;]+/).map((line) => line.trim()).filter(Boolean);
  return clauses.some((clause) => {
    const normalizedClause = normalizeStampMovementName(clause);
    const mentionsMovement = targetWords.every((word) => normalizedClause.includes(word));
    return mentionsMovement && /\b(?:b\s*w|bw|body\s*weight|bodyweight)\b/i.test(clause.replace(/\./g, ''));
  });
}

// Poster truth: a mixed Rx pair renders in the order the coach wrote it. rxWeights is stored
// as male/female, but boards write either order ("50/35kg" or "35/50kg") — when the source text
// contains the reversed pair (and not the stored order), mirror the board.
export function formatRxPairInBoardOrder(male: number, female: number, sourceText: string): string {
  const esc = (n: number): string => String(n).replace('.', '\\.');
  // Digit guards, not \b: boards write "35/50kg" with the unit glued on, and `50\b` never
  // matches when 'k' follows — a word boundary needs a non-word char, but 'k' is one.
  const pair = (a: number, b: number): RegExp => new RegExp(`(?<![\\d.])${esc(a)}\\s*/\\s*${esc(b)}(?![\\d.])`);
  return pair(female, male).test(sourceText) && !pair(male, female).test(sourceText)
    ? `${female}/${male}`
    : `${male}/${female}`;
}

type SwapFacts = Pick<ArtifactRow, 'substitutedFrom' | 'scaledFrom'>;

/**
 * What the board wrote on a line the athlete did differently: its whole line ("40-60 Double
 * Unders") when they did an easier movement, its name alone when it was a plain swap.
 */
function swapFacts(total: MovementTotal | undefined, movement: ParsedMovement): SwapFacts {
  const from = scaledFromName(total, movement.alternative, movement.substitution);
  if (!from) return { substitutedFrom: substitutedFromName(total, movement.alternative) };
  // A line that recorded the swap holds the athlete's numbers; the board's are kept on the swap. One
  // renamed without that record has no board number left, and says the movement alone.
  const board = movement.substitution ? movement.substitution.originalPrescription
    : sameMovementName(movement.name, from) ? movement : undefined;
  const range = isRepRange(movement.repsDisplay) ? movement.repsDisplay : undefined;
  const amount = range ?? (board?.reps ? `${board.reps}` : board?.calories ? `${board.calories} cal` : board?.distance ? `${board.distance}m` : undefined);
  return { scaledFrom: [amount, formatRepMovementNameForPoster(from, range ? 2 : board?.reps)].filter(Boolean).join(' ') };
}

/** The board's Rx as numbers, for the athlete's own side — undefined where none is printed. */
function sectionRxLoad(exercise: Exercise, movement: ParsedMovement): RxLoad | undefined {
  if (!formatSectionRxLoad(exercise, movement)) return undefined;
  return {
    female: movement.rxWeights?.female,
    male: movement.rxWeights?.male,
    unit: rxLoadUnit(movement),
    ...(movement.implementCount && movement.implementCount > 1 ? { implements: movement.implementCount } : {}),
  };
}

function formatSectionRxLoad(exercise: Exercise, movement: ParsedMovement): string {
  if (hasBodyweightPrescription(exercise, movement)) return '';
  if (movement.inputType !== 'weight') return '';
  const male = movement.rxWeights?.male;
  const female = movement.rxWeights?.female;
  if (!male && !female) return '';
  const unit = rxLoadUnit(movement);
  const implementPrefix = movement.implementCount && movement.implementCount > 1
    ? `${movement.implementCount}x`
    : '';
  if (male && female && male !== female) {
    // Verbatim board text ONLY — the AI's own prescription rewrites pairs as male/female,
    // which would mask the board's order.
    const pair = formatRxPairInBoardOrder(male, female, exercise.rawText?.trim() || exercise.prescription || '');
    return ` @ ${implementPrefix}${pair}${unit}`;
  }
  return ` @ ${implementPrefix}${male ?? female}${unit}`;
}

/**
 * The board's either/or option, written the way the coach wrote it: " / 8 Chest to Bar Pull-ups".
 *
 * Standard whiteboard notation offers a scaling choice on one line — "4 Bar Muscle-up / 8 Chest to
 * Bar Pull-up", "40 DU / 60 singles". The parse keeps the choice in `alternative`, and every poster
 * row that names a movement has to say it, or the line asserts a prescription the board did not
 * make. The alt quantity is dropped when it equals the main movement's, because that is how boards
 * write it ("10 dips / push ups").
 *
 * The ONE place this string is built. It used to be written twice — inline here and again into the
 * station-row lookup — and the flat per-round row, which had neither, silently dropped the option.
 */
function formatMovementAlternativeSuffix(
  movement: Pick<ParsedMovement, 'name' | 'reps' | 'calories' | 'distance' | 'alternative'>,
  multiplier = 1,
): string {
  const alt = movement.alternative;
  if (!alt?.name) return '';
  const altQty = alt.reps != null && alt.reps !== movement.reps ? `${alt.reps * multiplier}`
    : alt.calories != null && alt.calories !== movement.calories ? `${alt.calories * multiplier} CAL`
    : alt.distance != null && alt.distance !== movement.distance ? formatDistanceValue(alt.distance * multiplier).toUpperCase()
    : '';
  // The parser often writes the either/or into the NAME as well as the alternative field — a
  // board reading "19 Dumbbell / Kettlebell Thruster" comes back named that, with "Kettlebell
  // Thruster" as its alternative. Appending it again printed "19 DB / KB Thrusters / Kettlebell
  // Thrusters" on every row of the poster, and "Max V-up / Sit-up / Sit-up" beside it. An
  // alternative the name already states adds nothing — unless it carries a quantity of its own
  // ("40 Double Unders / 60 Singles"), which the name cannot.
  const bare = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (!altQty && movement.name && bare(movement.name).includes(bare(alt.name))) return '';
  return ` / ${[altQty, formatRepMovementNameForPoster(alt.name, alt.reps ?? movement.reps)].filter(Boolean).join(' ')}`;
}

/**
 * The board's own words for a quantity no number field can hold — a women/men pair ("640/800" m),
 * a range. Without it the row printed the movement with no quantity at all ("Echo Bike"), as if the
 * coach had written none. Notation can't be multiplied, so a multiplied row states nothing here.
 */
function boardNotationQuantity(movement: ParsedMovement, multiplier = 1): string {
  const notation = multiplier === 1 ? readRepsDisplay(movement) : undefined;
  if (!notation) return '';
  // A bare figure gets the movement's unit, the way the board wrote it ("640/800m").
  return /^[\d./\s-]+$/.test(notation) && movement.unit ? `${notation.replace(/\s+/g, '')}${movement.unit}` : notation;
}

function formatSectionMovementPart(exercise: Exercise, movement: ParsedMovement, multiplier = 1): { text: string; hasWeight: boolean } {
  const qty = statesMaxEffort(movement)
    // The coach's own word, in the slot a quantity would occupy. Same rule the flat row builder
    // already applies (see isMaxEffort in buildCelebrationMovementRow) — a section row that
    // dropped it printed a bare "Burpees Over the Bar", a line with no number and no reason for
    // having none, when what the board wrote was "Into - Max Burpees Over the Bar".
    ? 'Max'
    // A zero is not a quantity. The save writes `reps: 0` beside a bike's 600m, and reading
    // presence instead of value printed "0 Echo Bikes" and dropped the distance.
    : movement.reps
    ? `${movement.reps * multiplier}`
    : movement.calories
      ? /\bcal(?:orie|ories)?\b/i.test(movement.name)
        ? `${movement.calories * multiplier}`
        : `${movement.calories * multiplier} CAL`
      : movement.distance
        // Metres stay metres. A board that wrote "1000m Row" must not print "1.00 KM" — the
        // same figure in a unit the coach didn't use reads as a different number, and next to
        // the row's own "1000m" it looks like two facts (poster mirrors original notation).
        // Written the way every other poster row writes a distance ("400m Run"), so a part's
        // rows and the totals line under them read as one hand.
        ? boardDistanceLabel(movement.distance * multiplier, movement.unit) ?? `${Math.round(movement.distance * multiplier)}m`
        : boardNotationQuantity(movement, multiplier);
  const load = formatSectionRxLoad(exercise, movement);
  const altSuffix = formatMovementAlternativeSuffix(movement, multiplier);
  return {
    // A max count of reps is many of them — "Max Box Jumps", never "Max Box Jump". A max on a
    // machine counts its calories or metres, so the machine keeps its singular name.
    text: [qty, `${formatRepMovementNameForPoster(movement.name, movement.reps ? movement.reps * multiplier : undefined, qty === 'Max' && getMaxMetric(movement) === 'reps')}${altSuffix}${load}`].filter(Boolean).join(' '),
    hasWeight: load !== '',
  };
}

// One poster row per literal movement occurrence, in the exact order the AI parsed them —
// used when a single-pass movement list has a repeated name (e.g. a run interleaved between
// every other movement), whether the AI wrote that list flat or wrapped it in one
// single-pass section. Reuses buildCelebrationMovementRow so a repeated
// movement renders with the exact same two-column (name + weight/total) styling as every other
// row on the poster — just called once per literal occurrence instead of once per unique name.
function buildSequentialMovementRows(
  prescribedMovements: ParsedMovement[],
  actualMovements: MovementTotal[],
  options: {
    repeatCount?: number;
    movementRepeatCounts?: Map<string, number>;
    isStrength?: boolean;
    statesOwnReps?: boolean;
    descLadderScheme?: number[];
    partnerSplit?: 'reps' | 'rounds';
    teamSize?: number;
    /**
     * The set the athlete earned, when the block ends on one ("+ max reps @60%"). A max is one
     * SET, so its reps and its lighter bar live in `sets[]` — the breakdown is keyed by movement
     * NAME and has already blended them into the block's averages (34 reps at "80kg", a load
     * nobody lifted). The row that states the max is therefore given this set's own numbers and
     * nothing else's; without it the line reads as a second copy of the working set.
     */
    maxSet?: ExerciseSet;
    /**
     * Reps across the sets the coach DID write, when the block ends on a max set. The two rows
     * split one stored breakdown entry between them, and the single-truth rule says they must add
     * back up to it — so the working row states its own share rather than going blank.
     */
    writtenSetReps?: number;
    /**
     * The loads those written sets were done at. The breakdown stores one weightProgression for
     * the whole block, so a block that worked at 100 and dropped to 60 for the max printed
     * "100→60kg" against the working sets — a climb down nobody did. Each row states the bar its
     * own sets were on.
     */
    writtenSetWeights?: number[];
    /** The reps of each of those written sets — what the working line states beside its bar. */
    writtenSetRepsEach?: number[];
  } = {},
): ArtifactRow[] {
  const occurrences = new Map<string, number>();
  for (const movement of prescribedMovements) {
    const key = boardLineName(movement).toLowerCase();
    occurrences.set(key, (occurrences.get(key) ?? 0) + 1);
  }
  const maxMovementKey = options.maxSet
    ? prescribedMovements.find(statesMaxEffort)?.name.toLowerCase()
    : undefined;
  return prescribedMovements.map((movement): ArtifactRow => {
    const actual = findMovementTotal(actualMovements, boardLineName(movement));
    // statesMaxEffort is THE owner of "does this movement say Max" — the same answer the logging
    // screen used to decide it had a number to ask for.
    const statesMax = statesMaxEffort(movement);
    const maxSet = statesMax ? options.maxSet : undefined;
    const maxWeight = maxSet?.weight;
    // The written half of a block whose other half is a max: same lift, same stored entry, and
    // its share is the sets that carry a coach-written rep count. It is the written half whether
    // or not those sets carry a count — "4 sets, 5th max reps" writes none — and then it states
    // its own loads and no total, rather than the whole entry's (the max set's reps and bar).
    const isWrittenHalfOfMaxBlock = !statesMax
      && maxMovementKey != null
      && movement.name.toLowerCase() === maxMovementKey;
    const writtenReps = (options.writtenSetReps ?? 0) > 0 ? options.writtenSetReps : undefined;
    const role = movementStructuralRole(movement);
    const onceOnly = role === 'rounds' ? undefined : role;
    const row = buildCelebrationMovementRow({
      // A max row is its own occurrence and carries its own count, so the merge guard that blanks
      // a name-shared total must not blank it too — and neither may it blank the written half.
      occurrenceCount: maxSet || isWrittenHalfOfMaxBlock ? 1 : occurrences.get(boardLineName(movement).toLowerCase()),
      // A logged substitution replaces the board's movement — the athlete didn't do the Rx one.
      movementName: actual?.wasSubstituted ? actual.name : onceOnly ? stripMovementRolePrefix(movement.name) : movement.name,
      prescribed: {
        reps: movement.reps,
        repsDisplay: movement.repsDisplay,
        inCalories: movement.unit === 'cal',
        distance: movementMetres(movement),
        distanceLabel: boardDistanceLabel(movement.distance, movement.unit),
        calories: movement.calories,
        weight: movement.rxWeights?.male || movement.rxWeights?.female,
        implementCount: movement.implementCount,
        alternative: movement.alternative,
      },
      actual: maxSet
        ? { name: actual?.name ?? movement.name, totalReps: maxSet.actualReps, weight: maxWeight, unit: actual?.unit }
        : isWrittenHalfOfMaxBlock
        ? { ...(actual ?? { name: movement.name }), totalReps: writtenReps }
        : actual,
      repeatCount: maxSet || onceOnly ? 1 : (options.movementRepeatCounts?.get(movement.name.toLowerCase()) ?? options.repeatCount),
      suppressDistanceTotal: true,
      suppressCalorieTotal: true,
      isStrength: options.isStrength,
      statesOwnReps: options.statesOwnReps,
      isLadder: !!options.descLadderScheme,
      partnerSplit: options.partnerSplit,
      teamSize: options.teamSize,
      together: movement.together ?? actual?.together,
      isMaxEffort: statesMax,
      nest: maxSet || onceOnly ? undefined : boardNest(movement),
    });
    if (onceOnly) row.onceOnly = onceOnly;
    // The poster resolves a row's right-hand value from the breakdown through mineKey, and the
    // breakdown holds ONE progression for the whole block. Left alone, both rows of a max block
    // print the same "100→60kg" — a climb the working sets never made and the max set never made
    // either. Each row states the bar its own sets were on, or says nothing.
    if (!maxSet && !isWrittenHalfOfMaxBlock) return row;
    const unit = actual?.unit === 'lb' ? 'lb' : 'kg';
    const ownWeights = maxSet ? (maxWeight != null ? [maxWeight] : []) : (options.writtenSetWeights ?? []);
    const ownLoad = formatLoggedLoad(ownWeights, unit, movement.implementCount);
    // A strength line prints only its right-hand column — never a total — so the max set's reps
    // ride there with its bar, the way a lifter writes it: "50kg × 20". Without this the one
    // number the athlete earned left the poster (VOLT, 2026-10-09).
    // The working line the same way, when every written set had the same reps ("100kg × 5"); reps
    // that changed set to set have no one number, and a board that wrote none has nothing to say.
    const written = options.writtenSetRepsEach ?? [];
    const sameWrittenReps = written.length > 0 && written[0] > 0 && written.every((reps) => reps === written[0]) ? written[0] : undefined;
    const ownReps = maxSet ? maxSet.actualReps : sameWrittenReps;
    if (options.isStrength && ownReps && ownReps > 0) {
      return { ...row, mineOverride: ownLoad ? `${ownLoad} × ${ownReps}` : `${ownReps} reps` };
    }
    return ownLoad ? { ...row, mineOverride: ownLoad } : { ...row, suppressMine: true };
  });
}

/**
 * One row per sequential strength block. "4 sets, Every 1:30: 2 Clean & Jerk / Into: 4 sets,
 * Every 1:30: 1 Clean & Jerk" is TWO complexes and the poster has to say so — each block's own
 * set count × its own rep count, against the load the athlete built to in THAT block. Collapsing
 * them into one line ("Clean and Jerk 40-50kg") deletes the entire structure of the piece.
 *
 * Built from the SECTIONS, never from the breakdown: breakdown entries are keyed by movement
 * name, so a piece that repeats one lift across blocks merges into a single entry and no
 * per-block story can be recovered from it. Each block's load comes from resolveOccurrenceLoad,
 * the one place that decides which source may answer for an occurrence — so a block that climbed
 * shows its build ("45-55kg") exactly like a lone lift does, never flattened to one figure.
 */
function buildStrengthBlockRows(exercise: Exercise, movements: MovementTotal[]): ArtifactRow[] {
  const roundSections = distinctPieceSections(exercise) ?? (exercise.sections ?? []).filter((section) => section.sectionType === 'rounds');
  const occurrences = new Map<string, number>();
  for (const section of roundSections) {
    for (const mov of section.movements) {
      const key = mov.name.toLowerCase();
      occurrences.set(key, (occurrences.get(key) ?? 0) + 1);
    }
  }

  // The same occurrences as recorded on the flat movements[] list, paired by position. Only
  // handed to the resolver when the pairing is confirmed (same lift, same reps), so a list that
  // doesn't line up never lends one block's load to another.
  let flatCursor = 0;
  // The saved sets are one per set, block after block, when they line up with the blocks — then a
  // block's own sets are the athlete's own numbers for it (a max set's count).
  const setsOf = (section: typeof roundSections[number]): number => section.repsPerSet?.length ?? section.rounds ?? 1;
  const savedSets = exercise.sets ?? [];
  const setsLineUp = savedSets.length === roundSections.reduce((sum, section) => sum + setsOf(section), 0);
  let setCursor = 0;

  return roundSections.flatMap((section) => {
    const rounds = section.rounds ?? 1;
    const ownSets = setsLineUp ? savedSets.slice(setCursor, setCursor + setsOf(section)) : [];
    setCursor += setsOf(section);
    return section.movements.map((mov): ArtifactRow => {
      const key = mov.name.toLowerCase();
      const candidate = exercise.movements?.[flatCursor++];
      const twin = candidate?.name.toLowerCase() === key && candidate.reps === mov.reps
        ? candidate
        : undefined;
      const actual = findMovementTotal(movements, mov.name);
      const displayName = actual?.wasSubstituted ? actual.name : mov.name;
      const load = resolveOccurrenceLoad(mov, movements, occurrences.get(key) ?? 1, twin);
      // A lift in ONE block owns its breakdown entry, so the row prints the saved total — the
      // figure the recap reads. A lift split across blocks ("4 × 2" then "4 × 1") has one merged
      // entry, so each block states its own share and the rows add up to it.
      // A set list ("5-5-4-4-3") states every set's reps itself; it is its own prescription.
      const setList = section.repsPerSet;
      const blockReps = setList
        ? setList.reduce((sum, reps) => sum + reps, 0)
        : mov.reps != null && mov.reps > 0 ? mov.reps * rounds : undefined;
      // The athlete's own count for this block ("1+" taken to 10) is what they did here.
      const counted = ownSets.map((set) => set.actualReps ?? 0).filter((reps) => reps > 0);
      const countedReps = counted.reduce((sum, reps) => sum + reps, 0);
      const didOtherwise = section.movements.length === 1 && blockReps != null && countedReps > 0 && countedReps !== blockReps;
      const totalReps = (occurrences.get(key) ?? 1) === 1 ? (actual?.totalReps ?? blockReps) : didOtherwise ? countedReps : blockReps;
      const own = (occurrences.get(key) ?? 1) === 1 ? ownRange(exercise, mov, actual?.totalReps, rounds) : undefined;
      const perSet = own?.board ?? mov.repsDisplay ?? (mov.reps != null && mov.reps > 0 ? String(mov.reps) : undefined);
      // A block the board leaves open ("max reps") says so; the athlete's count rides with their bar.
      const openReps = ((mov.isMaxReps && !perSet) || didOtherwise) && counted.length > 0 ? counted.join('-') : undefined;
      const openPrimary = rounds > 1 ? `${rounds} × Max` : 'Max';
      // A lift in several blocks: each shows the weights its own sets were saved with. A start and a
      // finish told for all of them belong to the first and last set, not to every block.
      const isRepeated = (occurrences.get(key) ?? 1) > 1;
      const ownWeights = ownSets.flatMap((set) => (set.weight != null && set.weight > 0 ? [set.weight] : []));
      const blockWeights = isRepeated && ownSets.length > 0 && section.movements.length === 1
        ? ownWeights.filter((weight, i) => weight !== ownWeights[i - 1])
        : load?.weights ?? [];
      // No weight told for this stretch of the lift: what the board says of its load ("empty barbell").
      const loadAsWritten = isRepeated && !(load && blockWeights.length > 0) ? mov.loadAsWritten?.toLowerCase() : undefined;
      const prescribed = loadAsWritten && rounds === 1 ? perSet : perSet && `${rounds} × ${perSet}`;

      return {
        // The block's prescription as the board wrote it: "4 × 2", "3 × 15-20", "5-5-4-4-3", "Max".
        primary: setList ? setList.join('-') : prescribed ? prescribed : mov.isMaxReps ? openPrimary : `${rounds} sets`,
        name: displayName,
        totalNote: totalReps ? `${totalReps} total` : undefined,
        subNote: totalReps ? `${totalReps} total` : undefined,
        mineKey: actual?.name ?? displayName,
        ...swapFacts(actual, mov),
        ...(own && !setList ? { did: own.did } : {}),
        // The name-keyed mine map holds ONE value per movement, so blocks sharing a lift would
        // all read the merged figure. This row already resolved its own occupant's load — and a
        // block of a repeated lift with no load of its own (an empty bar before the working sets)
        // shows none, never the other blocks'.
        ...(load && blockWeights.length > 0 ? { mineOverride: `${formatLoggedLoad(blockWeights, load.unit, load.implementCount)}${openReps ? ` × ${openReps}` : ''}` }
          : isRepeated ? { suppressMine: true } : {}),
        ...(loadAsWritten ? { loadAsWritten } : {}),
        ...(section.offClock ? { offClock: true } : {}),
        // No repeatCount: that field means "primary is ONE round's value", and this primary
        // already states the rounds ("4 × 2").
        accent: 'yellow',
      };
    });
  });
}

/**
 * One poster row per section — each section gets a [N×] chip on its first
 * movement so the reader can see "3× pull-up · push-up · lunge, then 3× run ·
 * power clean, then echo bike" rather than a flat unmarked list.
 *
 * Uses prescribed movement data (not breakdown) so movements that weren't
 * tracked separately (e.g. "together" runs) still appear on the poster.
 */
function formatTotalNote(totals: { distance?: number; calories?: number; reps?: number }): string | undefined {
  if ((totals.distance ?? 0) > 0) {
    const total = totals.distance!;
    return total >= 1000 ? `${(total / 1000).toFixed(1)} km total` : `${total}m total`;
  }
  if ((totals.calories ?? 0) > 0) return `${totals.calories} cal total`;
  if ((totals.reps ?? 0) > 0) return `${totals.reps} total`;
  return undefined;
}

// The parser has TWO ways of saying "this happens once, before the rounds". An explicit
// `sections[]` is one; the other — the one the AI actually emits for a plain "buy-in, then N
// rounds of" board — is a flat movements[] where the buy-in carries `role`/`perRound: false`
// and a "Buy-In: " name prefix (openai.ts flattens buyIn[] into movements[] that way).
// Only the first shape ever reached the poster's sectioned renderer, so the second rendered
// as an undifferentiated list with the prefix printed as part of the movement's name
// ("1000m Buy-In: Row") and no header to say the row happened once.

function movementStructuralRole(movement: ParsedMovement): Exclude<ParsedSectionType, 'once'> {
  if (movement.role === 'buy_in' || /^Buy-In:/i.test(movement.name)) return 'buy_in';
  if (movement.role === 'cash_out' || /^Cash-Out:/i.test(movement.name)) return 'cash_out';
  return 'rounds';
}

/**
 * THE structure of a piece, however the parser happened to express it. Returns the exercise's
 * own `sections[]` when it has them, otherwise reconstructs buy-in / rounds / cash-out from the
 * flat movement list's roles.
 *
 * Returns [] when there is nothing to separate — a piece whose movements are all per-round has
 * no structural break, so it keeps the flat renderer (and its round count stays on the poster's
 * format line, where it already reads correctly).
 */
/**
 * True when this piece's "sections" are really its minute slots — a station rotation the parse
 * happened to write as blocks.
 *
 * An EMOM is ONE shape: N windows over K stations. K = 1 is the same movements every minute,
 * K > 1 a rotation, and a board writing "min 1 … min 4" is K = 4 with the stations named. The
 * parse returns that shape two ways at random — flat `movements[]` with `stationLabel`, or one
 * section per minute — and the poster had a different builder behind each, so the SAME board
 * rendered two ways: the flat one kept the coach's rep ranges, the "40s" on a hold and a total on
 * every line; the sectioned one dropped all three and stamped an invented clock on each block.
 *
 * Sections are for blocks that are scored apart. When none of them is (see
 * independentlyScoredSections), they are describing stations — which `movements[]` already
 * models — so the station renderer takes it and the two shapes land on one path.
 *
 * Deliberately narrow: every section must be a single-pass `rounds` block, and the flat list must
 * already hold the same movements, or dropping the sections would lose work.
 */
function sectionsAreStationSlots(exercise: Exercise): boolean {
  const sections = exercise.sections ?? [];
  if (sections.length < 2) return false;
  if (exercise.loggingMode !== 'emom' && exercise.loggingMode !== 'intervals') return false;
  if (independentlyScoredSections(exercise).length > 0) return false;
  if (!sections.every((s) => s.sectionType === 'rounds' && (s.rounds ?? 1) <= 1)) return false;
  const sectionMovements = sections.flatMap((s) => s.movements ?? []);
  return sectionMovements.length > 0
    && sectionMovements.length === (exercise.movements?.length ?? 0);
}

function deriveStructuralSections(exercise: Exercise): ParsedSection[] {
  if (exercise.sections?.length && !sectionsAreStationSlots(exercise)) return exercise.sections;

  const movements = exercise.movements ?? [];
  const buyIn = movements.filter((m) => movementStructuralRole(m) === 'buy_in');
  const cashOut = movements.filter((m) => movementStructuralRole(m) === 'cash_out');
  if (buyIn.length === 0 && cashOut.length === 0) return [];

  const core = movements.filter((m) => movementStructuralRole(m) === 'rounds');
  // The role lived in the name only because there was nowhere else to put it. Once the section
  // carries it, the name goes back to being the movement's name.
  const stripRole = (m: ParsedMovement): ParsedMovement => ({
    ...m,
    name: stripMovementRolePrefix(m.name),
  });
  const coreRounds = exercise.rounds ?? 1;

  return [
    ...(buyIn.length > 0 ? [{ sectionType: 'buy_in' as const, rounds: 1, movements: buyIn.map(stripRole) }] : []),
    ...(core.length > 0 ? [{ sectionType: 'rounds' as const, rounds: coreRounds, movements: core.map(stripRole) }] : []),
    ...(cashOut.length > 0 ? [{ sectionType: 'cash_out' as const, rounds: 1, movements: cashOut.map(stripRole) }] : []),
  ];
}

/** True when the piece's own section headers will state its round count, so the poster's
 *  format line must not print it a second time. */
function structureCarriesRoundCount(exercise: Exercise | undefined): boolean {
  if (!exercise) return false;
  return deriveStructuralSections(exercise).length > 1;
}

function buildMultiSectionForTimeSections(
  exercise: Exercise,
  movements: MovementTotal[],
  teamSize?: number,
  splitInfo?: PartnerSplitInfo,
  isPartnerConfirmed = !!splitInfo,
  /**
   * An AMRAP's round count is the athlete's SCORE, not the board's — so its repeating block never
   * states an "N×" (the format tag already says AMRAP). Same parts otherwise: a buy-in wrapping
   * an AMRAP is the same structure as one wrapping five rounds for time.
   */
  roundsAreScored = false,
): ArtifactSection[] {
  const exerciseSections = deriveStructuralSections(exercise);
  if (exerciseSections.length === 0) return [];

  // Substitution truth ("200m Run" → Echo Bike) comes from the shared resolver — renderers
  // never join prescription to breakdown themselves. See movementResolution.ts.
  const resolveSubstitution = createSubstitutionResolver(exercise, movements);

  const sections: ArtifactSection[] = [];
  let tradedRoundOffset = 0;

  // A single-round tier is titled "1 ROUND" (and keeps its totals) ONLY inside a MIXED ladder —
  // i.e. when a sibling round tier has rounds > 1 (a descending 3/2/1). When EVERY round section
  // is a single round (a pyramid/chipper of one-round blocks, a partner piece), those render as
  // clean untitled inline lines, so forcing a "1 ROUND" block on each would be noise/regression.
  const hasMultiRoundTier = exerciseSections
    .some((s) => s.sectionType === 'rounds' && sectionRoundsCompleted(s) > 1);

  // Whether this piece ran several independent clocks (b.1 / b.2) or one window with a scored
  // tail. Asked of the sections actually being rendered, so it can never disagree with them.
  const hasMultipleClocks = hasIndependentBlocks({ loggingMode: exercise.loggingMode, sections: exerciseSections });

  // Content rules §4. A round block heads its rows with its count ("12× ROUNDS"), plus the
  // board's own name for it when the board names its parts. A single leg — work done once — is a
  // plain row under a divider, never inside a round block, where it would read as done every
  // round. BUY-IN / CASH-OUT name the legs only in the simple shape (a leg, the rounds, a leg);
  // in a longer sequence the legs are plain rows, read top to bottom.
  // "The rounds" may be several tiers (a 3-2-1 ladder); what makes the sequence longer is a leg
  // sitting BETWEEN round blocks.
  const roundAt = exerciseSections.flatMap((s, i) => (s.sectionType === 'rounds' && (s.rounds ?? 1) > 1 ? [i] : []));
  const namesLegs = roundAt.length === 0
    || !exerciseSections.some((_, i) => i > roundAt[0] && i < roundAt[roundAt.length - 1] && !roundAt.includes(i));
  let previousSection: ParsedSection | undefined;
  // Every movement of the piece with the rounds it was done, and its row when that row sits in a
  // round block — for the rows' totals and the highlight line.
  const worked: WorkedMovement[] = [];

  for (const section of exerciseSections) {
    const sectionMovements = section.movements ?? [];
    if (sectionMovements.length === 0) continue;

    const rounds = section.rounds ?? 1;
    // What the athlete actually did, block by block. `rounds` above is the board's repeat count
    // for this block inside one pass of the piece — 1 for a separately-scored AMRAP block, which
    // is why every movement row on a two-AMRAP poster printed no total at all: nothing was
    // multiplied, so nothing looked worth stating. Scales to any number of blocks; each asks
    // its own section and gets its own answer.
    const completedRounds = sectionRoundsCompleted(section);

    // A block whose reps climb or fall set to set (21-15-9) is ONE line per movement carrying the
    // scheme — printed round by round it read as "3 × 21", the steps it never did.
    const climbing = section.sectionType === 'rounds' && isClimbingScheme(section.repsPerSet) ? section.repsPerSet : undefined;
    const moveEntries = sectionMovements
      .map((m) => resolveSubstitution(m, rounds))
      .map((entry) => {
        if (!climbing || entry.movement.reps == null) return { ...entry, part: formatSectionMovementPart(exercise, entry.movement) };
        const part = formatSectionMovementPart(exercise, { ...entry.movement, reps: undefined });
        return { ...entry, part: { ...part, text: `${climbing.join('-')} ${part.text}` } };
      })
      .filter((entry) => entry.part.text);
    if (moveEntries.length === 0) continue;

    let personalRoundsForSection = 0;
    if (splitInfo?.split === 'rounds' && teamSize && teamSize > 1 && section.sectionType === 'rounds' && rounds > 1) {
      for (let i = 0; i < rounds; i += 1) {
        if ((tradedRoundOffset + i) % teamSize === 0) personalRoundsForSection += 1;
      }
      tradedRoundOffset += rounds;
    }

    // A separately-scored block is titled by the board's OWN label ("AMRAP A"), not by its round
    // count — the label is how the athlete and anyone reading the poster identify it, and its
    // round count is the score, shown on the same header row. Titled whenever the block declares
    // its own score, logged or not: an unscored block still needs its header to stay readable.
    //
    // ONLY when the piece actually ran more than one clock, though. A lone scored section is the
    // tail of the piece's single window ("...into max burpees"), and heading it "BLOCK 2 ·
    // AMRAP 2:00" invents a second AMRAP — see hasIndependentBlocks.
    const isScoredBlock = section.scoreType != null && hasMultipleClocks;
    const blockScore = formatBlockScore(section);
    // A part is named by the board's own label ("PART A"), and its repeat count is a SEPARATE
    // fact (`repeat`), drawn big beside the name: how many times the block goes round is the
    // structure of the piece, so it is the first thing a reader should find — not a word inside
    // a caption. Unlabelled tiers carry only the count; a tier closing a buy-in says "THEN".
    // A single-round tier states its "1×" only when it sits beside multi-round tiers (a
    // descending ladder) — without it the ladder's last tier reads as untitled. A pyramid of
    // all-single-round blocks states no count at all. A scored round count is never a repeat.
    const repeat = !isScoredBlock && !roundsAreScored && !climbing && section.sectionType === 'rounds'
      && (rounds > 1 || hasMultiRoundTier)
      ? rounds
      : undefined;
    const isLeg = repeat == null && !isScoredBlock && (rounds <= 1 || section.sectionType !== 'rounds');
    const sectionTitle = isScoredBlock
      ? formatBlockLabel(exercise, section, sections.length)
      : namesLegs && section.sectionType === 'buy_in'
      ? 'BUY-IN'
      : namesLegs && section.sectionType === 'cash_out'
        ? 'CASH-OUT'
        // A leg has no header; a round block shows the board's name when it has a real one.
        : isLeg ? '' : formatPartLabel(section);
    // A divider between the pieces of the sequence. When the AI read the board as parts
    // ("400m run, into: 12 rounds…" three times), a line sits only where a new part begins — the
    // leg that leads into its rounds stays with them. With no parts, every piece is its own.
    const startsPart = previousSection != null
      && (section.part == null && previousSection.part == null ? true : section.part !== previousSection.part);
    previousSection = section;
    // This athlete's own number for the row, in either partner shape.
    //
    // ROUNDS-TRADED ('rounds', IGUG): the split lands on the SECTION TOTAL, never on the
    // prescription. "5 snatches" is already one athlete's round — halving it to 2.5 would be
    // nonsense — but over 14 traded rounds this athlete owned 7 of them, so their total is
    // 5 × 7 = 35 against the team's 70. personalRoundsForSection is that count.
    //
    // FLAT-SHARE ('reps'): the prescription itself is the pair's, so the one shared rule
    // computeMovementTeamShare divides it — skipping (together) work and per-round values.
    const teamShareFor = (movement: ParsedMovement): string | undefined => {
      if (!splitInfo) return undefined;
      // (together) work states its own full amount on the row — a second identical readout in
      // the ME column is noise, not news.
      if (movement.together) return undefined;
      if (personalRoundsForSection > 0) {
        return formatMovementQuantity(movementTotals({
          perRound: perRoundQuantity(movement),
          rounds: splitRounds(rounds, 1, personalRoundsForSection),
        }).mine);
      }
      return computeMovementTeamShare({
        perRoundReps: movement.reps,
        perRoundDistance: movementMetres(movement),
        perRoundCalories: movement.calories,
        teamSize,
        together: movement.together,
        isPerRoundValue: rounds > 1,
      });
    };
    const rows = moveEntries.map(({ movement, part }): ArtifactRow => {
      const rowTeamShare = teamShareFor(movement);
      const row: ArtifactRow = {
        primary: part.text,
        name: '',
        mineKey: movement.name,
        ...(sectionRxLoad(exercise, movement) ? { rxLoad: sectionRxLoad(exercise, movement) } : {}),
        // Non-weighted rows must not surface the breakdown AGGREGATE as "mine" (e.g. the
        // 4×900m bike total stamped on every single 900m row) — the mine slot is for logged loads.
        ...(part.hasWeight ? {} : { suppressMine: true }),
        // Deliberately NOT splitInfo.split: a 'rounds' stamp routes the row to the round-ledger
        // renderer (full-width, no value column), and this builder's whole shape is the TEAM|ME
        // columns instead — partnerDisplayMode: 'sections' below is what says so.
        teamShare: rowTeamShare,
        accent: part.hasWeight ? 'yellow' : 'magenta',
      };
      // Its total is set once every row exists (below) — a row may need to know what the others say.
      if (!isScoredBlock) worked.push({ movement, rounds: completedRounds, ...(repeat != null ? { row } : {}) });
      return row;
    });
    sections.push({
      eyebrow: undefined,
      title: sectionTitle,
      ...(startsPart ? { startsPart: true } : {}),
      // A scored block's cap is its OWN clock ("10:00") — each block is its own timed effort,
      // and the piece-wide cadence already leads the poster.
      //
      // A buy-in the board repeats states that repeat instead ("BUY-IN · 2 ROUNDS"). Its title
      // is the word BUY-IN, which has nowhere to carry a count, so a "2 rounds of 8 Push Press
      // + 8 Box Jumps" buy-in printed as a bare 8 and 8 — half the prescribed work, silently.
      blueprint: isScoredBlock
        ? formatBlockClock(exercise)
        : section.sectionType === 'buy_in' && rounds > 1
          ? `${rounds} rounds`
          : undefined,
      ...(repeat != null ? { repeat } : {}),
      rows,
      ...(blockScore ? { blockScore } : {}),
      isPartnerConfirmed,
      partnerDisplayMode: isPartnerConfirmed ? 'sections' : undefined,
    });
  }

  // A PARTNER piece states the team's totals on its round rows (content rules §4): "5 Shoulder to
  // Overhead" on the left, that movement's total across the block's rounds (60) in the numbers
  // column, the athlete's own share under the name. A single leg already says its whole amount.
  // The highlight line then closes the piece with the sums no row states. A solo piece keeps its
  // one line of saved totals instead (owner, 2026-12-26).
  if (splitInfo) {
    const amounts = workedAmounts(worked);
    worked.forEach(({ row }, i) => {
      const note = row && amounts[i] ? formatTotalNote(amounts[i]) : undefined;
      if (row && note) row.totalNote = note;
    });
    const highlight = !roundsAreScored && !hasMultipleClocks && sections.some((section) => section.repeat != null)
      ? pieceHighlight(worked, amounts)
      : undefined;
    if (highlight) sections[sections.length - 1].highlight = highlight;
    return sections;
  }

  // The piece's totals close the last part.
  const totalsRow = sections.length === 0 ? undefined : buildSavedTotalsRow(exercise, movements, false);
  if (totalsRow) sections.push({ title: '', rows: [totalsRow] });

  return sections;
}

interface WorkedMovement {
  movement: ParsedMovement;
  rounds: number;
  row?: ArtifactRow;
}

/**
 * How much of each movement the piece holds, entry by entry — the team's amount: the board's
 * number times the rounds. One the board leaves open, or writes as a range or a women/men pair
 * ("640/800m"), has no number to multiply, and stays unknown.
 */
function workedAmounts(worked: WorkedMovement[]): Array<MovementQuantity | undefined> {
  return worked.map(({ movement, rounds }) => {
    const perRound = perRoundQuantity(movement);
    return statesFixedAmount(movement) && !isEmptyQuantity(perRound)
      ? movementTotals({ perRound, rounds: splitRounds(rounds, 1) }).team
      : undefined;
  });
}

/** The board fixes this movement's amount: not an open max, not a range ("10-12") or a pair. */
function statesFixedAmount(movement: ParsedMovement): boolean {
  if (movement.isMaxReps) return false;
  const written = readRepsDisplay(movement);
  return !written || movement.reps == null || written === String(movement.reps);
}

/** How the highlight names a cardio family's distance or calories: "3.6 km on the bike". */
const CARDIO_PHRASE: Partial<Record<MovementFamilyId, string>> = {
  bike: 'on the bike', row_erg: 'on the rower', ski: 'on the ski', run: 'run', swim: 'swim',
};

/**
 * The piece's standout sums, on one line (content rules §4): a distance or calories split over
 * several rows ("3.6 km on the bike"), and every rep of the piece ("360 reps"). Only what no row
 * already says — a distance done in one row states its own total there. The same arithmetic as
 * the rows (the team's numbers on a partner poster), so the line can never disagree with them.
 */
function pieceHighlight(worked: WorkedMovement[], amounts: Array<MovementQuantity | undefined>): string | undefined {
  type Measure = 'distance' | 'calories';
  const sums = new Map<string, { measure: Measure; label: string; amount: number; rows: number }>();
  let reps = 0;
  let repRows = 0;
  let repsKnown = true;
  for (const [i, { movement }] of worked.entries()) {
    const team = amounts[i];
    // An amount nobody can state: a count leaves the rep sum unknown; a distance or calories
    // only drops out of its own sum.
    if (!team) {
      if (movement.inputType !== 'distance' && movement.inputType !== 'calories') repsKnown = false;
      continue;
    }
    if (team.reps) {
      repRows += 1;
      reps += team.reps;
      continue;
    }
    const measure: Measure | undefined = team.distance ? 'distance' : team.calories ? 'calories' : undefined;
    if (!measure) continue;
    const family = resolveMovement(movement.name).familyId;
    const phrase = family ? CARDIO_PHRASE[family] : undefined;
    const key = `${measure}|${phrase ?? movement.name.toLowerCase()}`;
    const entry = sums.get(key) ?? { measure, label: phrase ?? abbreviateMovementForPoster(movement.name), amount: 0, rows: 0 };
    entry.amount += team[measure] ?? 0;
    entry.rows += 1;
    sums.set(key, entry);
  }
  const parts = [...sums.values()]
    .filter((entry) => entry.rows > 1)
    .map((entry) => {
      const amount = entry.measure === 'calories' ? `${entry.amount} cal`
        : entry.amount >= 1000 ? `${Math.round(entry.amount / 100) / 10} km` : `${entry.amount} m`;
      return `${amount} ${entry.label}`;
    });
  if (repsKnown && repRows > 1) parts.push(`${reps} reps`);
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

/**
 * A separately-scored block's result, formatted for its poster header row.
 *
 * Returns undefined unless the block BOTH declares its own score (scoreType) and actually has
 * one logged — an unlogged block shows its prescription with no score rather than a "0", per
 * the poster truth standard (show only what the coach wrote and the athlete entered).
 */
/**
 * A part's name as the board labels it. A lone letter or number ("A", "B.", "2)") says nothing on
 * a header row of its own, so it reads "PART A"; a label the coach spelled out is kept as written.
 * No label: no name — the part's round count still heads it.
 *
 * A label that only states the part's own round count ("x3 rounds" over a 3-round tier) is not a
 * name: the count is drawn big beside the heading (`repeat`), and printing it again in words says
 * "3× · X3 ROUNDS".
 */
function formatPartLabel(section: ParsedSection): string {
  const label = section.label?.trim().toUpperCase().replace(/\s*-\s*/g, ' ').replace(/\s+/g, ' ');
  if (!label) return '';
  // "X3", "X3 ROUNDS", "3X", "3 ROUNDS" — never a bare "3", which is a part number.
  const count = /^(?:X\s*(\d+)(?:\s*ROUNDS?)?|(\d+)\s*(?:X|ROUNDS?|RDS?))$/.exec(label);
  const statedRounds = count ? Number(count[1] ?? count[2]) : undefined;
  if (section.sectionType === 'rounds' && statedRounds === (section.rounds ?? 1)) return '';
  return /^[A-Z0-9][.)]?$/.test(label) ? `PART ${label.replace(/[.)]$/, '')}` : label;
}

/**
 * A scored block's poster label. The board writes these terse ("A", "AMRAP - B"); a lone letter
 * on its own header row says nothing, so a bare label is qualified with the piece's own format
 * word ("AMRAP A"). A label the coach already spelled out is kept as written.
 */
function formatBlockLabel(exercise: Exercise, section: ParsedSection, index: number): string {
  const label = section.label?.trim().toUpperCase();
  if (!label) return `BLOCK ${index + 1}`;
  // "AMRAP - A" / "AMRAP-A" → "AMRAP A": the separator is board punctuation, not part of the name.
  const collapsed = label.replace(/\s*-\s*/g, ' ').replace(/\s+/g, ' ');
  if (!/^[A-Z0-9][.)]?$/.test(collapsed)) return collapsed;
  const formatWord =
    exercise.loggingMode === 'amrap' || exercise.loggingMode === 'amrap_intervals' ? 'AMRAP'
    : exercise.loggingMode === 'emom' ? 'EMOM'
    : 'BLOCK';
  return `${formatWord} ${collapsed.replace(/[.)]$/, '')}`;
}

/**
 * One block's clock ("AMRAP 6:00") — the piece's work time split across its intervals, named by
 * what runs on it. workDuration is stored CUMULATIVE across all intervals, so it must be divided
 * before it means "this block".
 *
 * The clock is named because this is now the ONLY place the block's format appears: the piece
 * states the scheme once in its title, and the block header is what says each of these is a
 * separate 6-minute AMRAP rather than two halves of one.
 */
function formatBlockClock(exercise: Exercise): string | undefined {
  // The board's cadence, read — not `workDuration / intervalCount`. That division stamped
  // "EMOM 4:00" on each minute of an EMOM 16, inventing a four-minute window nobody ran.
  // No cadence on the board means no clock on the header. See utils/blockClock.ts.
  const cadence = blockCadence(exercise);
  if (!cadence) return undefined;
  const clock = formatCadenceClock(cadence.workSeconds);
  const word =
    exercise.loggingMode === 'amrap' || exercise.loggingMode === 'amrap_intervals' ? 'AMRAP'
    : exercise.loggingMode === 'emom' ? 'EMOM'
    : undefined;
  return word ? `${word} ${clock}` : clock;
}

/**
 * The scoreboard label for a block — the board's own shorthand ("B.1", "A"), kept short because
 * it sits directly above a hero-sized number and its only job is to say WHICH clock that number
 * came off. The long form ("AMRAP B.1") belongs on the block's header row, where there is a line
 * to fill; repeating it under the hero crowds two numbers that need to stay readable side by side.
 */
function formatBlockShortLabel(section: ParsedSection, index: number): string {
  const label = section.label?.trim().toUpperCase().replace(/\s*-\s*/g, ' ').replace(/\s+/g, ' ');
  return label || `#${index + 1}`;
}

/**
 * Every independently-scored block of this piece, formatted for the poster's hero scoreboard.
 *
 * Returns entries only for blocks that BOTH declare a score and have one logged, so a piece
 * where the athlete filled in one block and skipped another shows the one real number rather
 * than a "0" beside it (poster truth standard). The caller treats a single entry as an ordinary
 * one-clock hero — the scoreboard is what a piece with two or more clocks needs.
 */
function buildHeroBlockScores(exercise: Exercise): { label: string; value: string; unit?: string }[] {
  return loggedBlockScores(exercise).flatMap(({ section, index }) => {
    const score = formatBlockScore(section);
    return score ? [{ label: formatBlockShortLabel(section, index), ...score }] : [];
  });
}

function formatBlockScore(section: ParsedSection): { value: string; unit?: string } | undefined {
  if (!section.scoreType) return undefined;
  const result = section.result;
  if (!result || result.value == null) return undefined;

  switch (section.scoreType) {
    case 'rounds':
      // Rounds only — never "6+12". Partial reps are captured (they feed volume and EP) but the
      // poster deliberately does not show them: Wodi is not a rep audit, it tells the story, and
      // a trailing "+12" buys accuracy nobody reads at the cost of the number that matters.
      // "rds" (not "ROUNDS") keeps that number dominant when three blocks stack down one poster.
      return { value: `${result.value}`, unit: 'rds' };
    case 'time': {
      const { num, unit } = formatDurationFromSeconds(result.value);
      return { value: num, unit: unit ? unit.toUpperCase() : undefined };
    }
    case 'reps':
      return { value: `${result.value}`, unit: 'REPS' };
    case 'load':
      return { value: `${result.value}`, unit: 'KG' };
  }
}

// ─── Artifact section builders ────────────────────────────────────────────────

// Free/unclassified part (poster truth standard): render the whiteboard verbatim — no
// derived structure, no totals. The entered score is the hero; logged weights still attach
// via the poster's mine map, since the row name carries the movement words.
function buildVerbatimSection(exercise: Exercise): ArtifactSection | null {
  const lines = (exercise.rawText ?? '')
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0);
  if (lines.length === 0) return null;
  // No eyebrow/blueprint: the verbatim lines ARE the whole story — a cap block above them
  // would render as a stray label when the section title matches the poster title.
  return {
    title: exercise.name,
    rows: lines.map((line): ArtifactRow => ({ primary: '', name: line, accent: 'magenta' })),
    hiddenCount: 0,
  };
}

// Whether a part renders as a strength page. The part's own loggingMode outranks its type: a
// skill/strength-typed part logged as a metcon (e.g. an EMOM of double-unders) must render as a
// metcon page. Shared by the artifact builders, useCelebrationData's carousel pages, and the
// poster-corpus harness.
const METCON_PAGE_MODES: ReadonlySet<string> = new Set(
  ['for_time', 'amrap', 'amrap_intervals', 'intervals', 'emom', 'cardio', 'cardio_distance', 'free'],
);
// A strength-typed piece whose work is entirely barbell/weight — even when its cadence is
// EMOM/intervals (e.g. "Every 1:30: 2 Push Press, build up") — is genuine strength work: the story
// is the WEIGHT (peak / start->peak per block), not a rep count. THE single source of truth for
// "this is strength work" — shared by both the poster page routing (isStrengthPagePart) and the
// hero (computeHeroResult) so the two can never disagree (a metcon-mode bodyweight/cardio EMOM,
// like double-unders, is NOT strength work and stays reps-scored).
export function isWeightedStrengthWork(exercise: Exercise): boolean {
  const movs = exercise.sections?.length
    ? exercise.sections.flatMap((section) => section.movements)
    : (exercise.movements ?? []);
  return (exercise.type === 'strength' || exercise.type === 'skill')
    && movs.length > 0
    && movs.every((m) => m.inputType === 'weight' || m.rxWeights != null);
}

export function isStrengthPagePart(exercise: Exercise): boolean {
  if (isWeightedStrengthWork(exercise)) return true;
  // NOTE: a max-effort practice DOES stay a strength page. It is set-structured, so it needs the
  // strength blueprint's "5 sets" wording (the metcon branch calls them "rounds"). What it must
  // not inherit is the WEIGHT vocabulary on top of that — see hasLoggedMaxEffort in posterData.
  return exercise.loggingMode && METCON_PAGE_MODES.has(exercise.loggingMode)
    ? false
    : exercise.type === 'strength' || exercise.type === 'skill';
}

/**
 * Whole-workout artifact sections (single-page posters). ONE reward-only branch — the barbell
 * complex, detected across the whole-workout breakdown — then delegates to
 * buildPageArtifactSections, the per-exercise core every poster path shares.
 */
export function buildRewardArtifactSections(
  exercises: Exercise[],
  movements: MovementTotal[],
  rawText?: string,
  teamSize?: number,
  // Workout-level partner context (the TITLE, e.g. "Partner WOD") — boards often carry the
  // partner designation only as a heading, which the parse may drop from rawText. Single-page
  // only: the title speaks for the whole workout here, so it may confirm partner language.
  partnerContextText?: string,
): ArtifactSection[] {
  const mainExercise = exercises[0];
  if (!mainExercise) return [];
  // Free/unclassified part: verbatim rendering needs no movement totals and outranks complex
  // detection — the structured interpretation is exactly what 'free' says not to trust.
  if (mainExercise.loggingMode !== 'free' && (!movements || movements.length === 0)) return [];

  const stampRounds = exercises.length === 1
    ? (mainExercise.sets?.filter((s) => s.completed)?.length || mainExercise.sets?.length || 1)
    : 1;
  const complex = mainExercise.loggingMode === 'free' ? null : detectBarbellComplex(movements, stampRounds, exercises.some((e) => e.complex === true));
  if (complex) {
    const unit = complex.unit;
    const startLabel = `${complex.weight}${unit.toUpperCase()}`;
    const peakLabel = complex.weightEnd ? `${complex.weightEnd}${unit.toUpperCase()}` : startLabel;
    const weightDisplay = complex.weightEnd ? `${startLabel} → ${peakLabel}` : startLabel;
    const primaryDisplay = complex.weightEnd ? `${startLabel}→${peakLabel}` : startLabel;
    return [{
      eyebrow: complex.complexName.toUpperCase(),
      title: 'Complex',
      blueprint: `${complex.totalRounds}× ${weightDisplay}`,
      watermark: 'COMPLEX',
      rows: [{
        primary: primaryDisplay,
        name: `× ${complex.totalRounds} COMPLEX`,
        subNote: `${complex.repsPerRound} REP${complex.repsPerRound !== 1 ? 'S' : ''} EA. · ${complex.abbreviatedName}`,
        accent: 'yellow',
      }],
    }];
  }

  // rawText is shared across ALL exercises in the workout — only safe to pass through when
  // mainExercise IS the whole workout; otherwise the part's own scoped text applies.
  const scopedRawText = exercises.length === 1 ? rawText : mainExercise.rawText;
  return buildPageArtifactSections(
    mainExercise,
    movements,
    isStrengthPagePart(mainExercise),
    scopedRawText,
    teamSize,
    exercises.length === 1 ? partnerContextText : undefined,
  );
}

/**
 * The clock a sequential-block piece runs on ("EVERY 1:30").
 *
 * The window comes from the one owner, same as every other clock line on the card. It used to be
 * `workDuration / intervalCount` here — the same division that printed a fictional split on the
 * station blueprint, and no more defensible for being given the right divisor: a cadence the
 * board states is read, not reconstructed from a total the model computed.
 *
 * Text is the fallback only, for docs whose parse carried no timing, and it goes through
 * normalizeIntervalNotation first so the pattern sees one canonical spelling.
 */
function resolveBlockCadence(exercise: Exercise): string | undefined {
  const window = blockCadence(exercise)?.workSeconds;
  if (window && window > 0) return `EVERY ${formatCadenceClock(window)}`;
  return extractEveryXCadence(
    normalizeIntervalNotation(`${exercise.rawText || ''} ${exercise.name || ''} ${exercise.prescription || ''}`),
  );
}

// A prescribed isometric-hold duration as the athlete reads it: "45s", "1 min", "1:30".
function formatHoldDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return secs > 0 ? `${mins}:${String(secs).padStart(2, '0')}` : `${mins} min`;
}

// Coach-written interval repeat ("[3:00 AMRAP, 1:00 REST] x 4 rounds") — the only rounds
// figure allowed on a structure line. An exercise's `rounds`/repeatCount is the EARNED
// score for AMRAPs and must never masquerade as prescription.
function parsePrescribedIntervalCount(text: string): number | undefined {
  const match = text.match(/[x×]\s*(\d+)(?:\s*(?:sets?|rounds?|intervals?))?\b(?!\s*reps?)/i);
  return match ? parseInt(match[1], 10) : undefined;
}

/**
 * The ONE notation for an interval scheme: "2:00 ON / 2:00 OFF × 4".
 *
 * The rest clock is part of the scheme, not a footnote — a piece that rests half its clock is a
 * different workout from one that doesn't, and the coach's own "2:00 AMRAP X 4" never said so.
 * The format word stays off this line: the FormatTag pill already carries it.
 *
 * Composed at render time from the scheme fields, never stored, so EMOMs, intervals and
 * AMRAP-×-N all speak it and no existing poster has to be migrated to pick it up.
 */
export function buildIntervalSchemeLine(
  exercise: Exercise | undefined,
  scopedText?: string,
  /**
   * Round counts the card already draws on its blocks ("5×"). The count is said once: when a
   * block carries it, the scheme line leaves it off ("1:00 ON / 1:00 OFF", not "… × 5").
   */
  countsOnBlocks: readonly number[] = [],
  /**
   * The piece's window count when it isn't one block's: sequential blocks share one clock, so
   * "4 + 4" is 8 windows — the rows below carry the per-block split.
   */
  windowCount?: number,
): string | undefined {
  const scheme = blockCadence(exercise, scopedText);
  if (!scheme) return undefined;
  const windows = windowCount ?? scheme.count;
  const count = windows && windows > 1 && !countsOnBlocks.includes(windows) ? windows : undefined;
  const clock = formatCadenceClock(scheme.workSeconds);
  // An EMOM-style piece's clock is a START cadence — a new round begins every 3:00 — and the
  // board says so with "every". Written as "3:00 × 4" it reads as four 3-minute efforts.
  if (!scheme.restSeconds && exercise && startsEveryClock(exercise)) {
    if (stationRotation(exercise) && windows) {
      const minutes = (windows * scheme.workSeconds) / 60;
      const each = scheme.workSeconds === 60 ? 'a minute' : `every ${clock}`;
      return `${Number.isInteger(minutes) ? minutes : formatCadenceClock(windows * scheme.workSeconds)} min · one station ${each}`;
    }
    return count ? `${count} × EVERY ${clock}` : `EVERY ${clock}`;
  }
  const window = scheme.restSeconds
    ? `${clock} ON / ${formatCadenceClock(scheme.restSeconds)} OFF`
    : clock;
  return count ? `${window} × ${count}` : window;
}

/** Whether the interval notation of this piece states its rest ("… / 1:00 OFF"). */
export function schemeStatesRest(exercise: Exercise | undefined): boolean {
  return !!blockCadence(exercise)?.restSeconds;
}

/** The part's clock starts each round (EMOM, intervals) rather than bounding a work window (AMRAP × N). */
function startsEveryClock(exercise: Exercise): boolean {
  const format = inferWorkoutFormatForExercise(exercise);
  return format === 'emom' || format === 'intervals';
}

/**
 * The compact work/rest split a board writes beside the format word — "EMOM (50:10)", "EMOM
 * (40/20)". Both numbers are SECONDS of one interval, so this is the interval, not a cumulative
 * duration; the other parsers here need the words "work"/"rest"/"amrap" and never saw it.
 *
 * Deliberately anchored to the format keyword and to parentheses: a bare "50:10" in board text is
 * far more often a clock time than a split, and reading one as the other would rewrite the piece.
 */
function parseCompactWorkRestSplit(text: string): { work: number; rest: number } | undefined {
  const match = text.match(/\b(?:e\d*mom|emom|intervals?|tabata)\s*\(\s*(\d{1,3})\s*[:/]\s*(\d{1,3})\s*\)/i);
  if (!match) return undefined;
  const work = parseInt(match[1], 10);
  const rest = parseInt(match[2], 10);
  if (work <= 0 || rest <= 0 || work > 600 || rest > 600) return undefined;
  return { work, rest };
}

export function buildPageArtifactSections(
  exercise: Exercise,
  movements: MovementTotal[],
  isStrength: boolean,
  rawText?: string,
  teamSize?: number,
  // Extra text allowed to CONFIRM partner language for this exercise (the workout title, passed
  // only when this exercise IS the whole workout — never for one page of a multi-part session,
  // where a session-level heading must not flip a solo sibling block to partner).
  partnerContextText?: string,
): ArtifactSection[] {
  // Free/unclassified part: whiteboard-verbatim rendering, same as buildRewardArtifactSections.
  // Checked before the movements guard — verbatim lines need no movement totals.
  if (exercise.loggingMode === 'free') {
    const verbatim = buildVerbatimSection(exercise);
    if (verbatim) return [verbatim];
  }

  // The breakdown is the "what I did" layer. The PRESCRIPTION layer — the structure that lets an
  // outside viewer read the workout — is written by the coach and needs no totals at all, so a
  // part with nothing logged against it (a skill practice scored "X" reps, an EMOM the athlete
  // never put a number on) must still render its board. Returning early here dropped the whole
  // part instead: an empty page in the carousel where a prescription belonged.
  const hasPrescribedMovements = (exercise.sections?.length
    ? exercise.sections.flatMap((section) => section.movements || [])
    : (exercise.movements || [])).length > 0;
  if ((!movements || movements.length === 0) && !hasPrescribedMovements) return [];

  // A core tabata's page is the protocol and the board, and nothing else.
  //
  // Its dose already headlines the card (see computeHeroResult), so a row restating it would put
  // the same fact on the page twice — and the generic builder restates it in the WRONG words:
  // the timed-hold branch reads the block's seconds and prints "3:50 Core", the honest clock
  // arguing with the four minutes above it. The protocol goes in the blueprint, where every
  // other block's clock goes.
  //
  // Rows are the movements the COACH named, with no quantities against them, because there are
  // none — the athlete was asked for nothing. A board that named no drill ("Cash out - Core
  // TABATA") gets no rows at all, which is the honest rendering of what it said.
  if (isCoreTabataBlock(exercise)) {
    return [{
      eyebrow: 'WOD',
      title: exercise.name,
      blueprint: TABATA_PROTOCOL_LABEL,
      rows: (exercise.movements ?? [])
        .filter((movement) => !!movement.name?.trim())
        .map((movement): ArtifactRow => ({
          primary: '',
          // "Cash-out: Core" is the board's placement written into the movement's name. The page
          // already IS the cash-out, so the row states the movement: "Core".
          name: stripMovementRolePrefix(movement.name),
          accent: 'cyan',
        })),
      hiddenCount: 0,
    }];
  }

  // Ascending-ladder AMRAP: render the climb as a single bar-chart track, never a flat "2→12"
  // range or movement names repeated once per round
  if (exercise.ladderReps && exercise.ladderReps.length > 0) {
    const ladderRows = buildLadderRows(exercise, movements);
    if (ladderRows) {
      return [{
        eyebrow: 'WOD',
        title: exercise.name,
        rows: ladderRows,
        hiddenCount: 0,
      }];
    }
  }

  const stationLabelMap: Record<string, string> = {};
  const prescribedRepsMap: Record<string, number> = {};
  const prescribedRepsDisplayMap: Record<string, string> = {};
  const prescribedCalsMap: Record<string, number> = {};
  const prescribedCalsDisplayMap: Record<string, string> = {};
  const prescribedDistMap: Record<string, number> = {};
  const prescribedTimeMap: Record<string, number> = {};
  const prescribedWeightMap: Record<string, number> = {};
  const prescribedImplementMap: Record<string, 1 | 2> = {};
  const prescribedMaxMap: Record<string, boolean> = {};
  const prescribedRxLabelMap: Record<string, string> = {};
  /** The board's either/or option per movement — formatted at each use by the one formatter. */
  const prescribedAltMap: Record<string, ParsedMovement['alternative']> = {};
  const stationLabelsInOrder: string[] = [];
  const formatStationDistance = (meters: number): string => (
    meters >= 1000
      ? `${meters % 1000 === 0 ? meters / 1000 : (meters / 1000).toFixed(1)}km`
      : `${meters}m`
  );
  const prescribedMovements = exercise.sections?.length
    ? exercise.sections.flatMap((section) => section.movements || [])
    : (exercise.movements || []);
  for (const m of prescribedMovements) {
    const key = boardLineName(m).toLowerCase();
    if (m.stationLabel) {
      stationLabelMap[key] = m.stationLabel;
      if (!stationLabelsInOrder.includes(m.stationLabel)) stationLabelsInOrder.push(m.stationLabel);
    }
    if (m.reps) prescribedRepsMap[key] = m.reps;
    const repsText = readRepsDisplay(m);
    if (repsText) prescribedRepsDisplayMap[key] = repsText;
    // Calories the board sets — one number, or a women/men pair ("12/9 cal"), which is a number too.
    const boardCals = m.calories || m.rxCalories?.male || m.rxCalories?.female;
    if (boardCals) prescribedCalsMap[key] = boardCals;
    if (!m.calories && boardCals && repsText) prescribedCalsDisplayMap[key] = repsText;
    if (m.distance) prescribedDistMap[key] = m.distance;
    if (m.time) prescribedTimeMap[key] = m.time;
    if (m.rxWeights?.male || m.rxWeights?.female) {
      prescribedWeightMap[key] = m.rxWeights.male || m.rxWeights.female || 0;
      const rxUnit = m.rxWeights.unit === 'lb' ? 'lb' : 'kg';
      const { male, female } = m.rxWeights;
      prescribedRxLabelMap[key] = male && female && male !== female
        // Verbatim board text ONLY — the AI's prescription rewrites pairs as male/female.
        ? `${formatRxPairInBoardOrder(male, female, exercise.rawText?.trim() || exercise.prescription || '')}${rxUnit}`
        : `${male || female}${rxUnit}`;
    }
    if (m.alternative?.name) prescribedAltMap[key] = m.alternative;
    if (m.implementCount) prescribedImplementMap[key] = m.implementCount;
    if (m.isMaxReps || /\bmax\b/i.test(m.name)) prescribedMaxMap[key] = true;
  }
  // One movement each interval is a numbered list of movements, drawn by the same rows as any
  // other piece; only a station holding several movements needs the lettered station rows.
  const rotation = isStrength ? undefined : stationRotation(exercise);
  const hasStations = !rotation && Object.keys(stationLabelMap).length > 0;

  // A station board is driven by its PRESCRIPTION, not by what got logged: the five stations are
  // the workout, and a station the athlete put no number against still has to appear or the
  // poster silently rewrites the board into a four-station piece. The breakdown joins in per
  // station where it exists (matched through a substitution back to the prescribed name).
  const orderedMovements = hasStations
    ? prescribedMovements.map((prescribed): MovementTotal => {
        return findMovementTotal(movements, boardLineName(prescribed)) ?? { name: prescribed.name };
      })
    : orderMovementTotalsByPrescription(exercise, movements);

  const exerciseOnlyText = `${exercise.name || ''} ${exercise.prescription || ''}`;
  const scopedExerciseText = exerciseOnlyText.trim() || rawText;
  const repeatCount = getPrescribedRoundCount([exercise], scopedExerciseText)
    || getPrescriptionRepeatCount(exercise)
    || inferRoundCountFromMovements(exercise, movements);
  const getStationVisitCount = (totalIntervals: number, stationCount: number, stationIndex: number): number => {
    if (totalIntervals <= 0 || stationCount <= 0) return 1;
    const baseVisits = Math.floor(totalIntervals / stationCount);
    const remainder = totalIntervals % stationCount;
    return baseVisits + (stationIndex < remainder ? 1 : 0);
  };
  // repeatCount may be either the total interval count (rotation boards: "×6" with 2 stations)
  // or the complete-cycle count (minute EMOMs: "5 rounds" over 3 stations). Deliberately NOT the
  // same rule as getStationTotalIntervals in workloadCalculation: that one is handed the AI's
  // `intervalCount`, which is an interval TOTAL by contract, while repeatCount here is read from
  // the board's round wording. Same-looking numbers, different questions — unifying them turned
  // a "×5 over 2 stations" board's five intervals into ten.
  const stationTotalIntervals = (stationCount: number): number => {
    if (!repeatCount) return 0;
    return repeatCount > stationCount && repeatCount % stationCount === 0
      ? repeatCount
      : repeatCount * stationCount;
  };
  // How many times this station came up. Also what a per-visit value must be multiplied by to
  // become a total, so the row and the header can never quote different round counts.
  const getStationVisits = (stationLabel?: string): number | undefined => {
    if (!stationLabel || !repeatCount || stationLabelsInOrder.length <= 1) return undefined;
    const stationIndex = Math.max(0, stationLabelsInOrder.indexOf(stationLabel));
    const totalIntervals = stationTotalIntervals(stationLabelsInOrder.length);
    return getStationVisitCount(totalIntervals, stationLabelsInOrder.length, stationIndex);
  };
  // Strength is individual even in a team session — a "6 sets" rep scheme is not a round-trade
  // structure, and each partner lifts their own top set. Never run partner-split detection on it.
  // Scoped text for the partner-language gate specifically: prefer this exercise's OWN rawText
  // (the AI's per-block slice, e.g. "In pairs, I go you go") over exerciseOnlyText alone — the
  // partner phrasing often lives only in the original wording, not in the normalized
  // name/prescription fields. Mirrors the exercise.rawText-first convention parseDescLadderScheme
  // already uses; kept separate from exerciseOnlyText itself since that's relied on by several
  // unrelated pre-existing regex checks below (for_time/relay/AMRAP-minute detection) that this
  // fix shouldn't touch.
  const exercisePartnerScopedText = `${partnerContextText || ''} ${exercise.rawText || ''} ${exerciseOnlyText}`;
  const partnerRoundCount = getSectionedRoundTradeCount(exercise) ?? repeatCount;
  // A block that prescribes its own rest is never a real team score, even when the AI stamps
  // partnerWorkout/partnerSplit — "work in pairs" there means alternating solo turns on shared
  // equipment (each athlete's rounds are entirely their own), not a round-trade/shared-total WOD.
  // The round ledger, "OUR ___" hero label, and partner blueprint override all exist for genuine
  // round-trade structures (RFT, sectioned metcons) where a discrete round unit is meaningfully
  // handed off between partners — that model doesn't apply to work you did during your own
  // window. This rule used to live here as a local `loggingMode === 'amrap_intervals'` check, and
  // the logging screen — which had never heard of it — halved the same board's prescription on
  // the way into Firestore. It is now prescribesOwnRest() in the partner kernel, one answer for
  // parse, logging and poster alike.
  const splitInfo = teamSize && teamSize > 1 && !isStrength && !prescribesOwnRest(exercise)
    ? detectPartnerSplit({
        teamSize,
        scopedText: exercisePartnerScopedText,
        prescribedRoundCount: partnerRoundCount,
        aiPartnerWorkout: exercise.partnerWorkout,
        aiPartnerSplit: exercise.partnerSplit,
        aiPersonalRounds: exercise.personalRounds,
      })
    : undefined;
  const isTeamIGUG = splitInfo?.split === 'rounds';
  const personalRepeatCount = isTeamIGUG ? splitInfo!.personalRounds : repeatCount;
  // buildRoundLedger returns undefined when nothing actually alternated (personalRounds covers
  // every round), so the whole ledger drops out rather than asserting a split that never
  // happened — see the note on buildRoundLedger.
  const ledgerRounds = isTeamIGUG
    ? buildRoundLedger(
        splitInfo!.totalRounds!,
        inferPartnerRoundLedgerCompletedRounds(splitInfo!.totalRounds!, exercise, movements),
        splitInfo!.personalRounds!,
        teamSize,
      )
    : undefined;
  const roundLedger = ledgerRounds
    ? {
        totalRounds: splitInfo!.totalRounds!,
        personalRounds: splitInfo!.personalRounds!,
        rounds: ledgerRounds,
      }
    : undefined;
  // The cap can be written before or after the number ("T.C - 34 MIN" / "20 min cap"); one
  // parser in utils/timeCap.ts owns every notation so this label can never disagree with the
  // cap the save path stored or the wizard prefilled.
  //
  // Scoped to THIS block's own text (name + prescription + its slice of the board), never the
  // whole session: on a multi-part board the coach writes the cap inside the part it governs,
  // and hoisting a sibling's cap onto this part would invent a constraint it never had.
  const timeCapLabel = timeCapLabelFromText(
    `${exerciseOnlyText} ${exercise.rawText || ''}`,
  );
  // For time, and the rep scheme it climbs, are the AI's answers (loggingMode, a rounds section's
  // reps) — never whether the coach happened to write "for time" ("12 Min Cap" is for time too).
  // The text is read only on parts saved before the AI gave them.
  const readByAI = wasReadAsRecipe(exercise);
  const isExerciseForTime = readByAI ? exercise.loggingMode === 'for_time' : /for\s*time|\brft\b/i.test(exerciseOnlyText);
  // A scheme is reps that climb or fall round to round (21-15-9); the same reps every round is not one.
  // The part's own set list when it is only that, else its rounds block's (beside a buy-in).
  const aiRepScheme = isClimbingScheme(exercise.suggestedRepsPerSet) ? exercise.suggestedRepsPerSet
    : exercise.sections?.find((s) => s.sectionType === 'rounds' && isClimbingScheme(s.repsPerSet))?.repsPerSet;
  const descSchemeGlobal = !isStrength && isExerciseForTime
    ? (readByAI ? aiRepScheme : parseForTimeRepScheme(exercise, rawText))
    : undefined;
  const descSchemeCompleted = descSchemeGlobal
    ? (exercise.rounds != null && exercise.rounds < descSchemeGlobal.length
        ? exercise.rounds
        : descSchemeGlobal.length)
    : undefined;

  // A strength piece told in sequential blocks ("4 sets: 2 Clean & Jerk, Into: 4 sets: 1 Clean &
  // Jerk"). Its story is one row per block, so both the header and the rows below take a
  // different shape from a single-block lift.
  const isStrengthBlocks = isStrength && !hasStations && (hasSequentialBlocks(exercise) || distinctPieceSections(exercise) != null);
  // SAY THE ROUND ONCE, for every piece that is one round template — however the parse spelled the
  // passes (a section each, or written out end to end). "4 sets: 5-4-3-2 Strict C2B / 25s hold /
  // 20-25 pike leg raise" is three board lines; printed pass by pass it was twelve. The for-time
  // and interval shapes are claimed by their own branches above; this is everyone else.
  const templateTiers = !hasStations && !splitInfo && !isStrengthBlocks && !hasBlockScoredSections(exercise)
    ? roundTemplateTiers(exercise)
    : null;

  let blueprint: string | undefined;
  if (hasStations) {
    const stationCount = Object.keys(stationLabelMap).length;
    const roundsMatch = (exercise.prescription || '').match(/(\d+)\s*rounds?/i);
    const rounds = exercise.rounds || (roundsMatch ? parseInt(roundsMatch[1]) : null);
    // Minute-slot EMOM stations: the board's own header ("EMOM 15 MIN") is the structure line —
    // a derived work/rest split would restate it worse.
    const stationCadence = extractEveryXCadence(exerciseOnlyText);
    if (stationCadence && /^emom/i.test(stationCadence)) {
      // …unless the board wrote the split itself. "EMOM (50:10)" states a 50-second work window
      // inside each minute, and dropping it left the poster claiming a full 1:00 of work — the
      // board's own number, silently overwritten by the assumption that an EMOM fills its minute.
      const split = parseCompactWorkRestSplit(
        `${exercise.rawText || ''} ${exerciseOnlyText}`.replace(/(\d+)\.(\d{2})/g, '$1:$2'),
      );
      blueprint = [
        stationCadence,
        rounds ? `${rounds} rounds` : null,
        split ? `${formatCadenceClock(split.work)} work / ${formatCadenceClock(split.rest)} rest` : null,
      ].filter(Boolean).join(' · ');
    } else {
      // The window the BOARD wrote, from the one owner of that question — so this line and the
      // title line above it can never print two different clocks for the same piece.
      //
      // This used to divide the cumulative work/rest by `rounds`, and on an interval AMRAP
      // `rounds` is the SCORE: 720/15 and 240/15 printed "0:48 work / 0:16 rest" over a board
      // that says three minutes on, one minute off. No divisor would have fixed it — a cadence
      // is read, never derived (see utils/blockClock.ts).
      // Only a clock that REPEATS has a window per station. One clock over the whole piece (a
      // plain AMRAP's 16:00) is not "16:00 each".
      const clock = blockCadence(exercise, exerciseOnlyText);
      const cadence = clock && (clock.count || clock.restSeconds) ? clock : undefined;
      const workLabel = cadence ? formatCadenceClock(cadence.workSeconds) : undefined;
      const restLabel = cadence?.restSeconds ? formatCadenceClock(cadence.restSeconds) : undefined;
      const timingLabel = workLabel
        ? (restLabel ? `${workLabel} work / ${restLabel} rest` : `${workLabel} each`)
        : stationCount > 1 ? `${stationCount} stations` : null;
      blueprint = [rounds ? `${rounds} rounds` : null, timingLabel].filter(Boolean).join(' · ');
    }
  } else if (!isStrength && repeatCount && repeatCount > 1) {
    // For time, and done in sets, are the AI's answers (loggingMode); the text is read only on
    // parts saved before it gave one.
    const forTime = exercise.loggingMode ? exercise.loggingMode === 'for_time' : /for\s*time|\brft\b/i.test(exerciseOnlyText);
    const doneInSets = !!exercise.loggingMode && FORMAT_BY_MODE[exercise.loggingMode] === 'strength';
    const descScheme = forTime ? parseForTimeRepScheme(exercise, rawText) : undefined;
    const pageCadence = !forTime ? extractEveryXCadence(exerciseOnlyText) : undefined;
    // An interval AMRAP says its scheme in the title line ("2:00 ON / 2:00 OFF × 4"), so this
    // block stays silent about it — the work window, the rest and the count are all in there.
    // It used to restate the lot here, which is how one card came to print the same scheme
    // three times (title, format line, blueprint) before naming a single movement. The cap, if
    // the coach wrote one, is the only structure fact the scheme line can't carry.
    const amrapTimingText = `${exercise.rawText || ''} ${exerciseOnlyText}`.replace(/(\d+)\.(\d{2})/g, '$1:$2');
    // An AMRAP's round count is EARNED, so it can never be this line: the blueprint is
    // prescription, and `repeatCount` falls back to `exercise.rounds` when the board prescribed
    // no count of its own. That is how a card came to print "13.5 rounds" as its structure — a
    // number no coach has ever written on a whiteboard.
    //
    // This used to ask whether an interval SCHEME LINE could be built, which answers a different
    // question and answered it by accident: two identical pair-paced AMRAPs got different posters
    // because one board said "12 minutes AMRAP" and the other said "AMRAP 14", and only the first
    // spelling was readable. Who authored the number is the thing that matters, not whether some
    // other line happens to be available to carry the clock.
    const isAmrapPiece = !forTime && !pageCadence && /amrap/i.test(amrapTimingText);
    const blueprintStructure = descScheme ? `[${descScheme.join('-')}] for time`
      : forTime ? (getSectionedForTimeLabel(exercise) || `${repeatCount} rounds for time`)
      : isAmrapPiece ? null
      // An every-X piece states its scheme ONCE, above the rows: as the title ("4 × EVERY 3:00")
      // or, under a real name, as the format line. Here it says what the rows are — one round's
      // work, totals on the right. A recipe-read board states its nested repeat on the rows
      // ("2 ROUNDS"); an older doc has only the text, so its "2 rounds of" hint stays here.
      : pageCadence ? (prescribedMovements.some((m) => boardNest(m)) ? 'Each round' : formatNestedRoundBlueprint('Each round', exercise))
      : `${repeatCount} ${doneInSets ? 'sets' : 'rounds'}`;
    const blueprintParts = [
      blueprintStructure,
      timeCapLabel ? `(${timeCapLabel})` : null,
    ].filter(Boolean);
    blueprint = blueprintParts.length > 0 ? blueprintParts.join(' ') : undefined;
  } else if (isStrength) {
    // Sequential blocks state their set counts on their own rows ("4 × 2", then "4 × 1"), so the
    // header carries the structure those rows can't: the coach's cadence. A summed "8 sets" here
    // is the one number that describes NEITHER block, and reading it above two four-set rows
    // makes the piece look like a third thing that never happened.
    const blockCadence = isStrengthBlocks ? resolveBlockCadence(exercise) : undefined;
    if (blockCadence) {
      blueprint = blockCadence;
    } else {
      // A block that ends on a max set counts its sets from what was LOGGED, not from the board's
      // words. "4 sets x 5 reps @~80% + max reps @60%" is five sets, and every text reading of it
      // returns four — the earned set is the one the coach never wrote a number for, so the
      // prescription it would have to be read out of does not mention it.
      const loggedSets = exercise.sets?.filter((set) => set.completed).length || exercise.sets?.length;
      const endsOnMaxSet = exercise.sets?.some((set) => set.isMax) ?? false;
      // Never the blocks' rounds added up: work done between the sets ("3 × 15 pull-aparts" beside
      // "5-5-4-4-3") is not more sets of the lift — summed, a 5-set bench read "8 sets". Each block
      // row states its own count; the header carries the part's sets as saved.
      const setCount = (templateTiers?.length ?? 0)
        || (endsOnMaxSet ? loggedSets : 0)
        || repeatCount
        || loggedSets
        || exercise.rounds;
      blueprint = setCount && setCount > 1 ? `${setCount} sets` : 'Strength';
    }
  } else if (exercise.boardClock !== undefined) {
    // The heading says the structure as the AI read it — the rep scheme and the clock in the
    // board's words — and the coach's notes underneath. Never the board copied whole: the rows
    // below already print the workout.
    const schemeSection = exercise.sections?.find((s) => s.sectionType === 'rounds' && (s.repsPerSet?.length ?? 0) > 1);
    const heading = [schemeSection?.repsPerSet?.join('-'), exercise.boardClock].filter(Boolean).join(' · ');
    const notes = (exercise.boardNotes ?? []).join(' · ');
    blueprint = [heading, notes].filter(Boolean).join('\n') || undefined;
  } else {
    // A part saved before the AI's clock and notes were kept: its own words are all there is.
    const raw = normalizeBlueprint(exercise.prescription || exercise.name || '');
    const isExerciseForTime2 = /for\s*time|\brft\b/i.test(exerciseOnlyText);
    // A long prescription wraps; it is never cut. Nobody can tap a poster to read the rest, so a
    // "…" only hides the coach's words (2026-11-27: "Break as you wish - 300 cal…" lost its end).
    blueprint = raw.length > 55 && isExerciseForTime2
      ? (timeCapLabel ? `For time (${timeCapLabel})` : 'For time')
      : raw;
  }

  // Progressive/pyramid chippers render the same section-by-section story on a carousel page
  // as on the whole-workout path — these checks must run BEFORE the generic multi-section
  // branch below, which would otherwise claim them (they are also multi-round-section shapes).
  // EXCEPT when the block is a confirmed partner split: the compact R1..Rn story has no
  // partner columns (team shares, me values), so partnered shapes fall through to the
  // sectioned partner path below instead of silently rendering as solo.
  if (!isStrength && !splitInfo && isProgressiveChipper(exercise)) {
    return [{
      eyebrow: 'FOR TIME',
      title: 'Blueprint',
      blueprint,
      rows: buildProgressiveChipperRows(exercise, movements),
    }];
  }
  // SAY THE ROUND ONCE. A board that writes its windows out one by one ("00:00-03:00: … 03:00-
  // 06:00: …") printed every window in full, so a four-window triplet took twelve rows to say
  // three things and the reader had to add up the reps themselves. The round is one template —
  // the same movements in the same order, with their own descending scheme — so it is stated
  // once, in board order, and each movement carries its own total. (Design: movement totals,
  // direction A.)
  if (!isStrength && !splitInfo
    && sectionsEnumerateIntervals(exercise.sections, exercise.intervalCount)
    && hasSameMovementsEveryRound(exercise)) {
    return [{
      eyebrow: 'WOD',
      title: 'Blueprint',
      blueprint: normalizeBlueprint([
        windowScheduleLabel(exercise),
        timeCapLabel ? `· ${timeCapLabel}` : null,
      ].filter(Boolean).join(' ')),
      rows: buildPerMovementLadderRows(exercise, movements),
    }];
  }
  if (!isStrength && !splitInfo && isPyramidChipper(exercise)) {
    const pyramidSections = exercise.sections!.filter((s) => s.sectionType === 'rounds');
    // Board fidelity: when the SAME movements recur each round with their own rep scheme, mirror
    // the coach's compact notation — one row per movement with its own scheme (50-40-30 air
    // squats / 30-20-10 push press / 15 box jumps). Only a true palindrome pyramid, whose
    // movements themselves change round to round, is told round-by-round.
    const sameMovements = hasSameMovementsEveryRound(exercise);
    const pyramidBlueprint = normalizeBlueprint([
      sameMovements
        ? `${pyramidSections.length} rounds for time`
        : `${pyramidSections.length}-round pyramid for time`,
      timeCapLabel ? `· ${timeCapLabel}` : null,
    ].filter(Boolean).join(' '));
    return [{
      eyebrow: 'FOR TIME',
      title: 'Blueprint',
      blueprint: pyramidBlueprint,
      rows: sameMovements
        ? buildPerMovementLadderRows(exercise, movements)
        : buildProgressiveChipperRows(exercise, movements, true),
    }];
  }

  // A block-scored piece (A/B/C interval AMRAP) tells its story block by block: each block's
  // own prescription rows under its own header, carrying that block's own score. Reuses the
  // sectioned builder — the same "one section per block" shape — rather than adding a parallel
  // path. Must run before the generic branches below, which would flatten the blocks into one
  // undifferentiated movement list and lose every per-block score.
  if (!isStrength && hasBlockScoredSections(exercise)) {
    const blockSections = buildMultiSectionForTimeSections(
      exercise, movements, teamSize, splitInfo, !!splitInfo,
    );
    if (blockSections.length > 0) {
      const pieceLine = buildBlockScoredStructureLine(exercise);
      return [
        // SAY THE STRUCTURE ONCE. The poster title carries the scheme ("6 MIN AMRAP X 2") and
        // each block header carries its own clock ("B.1 · 6:00"), so this line exists only for
        // the fact neither of them states: the rest between blocks. It used to restate the whole
        // scheme here, so a two-AMRAP card said "6 min AMRAP" three times before the reader
        // reached a single movement. Dropped entirely when there is no rest to report.
        ...(pieceLine ? [{
          title: 'Blueprint',
          blueprint: pieceLine,
          restBetween: true,
          rows: [],
          isPartnerConfirmed: blockSections[0].isPartnerConfirmed,
          partnerDisplayMode: blockSections[0].partnerDisplayMode,
        }] : []),
        ...blockSections,
      ];
    }
  }

  // Structure the flat renderer cannot express, in either of the parser's two shapes: several
  // round tiers (a ladder/pyramid), or a once-only buy-in / cash-out wrapping the rounds. The
  // old count-the-rounds-sections test saw the second shape as ONE section and sent a
  // "buy-in, then 5 rounds of" board down the flat path, where the buy-in printed as a peer of
  // the round movements and the round count could only be read off the format line above.
  const pageStructuralSections = deriveStructuralSections(exercise);
  const pageRoundSectionsCount = pageStructuralSections.filter((s) => s.sectionType === 'rounds').length;
  const pageHasOnceOnlySection = pageStructuralSections.some((s) => s.sectionType !== 'rounds');
  const pageIsSectionedForTime = !isStrength
    && (pageRoundSectionsCount > 1 || (pageHasOnceOnlySection && pageStructuralSections.length > 1))
    // Whether it is for time is the AI's answer (loggingMode); the text is read only on parts
    // saved before the AI gave one.
    && (exercise.loggingMode ? exercise.loggingMode === 'for_time' : /for\s*time|\brft\b/i.test(exercisePartnerScopedText));
  // The same board, scored in rounds: a buy-in (or cash-out) wrapping ONE AMRAP. Listed flat, the
  // buy-in read as one more movement of the AMRAP and nothing said what repeats — THRUST,
  // 2026-10-02: "200m run, into AMRAP: thrusters, box jumps" every 3:00 window looked like a
  // three-movement round. On an interval clock the line above the rows says the template comes
  // round in every window. A block scored by an open max count isn't scored in rounds, so it
  // keeps its own rows.
  const pageRoundsAreScored = (exercise.loggingMode === 'amrap' || exercise.loggingMode === 'amrap_intervals')
    && (!scoresOpenReps(exercise) || earnsRoundCount(exercise))
    && independentlyScoredSections(exercise).length === 0;
  if (!isStrength && !splitInfo && pageRoundsAreScored && pageHasOnceOnlySection && pageRoundSectionsCount === 1) {
    return [
      {
        title: 'Blueprint',
        blueprint: exercise.loggingMode === 'amrap_intervals' ? windowScheduleLabel(exercise) : blueprint,
        rows: [],
      },
      ...buildMultiSectionForTimeSections(exercise, movements, teamSize, undefined, false, true),
    ];
  }
  if (pageIsSectionedForTime) {
    // Both split shapes come through: this builder renders partner work as TEAM|ME columns, and
    // a rounds-traded board needs that just as much as a flat-share one — dropping 'rounds' here
    // left the section with a TEAM|ME header and the team's own numbers under both labels.
    const sections = buildMultiSectionForTimeSections(exercise, movements, teamSize, splitInfo, !!splitInfo);
    if (sections.length > 0) {
      // The structure line ("3 x 3 rounds for time") leads as its OWN header block — gluing it
      // to block A's cap reads as if it described only that block. The generic 'Blueprint'
      // title makes sectionsToRows promote the cap into the label slot; partner pages also
      // read sections[0].blueprint for their format line. Prefer the structural label over the
      // shared blueprint: the latter degrades to a bare "For time" when repeatCount is 1
      // (e.g. a pyramid of single-round sections).
      // A round tier states its OWN count ("14×") on the line directly beneath this header, so a
      // header reading "14 ROUNDS FOR TIME (20 MIN CAP)" says it twice in consecutive lines.
      // When the sections carry it, the header's job is only the format word and the clock.
      // Read off the BUILT sections rather than re-deriving the structure, so the two can't drift.
      // So when the blocks carry their counts, a line counting them again ("2 parts · 12 rounds
      // each") is the app restating the rows in words the board never wrote (content rules §1–2):
      // only the format word is left, and the type pill already says it.
      const sectionsStateRoundCount = sections.some((s) => s.repeat != null);
      const sectionedLabel = sectionsStateRoundCount ? 'for time' : getSectionedForTimeLabel(exercise);
      const headerSection: ArtifactSection = {
        title: 'Blueprint',
        blueprint: sectionedLabel
          ? normalizeBlueprint([sectionedLabel, timeCapLabel ? `(${timeCapLabel})` : null].filter(Boolean).join(' '))
          : blueprint,
        rows: [],
        isPartnerConfirmed: sections[0].isPartnerConfirmed,
        partnerDisplayMode: sections[0].partnerDisplayMode,
      };
      return [headerSection, ...sections];
    }
  }

  const isRelaySection = /relay/i.test(exerciseOnlyText)
    || (movements.length === 1 && (movements[0].distancePerRep ?? 0) > 0 && !movements[0].totalReps);
  // Pair-paced pieces ("P1 runs while P2 AMRAPs, swap") state their swap structure as the page
  // sub-line — an outside viewer must be able to reproduce the exact workout from the poster.
  // The AI's prescription IS that narration by contract (the prompt mandates it for pair-paced
  // exercises: who does what, when to swap, continue where you stopped); the movement-derived
  // note is the fallback when a doc carries no prescription.
  const pacerMovement = prescribedMovements.find((m) => m.relay === true);
  const structureNote = pacerMovement
    ? (exercise.prescription?.trim() || buildPairPacerNote(pacerMovement))
    : undefined;

  const strengthBubbleScheme = isStrength && (exercise.suggestedRepsPerSet?.length ?? 0) >= 3
    ? exercise.suggestedRepsPerSet
    : undefined;

  // A strength circuit tells no piece-wide rep scheme, so each row states its own count
  // ("20 Squats") instead of letting the load take the quantity slot. Same predicate the poster's
  // reps sequence gates on, so the two can never both stay silent.
  //
  // A complex is the one multi-movement piece that opts out: its rows collapse into a single line
  // whose NAME already spells every sub-lift's reps ("1 Squat Clean + 1 Front Squat + 1 Push
  // Jerk"), so the load keeps the quantity slot — a count there would print the first sub-lift's
  // reps twice ("1 1 Squat Clean + …").
  const strengthRowsStateOwnReps = isStrength && !exercise.complex && !prescribesSingleMovement(exercise);

  if (descSchemeGlobal && descSchemeCompleted) {
    const rows = buildDescendingLadderRows(exercise, movements, descSchemeGlobal, descSchemeCompleted);
    return [{
      eyebrow: 'WOD',
      title: exercise.name,
      blueprint,
      rows,
      hiddenCount: 0,
      descLadderScheme: descSchemeGlobal,
      descLadderCompleted: descSchemeCompleted,
      // No structureNote here on purpose. The footnote's whole content — the movement, its
      // distance, when it happens, how many — is carried by the movement's own row below the
      // ladder. Echoing it in the page sub-line printed "200m run" twice and demoted real work to
      // a caption: the sub-line is metadata (format, cap), the rows are the workout.
      isPartnerConfirmed: !!splitInfo,
    }];
  }

  const movementRepeatCounts = getSectionedMovementRepeatCounts(exercise);
  const rowRepeatCount = getEffectiveMovementRepeatCount(exercise, personalRepeatCount);
  // A chipper that writes a movement more than once (600m run · 80 C&J · 60 BJO · 40 BMU ·
  // 60 BJO · 80 C&J · 600m run) gets ONE row per literal occurrence, whether the AI parsed
  // those lines flat or wrapped them in a single single-pass section. Collapsing to one row
  // per unique name loses the board's shape and — because breakdown entries are name-keyed —
  // prints the whole piece's total (160) against a line that reads 80.
  // A strength block that ends on a max set is the same list of board lines — the written sets,
  // then the max — whether the AI wrote it flat or as a "4 sets" section and a "5th max" section.
  // Only the flat spelling used to reach the max-set rows; the sectioned one fell through to
  // name-keyed rows, which stamped "Max" on both lines and printed the max twice (VOLT, 2026-10-08).
  const endsOnMaxSet = isStrength && (exercise.sets?.some((set) => set.isMax) ?? false);
  const isFlatOccurrenceList = !hasStations
    && (!exercise.sections?.length || isSinglePassSection(exercise) || endsOnMaxSet)
    && hasIntraRoundRepeat(prescribedMovements);
  const rows = isStrengthBlocks
    ? buildStrengthBlockRows(exercise, movements)
    : templateTiers
    ? buildPerMovementLadderRows(exercise, movements, templateTiers)
    : isFlatOccurrenceList
    ? buildSequentialMovementRows(prescribedMovements, movements, {
        maxSet: exercise.sets?.find((set) => set.isMax),
        writtenSetReps: exercise.sets?.some((set) => set.isMax)
          ? exercise.sets.reduce((sum, set) => sum + (set.isMax ? 0 : (set.actualReps ?? 0)), 0)
          : undefined,
        writtenSetRepsEach: exercise.sets?.some((set) => set.isMax)
          ? exercise.sets.filter((set) => !set.isMax).map((set) => set.actualReps ?? 0)
          : undefined,
        writtenSetWeights: exercise.sets?.some((set) => set.isMax)
          ? exercise.sets.filter((set) => !set.isMax).map((set) => set.weight ?? 0)
          : undefined,
        repeatCount: rowRepeatCount,
        // Each row IS one occurrence, so the per-movement occurrence counts must not double as
        // a repeat multiplier — that would re-apply the ×2 this list already spells out.
        movementRepeatCounts: exercise.sections?.length ? undefined : movementRepeatCounts,
        isStrength,
        statesOwnReps: strengthRowsStateOwnReps,
        descLadderScheme: descSchemeGlobal,
        partnerSplit: splitInfo?.split,
        teamSize,
      })
    : orderedMovements.map((movement): ArtifactRow => {
        const key = boardLineOfTotal(movement).toLowerCase();
        const stationLabel = stationLabelMap[key];

        if (hasStations) {
          const prescReps = prescribedRepsMap[key];
          const prescCals = prescribedCalsMap[key];
          const prescDist = prescribedDistMap[key];
          const prescTime = prescribedTimeMap[key];
          // isMaxReps is stamped by the post-processor on save (logging writes the athlete's
          // per-round reps into movement.reps, so "no prescribed value" alone stops being a
          // reliable signal after save). The absence check remains for docs saved before the
          // stamp existed. A prescribed timed hold ("45s Plank") is a fixed prescription, never
          // a max-effort movement.
          const isMaxMovement = !(prescTime && prescTime > 0)
            && (Boolean(prescribedMaxMap[key])
              || (!(prescDist && prescDist > 0) && !(prescCals && prescCals > 0) && !(prescReps && prescReps > 0)
                // A range or a pair ("10-12", "12/9") is a count the board wrote, never a max.
                && !/\d/.test(prescribedRepsDisplayMap[key] ?? '')));
          const wUnit = movement.unit === 'lb' ? 'lb' : 'kg';
          const displayName = movement.name.replace(/\bDbs?\b/g, (token) => token.toUpperCase());
          const totalR = movement.totalReps || 0;
          const totalC = movement.totalCalories || 0;
          const totalD = movement.totalDistance || 0;
          const totalT = movement.totalTime || 0;

          let fullLine: string;
          let rxLoadTag: string | undefined;
          let totalNote: string | undefined;
          // The two loads a weighted station row carries, kept apart on purpose: what the coach
          // wrote, and what the athlete lifted. They go in different columns.
          let boardLoad: string | undefined;
          let loggedLoad: string | undefined;

          if (isMaxMovement) {
            // Max-effort movement: the prescription is just "Max <movement>"; the Rx load rides
            // along as a quiet tag and the logged aggregate is the row's value.
            fullLine = `Max ${displayName}`;
            rxLoadTag = prescribedRxLabelMap[key]
              || ((movement.weight || 0) > 0 ? `${movement.weight}${wUnit}` : undefined);
            // In the unit the athlete EARNED it in — a bike told to go for max calories scores
            // "40 cal", never "40 reps". The parse records which quantity slot said "max"; older
            // docs fall back to inputType (see getMaxMetric).
            const prescribedMov = prescribedMovements.find((m) => m.name.toLowerCase() === key);
            const metric: MaxMetric = totalD > 0 ? 'distance'
              : totalC > 0 ? 'calories'
              : prescribedMov ? getMaxMetric(prescribedMov)
              : 'reps';
            const earnedTotal = totalD > 0 ? totalD : totalC > 0 ? totalC : totalR;
            if (earnedTotal > 0) {
              // A station done five times states a TALLY, not a sentence: "5 × 11 cal" is the
              // round count and what one round cost, in the same shape a board writes a set
              // scheme. One number alone can't say which it is — the header's "5 rds" makes the
              // same "6" readable as a round and as a total.
              //
              // The sum is deliberately left for the reader to make. "11 cal / round · 55 cal
              // total" printed it a second time, in a row sitting right above the hero that
              // already IS that number, and the string was long enough to squeeze the movement
              // name into a three-line stack and push its own tail off the edge of the card.
              const visits = getStationVisits(stationLabel);
              const perVisit = visits && visits > 1 && earnedTotal % visits === 0
                ? earnedTotal / visits
                : undefined;
              totalNote = perVisit
                ? `${visits} × ${formatMaxMetricValue(perVisit, metric)}`
                : formatMaxMetricValue(earnedTotal, metric);
            } else {
              totalNote = undefined;
            }
          } else {
            // Fixed prescription: one line as the athlete would read it off the whiteboard
            // ("200m Run", "50 Double Under / 80 Singles"). The ST. header shows how many times
            // it ran; the total across all visits rides alongside when it adds information beyond
            // the per-round quantity (i.e. the station was done more than once).
            const qty = prescTime && prescTime > 0 ? formatHoldDuration(prescTime)
              : prescDist && prescDist > 0 ? formatStationDistance(prescDist)
              : prescCals && prescCals > 0 ? `${prescribedCalsDisplayMap[key] ?? prescCals} cal`
              : prescribedRepsDisplayMap[key] ?? `${prescReps}`;
            const altSuffix = formatMovementAlternativeSuffix({
              name: displayName,
              reps: prescReps,
              calories: prescCals,
              distance: prescDist,
              alternative: prescribedAltMap[key],
            });
            // The prescription line states the BOARD and only the board. What the athlete put on
            // the bar goes in the right-hand column — splicing it into the coach's sentence is
            // the same conflation the save path used to make, one layer up: the line came out
            // "8-10 Deadlift @ 90kg", asserting as prescription a weight nobody prescribed, on a
            // board that plainly reads "@60/85kg". The scaled pair prints in the coach's own
            // order (see prescribedRxLabelMap), so a board writing 60/85 shows 60/85.
            boardLoad = prescribedRxLabelMap[key];
            loggedLoad = (movement.weight || 0) > 0 ? `${movement.weight}${wUnit}` : undefined;
            fullLine = `${qty} ${displayName}${altSuffix}${boardLoad ? ` @ ${boardLoad}` : ''}`;
            totalNote = totalR > (prescReps || 0) ? `${totalR} total`
              : totalC > (prescCals || 0) ? `${totalC} cal total`
              : totalD > (prescDist || 0) ? `${formatStationDistance(totalD)} total`
              : totalT > (prescTime || 0) ? `${formatHoldDuration(totalT)} total`
              : undefined;
          }

          // Station rows always carry the COMPLETE display line in primary (the poster line
          // converter renders it verbatim and never re-appends the name). The station letter
          // renders as the ST. header block above, via roundLabel on the station's first row.
          const base: ArtifactRow = {
            primary: fullLine,
            name: displayName,
            subNote: rxLoadTag,
            totalNote,
            accent: isMaxMovement ? 'yellow' : (movement.color || 'magenta'),
            stationRow: true,
            // The athlete's own load, beside the board's. Suppressed when there is nothing to
            // say — no logged weight, or a logged weight IDENTICAL to the board's, where a
            // second copy is noise rather than news. That equality case is also every doc saved
            // before the prescription was protected: the save had overwritten rxWeights with the
            // entry, so both columns would print the same number.
            ...(loggedLoad && loggedLoad !== boardLoad
              ? { mineOverride: loggedLoad }
              : { suppressMine: true }),
          };
          if (stationLabel) {
            return { ...base, roundLabel: stationLabel.toUpperCase() };
          }
          return base;
        }

        const parsedMovement = exercise.movements?.find((candidate) => boardLineName(candidate).toLowerCase() === key)
          ?? exercise.movements?.find((candidate) => {
            const name = candidate.name.toLowerCase();
            return name === movement.name.toLowerCase() || name === movement.originalMovement?.toLowerCase();
          });
        // A swapped line's quantities describe the swap only when the line records it (the save
        // stores the ridden 900 m on it). A doc saved before that still holds the BOARD's run on
        // the line — "200m" — which belongs to the movement that wasn't done, so that row reads
        // nothing from the prescription and states what was logged.
        const pk = movement.wasSubstituted && parsedMovement?.substitution == null ? movement.name.toLowerCase() : key;
        const prescribed = {
          reps: prescribedRepsMap[pk],
          // The board's words are about the board's movement: a swap that recorded its own count says that.
          repsDisplay: parsedMovement?.substitution && parsedMovement.reps ? undefined : prescribedRepsDisplayMap[pk],
          inCalories: !movement.wasSubstituted && parsedMovement?.unit === 'cal',
          distance: prescribedDistMap[pk],
          calories: prescribedCalsMap[pk],
          time: prescribedTimeMap[pk],
          weight: prescribedWeightMap[pk],
          implementCount: prescribedImplementMap[pk],
          relay: parsedMovement?.relay,
          alternative: prescribedAltMap[pk],
        };

        // A buy-in or cash-out (the AI's role) is done ONCE: never "x rounds", and its block says
        // what it is, so the name goes back to being the movement's name.
        const structuralRole = parsedMovement ? movementStructuralRole(parsedMovement) : 'rounds';
        const onceOnly = structuralRole === 'rounds' ? undefined : structuralRole;
        const displayName = parsedMovement
          ? getMovementDisplayNameFromContext(parsedMovement, `${exercise.name || ''} ${exercise.prescription || ''} ${rawText || ''}`)
          : movement.name;
        const timesDone = onceOnly ? 1
          : rotation?.rounds ?? movementRepeatCounts?.get(movement.originalMovement?.toLowerCase() || movement.name.toLowerCase()) ?? rowRepeatCount;
        const row = buildCelebrationMovementRow({
          movementName: onceOnly ? stripMovementRolePrefix(displayName) : displayName,
          prescribed,
          actual: movement,
          repeatCount: timesDone,
          // A pair's saved total is one athlete's share, not what a round of the board's work was.
          range: parsedMovement && !splitInfo
            ? ownRange(exercise, parsedMovement, movement.totalReps || movement.totalCalories, timesDone)
            : undefined,
          swap: parsedMovement && swapFacts(movement, parsedMovement),
          nest: parsedMovement && !onceOnly ? boardNest(parsedMovement) : undefined,
          isStrength,
          statesOwnReps: strengthRowsStateOwnReps,
          partnerSplit: splitInfo?.split,
          teamSize,
          together: movement.together ?? parsedMovement?.together,
          // A max-effort test ("test your max unbroken toes to bar") has no prescribed count by
          // definition — the logged reps ARE the score, so the row must say Max, not print the
          // athlete's own number back as if the coach had written it.
          // Two ways to know, and the first one OUTRANKS the quantity guard below.
          //
          // `maxMetric` names the slot the board left open, and the parser sets it only when the
          // model wrote the literal "max" there — so a number in that slot cannot be the coach's.
          // It is our own save-time bake, and the guard must not let it veto the stamp. This is
          // exactly how "➔ Max Sit-up" came to print as "20 Sit-ups": the athlete's 20 was baked
          // into `reps`, the guard saw a prescribed count, and the row stated it as the board's.
          //
          // Without a named slot the stamp proves nothing about a count sitting beside it, so the
          // guard stands: "4 Strict Chin Up" is stamped max AND prescribes 4, and printing "Max"
          // over that would throw away a number the coach did write.
          isMaxEffort: (parsedMovement?.isMaxReps === true && parsedMovement.maxMetric != null)
            || (
              Boolean(prescribedMaxMap[key])
              && !(prescribed.reps && prescribed.reps > 0)
              && !(prescribed.distance && prescribed.distance > 0)
              && !(prescribed.calories && prescribed.calories > 0)
              && !(prescribed.time && prescribed.time > 0)
            ),
        });

        if (descSchemeGlobal && !prescribed.distance && !prescribed.calories) {
          const isLadderMov = prescribed.reps != null && descSchemeGlobal.includes(prescribed.reps);
          const movWeight = movement.weight ?? prescribed.weight;
          const wUnit = movement.unit === 'lb' ? 'LB' : 'KG';
          const isWeighted = (movWeight ?? 0) > 0;
          if (isWeighted) {
            row.primary = `@${movWeight}${wUnit}`;
          } else if (movement.totalReps) {
            row.primary = `${movement.totalReps}`;
          }
          if (isLadderMov) {
            const schemeTotal = descSchemeGlobal.slice(0, descSchemeCompleted).reduce((s, n) => s + n, 0);
            row.subNote = `${schemeTotal} total`;
          }
        }

        if (onceOnly) row.onceOnly = onceOnly;
        if (rotation && parsedMovement) {
          row.stationNumber = prescribedMovements.indexOf(parsedMovement) + 1;
          row.rxLoad = movement.wasSubstituted ? undefined : sectionRxLoad(exercise, parsedMovement);
          if (!row.totalNote && (movement.totalTime ?? 0) > (parsedMovement.time ?? 0)) {
            row.totalNote = `${formatCadenceClock(movement.totalTime!)} total`;
          }
        }
        return row;
      });

  if (shouldLogCelebrationDebug()) {
    console.warn('[CelebrationDebug:v20260503-page-artifact]', {
      path: 'buildPageArtifactSections',
      exercise: { name: exercise.name, prescription: exercise.prescription, rounds: exercise.rounds },
      isStrength,
      repeatCount,
      blueprint,
      rows,
    });
  }

  // IGYG language alone doesn't make a partner page — the split must be confirmed (pair-paced
  // pieces can carry "I go you go" phrasing while being solo work).
  const exerciseOnlyIsIGYG = !!splitInfo && (rawText ? /\b(?:i\s*go\s*you\s*go|igug|igyg)\b/i.test(rawText) : false);
  const sectionEyebrow = isRelaySection ? 'RELAY' : exerciseOnlyIsIGYG ? 'PARTNER AMRAP' : 'WOD';

  // The SWAP pacer line is structure, not part of the round — render it after the round's own
  // movements regardless of breakdown ordering.
  const swapLast = rows.some((r) => r.roundLabel === 'SWAP' && !r.stationRow)
    ? [...rows.filter((r) => r.roundLabel !== 'SWAP'), ...rows.filter((r) => r.roundLabel === 'SWAP')]
    : rows;

  // Barbell complex ("1 Power Clean + 1 Hang Power Clean"): the sub-lifts are ONE unbroken set on
  // one bar, so collapse their rows into a single line that mirrors the board's "+"-joined
  // notation. Keep the first row's shape (shared weight, mineKey) — only the name changes — so the
  // skin renders it exactly like any strength movement row.
  // Whether the part IS one complex is the same question the hero story asks, so it gets the same
  // answer (detectBarbellComplex: every movement on the bar). Asking only `exercise.complex` here
  // joined a 300 cal Echo Bike onto a 40kg barbell line — the bike's "300cal" printed where the
  // bar's weight belonged, and the replay drew one figure for two movements (2026-11-27).
  // The joined name states every lift's own count, so the line never leads with one row's count:
  // a strength row leads with the bar's load ("40KG"); a conditioning row leads with its reps,
  // which the name already says (its load rides in loadNote).
  const isOneComplex = detectBarbellComplex(movements, 1, exercise.complex === true) != null;
  const complexCollapsed = (isOneComplex && swapLast.length >= 2 && swapLast.every((r) => !r.stationRow && r.roundLabel == null))
    ? [{
        ...swapLast[0],
        primary: isStrength ? swapLast[0].primary : '',
        name: prescribedMovements
          .map((m) => {
            const rep = m.reps ?? prescribedRepsMap[m.name.toLowerCase()];
            const nm = getMovementDisplayNameFromContext(m, `${exercise.name || ''} ${exercise.prescription || ''} ${rawText || ''}`, true);
            return [rep != null ? `${rep}` : null, nm].filter(Boolean).join(' ');
          })
          .join(' + '),
        totalNote: undefined,
      }]
    : swapLast;

  // Done once, before or after the rounds: each its own block, so the poster tells the story in
  // order — buy-in, then the rounds, then the cash-out — and nothing reads as part of every round.
  const onceOnlyBlock = (role: 'buy_in' | 'cash_out'): ArtifactSection[] => {
    const blockRows = complexCollapsed.filter((r) => r.onceOnly === role);
    return blockRows.length > 0
      ? [{ title: role === 'buy_in' ? 'BUY-IN' : 'CASH-OUT', rows: blockRows, hiddenCount: 0, isPartnerConfirmed: !!splitInfo }]
      : [];
  };
  // Sets done before the clock starts (or after it stops) stand on their own side of its heading.
  const bodyRows = complexCollapsed.filter((r) => !r.onceOnly);
  const clockStarts = bodyRows.findIndex((r) => !r.offClock);
  const clockStops = bodyRows.length - [...bodyRows].reverse().findIndex((r) => !r.offClock);
  const offClockBlock = (blockRows: ArtifactRow[]): ArtifactSection[] => (blockRows.length > 0
    ? [{ title: exercise.name, rows: blockRows, hiddenCount: 0, isPartnerConfirmed: !!splitInfo }]
    : []);
  return [...onceOnlyBlock('buy_in'), ...offClockBlock(bodyRows.slice(0, Math.max(clockStarts, 0))), {
    eyebrow: sectionEyebrow,
    title: exercise.name,
    // A rotation's rounds are drawn big ("6×") and its clock is the line under the title.
    blueprint: rotation ? undefined : blueprint,
    ...(rotation ? { repeat: rotation.rounds } : {}),
    structureNote,
    rows: clockStarts < 0 ? bodyRows : bodyRows.slice(clockStarts, clockStops),
    hiddenCount: 0,
    ...((descSchemeGlobal || strengthBubbleScheme) && {
      descLadderScheme: descSchemeGlobal ?? strengthBubbleScheme,
      descLadderCompleted: descSchemeCompleted ?? strengthBubbleScheme?.length,
    }),
    roundLedger,
    isPartnerConfirmed: !!splitInfo,
  }, ...offClockBlock(clockStarts < 0 ? [] : bodyRows.slice(clockStops)), ...onceOnlyBlock('cash_out')];
}

// ─── Hero result ──────────────────────────────────────────────────────────────

// Forward-declare internal builders used by computeHeroResult
function isStrengthExercise(ex: Exercise): boolean {
  if (ex.type === 'strength') return true;
  if (ex.movements && ex.movements.length > 0) return false;
  return false;
}

function findMetconExercise(exercises: Exercise[]): Exercise {
  if (exercises.length === 0) return { id: '', name: '', type: 'wod', prescription: '', sets: [] };
  if (exercises.length === 1) return exercises[0];
  const metcon = exercises.find((ex) => !isStrengthExercise(ex));
  return metcon ?? exercises[0];
}

function formatRepScheme(repsPerSet?: number[]): string | undefined {
  return repsPerSet && repsPerSet.length > 1 ? repsPerSet.join('-') : undefined;
}

function buildAccomplishmentStory(movements: MovementTotal[]): string | undefined {
  if (!movements || movements.length === 0) return undefined;
  const parts: string[] = [];
  for (const m of movements) {
    const name = m.name
      .replace(/Toes[- ]to[- ]Bar/i, 'TTB')
      .replace(/Chest[- ]to[- ]Bar/i, 'C2B')
      .replace(/Handstand Push[- ]?Ups?/i, 'HSPU')
      .replace(/Muscle[- ]?Ups?/i, 'MU')
      .replace(/Double[- ]?Unders?/i, 'DU');
    if (m.totalCalories && m.totalCalories > 0) parts.push(`${m.totalCalories} ${name.toLowerCase()} cals`);
    else if (m.totalDistance && m.totalDistance > 0) {
      const dist = m.totalDistance >= 1000 ? `${(m.totalDistance / 1000).toFixed(1)}km` : `${Math.round(m.totalDistance)}m`;
      parts.push(`${dist} ${name.toLowerCase()}`);
    } else if (m.totalReps && m.totalReps > 0) parts.push(`${m.totalReps} ${name.toLowerCase()}`);
  }
  return parts.length === 0 ? undefined : parts.join(' · ');
}

function buildStoryMovements(
  movements: MovementTotal[],
  rounds: number,
  teamSize?: number,
  repsPerSet?: number[],
  isComplex = false,
): StoryMovementLine[] | undefined {
  if (!movements || movements.length === 0) return undefined;
  const lines: StoryMovementLine[] = [];
  const isPartner = teamSize && teamSize > 1;
  const factor = isPartner ? teamSize : 1;

  const complex = detectBarbellComplex(movements, rounds, isComplex);
  if (complex) {
    lines.push({ perRound: '', name: '', total: '', sectionHeader: complex.complexName.toUpperCase(), sectionColor: 'yellow' });
    const roundsLabel = complex.totalRounds > 1 ? `${complex.totalRounds} ROUNDS` : '';
    lines.push({ perRound: complex.repsPerRound === 1 ? '1 COMPLEX' : `${complex.repsPerRound}× COMPLEX`, name: '', total: roundsLabel, color: 'yellow', weight: complex.weight, unit: complex.unit });
    return lines;
  }

  for (const m of movements) {
    const name = m.name;
    const color = m.color;
    const unit = m.unit === 'lb' ? 'lb' : 'kg';

    if (m.weightProgression && m.weightProgression.length > 0) {
      lines.push({ perRound: '', name, total: '', color, weightProgression: m.weightProgression, unit, implementCount: m.implementCount });
      continue;
    }

    if (m.weight && m.weight > 0 && !m.totalReps && !m.totalCalories && !m.totalDistance) {
      lines.push({ perRound: `${m.weight}`, name, total: '', color: color ?? 'yellow', weight: m.weight, unit, implementCount: m.implementCount });
      continue;
    }

    const wasSubstituted = m.wasSubstituted || false;
    const originalMovement = m.originalMovement;
    const substitutionType = m.substitutionType;
    const movFactor = m.together ? 1 : factor;
    const showPartnerNote = isPartner && !m.together;

    let substitutedPerRound: string | undefined;
    if (wasSubstituted) {
      const subDistPerRound = m.distancePerRep ?? (m.totalDistance && rounds > 1 ? Math.round(m.totalDistance / rounds) : m.totalDistance);
      const subCalsPerRound = m.totalCalories && rounds > 1 ? Math.round(m.totalCalories / rounds) : m.totalCalories;
      if (subDistPerRound && subDistPerRound > 0) {
        substitutedPerRound = subDistPerRound >= 1000 ? `${(subDistPerRound / 1000).toFixed(1)}km` : `${subDistPerRound}m`;
      } else if (subCalsPerRound && subCalsPerRound > 0) {
        substitutedPerRound = `${subCalsPerRound} cal`;
      }
    }

    if (m.totalCalories && m.totalCalories > 0) {
      const workoutTotal = Math.round(m.totalCalories * movFactor);
      const personal = m.totalCalories;
      const perRound = rounds > 1 ? `${Math.round(workoutTotal / rounds)} cal` : `${workoutTotal} cal`;
      const total = rounds > 1 ? `${workoutTotal} cal total` : '';
      const partnerNote = showPartnerNote ? `your part ${personal} cal` : undefined;
      lines.push({ perRound, name, total, color: color ?? 'magenta', partnerNote, wasSubstituted, originalMovement, substitutionType, substitutedPerRound });
    } else if (m.totalDistance && m.totalDistance > 0) {
      const workoutTotalDist = Math.round(m.totalDistance * movFactor);
      const personalDist = m.totalDistance;
      const fmtWorkoutTotal = workoutTotalDist >= 1000 ? `${(workoutTotalDist / 1000).toFixed(1)}km` : `${workoutTotalDist}m`;
      const perDist = rounds > 1 && m.distancePerRep
        ? (m.distancePerRep >= 1000 ? `${(m.distancePerRep / 1000).toFixed(1)}km` : `${Math.round(m.distancePerRep)}m`)
        : fmtWorkoutTotal;
      const total = rounds > 1 ? `${fmtWorkoutTotal} total` : '';
      let partnerNote: string | undefined;
      if (showPartnerNote) {
        partnerNote = `your part ${personalDist >= 1000 ? `${(personalDist / 1000).toFixed(1)}km` : `${personalDist}m`}`;
      }
      lines.push({ perRound: perDist, name, total, color: color ?? 'magenta', partnerNote, wasSubstituted, originalMovement, substitutionType, substitutedPerRound });
    } else if (m.totalReps && m.totalReps > 0) {
      const workoutTotalReps = Math.round(m.totalReps * movFactor);
      const personalReps = m.totalReps;
      const repScheme = formatRepScheme(repsPerSet);
      const perRound = repScheme ?? (rounds > 1 ? `${Math.round(workoutTotalReps / rounds)}` : `${workoutTotalReps}`);
      const total = (rounds > 1 || repScheme) ? `${workoutTotalReps} total` : '';
      const isBodyweight = isBwVolumeMovement(name);
      const partnerNote = showPartnerNote ? `your part ${personalReps}` : undefined;
      lines.push({ perRound, name, total, color: color ?? 'magenta', weight: m.weight, unit: !isBodyweight ? unit : undefined, implementCount: m.implementCount, partnerNote, wasSubstituted, originalMovement, substitutionType, substitutedPerRound });
    }
  }

  return lines.length > 0 ? lines : undefined;
}

function buildSectionedStoryMovements(
  sections: ParsedSection[],
  movements: MovementTotal[],
  teamSize?: number,
  exerciseIndex?: number,
): StoryMovementLine[] | undefined {
  if (!sections || sections.length <= 1) return undefined;
  const lines: StoryMovementLine[] = [];

  for (const section of sections) {
    const rounds = section.rounds ?? 1;
    const isPartnerSection = teamSize && teamSize > 1;
    const isIGUG = isPartnerSection && section.sectionType === 'rounds' && rounds > 1;
    const personalRounds = isIGUG ? Math.round(rounds / (teamSize as number)) : rounds;
    // Work done once is headed only by a name the board gave it; it is not a round.
    const headerLabel = section.sectionType === 'once' ? (formatPartLabel(section) || undefined)
      : section.sectionType === 'buy_in' ? 'BUY-IN'
      : section.sectionType === 'cash_out' ? 'CASH-OUT'
      : isIGUG ? `×${rounds} ROUNDS (${personalRounds} each)`
      : `×${rounds} ROUNDS`;

    if (headerLabel) lines.push({ perRound: '', name: '', total: '', sectionHeader: headerLabel });

    for (const mov of section.movements) {
      const actual = findMovementTotal(movements, mov.name, exerciseIndex);
      const name = actual?.wasSubstituted ? actual.name : mov.name;
      const unit = actual?.unit === 'lb' ? 'lb' : 'kg';
      const color = actual?.color;

      if (actual?.weightProgression && actual.weightProgression.length > 0) {
        lines.push({ perRound: '', name, total: '', color, weightProgression: actual.weightProgression, unit, implementCount: actual.implementCount });
        continue;
      }

      const isPartner = teamSize && teamSize > 1;
      const isTogether = mov.together || actual?.together;
      const rxW = mov.rxWeights?.male || mov.rxWeights?.female;
      const isBodyweight = isBwVolumeMovement(name);
      const wasSubstituted = actual?.wasSubstituted || false;
      const originalMovement = actual?.originalMovement;
      const substitutionType = actual?.substitutionType;

      let substitutedPerRound: string | undefined;
      if (wasSubstituted && actual) {
        // Only the saved occurrence can supply its substituted quantity.
        const subDist = mov.substitution ? (mov.distance ?? 0) : 0;
        const subCals = mov.substitution ? (mov.calories ?? 0) : 0;
        if (subDist > 0) {
          substitutedPerRound = subDist >= 1000 ? `${(subDist / 1000).toFixed(1)}km` : `${subDist}m`;
        } else if (subCals > 0) {
          substitutedPerRound = `${subCals} cal`;
        }
      }

      if (mov.calories && mov.calories > 0) {
        const totalCal = mov.calories;
        const personalCal = (!isIGUG && isPartner && !isTogether) ? Math.round(totalCal / (teamSize as number)) : totalCal;
        const partnerNote = isPartner && !isIGUG ? (isTogether ? 'together' : `your part ${personalCal} cal`) : undefined;
        const totalCalLine = rounds > 1 ? `${totalCal * personalRounds} cal total` : '';
        lines.push({ perRound: `${totalCal} cal`, name, total: totalCalLine, color: color ?? 'magenta', partnerNote, wasSubstituted, originalMovement, substitutionType, substitutedPerRound });
      } else if (mov.distance && mov.distance > 0) {
        const totalDist = mov.distance;
        const personalDist = (!isIGUG && isPartner && !isTogether) ? Math.round(totalDist / (teamSize as number)) : totalDist;
        const fmtTotal = totalDist >= 1000 ? `${(totalDist / 1000).toFixed(1)}km` : `${totalDist}m`;
        const fmtPersonal = personalDist >= 1000 ? `${(personalDist / 1000).toFixed(1)}km` : `${personalDist}m`;
        const partnerNote = isPartner && !isIGUG ? (isTogether ? 'together' : `your part ${fmtPersonal}`) : undefined;
        const distPersonalTotal = totalDist * personalRounds;
        const totalLine = rounds > 1 ? (distPersonalTotal >= 1000 ? `${(distPersonalTotal / 1000).toFixed(1)}km total` : `${distPersonalTotal}m total`) : '';
        lines.push({ perRound: fmtTotal, name, total: totalLine, color: color ?? 'magenta', partnerNote, wasSubstituted, originalMovement, substitutionType, substitutedPerRound });
      } else if (mov.reps && mov.reps > 0) {
        const totalReps = mov.reps;
        const personalRepsDisplay = (!isIGUG && isPartner && !isTogether) ? Math.round(totalReps / (teamSize as number)) : totalReps;
        const partnerNote = isPartner && !isIGUG ? (isTogether ? 'together' : `your part ${personalRepsDisplay}`) : undefined;
        // A story line's weight is the EFFECTIVE one, as the breakdown keeps it (both bells of a
        // pair); the poster prints it per implement, so the pair count rides with it. The board's Rx
        // is per implement, so it is made effective the same way.
        const implementCount = actual?.implementCount ?? mov.implementCount ?? 1;
        const weight = actual?.weight ?? (rxW ? rxW * implementCount : undefined);
        lines.push({ perRound: `${totalReps}`, name, total: rounds > 1 ? `${totalReps * personalRounds} total` : '', color: color ?? 'magenta', weight, unit: !isBodyweight ? unit : undefined, ...(implementCount > 1 ? { implementCount } : {}), partnerNote, wasSubstituted, originalMovement, substitutionType, substitutedPerRound });
      }
    }
  }

  return lines.length > 0 ? lines : undefined;
}


function formatSegmentForExercise(ex: Exercise, globalFormat: string | undefined): string {
  const rx = normalizeIntervalNotation((ex.name || '') + ' ' + (ex.prescription || '')).toLowerCase();
  const hasAmrap = /amrap/i.test(rx);
  const hasEmom = /every\s+\d+:\d+|e\d+mom|emom/i.test(rx);
  if (hasAmrap && hasEmom) {
    const intervalMatch = rx.match(/every\s+(\d+):(\d+)\s*(?:min(?:ute)?s?)?\s*[x×]\s*(\d+)/i);
    if (intervalMatch) { const mins = parseInt(intervalMatch[1], 10); const sets = parseInt(intervalMatch[3], 10); return `${sets} × ${mins}:${intervalMatch[2]} AMRAP`; }
    return 'AMRAP Intervals';
  }
  if (hasAmrap) {
    // mm:ss-aware: "[03:00 min AMRAP …]" must read as 3 min, not the "00" of a bare \d+ capture.
    const capMatch = rx.match(/(\d+)(?::(\d{2}))?\s*min(?:ute)?s?\s*amrap/i) || rx.match(/amrap\s*:?\s*(\d{1,2})(?!\d|m)/i);
    const mins = capMatch ? parseInt(capMatch[1], 10) : 0;
    const secs = capMatch?.[2] ? parseInt(capMatch[2], 10) : 0;
    if (mins > 0 && secs > 0) return `${mins}:${capMatch![2]} min AMRAP`;
    return mins > 0 ? `${mins} min AMRAP` : 'AMRAP';
  }
  if (hasEmom) {
    const intervalMatch = rx.match(/every\s+(\d+):(\d+)\s*(?:min(?:ute)?s?)?\s*[x×]\s*(\d+)/i);
    if (intervalMatch) { const mins = parseInt(intervalMatch[1], 10); const secs = parseInt(intervalMatch[2], 10); const sets = parseInt(intervalMatch[3], 10); const interval = secs > 0 ? `${mins}:${intervalMatch[2]}` : `${mins}`; return `E${interval}MOM × ${sets}`; }
    const capMatch = rx.match(/emom\s+(\d+)/i) || rx.match(/(\d+)\s*(?:min(?:ute)?s?)?\s*emom/i);
    const mins = capMatch ? parseInt(capMatch[1], 10) : 0;
    return mins > 0 ? `${mins} min EMOM` : 'EMOM';
  }
  if (/for\s*time|rft|\d+\s*rounds?\s*for\s*time/i.test(rx)) {
    const rounds = ex.rounds;
    if (rounds && rounds > 1) return `${rounds} RFT`;
    const roundMatch = rx.match(/(\d+)\s*(?:rounds?\s*(?:for\s*time)?|rft)/i);
    const r = roundMatch ? parseInt(roundMatch[1], 10) : 0;
    return r > 1 ? `${r} RFT` : 'For Time';
  }
  if (ex.type === 'strength' || /\d+x\d+|\d+\s*sets?\s*of/i.test(rx)) return 'Strength';
  if (/intervals?/i.test(rx)) { const sets = ex.sets?.length || ex.rounds || 0; return sets > 0 ? `${sets} Sets` : 'Intervals'; }
  const globalLabels: Record<string, string> = { for_time: 'For Time', amrap: 'AMRAP', amrap_intervals: 'AMRAP', emom: 'EMOM', intervals: 'Intervals', strength: 'Strength', tabata: 'Tabata' };
  return globalLabels[globalFormat || ''] || 'WOD';
}

function buildFormatLine(format: string | undefined, exercises: Exercise[], _durationMinutes: number, _timeCap?: number, teamSize?: number): string | undefined {
  const formatLabels: Record<string, string> = { for_time: 'For Time', amrap: 'AMRAP', amrap_intervals: 'AMRAP', emom: 'EMOM', intervals: 'Intervals', strength: 'Strength', tabata: 'Tabata' };
  if (!format) return undefined;
  const partnerSuffix = teamSize && teamSize > 1 ? (teamSize === 2 ? ' · In Pairs' : ` · Team of ${teamSize}`) : '';
  if (exercises.length > 1 && format !== 'amrap_intervals') {
    const segments = exercises.map((ex) => formatSegmentForExercise(ex, format));
    const deduped = segments.filter((seg, i) => i === 0 || seg !== segments[i - 1]);
    return deduped.join(' + ') + partnerSuffix;
  }
  const label = formatLabels[format] || format.replace(/_/g, ' ');
  let base = label;
  // Every branch below only overrides `base` with STRUCTURE detail the FormatTag pill can't
  // carry (cadence, rounds, duration) — never the format word itself, which the pill already
  // shows. A branch that can't add real structure returns undefined so posterData.ts's own
  // (single, correct) per-format line is used instead of a second copy of the bare word.
  if (format === 'amrap_intervals') {
    // Multi-part sessions save the interval AMRAP as ONE exercise among sibling parts —
    // the structure must come from that exercise, never from counting session parts
    // (which rendered "2 INTERVALS" for a strength + 4×3:00-AMRAP session).
    const ex = exercises.find((e) => /amrap/i.test(`${e.name} ${e.prescription || ''}`)) ?? exercises[0];
    // The scheme in the one notation the whole card uses — rest clock included, which the old
    // "4 × 2 MIN" dropped entirely, leaving the poster to claim eight unbroken minutes of work.
    const schemeLine = buildIntervalSchemeLine(ex);
    if (schemeLine) base = schemeLine.toUpperCase();
    else {
      // Unknown interval length: a dangling "2 ×" reads as a typo — state the
      // interval count in full instead (the AMRAP word lives on the format pill).
      const timingText = `${ex?.rawText || ''} ${ex?.name || ''} ${ex?.prescription || ''}`.replace(/(\d+)\.(\d{2})/g, '$1:$2');
      const count = ex?.intervalCount ?? parsePrescribedIntervalCount(timingText) ?? 0;
      if (count > 0) base = `${count} INTERVALS`;
      else return undefined;
    }
  } else if (format === 'amrap') {
    return undefined;
  } else if (format === 'emom' || format === 'intervals') {
    const ex = exercises[0];
    // The clock in the card's one notation (buildIntervalSchemeLine), read from the AI's own clock
    // fields: "10 × EVERY 1:00" only when a new round starts each window, "0:30 ON / 0:15 OFF × 6"
    // when the board rests between. These two formats used to write their own "N × every X",
    // which took the work window for the whole cycle and dropped the rest the AI had read
    // (":30 work / :15 rest × 6" printed "6 × every 0:30"). The count is WINDOWS on the clock —
    // never saved sets or rounds, which count something else.
    const line = buildIntervalSchemeLine(ex, undefined, [], (hasSequentialBlocks(ex) ? sequentialBlockSetCount(ex) : 0) || undefined);
    if (!line) return undefined;
    // A clock the board set no end to, scored by how far the athlete got (the AI's own question),
    // ran until they stopped: "every 1:00" alone read like a finished EMOM ("Death by …", 28 Dec).
    const ranToFailure = ex?.intervalCount == null
      && (ex?.asks ?? []).some((ask) => ask.covers.length === 0 && (ask.type === 'rounds_reps' || ask.type === 'ladder_rung'));
    base = ranToFailure ? `${line} · UNTIL YOU CAN'T` : line;
  } else if (format === 'for_time') {
    const ex = exercises[0];
    // Silent when the piece's own section headers state the round count ("5×" above
    // the movements it governs). Printing it here too put a "5 ROUNDS" line above the workout
    // name, two lines from anything it applied to — which is what made a once-only buy-in look
    // like it repeated five times.
    const rounds = ex?.rounds;
    if (!structureCarriesRoundCount(ex) && rounds && rounds > 1) base = `${rounds} Rounds`;
    else return undefined;
  } else if (format === 'strength') {
    // The strength scheme line ("N SETS") is built once, correctly, in posterData.ts's
    // formatPosterStrengthScheme — returning undefined here lets that be the only source
    // instead of duplicating it with a sets×reps figure that also restates the movement name
    // (already the poster title) a second time.
    return undefined;
  }
  return base + partnerSuffix;
}

function buildLadderStoryMovements(exercise: Exercise, movements: MovementTotal[]): StoryMovementLine[] | undefined {
  if (!movements || movements.length === 0) return undefined;
  const ladderReps = exercise.ladderReps!;
  const ladderStep = exercise.ladderStep!;
  const firstRung = ladderReps[0];
  const lastIdx = ladderStep - 1;
  const lastRung = lastIdx < ladderReps.length
    ? ladderReps[lastIdx]
    : (() => { const step = ladderReps.length >= 2 ? ladderReps[ladderReps.length - 1] - ladderReps[ladderReps.length - 2] : 2; return ladderReps[ladderReps.length - 1] + step * (lastIdx - ladderReps.length + 1); })();

  let expectedLadderSum = 0;
  for (let j = 0; j < ladderStep; j++) {
    if (j < ladderReps.length) { expectedLadderSum += ladderReps[j]; }
    else { const step = ladderReps.length >= 2 ? ladderReps[ladderReps.length - 1] - ladderReps[ladderReps.length - 2] : 2; expectedLadderSum += ladderReps[ladderReps.length - 1] + step * (j - ladderReps.length + 1); }
  }

  const lines: StoryMovementLine[] = [];
  for (const m of movements) {
    const name = m.name;
    const color = m.color;
    const isBodyweight = isBwVolumeMovement(name);
    const unit = m.unit === 'lb' ? 'lb' : 'kg';
    const displayName = m.weight && m.weight > 0 && !isBodyweight ? `${name} @${m.weight}${unit}` : name;
    const totalReps = m.totalReps || 0;
    const isLadderMov = totalReps > 0 && totalReps === expectedLadderSum;
    if (isLadderMov) {
      lines.push({ perRound: `${firstRung}→${lastRung}`, name: displayName, total: `${totalReps} reps total`, color: color ?? 'magenta', weight: m.weight, implementCount: m.implementCount });
    } else {
      const perRound = ladderStep > 0 && totalReps > 0 ? Math.round(totalReps / ladderStep) : totalReps;
      lines.push({ perRound: `${perRound}`, name: displayName, total: ladderStep > 1 && totalReps > 0 ? `×${ladderStep} = ${totalReps}` : '', color: color ?? 'magenta', weight: m.weight, implementCount: m.implementCount });
    }
  }
  return lines.length > 0 ? lines : undefined;
}

/**
 * `savedIndices[i]` is `exercises[i]`'s position in the SAVED workout's exercises[] — the scope
 * the breakdown stamps on every `MovementTotal`. It is not the same as `i` here: this builder is
 * handed the MAIN parts, so a warm-up sibling shifts every position. Getting it wrong is
 * invisible until one lift appears in two parts ("front squat" in the complex and again in the
 * metcon), at which point the scoped lookup misses and both lines print the FIRST part's reps.
 */
function buildMixedStoryMovements(
  exercises: Exercise[],
  movements: MovementTotal[],
  _rawText?: string,
  savedIndices?: readonly number[],
): StoryMovementLine[] | undefined {
  const lines: StoryMovementLine[] = [];
  for (let i = 0; i < exercises.length; i++) {
    const exIdx = savedIndices?.[i] ?? i;
    const ex = exercises[i];
    const rx = normalizeIntervalNotation((ex.name || '') + ' ' + (ex.prescription || '')).toLowerCase();
    const isStrength = ex.type === 'strength';
    const isEmom = /emom|e\d+mom|every\s+\d+:\d+/i.test(rx);
    const isAmrap = /amrap/i.test(rx);
    const isForTime = /for\s*time|rft/i.test(rx);
    const cleanName = ex.name.replace(/^(?:part\s+)?[A-Z][).:\s-]+/i, '').replace(/^(?:STRENGTH|METCON)\s*(?:\([^)]*\))?\s*[-:]\s*/i, '').trim() || ex.name;
    let headerLabel: string;
    let headerColor: 'yellow' | 'magenta' | 'cyan';
    if (isEmom && isAmrap) {
      const intervalMatch = rx.match(/every\s+(\d+):(\d+)\s*(?:min(?:ute)?s?)?\s*[x×]\s*(\d+)/i);
      if (intervalMatch) { const mins = parseInt(intervalMatch[1], 10); const sets = parseInt(intervalMatch[3], 10); headerLabel = `${sets} × ${mins}:${intervalMatch[2]} AMRAP`; }
      else { const rounds = ex.rounds || ex.sets?.length || 0; headerLabel = rounds > 0 ? `${rounds} × AMRAP` : 'AMRAP INTERVALS'; }
      headerColor = 'magenta';
    } else if (isEmom) {
      const intervalMatch = rx.match(/every\s+(\d+):(\d+)\s*(?:min(?:ute)?s?)?\s*[x×]\s*(\d+)/i);
      if (intervalMatch) { const mins = parseInt(intervalMatch[1], 10); const secs = parseInt(intervalMatch[2], 10); const sets = parseInt(intervalMatch[3], 10); const interval = secs > 0 ? `${mins}:${intervalMatch[2]}` : `${mins}`; headerLabel = `E${interval}MOM × ${sets}`; }
      else { const rounds = ex.rounds || ex.sets?.length || 0; headerLabel = rounds > 0 ? `EMOM × ${rounds}` : 'EMOM'; }
      headerColor = 'cyan';
    } else if (isAmrap) { headerLabel = cleanName.toUpperCase(); headerColor = 'magenta'; }
    else if (isForTime) { headerLabel = cleanName.toUpperCase(); headerColor = 'magenta'; }
    else if (isStrength) { const strengthMovName = ex.movements?.[0]?.name || cleanName.replace(/\s*\([^)]*\)\s*/g, '').trim(); headerLabel = `STRENGTH · ${(strengthMovName || cleanName).toUpperCase()}`; headerColor = 'yellow'; }
    else { headerLabel = cleanName.toUpperCase(); headerColor = 'magenta'; }

    lines.push({ perRound: '', name: '', total: '', sectionHeader: headerLabel, sectionColor: headerColor });

    const exMovements = ex.movements || [];
    const rounds = ex.rounds || ex.sets?.length || 1;
    if (exMovements.length > 0) {
      let lastStationLabel: string | undefined;
      for (const mov of exMovements) {
        if (mov.stationLabel && mov.stationLabel !== lastStationLabel) {
          lastStationLabel = mov.stationLabel;
          lines.push({ perRound: '', name: '', total: '', sectionHeader: mov.stationLabel.toUpperCase(), sectionColor: 'magenta' });
        }
        const actual = findMovementTotal(movements, mov.name, exIdx);
        const displayName = actual?.wasSubstituted ? actual.name : mov.name;
        const totalReps = actual?.totalReps;
        const totalCals = actual?.totalCalories;
        const totalDist = actual?.totalDistance;
        const color = actual?.color;
        const unit = actual?.unit === 'lb' ? 'lb' : 'kg';
        const perRoundReps = mov.reps || 0;
        const perRoundCals = mov.calories || 0;
        const perRoundDist = mov.distance || 0;
        const repScheme = formatRepScheme(ex.suggestedRepsPerSet);
        const isBodyweight = isBwVolumeMovement(displayName);
        const weight = actual?.weight ?? (mov.rxWeights?.male || mov.rxWeights?.female);
        let movProgression = actual?.weightProgression;
        if (!movProgression && isStrength && weight && ex.sets && ex.sets.length > 1) {
          const perSetW = ex.sets.map((s) => s.weight).filter((w): w is number => typeof w === 'number' && w > 0);
          if (perSetW.length > 1 && !perSetW.every((w) => w === perSetW[0])) movProgression = perSetW;
        }
        if (movProgression && movProgression.length > 1) {
          const wUnit = actual?.unit === 'lb' ? 'lb' : movementLoadUnit(mov);
          const movTotalReps = totalReps || (perRoundReps > 0 && rounds > 0 ? perRoundReps * rounds : undefined);
          lines.push({ perRound: '', name: displayName, total: '', color: color ?? 'yellow', weightProgression: movProgression, unit: wUnit, strengthTotalReps: movTotalReps && movTotalReps > 0 ? movTotalReps : undefined });
          continue;
        }
        if (perRoundCals > 0 || totalCals) {
          const perVal = perRoundCals || (totalCals ? Math.round(totalCals / rounds) : 0);
          lines.push({ perRound: `${perVal} cal`, name: displayName, total: totalCals ? `${totalCals} cal total` : '', color: color ?? 'magenta' });
        } else if (perRoundDist > 0 || totalDist) {
          const perVal = perRoundDist || (totalDist ? Math.round(totalDist / rounds) : 0);
          const dist = perVal >= 1000 ? `${(perVal / 1000).toFixed(1)}km` : `${perVal}m`;
          lines.push({ perRound: dist, name: displayName, total: totalDist ? (totalDist >= 1000 ? `${(totalDist / 1000).toFixed(1)}km total` : `${totalDist}m total`) : '', color: color ?? 'magenta' });
        } else if (perRoundReps > 0 || totalReps) {
          const perVal = repScheme ?? `${perRoundReps || (totalReps ? Math.round(totalReps / rounds) : 0)}`;
          lines.push({ perRound: perVal, name: displayName, total: totalReps && (rounds > 1 || repScheme) ? `${totalReps} total` : '', color: color ?? 'magenta', weight: !isBodyweight ? weight : undefined, unit: !isBodyweight ? unit : undefined });
        }
      }
    } else {
      const sets = ex.sets || [];
      const perSetWeights: number[] = [];
      for (const set of sets) { if (set.weight && set.weight > 0) perSetWeights.push(set.weight); }
      const hasVarying = perSetWeights.length > 1 && !perSetWeights.every((w) => w === perSetWeights[0]);
      let burnout: { reps: number; weight: number } | undefined;
      const completedSets = sets.filter((s) => s.completed && s.actualReps && s.actualReps > 0);
      if (completedSets.length >= 2) {
        const lastSet = completedSets[completedSets.length - 1];
        const prevSet = completedSets[completedSets.length - 2];
        if (lastSet.isMax || (lastSet.actualReps! > prevSet.actualReps! && lastSet.weight && lastSet.weight < Math.max(...perSetWeights))) {
          burnout = { reps: lastSet.actualReps!, weight: lastSet.weight || 0 };
        }
      }
      const strengthTotalReps = completedSets.reduce((sum, s) => sum + (s.actualReps || 0), 0);
      const cleanExName = ex.name.replace(/^(?:part\s+)?[A-Z][).:\s-]+/i, '').replace(/^(?:STRENGTH|METCON)\s*(?:\([^)]*\))?\s*[-:]\s*/i, '').trim() || ex.name;
      // Sets carry no unit of their own — they were entered in whatever unit this exercise
      // was prescribed in, so that is what they print in.
      const setUnit = exerciseLoadUnit(ex);
      if (hasVarying) {
        const ladderWeights = burnout ? perSetWeights.slice(0, -1) : perSetWeights;
        lines.push({ perRound: '', name: cleanExName, total: '', color: 'yellow', weightProgression: ladderWeights, unit: setUnit, burnout, strengthTotalReps: strengthTotalReps > 0 ? strengthTotalReps : undefined });
      } else if (perSetWeights.length > 0) {
        const matched = findMovementTotal(movements, ex.name, exIdx);
        lines.push({ perRound: `${perSetWeights[0]}`, name: ex.name, total: matched?.totalReps ? `${matched.totalReps} reps` : '', color: 'yellow', weight: perSetWeights[0], unit: setUnit, strengthTotalReps: strengthTotalReps > 0 ? strengthTotalReps : undefined });
      }
    }
  }
  return lines.length > 0 ? lines : undefined;
}

/**
 * The hero's unit line when the score is an open count: the movement's own name.
 *
 * "BURPEES" over 46 says what the number counts; a generic "REPS" makes the reader hunt the
 * movement list for it, and the hero exists precisely so they don't have to. Several max
 * movements (a two-station rotation) have no single name to claim, so those fall back to REPS.
 */
function heroOpenCountLabel(maxMovements: ParsedMovement[]): string {
  return countedLabel(maxMovements.map((movement) => movement.name));
}

/** What an open count counted, as its label: the one movement's name, else plain REPS. */
function countedLabel(names: string[]): string {
  if (names.length !== 1) return 'REPS';
  // Never pluralized: the label states WHAT was counted, and the coach's own name already reads
  // correctly there ("BURPEES OVER THE BAR"). The row pluralizer is for lines that lead with a
  // count ("8 Box Jumps"), and applying it here produced "BURPEES OVER THE BARS".
  const name = names[0].replace(/^(?:max|buy-in|cash-out)\s*:?\s*/i, '').trim();
  if (!name) return 'REPS';
  // Long names get the poster's own abbreviation pass rather than overflowing the label slot,
  // which sits above an ~80px hero and has far less room than a movement row.
  return (name.length > MAX_FULL_POSTER_MOVEMENT_NAME_LENGTH
    ? abbreviateMovementForPoster(name, { tight: true })
    : name).toUpperCase();
}

/**
 * How many windows the open count was logged across — 0 or 1 when it was entered as one figure.
 *
 * Read from the SETS (one per window, each flagged isMax) so a saved doc answers the same as a
 * freshly logged one, with no extra persisted flag. Deliberately the LOGGED count rather than
 * the board's `intervalCount`: it is the number of entries actually added together, so anything
 * the poster says about the sum stays true even when a window was skipped.
 *
 * A count above 1 is what earns the hero both its "~" (a summed recollection, not a measured
 * tally) and its "total across N rounds" note (the sum is not one effort).
 */
function perWindowOpenCount(exercise: Exercise): number {
  return exercise.sets?.filter((set) => set.isMax).length ?? 0;
}

/**
 * Is the weight this part's story? Strength work, by the AI's own word for the part — or a lift
 * practised on a barbell in a part it calls skill: back squats are strength whatever heading the
 * coach put over them. A kettlebell in a conditioning EMOM is a load, not a top set. Never read
 * from the clock or from what sits beside the lift.
 *
 * The AI says it twice: `type` from the read of the part, `partKind` from the split of the board, which
 * the poster's pill shows. Either calling it strength is enough, so a STRENGTH poster has its top set.
 */
function isLiftingPart(exercise: Exercise): boolean {
  if (exercise.type === 'strength' || exercise.partKind === 'strength') return true;
  if (exercise.type !== 'skill') return false;
  const movements = exercise.sections?.length
    ? exercise.sections.flatMap((section) => section.movements)
    : (exercise.movements ?? []);
  return movements.some((m) => m.equipment === 'barbell');
}

/**
 * THE SCORE IS WHAT THE AI SAYS IT IS (owner, 28 Dec 2026). Asked plainly — no list of score kinds
 * — the AI names the part's score and says which of its questions give it. The app only does the
 * arithmetic — the answers to those questions, made one number the way the AI said (as given,
 * added up, lowest, highest) — and phrases the label from that decision (owner, 29 Dec: the AI's
 * own labels, written mid-reading, came out stiff — "LOAD", "ROUNDS + REPS").
 *
 * No score (`result: null`) puts no invented number on the poster: a lift leads with the athlete's
 * top weight if they gave one — their own number — and everything else is a tick. A part read before the AI named the score returns
 * undefined, and the rules below lead as they did.
 */
/**
 * Every rep of a conditioning EMOM without a score, added up — or nothing. Calories, metres and
 * holds are not reps and stay on their rows; one movement whose count nobody told means the sum is
 * unknown, and an unknown sum is never printed.
 */
function emomReps(exercise: Exercise, movements: MovementTotal[]): number | undefined {
  if (exercise.loggingMode !== 'emom' || exercise.partnerWorkout) return undefined;
  if (exercise.type !== 'wod' || (exercise.partKind && exercise.partKind !== 'metcon')) return undefined;
  const prescribed = exercise.sections?.length
    ? exercise.sections.flatMap((section) => section.movements ?? [])
    : (exercise.movements ?? []);
  const totals = new Set<MovementTotal>();
  for (const movement of prescribed) {
    const total = findMovementTotal(movements, boardLineName(movement));
    const isOtherUnit = movement.time || movement.distance || movement.calories || movement.unit === 'cal' || movement.unit === 'm'
      || total?.totalCalories || total?.totalDistance || total?.totalTime;
    if (isOtherUnit) continue;
    if (!total?.totalReps) return undefined;
    totals.add(total);
  }
  return totals.size > 0 ? [...totals].reduce((sum, total) => sum + (total.totalReps ?? 0), 0) : undefined;
}

/**
 * A started-but-unfinished AMRAP round, whatever its finished piece was (reps, metres, calories, a
 * swapped movement): the saved partial IS the fact — never re-derived from rep counts. Said in
 * words under the rounds, not as "5 + 6" (owner, 30 Dec 2026).
 */
function partialRoundNote(exercise: Exercise): string | undefined {
  return (exercise.partialMovements?.length ?? 0) > 0 || (exercise.partialReps ?? 0) > 0 ? '+ some change' : undefined;
}

function heroFromResult(exercise: Exercise | undefined, movements: MovementTotal[]): Pick<HeroResult, 'value' | 'unit' | 'label' | 'amrapNarrative'> | undefined {
  if (!exercise || exercise.result === undefined) return undefined;
  const loadUnit = movements.some((m) => m.unit === 'lb') ? 'LB' : 'KG';
  const peak = getExercisePeakLoad(exercise, movements);
  if (exercise.result === null) {
    const reps = emomReps(exercise, movements);
    if (reps) return { value: `${reps}`, unit: '', label: 'TOTAL REPS' };
    return peak && peak.weight > 0 && isLiftingPart(exercise)
      ? { value: formatPeakLoadValue(peak), unit: loadUnit, label: 'TOP SET' }
      : { value: '✓', unit: '', label: 'DONE' };
  }
  const { combine } = exercise.result;
  const asks = exercise.result.from.map((index) => exercise.asks?.[index]).filter((ask): ask is Ask => ask != null);
  const our = exercise.partnerWorkout === true;
  const label = resultLabel(asks, combine, our);
  const done = exercise.sets.filter((set) => set.completed);
  const pick = (values: number[]): number | undefined => {
    const real = values.filter((v) => v > 0);
    if (real.length === 0) return undefined;
    if (combine === 'lowest') return Math.min(...real);
    if (combine === 'highest') return Math.max(...real);
    if (combine === 'sum') return real.reduce((sum, v) => sum + v, 0);
    return real[0];
  };
  const first = asks[0];
  if (!first) return undefined;

  switch (first.type) {
    case 'time': {
      const seconds = pick(done.map((set) => set.time ?? 0));
      return seconds ? { value: fmtTimeSocial(seconds), unit: '', label } : undefined;
    }
    case 'rounds_reps':
      return exercise.rounds && exercise.rounds > 0 ? { value: formatAmrapRounds(exercise.rounds), unit: '', label, amrapNarrative: partialRoundNote(exercise) } : undefined;
    case 'ladder_rung': {
      const step = exercise.ladderStep ?? 0;
      if (step <= 0) return undefined;
      const into = exercise.ladderPartial ?? 0;
      return { value: into > 0 ? `${step} + ${into}` : `${step}`, unit: '', label };
    }
    case 'weight':
      return peak && peak.weight > 0 ? { value: formatPeakLoadValue(peak), unit: loadUnit, label } : undefined;
    case 'max_set': {
      const reps = done.find((set) => set.isMax)?.actualReps;
      if (reps && reps > 0) return { value: `${reps}`, unit: '', label };
      return peak && peak.weight > 0 ? { value: formatPeakLoadValue(peak), unit: loadUnit, label } : undefined;
    }
    case 'count':
    case 'distance':
    case 'hold': {
      // Every ask the score is made of — "devil presses + sit-ups" is two counts, one score.
      const covered = asks.flatMap((ask) => ask.covers)
        .map((name) => findMovementTotal(movements, name))
        .filter((total): total is MovementTotal => total != null);
      const perSet = combine === 'lowest' || combine === 'highest';
      if (first.type === 'hold') {
        const seconds = perSet ? pick(done.map((set) => set.time ?? 0)) : covered.reduce((sum, t) => sum + (t.totalTime ?? 0), 0);
        return seconds ? { value: fmtTimeSocial(seconds), unit: '', label } : undefined;
      }
      if (first.type === 'distance') {
        const metres = covered.reduce((sum, t) => sum + (t.totalDistance ?? 0), 0);
        if (metres <= 0) return undefined;
        const { num, unit } = formatDistanceSplit(metres);
        return { value: num, unit: unit.toUpperCase(), label };
      }
      if (perSet) {
        // The lowest or highest round is one number per round — only where each round was told.
        const value = covered.length <= 1 ? pick(done.map((set) => set.actualReps ?? set.calories ?? 0)) : undefined;
        return value ? { value: `${value}`, unit: '', label } : undefined;
      }
      const calories = covered.reduce((sum, t) => sum + (t.totalCalories ?? 0), 0);
      const reps = covered.reduce((sum, t) => sum + (t.totalReps ?? 0), 0);
      if (reps > 0) return { value: `${reps + calories}`, unit: '', label };
      if (calories > 0) return { value: `${calories}`, unit: 'CAL', label };
      return undefined;
    }
    default:
      return undefined;
  }
}

/**
 * The label over the AI's score, phrased from what the AI decided: what its questions ask, how the
 * answers combine, and whether the part was a team's. Words only — the decision is the AI's.
 */
function resultLabel(asks: Ask[], combine: PartResult['combine'], our: boolean): string {
  const whose = our ? 'OUR' : 'MY';
  const type = asks[0]?.type;
  if (type === 'time') {
    if (combine === 'lowest') return 'FASTEST SET';
    if (combine === 'highest') return 'SLOWEST SET';
    if (combine === 'sum') return `${whose === 'OUR' ? 'OUR' : 'TOTAL'} TIME`;
    return `${whose} TIME`;
  }
  if (type === 'rounds_reps' || type === 'ladder_rung') return our ? 'OUR ROUNDS' : 'ROUNDS';
  if (type === 'weight') return 'TOP SET';
  if (type === 'max_set') return 'MAX SET';
  if (type === 'hold') return 'TIME ON';
  if (type === 'distance') return 'DISTANCE';
  if (combine === 'lowest') return 'LOWEST ROUND';
  if (combine === 'highest') return 'BEST ROUND';
  const counted = countedLabel(asks.flatMap((ask) => ask.covers));
  return counted === 'REPS' ? (our ? 'OUR REPS' : 'TOTAL REPS') : counted;
}

/**
 * The hero a part's own score question names, from the athlete's answer to it. Only the questions
 * whose answer the app used to overrule: the last round of a climb, and one total of named work.
 * Time and rounds are already led with as asked.
 */
function heroFromScoreAsk(
  exercise: Exercise | undefined,
  movements: MovementTotal[],
): (Pick<HeroResult, 'value' | 'unit' | 'subtitle' | 'breakdown' | 'ladderIntoRungReps'> & { storyRounds: number }) | undefined {
  const asks = exercise?.asks ?? [];
  if (!exercise || asks.length === 0) return undefined;
  if (asks.some((ask) => ask.covers.length === 0 && (ask.type === 'time' || ask.type === 'rounds_reps'))) return undefined;

  if (asks.some((ask) => ask.covers.length === 0 && ask.type === 'ladder_rung')) {
    const step = exercise.ladderStep ?? 0;
    if (step <= 0) return undefined;
    const reps = ladderTotalReps(exercise);
    const partial = (exercise.partialMovements?.length ?? 0) > 0 || (exercise.ladderPartial ?? 0) > 0;
    return {
      value: `${step}`,
      unit: 'ROUNDS',
      ...(reps > 0 ? { breakdown: `${reps} reps` } : {}),
      ...(partial && exercise.ladderReps ? { ladderIntoRungReps: getLadderRungValue(exercise.ladderReps, step) } : {}),
      storyRounds: step,
    };
  }

  const totalAsks = asks.filter((ask) => ask.type === 'count' && ask.covers.length > 0 && (ask.per == null || ask.per === 'total'));
  if (totalAsks.length !== 1) return undefined;
  const counted = totalAsks[0].covers
    .map((name) => findMovementTotal(movements, name))
    .filter((total): total is MovementTotal => total != null);
  if (counted.length === 0) return undefined;
  const subtitle = counted.map((total) => total.name).join(' + ').toUpperCase();
  const calories = counted.reduce((sum, total) => sum + (total.totalCalories ?? 0), 0);
  if (calories > 0) return { value: `${calories}`, unit: 'CAL', subtitle, storyRounds: 1 };
  const reps = counted.reduce((sum, total) => sum + (total.totalReps ?? 0), 0);
  if (reps > 0) {
    const rows = (exercise.movements ?? []).filter((row) => counted.some((total) => total.name.toLowerCase() === row.name.toLowerCase()));
    return { value: `${reps}`, unit: rows.length > 0 ? heroOpenCountLabel(rows) : 'REPS', storyRounds: 1 };
  }
  const metres = counted.reduce((sum, total) => sum + (total.totalDistance ?? 0), 0);
  if (metres > 0) {
    const { num, unit } = formatDistanceSplit(metres);
    return { value: num, unit: unit.toUpperCase(), subtitle, storyRounds: 1 };
  }
  return undefined;
}

export function computeHeroResult(
  exercises: Exercise[],
  format: string | undefined,
  _totalVolume: number,
  totalEP: number,
  durationMinutes: number,
  isPR: boolean,
  movements: MovementTotal[],
  timeCap?: number,
  prMovementName?: string,
  prWeight?: number,
  teamSize?: number,
  rawText?: string,
  // Positions of `exercises` in the SAVED workout's exercises[] — see buildMixedStoryMovements.
  // Omit only when `exercises` IS the full saved list.
  savedIndices?: readonly number[],
): HeroResult {
  const storyLine = buildAccomplishmentStory(movements);
  const formatLine = buildFormatLine(format, exercises, durationMinutes, timeCap, teamSize);
  const isMixed = exercises.length > 1;
  const singleExerciseRounds = !isMixed
    ? (exercises[0]?.sets?.filter((s) => s.completed)?.length || exercises[0]?.sets?.length || 1)
    : 1;

  function buildStory(rounds: number = 1): ReturnType<typeof buildStoryMovements> {
    if (isMixed) return buildMixedStoryMovements(exercises, movements, rawText, savedIndices);
    const ex = exercises[0];
    if (ex?.ladderReps && ex.ladderReps.length > 0 && ex.ladderStep != null && ex.ladderStep > 0) return buildLadderStoryMovements(ex, movements);
    if (ex?.sections && ex.sections.length > 1) return buildSectionedStoryMovements(ex.sections, movements, teamSize, savedIndices?.[0] ?? 0);
    const orderedMovements = orderMovementTotalsByPrescription(ex, movements);
    return buildStoryMovements(orderedMovements, rounds, teamSize, ex?.suggestedRepsPerSet, ex?.complex === true);
  }

  if (isPR && prWeight) {
    return { value: `${prWeight}`, unit: 'KG PR', subtitle: prMovementName?.toUpperCase(), formatLine, storyLine, storyMovements: buildStory(1), accentClass: 'accentGold' };
  }

  // A core tabata's DOSE is its result — four minutes, which is the only true number this page
  // has. Ahead of every branch below because all of them look for something logged, and nothing
  // was: the athlete is asked for nothing (see utils/coreTabata). Left to fall through, the page
  // landed on the session's EP or, worse, on the fabricated rep count that started this.
  //
  // The protocol replaces the format line for the same reason the badge says TABATA: "8 × 20/10"
  // is the whole structure of the piece, and no other line on the card can state it.
  if (!isMixed && isCoreTabataBlock(exercises[0])) {
    return {
      value: `${doseMinutes(coreTabataDoseSeconds(exercises[0]))}`,
      unit: 'MIN',
      formatLine: TABATA_PROTOCOL_LABEL,
      storyLine,
      storyMovements: buildStory(1),
      accentClass: 'accentMagenta',
    };
  }

  // Mobility is not scored: its result is how long it lasted, when anyone said — never a finish time.
  if (!isMixed && isBodyCarePart(exercises[0])) {
    const told = (exercises[0].sets ?? []).reduce((sum, set) => sum + (set.time ?? 0), 0);
    const minutes = Math.round((told || exercises[0].workDuration || 0) / 60);
    return {
      ...(minutes > 0 ? { value: `${minutes}`, unit: 'MIN', label: 'TIME' } : { value: '✓', unit: '', label: 'DONE' }),
      formatLine: '', storyLine, storyMovements: buildStory(1), accentClass: 'accentMagenta',
    };
  }

  // THE SCORE IS THE AI'S QUESTION. A part the AI asked "what was your last completed round?" is
  // scored by that round, and a part it asked one total of ("max push-ups in total") is scored by
  // that total — whatever clock it ran on. Read from the answer the athlete gave, never derived:
  // a climb used to lead with its rep sum and a max-push-up interval with its run (28 Dec 2026).
  // The score the AI named, read from the athlete's answers. A part read before the AI named its
  // score has no result, and the AI's asks lead instead (below).
  const named = !isMixed ? heroFromResult(exercises[0], movements) : undefined;
  if (named) {
    return { ...named, formatLine, storyLine, storyMovements: buildStory(singleExerciseRounds), accentClass: named.unit === 'KG' || named.unit === 'LB' ? 'accentGold' : 'accentMagenta' };
  }
  const askedScore = !isMixed ? heroFromScoreAsk(exercises[0], movements) : undefined;
  if (askedScore) {
    return { ...askedScore, formatLine, storyLine, storyMovements: buildStory(askedScore.storyRounds), accentClass: 'accentMagenta' };
  }

  // Free/unclassified part: the hero is exactly what the athlete entered — whichever score
  // type they picked. No derivation; if they logged nothing, fall through to EP/duration.
  const freeExercise = !isMixed && exercises[0]?.loggingMode === 'free' ? exercises[0] : undefined;
  if (freeExercise) {
    const scoreSet = freeExercise.sets.find((s) => s.completed) ?? freeExercise.sets[0];
    if (scoreSet?.time && scoreSet.time > 0) {
      return { value: fmtTimeSocial(scoreSet.time), unit: 'MIN', formatLine, storyLine, storyMovements: buildStory(1), accentClass: 'accentMagenta' };
    }
    if (freeExercise.rounds && freeExercise.rounds > 0) {
      return { value: formatAmrapRounds(freeExercise.rounds), unit: 'ROUNDS', formatLine, storyLine, storyMovements: buildStory(1), accentClass: 'accentMagenta' };
    }
    if (scoreSet?.actualReps && scoreSet.actualReps > 0) {
      return { value: `${scoreSet.actualReps}`, unit: 'REPS', formatLine, storyLine, storyMovements: buildStory(1), accentClass: 'accentMagenta' };
    }
    if (scoreSet?.weight && scoreSet.weight > 0) {
      return { value: `${scoreSet.weight}`, unit: 'KG', formatLine, storyLine, storyMovements: buildStory(1), accentClass: 'accentGold' };
    }
  }

  const amrapExercise = isMixed
    ? exercises.find((ex) => /amrap/i.test((ex.name + ' ' + ex.prescription).toLowerCase()))
    : (format === 'amrap' || format === 'amrap_intervals') ? exercises[0] : undefined;

  if (amrapExercise) {
    const isLadder = amrapExercise.ladderReps && amrapExercise.ladderReps.length > 0 && amrapExercise.ladderStep != null;
    if (isLadder) {
      // A ladder AMRAP leads with TOTAL REPS, not rounds: each round is a different rep count, so
      // "9 rounds" undersells the work (2-3-…-10 = 54/movement → 108 reps here). This mirrors the
      // logging screen's headline. The rung climb itself is still shown by the poster's ladder
      // track, so "which round" context isn't lost. ladderTotalReps prefers the logged combined
      // total (sets[0].actualReps, already includes partial reps).
      const step = amrapExercise.ladderStep || 0;
      if (step > 0) {
        const totalReps = ladderTotalReps(amrapExercise);
        if (totalReps > 0) {
          const hasPartial = (amrapExercise.partialMovements?.length ?? 0) > 0
            || (amrapExercise.ladderPartial ?? 0) > 0;
          return {
            value: `${totalReps}`,
            unit: 'REPS',
            formatLine, storyLine,
            storyMovements: buildStory(step),
            accentClass: 'accentMagenta',
            // A partial climb into the next rung → an "into the Ns" meta note beside the total (the
            // total already counts it; this just says where the athlete stopped climbing). Stated
            // as the rung's rep value to match the ladder track's bar labels + the logging screen.
            ladderIntoRungReps: hasPartial ? getLadderRungValue(amrapExercise.ladderReps!, step) : undefined,
          };
        }
      }
    }
    // The board left a quantity OPEN — the athlete's own count on it is the score, and the
    // prescribed structure around it must never become the hero. Two shapes reach here and they
    // are the same shape: an alternating-station AMRAP ("Max Devil Press" + "Max Sit-up" → 39
    // reps) and a fixed-work interval ("2 rounds of 8/8, into max burpees" → the burpees).
    // Both used to be answered by a station-marker test, which silently excluded the second —
    // resolveBlockScore asks what the block leaves open instead, so neither needs its own gate.
    //
    // Station rotations still sum ACROSS max movements (two stations, two maxes, one score);
    // resolveBlockScore names the single open movement, so the sum is scoped to the max-flagged
    // set when there is more than one.
    const stationMovements = amrapExercise.movements ?? [];
    const maxEffortMovements = stationMovements.filter((m) => m.isMaxReps || /\bmax\b/i.test(m.name));
    // ...unless the container is earning a number of its own. A plain AMRAP's round count IS the
    // athlete's output, and a max movement inside each round is texture on top of it — leading
    // with the texture is how "14 minutes of 6/6/6 + max sit-ups" came out reading "20 SIT-UP".
    // See earnsRoundCount: prescribed rounds mean the open count is the only earned number, an
    // open clock with prescribed work in it means the rounds are.
    const scoresOpenCount = (resolveBlockScore(amrapExercise).type === 'open_reps'
      || maxEffortMovements.length > 0)
      && !earnsRoundCount(amrapExercise);
    if (scoresOpenCount) {
      const maxTotalReps = maxEffortMovements
        .reduce((sum, m) => sum + (findMovementTotal(movements, m.name)?.totalReps || 0), 0);
      const openCountWindows = perWindowOpenCount(amrapExercise);
      // Prescribed work around the open count ("7 deadlifts, 7 front squats, then max box
      // jumps"): the score is every rep the athlete did — the open count alone hid 70 barbell
      // reps behind a rough "~40". Led with the sum, the parts said once beneath it, the
      // estimate marked where it lives (owner's design, 2026-11-29: "lead with the score").
      // This part's work only — in a session the breakdown also holds the strength part's lifts.
      // A page hero is handed its own part's movements already (no savedIndices to scope by).
      const position = exercises.indexOf(amrapExercise);
      const partMovements = savedIndices
        ? movementsForParts(movements, [amrapExercise], [savedIndices[position] ?? position])
        : movements;
      const repTotals = orderMovementTotalsByPrescription(amrapExercise, partMovements)
        .filter((m) => (m.totalReps ?? 0) > 0 && !m.totalDistance && !m.totalCalories);
      const openNames = new Set(maxEffortMovements.map((m) => m.name.toLowerCase()));
      const hasPrescribedReps = repTotals.some((m) => !openNames.has(m.name.toLowerCase()));
      if (maxTotalReps > 0 && hasPrescribedReps) {
        const sum = repTotals.reduce((total, m) => total + (m.totalReps ?? 0), 0);
        return {
          value: `${sum}`,
          unit: 'REPS',
          breakdown: repTotals.map((m) => {
            const part = formatBlockTotalPart(m);
            return openCountWindows > 1 && openNames.has(m.name.toLowerCase()) ? `~${part}` : part;
          }).join(' · '),
          formatLine, storyLine,
          storyMovements: buildStory(amrapExercise.rounds || 1),
          accentClass: 'accentMagenta',
        };
      }
      if (maxTotalReps > 0) {
        return {
          value: `${maxTotalReps}`,
          // The movement's own name, not a generic "REPS" — "BURPEES" tells the reader what the
          // number counts, which is the whole point of leading with it.
          unit: heroOpenCountLabel(maxEffortMovements),
          formatLine, storyLine,
          storyMovements: buildStory(amrapExercise.rounds || 1),
          accentClass: 'accentMagenta',
          // Summed from per-window recollections, so it is marked as an estimate rather than
          // printed as a measured tally. Same honesty rule as the ghost rung — and the window
          // count travels with it, so the poster can say the number is a total and not one set.
          approximate: openCountWindows > 1,
          ...(openCountWindows > 1 ? { openCountWindows } : {}),
        };
      }
      // No max-effort reps logged — fall through to calories/EP/duration, never the structure.
    } else {
      // ONE CLOCK, ONE SCORE. A piece whose blocks each ran their own clock ("[6:00 AMRAP,
      // 2:00 REST] × 2" over B.1 and B.2) has one score per block and no total: 4 and 4 is not
      // an 8, and an 8 describes nothing the athlete did. Hand every block's score to the skins
      // as a scoreboard and let them print all of them. Works for two blocks or ten.
      const blocks = buildHeroBlockScores(amrapExercise);
      if (blocks.length > 1) {
        return {
          value: blocks[0].value,
          unit: 'ROUNDS',
          blockScores: blocks,
          formatLine,
          storyLine,
          // The story lists every block's own movements, so it must not be multiplied by any one
          // block's round count — each row already carries its own total.
          storyMovements: buildStory(1),
          accentClass: 'accentMagenta',
        };
      }
      // Sum across exercises only for old-shape docs that saved each interval as its own
      // exercise — and only over AMRAP-named ones: in a multi-PART session a sibling part's
      // rounds (e.g. a 4-set strength block) must never inflate the AMRAP score.
      const totalRounds = (format === 'amrap_intervals' && exercises.length > 1)
        ? exercises
            .filter((ex) => /amrap/i.test(`${ex.name} ${ex.prescription || ''}`))
            .reduce((sum, ex) => sum + (ex.rounds || 0), 0)
        : (amrapExercise.rounds || 0);
      if (totalRounds > 0) {
        return {
          value: formatAmrapRounds(totalRounds),
          unit: 'ROUNDS',
          formatLine,
          storyLine,
          storyMovements: buildStory(Math.floor(totalRounds)),
          accentClass: 'accentMagenta',
          amrapNarrative: partialRoundNote(amrapExercise),
        };
      }
    }
  }

  const metconEx = findMetconExercise(exercises);
  const metconTime = metconEx.sets.find((s) => s.completed && s.time && s.time > 0)?.time;
  const anyTime = exercises.flatMap((ex) => ex.sets).find((s) => s.completed && s.time && s.time > 0)?.time;
  // Whether the piece runs on a fixed clock is the AI's answer, from the one owner of "what clock
  // does this run on" (blockCadence: the parse's intervalSeconds/intervalCount; board text only
  // backfills docs saved before those fields). This used to search the board for the words
  // "EMOM"/"every", so ":30 work / :15 rest × 6" — a clock the AI had read — counted as a race,
  // and the first prescribed 30-second hold was printed as the athlete's finish time.
  const pieceClock = exercises.map((ex) => blockCadence(ex)).find((c) => c !== undefined);
  // ROUNDS, not windows: a station EMOM's 12 minutes are 4 rounds of 3 (utils/blockClock.ts).
  const prescribedCadenceRounds = pieceClock ? getPrescribedRoundCount(exercises, rawText) : undefined;
  const isForTimeFormat = format === 'for_time' || (format === 'intervals' && !pieceClock);
  // The exercise's OWN loggingMode outranks the session format: a session whose primary part
  // is a secondary skill EMOM stamps format 'emom', but the poster's main part can still be a
  // for_time metcon with a logged finish time — that time IS the hero (parts are standalone).
  const metconIsForTime = metconEx.loggingMode === 'for_time'
    || (isMixed && /for\s*time|rft|\d+\s*rounds?\s*for/i.test((metconEx.name + ' ' + metconEx.prescription).toLowerCase()));

  if (isForTimeFormat || metconIsForTime) {
    const heroTime = metconTime ?? anyTime;
    const fallbackDurationSeconds = durationMinutes > 0 ? Math.round(durationMinutes * 60) : 0;
    if (heroTime || fallbackDurationSeconds > 0) {
      const rounds = metconEx.rounds || (!isMixed ? singleExerciseRounds : 1);
      const displayTime = heroTime
        ? (isMixed && fallbackDurationSeconds > heroTime ? fallbackDurationSeconds : heroTime)
        : fallbackDurationSeconds;
      return { value: fmtTimeSocial(displayTime), unit: 'MIN', formatLine, storyLine, storyMovements: buildStory(rounds), accentClass: 'accentMagenta' };
    }
  }

  // Strength work on a clock (weighted lifts run as EMOM/intervals, e.g. "Every 1:30: 2 Push
  // Press build up", or a sequential Push Press Into Push Jerk complex): the hero is the PEAK
  // LOGGED WEIGHT with the lift's name as subtitle — never a rep tally (a rep total is meaningless
  // as the headline for strength). Uses the SAME predicate as the poster page routing
  // (isWeightedStrengthWork) so hero and page can never disagree, and runs BEFORE the EMOM reps
  // branch so a cadenced strength piece is never rep-heroed. PR still outranks this (handled above).
  // A cardio/bodyweight EMOM is not strength work, so it falls through to the reps/calories heroes.
  const strengthWorkEx = format !== 'amrap_intervals'
    ? exercises.find(isWeightedStrengthWork)
    : undefined;
  if (strengthWorkEx) {
    // ONE definition of the top set (getExercisePeakLoad), shared with the poster's own readout so
    // the hero can never contradict the row printed beneath it. It also names the lift the peak
    // belongs to — the 80 is Push Jerk's, not Push Press's.
    const peak = getExercisePeakLoad(strengthWorkEx, movements);
    const peakWeight = peak?.weight ?? 0;
    const peakMovement = peak?.movementName
      ?? (peakWeight > 0 ? strengthWorkEx.movements?.[0]?.name ?? strengthWorkEx.name : '');
    if (peak && peakWeight > 0) {
      const unit = movements.find((m) => m.unit === 'lb') ? 'LB' : 'KG';
      return {
        value: formatPeakLoadValue(peak),
        unit,
        ...(peakMovement ? { subtitle: peakMovement.toUpperCase() } : {}),
        formatLine,
        storyLine,
        storyMovements: buildStory(singleExerciseRounds),
        accentClass: 'accentGold',
      };
    }
  }

  // Whether this piece runs on a fixed clock (EMOM or a cadenced "every X:XX x N" interval) —
  // the same set of formats the rep/rounds branch below handles.
  const isCadencedPiece = format === 'emom' || (format === 'intervals' && !!pieceClock);
  // Does the work actually CONTAIN cardio (distance or calories)? This must be about the
  // movements, not the format label: gating it on `format === 'emom'` meant a cadenced
  // *intervals* piece with a bike/row leg looked cardio-free, so the rep hero fired and buried
  // the cardio. Evaluated for whichever formats the cadenced branch handles.
  const hasCardioWork = movements.some((m) => (m.totalCalories || 0) > 0 || (m.totalDistance || 0) > 0);
  const emomHasCardio = isCadencedPiece && hasCardioWork;
  // ANY cardio used to hand the hero to the cardio leg, so a 200m run inside "every 3:00 x 5: run
  // + 8 power cleans + 8 box jumps" heroed "1.0 KM" and buried 80 reps of barbell and box. A leg
  // only outranks the reps once it clears its own modality's bar — see aerobicHeroMinMeters.
  const aerobicOutranksReps = isCadencedPiece && hasImpressiveAerobic(movements);

  // Fixed-cadence EMOM/intervals: the score is never a finish time — and the rounds are
  // prescribed, not earned (everyone who finishes an EMOM 15 did its rounds). The athlete's
  // counted work inside the windows is the interesting number; rounds only when nothing counted.
  if (isCadencedPiece && !aerobicOutranksReps) {
    const ex0 = exercises[0];
    const prescribedRounds =
      prescribedCadenceRounds ??
      getPrescribedRoundCount(exercises, rawText) ??
      ex0?.intervalCount ??
      ex0?.sets?.length ??
      0;
    const emomReps = movements.reduce((sum, m) => sum + (m.totalReps || 0), 0);
    // Beside a cardio leg that missed its own bar, the reps still have to be a real score to take
    // the hero — a thin tally falls through to the cardio branches below, which apply their own
    // minimums before claiming it.
    if (emomReps > 0 && (!hasCardioWork || emomReps >= REP_HERO_MIN_BESIDE_CARDIO)) {
      return {
        value: `${emomReps}`,
        unit: 'REPS',
        formatLine, storyLine,
        storyMovements: buildStory(prescribedRounds || 1),
        accentClass: 'accentMagenta',
      };
    }
    // Work counted in TIME — holds, efforts done for a time — is the same kind of number as the
    // reps above: what was done inside the windows, added up ("TIME ON 3:00" over six 0:30
    // holds). Never a finish time: nobody raced a clock that was fixed before they started.
    const workSecondsOn = hasCardioWork ? 0 : movements.reduce((sum, m) => sum + (m.totalTime || 0), 0);
    if (workSecondsOn > 0) {
      return {
        value: fmtTimeSocial(workSecondsOn),
        unit: 'TIME ON',
        formatLine, storyLine,
        storyMovements: buildStory(prescribedRounds || 1),
        accentClass: 'accentMagenta',
      };
    }
    // No ROUNDS hero here, ever. An EMOM's rounds are PRESCRIBED, not earned — everyone who
    // finishes "every 3 min × 5" did 5 rounds, so the number says nothing about the athlete and
    // is the one figure on the poster most likely to disagree with the movement totals beside it
    // (it is derived from cadence text, they are derived from logged work). With no reps counted,
    // fall through to the calorie / distance / EP heroes below, which describe real work.
  }

  if ((format === 'strength' || isMixed) && format !== 'amrap_intervals') {
    const allWeights = exercises.flatMap((ex) => ex.sets.filter((s) => s.completed).map((s) => s.weight ?? 0));
    const peak = Math.max(...allWeights, 0);
    if (peak > 0) return { value: `${peak}`, unit: 'KG', formatLine, storyLine, storyMovements: buildStory(singleExerciseRounds), accentClass: 'accentGold' };
  }

  const totalCaloriesAcrossMovements = movements.reduce((sum, m) => sum + (m.totalCalories || 0), 0);
  const topCalorieMovement = [...movements].filter((m) => (m.totalCalories || 0) > 0).sort((a, b) => (b.totalCalories || 0) - (a.totalCalories || 0))[0];
  // For cardio-based cadenced pieces, any logged calories are the meaningful result — no minimum
  // threshold (emomHasCardio now covers cadenced intervals too, not just EMOM).
  if ((totalCaloriesAcrossMovements >= 50 || (emomHasCardio && totalCaloriesAcrossMovements > 0)) && topCalorieMovement) {
    const storyWithoutCalTotal = buildStory(singleExerciseRounds)?.map((line) => (line.total?.endsWith('cal total') ? { ...line, total: '' } : line));
    return { value: `${totalCaloriesAcrossMovements}`, unit: 'CAL', subtitle: topCalorieMovement.name.toUpperCase(), formatLine, storyLine, storyMovements: storyWithoutCalTotal, accentClass: 'accentMagenta' };
  }

  // Distance cardio is counted work exactly like calories are — it just uses metres instead of
  // cals, so it gets the SAME rule (meaningful total, or any distance on a cardio-carrying
  // cadenced piece) and the same slot in the order: after PR / rounds / finish-time / peak-weight,
  // but BEFORE the generic rep fallback. Without this a piece like "Every 3:15 x 10: 1000m bike +
  // 20 KB swings" heroed its rep tally, which OMITS the bike entirely (the dominant work).
  const totalDistanceAcrossMovements = movements.reduce((sum, m) => sum + (m.totalDistance || 0), 0);
  const topDistanceMovement = [...movements].filter((m) => (m.totalDistance || 0) > 0).sort((a, b) => (b.totalDistance || 0) - (a.totalDistance || 0))[0];
  if ((totalDistanceAcrossMovements >= 1000 || (emomHasCardio && totalDistanceAcrossMovements > 0)) && topDistanceMovement) {
    const { num, unit } = formatDistanceSplit(totalDistanceAcrossMovements);
    const storyWithoutDistTotal = buildStory(singleExerciseRounds)?.map((line) => (line.total?.endsWith('total') && /km|m$/i.test(line.total ?? '') ? { ...line, total: '' } : line));
    return { value: num, unit: unit.toUpperCase(), subtitle: topDistanceMovement.name.toUpperCase(), formatLine, storyLine, storyMovements: storyWithoutDistTotal, accentClass: 'accentMagenta' };
  }

  // Countable work beats app currency: "+78 EP" means nothing to anyone outside wodi, while
  // "220 REPS" is legible in a screenshot. EP stays the hero only when there is no counted work.
  const totalRepsAcrossMovements = movements.reduce((sum, m) => sum + (m.totalReps || 0), 0);
  if (totalRepsAcrossMovements > 0) {
    return { value: `${totalRepsAcrossMovements}`, unit: 'REPS', formatLine, storyLine, storyMovements: buildStory(singleExerciseRounds), accentClass: 'accentMagenta' };
  }

  if (totalEP > 0) return { value: `+${totalEP}`, unit: 'EP', formatLine, storyLine, storyMovements: buildStory(singleExerciseRounds), accentClass: 'accentGreen' };
  if (durationMinutes > 0) return { value: `${durationMinutes}`, unit: 'MIN', formatLine, storyLine, accentClass: 'accentMagenta' };

  return { value: '✓', unit: '', formatLine, storyLine, accentClass: 'accentCyan' };
}

// Suppress unused import warning — ParsedSection and ParsedSectionType are used
// indirectly via the sections parameter type in buildSectionedStoryMovements
void (undefined as unknown as ParsedSection);
void (undefined as unknown as ParsedSectionType);
