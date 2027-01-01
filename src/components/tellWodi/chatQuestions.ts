import { readClockAnswer } from '../../utils/clockAnswer';
import type { StoryExerciseResult, MovementResult } from '../logging/story/types';
import { getWeightStep } from '../logging/story/types';
import { alternativeSubstitution, buildSubstitutionPatch, namedSwap } from '../logging/story/substitutionPatch';
import { getScoredBlocks, mergeBlockPatch, scopeResultToBlock } from '../logging/story/blockScoping';
import { openQuantitySlot, resolveBlockScore } from '../../services/blockScore';
import { loggedAsTotal } from '../../services/workloadFromResults';
import { getLadderRungValue } from '../../utils/ladderRungs';
import { pluralizeMovementLabel } from '../../utils/movementPlural';
import { parseTimeCapSeconds } from '../../utils/timeCap';
import { knownLoadUnit, rxLoadUnit, type LoadUnit } from '../../utils/loadUnits';
import { weightRow } from '../../utils/stepGrid';
import { setLoadUnit } from '../logging/story/athleteLoadUnit';
import { habitKey, type SwapHabit, type SwapUnit } from '../../services/wodiAgent/athleteHabits';
import { personalIntervalCount } from '../logging/story/intervalRounds';
import { buildPartialRows, ladderPartialRows } from '../logging/story/partialRoundRows';
import { stripMovementRolePrefix } from '../../utils/movementNameMatch';
import type { MovementEquipment, ParsedMovement, ParsedWorkout, ParseUncertainty, WorkoutPartKind } from '../../types';
import { askableUncertainty } from '../../services/parseUncertainty';
import { boardRange, boardNumbers } from '../../services/recipe/boardNumbers';
import { athleteLoops, recipeBlockAt, recipeIndex } from '../../services/recipe/totals';
import type { Ask, RecipeBlock } from '../../services/recipe/types';
import { askBlockPaths, isInsideBlocks } from '../../services/recipe/askScope';
import { toMetres } from '../../utils/distanceUnits';
import { distinctPieceSections, sectionSetCount } from '../../utils/sectionShape';
import { lastLoadKey, lastLoadKeyFor, type LastLoad } from '../../utils/lastLoadHistory';
import { resolveMovement } from '../../data/movementRegistry';
import { FORMAT_LABELS } from '../home/unfinishedPoster';

const NO_HABITS: ReadonlyMap<string, SwapHabit> = new Map();
const NO_IDS: ReadonlySet<string> = new Set();

/**
 * What the chat still needs to know, and how an answer lands on the workout.
 *
 * THE APP DECIDES WHAT TO ASK; THE AI ONLY DECIDES HOW TO SAY IT. The list is built from the same
 * per-block results the forms fill and `toLegacyResult` saves, so a question can only exist for a
 * field the save actually reads — the chat and the forms can never disagree about what a workout
 * needs. The AI is handed this list and may only answer items on it (see tellWodiReader.ts).
 *
 * Every slot has a stable id, so an answered or skipped slot is never asked twice — the thing the
 * owner's Instinct conversation got wrong.
 */

export type ChatSlotKind =
  | 'structure' // the part didn't say how many rounds/sets (and reps): how they did it — the part is read again with it
  | 'time'      // finish time, seconds
  | 'rounds'    // rounds completed (+ extra reps)
  | 'reps'      // an open max-reps count — the part's score, or a practice block's max test
  | 'count'     // one open movement's own count, when it isn't the score: a station, the dips in a circuit
  | 'ladder'    // the last rung of a ladder they finished ("through the 12s")
  | 'partial'   // how far into the next rung they got — the moves they finished, in board order
  | 'weight'    // a load, optionally a start→end build
  | 'maxset'    // the set a strength block ends on, taken to max reps: its reps and its bar
  | 'distance'  // a distance the athlete covered
  | 'duration'  // a hold, seconds
  | 'choice'    // the board's own either/or ("200 DU / 400 singles")
  | 'score'     // an unclassified part: whatever they scored
  | 'unit'      // kg or lb — asked only when a weight was given and nothing says which
  | 'sets'      // how many sets/intervals were done — OPTIONAL, filled only when mentioned
  | 'swap'      // did something else instead ("switched the run to echo bike") — OPTIONAL
  | 'amount'    // how much of a swap they did, when nothing converts the board's number to it
  | 'share'     // partner work split between athletes: how much of it was theirs (a percentage)
  | 'times'     // a loop repeated as far as they got that the score doesn't count: how many times THEY did it
  | 'clarify';  // something the board reader couldn't settle — its own question (ParseUncertainty)

export interface ChatSlot {
  id: string;
  kind: ChatSlotKind;
  exerciseIndex: number;
  /**
   * The section this slot belongs to, when the part is several separately scored blocks. The
   * block is asked as a part of its own (scopeResultToBlock) and its answers fold back into the
   * part (mergeBlockPatch) — the same two steps the form's block pages take.
   */
  block?: number;
  /** A 'count' slot's unit: the quantity the board left open on that movement. */
  metric?: 'reps' | 'calories' | 'distance';
  /** A distance 'count' slot's unit: the row's own ("20 km" is asked in km), metres when it says none. */
  lengthUnit?: string;
  /** A 'count' slot: the number is the block's total, not one round's or set's (loggedAsTotal). */
  total?: boolean;
  /** A 'count' slot: what one repeat of the block is called — "round" or "set". */
  per?: 'round' | 'set';
  /**
   * A 'count' slot: the numbers the board itself offers — both columns of "8/10 cal", the span of
   * "10-12". The one-tap answers; any other number can still be typed.
   */
  picks?: number[];
  /** A 'count' slot inside a range the board gives: asked a move at a time (moveQuestion). */
  range?: boolean;
  /** A ranged slot with an either/or: the other movement's own numbers ("60-80 singles"). */
  otherPicks?: number[];
  /** A 'ladder' slot: the rungs to offer, in order — the board's and a few beyond it. */
  rungs?: number[];
  /** The AI's own question for it (Ask.question) — said as it is where one card asks one thing. */
  prompt?: string;
  /** What the slot is about, in words the athlete and the AI both read. */
  subject: string;
  /** Movement names the slot writes to (weight / choice). */
  movementNames?: string[];
  /** The rows (movementKey) the slot writes to, when the AI named the blocks its question is
   *  about. Absent = every row of one of movementNames. */
  movementKeys?: string[];
  /** A choice slot's two sides, board-first: [as written, the alternative]. */
  options?: string[];
  /** The board's Rx loads for a weight slot, in the board's own unit (`rxUnit`). */
  rxWeights?: number[];
  /** The unit the board wrote its Rx in — the athlete may lift in the other. */
  rxUnit?: LoadUnit;
  /** A weight slot's unit when something says it (board, profile, or the athlete); else unknown. */
  unit?: LoadUnit;
  /** The implement a weight slot is for — sets the step between the one-tap answers. */
  equipment?: MovementEquipment;
  /** A pair of dumbbells or kettlebells — the weight is answered per bell, and said "2 × 16 kg". */
  pair?: boolean;
  /**
   * The board's either/or is this same movement without the load ("box step-up with dumbbell or
   * bodyweight"): "No weight" is an answer on the weight card, and it saves the board's other side.
   */
  orBodyweight?: boolean;
  /**
   * A weight slot after another movement in the same part already has its load: that load, so
   * "same" is one tap. Often the same kettlebell or dumbbell — often not, so it's asked, never copied.
   */
  sameAs?: EarlierLoad;
  /**
   * A rounds slot on AMRAP intervals: how many work windows are the athlete's own. "About 4 per
   * round" is a full answer — the app multiplies, the model never does (applyAnswer).
   */
  intervals?: number;
  /**
   * A time slot's cap, seconds — the board's ceiling. Offered as a one-tap answer, and tells the
   * reader which unit a bare "27" is in: under a 35-min cap it can only be minutes.
   */
  cap?: number;
  /** Asked out loud. A slot that isn't is still offered to the AI, filled only if mentioned. */
  asked: boolean;
  /**
   * Already answered — this is what the athlete said ("18:30"). Offered to the AI only so a typed
   * correction ("oops, 19:30 not 18:30") can land; never asked again unless they reopen it.
   */
  answered?: string;
  /**
   * What the athlete usually does instead (see athleteHabits.ts). On a swap it turns the silent
   * slot into a question; on a choice it puts their usual side first. Offered, never filled in.
   */
  usually?: string;
  /**
   * A swap habit's amount for today's board, at last time's scale ("900 m" of bike for a 300m run)
   * — so the usual swap AND its usual amount are one tap. Offered, never filled in. `value` is the
   * first time the movement comes up; `range` its smallest and biggest, when the board writes it at
   * several lengths (400 / 800 / 1200 / 1600 m of run is 1200–4800 m of bike, never just "1200 m").
   */
  usualAmount?: { value: number; unit: SwapUnit; range?: { low: number; high: number } };
  /**
   * A 'share' slot: the even split as a percentage (50 in pairs), and the team's rounds once they
   * are known — so "8" on a 14-round AMRAP reads as 8 of the 14.
   */
  evenShare?: number;
  teamRounds?: number;
  /** A 'times' slot: the loop's place in the part's recipe — where the count is kept. */
  loopPath?: string;
  /** A 'clarify' slot's flag: the question, how it's answered, and the field the answer goes in. */
  uncertainty?: ParseUncertainty;
}

/** The load an earlier movement in the part was given — what "same weight" means. */
export interface EarlierLoad {
  movement: string;
  weight: number;
  weightEnd: number | null;
  weights: number[] | null;
  /** The same lift, weighed in an earlier part of the session — carried over and said, not asked. */
  sameLift?: boolean;
}

/** One answer, as the AI (or a tapped chip) gives it. Every value is nullable: blank is an answer. */
export interface SlotAnswer {
  id: string;
  skipped: boolean;
  seconds: number | null;
  count: number | null;
  extraReps: number | null;
  weight: number | null;
  weightEnd: number | null;
  /** A weight for EACH set, in order ("60, 65, 70, 75, 80"); weight / weightEnd are its ends. */
  weights: number[] | null;
  /** A count for EACH set, in order ("8, 8, 6, 6"); `count` is their typical set. */
  counts: number[] | null;
  choice: string | null;
  /** The movement done instead, in the athlete's words ("echo bike"). */
  swapTo: string | null;
  /** How much of it, for ONE occurrence — only when they said so. */
  swapAmount: number | null;
  /** The unit swapAmount was said in ("20 cal", "900m"); null = the substitute's own unit. */
  swapUnit: SwapUnit | null;
  /** A rounds count given PER INTERVAL ("4 each round") rather than the total. */
  perInterval: boolean;
  /** The weight unit, only when they said it ("53 lb", "pounds"). */
  unit: LoadUnit | null;
  /** No load at all — a band, bodyweight, "no weight". An answer, not a skip. */
  noLoad: boolean;
  /**
   * A 'partial' answer: every move they finished in the round they didn't complete, in any order
   * — people start a round on different moves. [] = none of it.
   */
  moves: string[] | null;
}

export const EMPTY_ANSWER: Omit<SlotAnswer, 'id'> = {
  skipped: false, seconds: null, count: null, extraReps: null, weight: null, weightEnd: null, weights: null, counts: null,
  choice: null, swapTo: null, swapAmount: null, swapUnit: null, perInterval: false, unit: null, noLoad: false, moves: null,
};

const isScoredKind = (r: StoryExerciseResult): boolean =>
  r.kind === 'score_time' || r.kind === 'score_rounds' || r.kind === 'score_open_reps';

/**
 * Rungs offered past the board's last written one. An open ladder ("4-6-8-…" on a clock) has no
 * last rung, so the buttons reach well beyond it — and any rung further still can be typed
 * (`ladderIndex`), since the climb goes on as far as the athlete did.
 */
const LADDER_EXTRA_RUNGS = 8;

/** Which rung (0-based) of the climb a number is — any rung, written on the board or past it. */
function ladderIndex(ladder: readonly number[], value: number): number {
  if (ladder.length === 0) return -1;
  // Far past any board: an 18-min ladder of +2 tops out in the 30s, a +1 ladder well under 200.
  for (let n = 0; n < 200; n++) if (getLadderRungValue(ladder, n) === value) return n;
  return -1;
}

/**
 * The moves of the rung or round they didn't finish, in board order, each with what finishing it
 * adds: a ladder's next rung, or an AMRAP round's own reps — the form's checklist rows.
 *
 * Every move of the level is offered, the fixed add-on too ("200 m run" each level): people start
 * a round on any move, so the run can be the first thing done in a level they didn't finish (owner,
 * 2026-12-05). It climbs no reps — the save counts its own distance from the name.
 */
function partialMoves(r: StoryExerciseResult): { name: string; reps: number }[] {
  return (r.exercise.ladderReps ?? []).length > 0 ? ladderPartialRows(r) : buildPartialRows(r.movementResults);
}

/** `total` over `parts` whole numbers that add back up to it: 22 over 5 is 5, 5, 4, 4, 4. */
/**
 * Is the athlete's count for this movement the whole of it? Either the board says it is entered as
 * a total, or the part is one pass of fixed work ("30 min Zone 2 bike"), where one round IS the
 * whole — there is no "each set" to ask about.
 */
function countedWhole(r: StoryExerciseResult, movement: ParsedMovement, metric: 'reps' | 'distance' | 'calories'): boolean {
  return loggedAsTotal(movement, metric) || (!isScoredKind(r) && r.kind !== 'intervals' && r.setsTotal <= 1);
}

/** A loop in the athlete's words: "400 m Run", "10 Wall Ball + 10 Burpee". */
function loopName(block: RecipeBlock | undefined): string {
  const said = (block?.items ?? []).flatMap((item) => {
    if (!('movement' in item)) return [];
    const { name, kind, amount, distanceUnit } = item.movement;
    const n = amount.value ?? amount.men ?? amount.low;
    if (n == null) return [name];
    const unit = kind === 'distance' ? ` ${distanceUnit ?? 'm'}` : kind === 'calories' ? ' cal' : kind === 'seconds' ? ' s' : '';
    return [`${n}${unit} ${name}`];
  });
  return said.length > 0 ? said.join(' + ') : 'that loop';
}

/** The even split of a part's partner work (0.5 in pairs) — only when some of its work is split. */
function splitShare(r: StoryExerciseResult): number | undefined {
  const part = r.exercise.recipe;
  if (!part || part.share == null || part.share >= 1) return undefined;
  const split = [...recipeIndex(part).movements.values()].some((m) => m.shared === 'split');
  return split ? part.share : undefined;
}

function spreadEvenly(total: number, parts: number): number[] {
  const base = Math.floor(total / parts);
  return Array.from({ length: parts }, (_, index) => base + (index < total - base * parts ? 1 : 0));
}

/**
 * The result a slot is about — the part, or for a block's slot the block scoped to a part of its
 * own, which is what the question was built from.
 */
function slotResult(results: readonly StoryExerciseResult[], slot: ChatSlot): StoryExerciseResult | undefined {
  const whole = results.find((r) => r.exerciseIndex === slot.exerciseIndex);
  if (!whole || slot.block == null) return whole;
  const block = getScoredBlocks(whole.exercise).find((b) => b.sectionIndex === slot.block);
  return block ? scopeResultToBlock(whole, block) : whole;
}

/** Load movements, one entry per distinct movement name (a lift that recurs is one barbell). */
function distinctLoadMovements(result: StoryExerciseResult): MovementResult[] {
  const seen = new Set<string>();
  return (result.movementResults ?? []).filter((mr) => {
    const key = mr.movement.name.toLowerCase();
    if (mr.kind !== 'load' || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** One name for a movement, whatever role prefix or case the row carries ("Buy-In: Run" is Run). */
function sameMovement(a: string, b: string): boolean {
  return stripMovementRolePrefix(a).trim().toLowerCase() === stripMovementRolePrefix(b).trim().toLowerCase();
}

/** An ask names a row by the row's movement, or by the board's other side of it (a choice). */
function coversRow(name: string, mr: MovementResult): boolean {
  return sameMovement(name, mr.movement.name) || (mr.movement.alternative?.name != null && sameMovement(name, mr.movement.alternative.name));
}

/**
 * A part scored block by block gets its asks block by block: each ask goes to the first block
 * holding a movement it covers; a whole-part ask (covering nothing) to the first block.
 */
function asksByBlock(asks: readonly Ask[], blocks: readonly StoryExerciseResult[]): Ask[][] {
  const out: Ask[][] = blocks.map(() => []);
  for (const ask of asks) {
    const at = blocks.findIndex((b) => (b.movementResults ?? []).some((mr) => ask.covers.some((name) => coversRow(name, mr))));
    out[at >= 0 ? at : 0]?.push(ask);
  }
  return out;
}

/** The rows a question is about: the movements it covers, in the blocks it names (or anywhere). */
function askRows(ask: Ask, r: StoryExerciseResult): MovementResult[] {
  const paths = askBlockPaths(r.exercise.recipe?.recipe, ask);
  return (r.movementResults ?? []).filter((mr) => (
    (!paths || isInsideBlocks(mr.movement.recipePath, paths)) && ask.covers.some((name) => coversRow(name, mr))
  ));
}

/**
 * The rows a weight question leaves to questions more closely about them: "what did you use for
 * the light sets?" asked of the whole part, beside "what weight for the working sets?". Each set
 * belongs to one question, so an answer never writes over a weight given for other sets.
 */
function rowsAskedCloser(ask: Ask, asks: readonly Ask[], r: StoryExerciseResult): ReadonlySet<MovementResult> {
  if (ask.type !== 'weight') return new Set();
  const own = askRows(ask, r);
  return new Set(asks
    .filter((other) => other !== ask && !other.optional && (other.type === 'weight' || other.type === 'max_set'))
    .map((other) => askRows(other, r))
    .filter((rows) => rows.length < own.length)
    .flat()
    .filter((mr) => own.includes(mr)));
}

/** The set a strength block ends on, taken to max reps: its reps and its bar, one card. */
function maxSetSlot(r: StoryExerciseResult, key: string, i: number): ChatSlot {
  const mr = r.movementResults?.[0];
  return {
    id: `${key}.maxset`, kind: 'maxset', exerciseIndex: i, subject: r.exercise.name,
    movementNames: [mr?.movement.name ?? r.exercise.name],
    unit: knownLoadUnit(mr?.movement), equipment: mr?.movement.equipment, asked: true,
  };
}

/** Every movement once — a lift that recurs across tiers is one swap decision. */
function distinctMovements(result: StoryExerciseResult, rows: readonly MovementResult[] = result.movementResults ?? []): MovementResult[] {
  const seen = new Set<string>();
  return rows.filter((mr) => {
    const key = mr.movement.name.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * The board's either/or may be the same movement done without the load — "dumbbell box step-up or
 * bodyweight", "weighted pull-up / pull-up". Where the AI didn't ask "which one?" about it, the
 * weight card offers "no weight" as an answer. It only ever adds that button: a "which one?" the AI
 * asked is always asked (dumbbell vs kettlebell push press share a family and are both loaded).
 * Same movement = the registry's one identity (resolveMovement), never a name match.
 */
function isLoadOrBodyweight(mr: MovementResult): boolean {
  const alternative = mr.movement.alternative?.name;
  if (mr.kind !== 'load' || !alternative) return false;
  const family = resolveMovement(mr.movement.name).familyId;
  return family != null && family === resolveMovement(alternative).familyId;
}

const loadAnswered = (mr: MovementResult): boolean =>
  (mr.weight != null && mr.weight > 0) || mr.loadMode === 'bodyweight';

/**
 * Today's board amount at the habit's last scale — 300m of run at "600m run → 1800m bike" is 900m.
 * Only when the board writes this movement in the unit last time's swap was measured from.
 */
function amountAtScale(movement: ParsedMovement, habit: SwapHabit): ChatSlot['usualAmount'] {
  const scale = habit.scale;
  if (!scale) return undefined;
  const board = { reps: movement.reps, distance: movement.distance, calories: movement.calories }[scale.from];
  if (!board || board <= 0) return undefined;
  const value = Math.round(board * scale.ratio);
  return value > 0 ? { value, unit: scale.to } : undefined;
}

/** The habit's amount the first time the movement comes up, and its range when the lengths differ. */
function usualAmountFor(r: StoryExerciseResult, first: MovementResult, habit: SwapHabit): ChatSlot['usualAmount'] {
  const amount = amountAtScale(first.movement, habit);
  if (!amount) return undefined;
  const name = first.movement.name.toLowerCase();
  // Every place the board writes it: a flat list repeats the row, a ladder's tiers keep their own.
  const written = [
    ...(r.movementResults ?? []).map((mr) => mr.movement),
    ...(r.exercise.sections ?? []).flatMap((section) => section.movements ?? []),
  ];
  const all = written
    .filter((movement) => movement.name.toLowerCase() === name)
    .map((movement) => amountAtScale(movement, habit)?.value ?? 0)
    .filter((v) => v > 0);
  const low = Math.min(amount.value, ...all);
  const high = Math.max(amount.value, ...all);
  return high > low ? { ...amount, range: { low, high } } : amount;
}

/** A load as the results carry it — on the movement, or on the result for a single lift. */
type GivenLoad = Pick<MovementResult, 'weight' | 'weightEnd' | 'loadMode' | 'setWeights'>;

/** Each load a part asks for, in board order: its movement's name and kit, and what was given. */
function partLoads(r: StoryExerciseResult): { movement: ParsedMovement; given: GivenLoad }[] {
  if (usesResultLevelLoad(r)) {
    const movement = r.movementResults?.[0]?.movement ?? { name: r.exercise.name };
    return [{ movement, given: r }];
  }
  return distinctLoadMovements(r).map((mr) => ({ movement: mr.movement, given: mr }));
}

function asEarlier(name: string, given: GivenLoad): EarlierLoad | undefined {
  if (!(given.weight != null && given.weight > 0)) return undefined;
  return {
    movement: stripMovementRolePrefix(name),
    weight: given.weight,
    weightEnd: given.loadMode === 'range' ? given.weightEnd ?? null : null,
    weights: given.loadMode === 'per_set' ? given.setWeights ?? null : null,
  };
}

/** One weight throughout — not a build from one load to another, nor sets at different loads. */
function isOneLoad(load: EarlierLoad): boolean {
  if (load.weightEnd != null && load.weightEnd !== load.weight) return false;
  return new Set((load.weights ?? []).filter((w) => w > 0)).size <= 1;
}

/**
 * The load a slot offers as "same", if any. First the same lift in an earlier part — a snatch
 * practised before the metcon is usually the same bells. Then, in a metcon, the nearest earlier
 * movement of the part: it is done with the implement you grabbed, so one weight often carries
 * through. A block lifted in sets loads each lift on its own, so it never offers another lift's
 * weight. And only from a load of the same kind: a barbell's number is the whole bar, never what a
 * kettlebell or dumbbell weighs.
 *
 * "Same" is one load. A lift BUILT across an earlier part's sets ("100 → 117.5 kg") was several,
 * so no other part is handed it: carried, a deadlift build landed on a metcon's 60 kg deadlifts
 * (2026-11-25). One load — the practice's 16 kg bells — still carries.
 */
function earlierLoad(earlierParts: readonly StoryExerciseResult[], result: StoryExerciseResult, movement: ParsedMovement): EarlierLoad | undefined {
  const lift = lastLoadKey(movement.name);
  for (const part of [...earlierParts].reverse()) {
    const same = partLoads(part).reverse().find((l) => lastLoadKey(l.movement.name) === lift);
    const offer = same && asEarlier(same.movement.name, same.given);
    if (offer) return isOneLoad(offer) ? { ...offer, sameLift: true } : undefined;
  }
  if (result.kind === 'load') return undefined;
  const loads = partLoads(result);
  const onABar = (m: ParsedMovement): boolean => m.equipment === 'barbell';
  const before = loads.slice(0, loads.findIndex((l) => l.movement.name === movement.name)).reverse();
  const near = before.find((l) => onABar(l.movement) === onABar(movement) && asEarlier(l.movement.name, l.given));
  return near && asEarlier(near.movement.name, near.given);
}

/** A single-lift block keeps its load on the result, not on a movement (see toLegacyResult). */
const usesResultLevelLoad = (r: StoryExerciseResult): boolean =>
  r.kind === 'load' && (r.movementResults?.length ?? 0) <= 1;

function rxPair(mr: MovementResult | undefined): number[] | undefined {
  const rx = mr?.movement.rxWeights;
  const values = [rx?.male, rx?.female].filter((w): w is number => w != null && w > 0);
  const distinct = [...new Set(values)].sort((a, b) => a - b);
  return distinct.length > 0 ? distinct : undefined;
}

/** Two dumbbells or two kettlebells. A barbell is never a pair, whatever count the reader stamped. */
const isPair = (m: ParsedMovement | undefined): boolean =>
  (m?.equipment === 'dumbbell' || m?.equipment === 'kettlebell') && (m.implementCount ?? 1) > 1;

const KETTLEBELLS: Record<string, number[]> = {
  kg: [4, 6, 8, 12, 16, 20, 24, 28, 32, 36, 40, 48],
  lb: [18, 26, 35, 44, 53, 62, 70, 80, 88, 97, 106],
};
/**
 * Every slot the chat could still fill, in the order it asks: part by part down the board — each
 * part's score first (it IS that part's result), then its loads, then its either/or choices —
 * then the weight unit if nothing says it, then anything optional.
 * `closed` holds ids already answered or skipped. `habits` are the athlete's usual swaps, keyed by
 * `habitKey` of the board's movement. `reopened` holds ids the athlete asked to answer again
 * ("Change", or a correction they typed): listed even though the results already carry a value.
 */
export function openSlots(
  results: StoryExerciseResult[],
  closed: ReadonlySet<string>,
  habits: ReadonlyMap<string, SwapHabit> = NO_HABITS,
  teamSize?: number,
  reopened: ReadonlySet<string> = NO_IDS,
): ChatSlot[] {
  /** Still to ask: nothing fills it yet, or the athlete is answering it again. */
  const toAsk = (id: string, filled: boolean): boolean => reopened.has(id) || !filled;
  const multiPart = results.length > 1;
  const asked: ChatSlot[] = [];
  const optional: ChatSlot[] = [];

  /**
   * One part's questions. A block of a part scored block by block arrives already scoped to a
   * part of its own (scopeResultToBlock), so it is asked exactly as a part would be — `key`
   * keeps its ids apart from its sibling blocks', `block` sends its answers back to it.
   */
  const askPart = (r: StoryExerciseResult, asks: readonly Ask[], earlierParts: readonly StoryExerciseResult[], key: string, part: string, block?: number): void => {
    // One part at a time, in board order — its score, its loads, its choices — so the chat never
    // jumps from the metcon's rounds to the strength's weights and back to the metcon's bar.
    // How the work was done, when the part doesn't say — asked before anything that depends on it.
    const structure: ChatSlot[] = [];
    const scores: ChatSlot[] = [];
    const loads: ChatSlot[] = [];
    const choices: ChatSlot[] = [];
    const i = r.exerciseIndex;
    // The rows the ask being read is about, when the AI named its blocks (set per ask below).
    let scope: MovementResult[] | undefined;
    const push = (list: ChatSlot[], given: ChatSlot): void => {
      const slot = scope && given.movementNames
        ? { ...given, movementKeys: scope.filter((mr) => given.movementNames!.some((n) => coversRow(n, mr))).map((mr) => mr.movementKey) }
        : given;
      // Two asks that land on the same answer (one lift asked twice) are one question: its id is
      // where the answer is written, so a second would only be a duplicate of it.
      const taken = [structure, scores, loads, choices, optional].some((l) => l.some((s) => s.id === slot.id));
      if (!closed.has(slot.id) && !taken) list.push(block != null ? { ...slot, block } : slot);
    };
    const partKey = key;
    const ladder = r.kind === 'score_rounds' ? r.exercise.ladderReps ?? [] : [];
    const blockScore = isScoredKind(r) ? resolveBlockScore(r.exercise) : undefined;
    const openScore = blockScore?.type === 'open_reps' ? blockScore : undefined;
    // The open movement whose count IS the part's score. Several open movements are each their
    // own count (a station board), never one score.
    const scoreMovement = r.kind === 'score_open_reps' && openScore?.movements.length === 1 ? openScore.movements[0] : undefined;

    const resultLevel = (r.kind === 'load' || r.kind === 'reps') && (r.movementResults?.length ?? 0) <= 1;
    // WHAT to ask is the AI's: `asks`, decided in the same reading as the board. Each ask only
    // becomes the chat's card for it — the board's numbers on it, and where its answer is written.
    // Never a question the AI didn't ask, never one of its questions dropped for a rule of ours.
    const rowsOf = (ask: Ask): MovementResult[] => distinctMovements(r, scope).filter((mr) => ask.covers.some((name) => coversRow(name, mr)));
    // A movement whose either/or the AI asks about on its own: the weight card doesn't answer it too.
    const choiceAsked = (mr: MovementResult): boolean => asks.some((ask) => ask.type === 'choice' && ask.covers.some((name) => coversRow(name, mr)));
    for (const ask of asks) {
      // The blocks the AI says the question is about: its answer lands on the rows in them and on
      // no other row of the same lift (an empty bar before the working sets is not asked) — nor on
      // a row another weight question is more closely about.
      const paths = askBlockPaths(r.exercise.recipe?.recipe, ask);
      const closer = rowsAskedCloser(ask, asks, r);
      scope = paths || closer.size > 0
        ? (r.movementResults ?? []).filter((mr) => (!paths || isInsideBlocks(mr.movement.recipePath, paths)) && !closer.has(mr))
        : undefined;
      const key = paths ? `${partKey}.at${ask.blocks!.join('+')}` : partKey;
      const list = (fallback: ChatSlot[]): ChatSlot[] => (ask.optional ? optional : fallback);
      const said = (slot: ChatSlot): ChatSlot => ({ ...slot, ...(ask.question ? { prompt: ask.question } : {}), ...(ask.optional ? { asked: false } : {}) });
      const rows = rowsOf(ask);
      switch (ask.type) {
        case 'structure': {
          // Never filled by an answer: their words go back to the reader with the part, and the
          // part read again no longer asks it.
          if (!toAsk(`${key}.structure`, false)) break;
          push(list(structure), said({ id: `${key}.structure`, kind: 'structure', exerciseIndex: i, subject: part, asked: true }));
          break;
        }
        case 'time': {
          if (!toAsk(`${key}.time`, (r.timeSeconds ?? 0) > 0)) break;
          const cap = r.exercise.recipe?.logging.timeCapSeconds ?? parseTimeCapSeconds(r.exercise.prescription);
          const slot = said({ id: `${key}.time`, kind: 'time', exerciseIndex: i, subject: part, asked: true, ...(cap ? { cap } : {}) });
          // OPEN: the card holds one time. A time for each set (per: 'set') is what the AI asked,
          // and the card can't take it yet — so it never says it can.
          push(list(scores), ask.per === 'set' ? { ...slot, prompt: undefined } : slot);
          break;
        }
        case 'rounds_reps':
        case 'ladder_rung': {
          // Rounds (or the last rung finished), then how far into the next — the moves done, in
          // order. A part on several windows has no single unfinished round. Which of the two is
          // the AI's answer: `ladder` holds rungs only when it said ladder_rung (recipeToExercise).
          const step = r.ladderStep ?? 0;
          const intervals = personalIntervalCount(r, teamSize);
          const moves = partialMoves(r);
          // A list, even an empty one, is an answer: the level card says "none of it" as [].
          const partialAsked = r.partialMovements != null || (r.partialReps ?? 0) > 0;
          if (ladder.length > 0 && toAsk(`${key}.ladder`, step > 0)) {
            push(list(scores), said({
              id: `${key}.ladder`, kind: 'ladder', exerciseIndex: i, subject: part, asked: true,
              rungs: Array.from({ length: Math.max(ladder.length, step + 1) + LADDER_EXTRA_RUNGS }, (_, n) => getLadderRungValue(ladder, n)),
            }));
          } else if (ladder.length === 0 && toAsk(`${key}.rounds`, (r.rounds ?? 0) > 0)) {
            push(list(scores), said({
              id: `${key}.rounds`, kind: 'rounds', exerciseIndex: i, subject: part, asked: true,
              ...(intervals && intervals > 1 ? { intervals } : {}),
            }));
          } else if ((ladder.length > 0 || (moves.length > 1 && !(intervals && intervals > 1))) && toAsk(`${key}.partial`, partialAsked)) {
            push(list(scores), said({ id: `${key}.partial`, kind: 'partial', exerciseIndex: i, subject: part, asked: true, options: moves.map((m) => m.name) }));
          }
          if (ladder.length === 0 && toAsk(`${key}.extra`, (r.partialReps ?? 0) > 0)) {
            // The extra reps ride on the rounds answer; listed so a later "…plus 12" still lands.
            push(optional, { id: `${key}.extra`, kind: 'rounds', exerciseIndex: i, subject: `${part} (extra reps)`, asked: false });
          }
          break;
        }
        case 'count': {
          // The part's own open count: its score movement, or a block whose score is its reps.
          const partCount = r.kind === 'reps' && (block != null || resultLevel);
          for (const mr of rows.length > 0 ? rows : [undefined]) {
            // Where the number is written is the save's: the part's own score, a lift's max set,
            // or the movement's count in the unit the save reads it in (countedWhole).
            if (partCount || (r.kind === 'score_open_reps' && (!mr || (scoreMovement != null && sameMovement(scoreMovement.name, mr.movement.name))))) {
              if (!toAsk(`${key}.reps`, (r.maxReps ?? 0) > 0)) continue;
              const named = mr?.movement ?? scoreMovement;
              push(list(scores), said({
                id: `${key}.reps`, kind: 'reps', exerciseIndex: i, subject: part, asked: true, ...(named ? { movementNames: [named.name] } : {}),
                ...(openScore && openScore.intervals > 1 ? { intervals: openScore.intervals } : {}),
              }));
            } else if (!mr) {
              continue;
            } else {
              const board = boardNumbers(r.exercise, mr.movement);
              const metric = openQuantitySlot(mr.movement) ?? board?.metric ?? boardUnit(mr);
              const id = `${key}.count.${mr.movement.name.toLowerCase()}`;
              if (!toAsk(id, (mr[metric] ?? 0) > 0)) continue;
              push(list(isScoredKind(r) ? scores : loads), said({
                id, kind: 'count', exerciseIndex: i,
                subject: stripMovementRolePrefix(mr.substitution?.selectedName ?? mr.movement.name), movementNames: [mr.movement.name],
                metric, ...(metric === 'distance' && mr.movement.unit && mr.movement.unit !== 'm' ? { lengthUnit: mr.movement.unit } : {}),
                total: countedWhole(r, mr.movement, metric), per: isScoredKind(r) || r.kind === 'intervals' ? 'round' : 'set',
                ...(board ? { picks: board.numbers } : {}), ...(ask.range ? { range: true, ...boardRange(r.exercise, mr.movement) } : {}), asked: true,
              }));
            }
          }
          break;
        }
        case 'weight': {
          if (usesResultLevelLoad(r)) {
            if (!toAsk(`${key}.weight`, (r.weight ?? 0) > 0) || r.loadMode === 'bodyweight') break;
            const mr = r.movementResults?.[0];
            const sameAs = earlierLoad(earlierParts, r, mr?.movement ?? { name: r.exercise.name });
            push(list(loads), said({
              id: `${key}.weight`, kind: 'weight', exerciseIndex: i, subject: r.exercise.name,
              movementNames: [mr?.movement.name ?? r.exercise.name],
              rxWeights: rxPair(mr), ...(rxPair(mr) ? { rxUnit: rxLoadUnit(mr?.movement) } : {}),
              unit: knownLoadUnit(mr?.movement), equipment: mr?.movement.equipment, asked: true,
              ...(isPair(mr?.movement) ? { pair: true } : {}),
              ...(sameAs ? { sameAs } : {}),
            }));
            break;
          }
          // One answer for every movement the ask covers: lifts on one bar share its weight.
          const group = rows.filter((mr) => mr.kind === 'load');
          if (group.length === 0) break;
          const weightSlot = (lifts: MovementResult[]): ChatSlot => {
            const [mr] = lifts;
            const sameAs = earlierLoad(earlierParts, r, mr.movement);
            return {
              id: `${key}.weight.${lifts.map((g) => g.movement.name.toLowerCase()).join(' + ')}`, kind: 'weight', exerciseIndex: i,
              subject: lifts.map((g) => stripMovementRolePrefix(g.movement.name)).join(' + '),
              movementNames: lifts.map((g) => g.movement.name),
              rxWeights: rxPair(mr), ...(rxPair(mr) ? { rxUnit: rxLoadUnit(mr.movement) } : {}),
              unit: knownLoadUnit(mr.movement), equipment: mr.movement.equipment, asked: true,
              ...(isPair(mr.movement) ? { pair: true } : {}),
              ...(isLoadOrBodyweight(mr) && !choiceAsked(mr) ? { orBodyweight: true } : {}),
              ...(sameAs ? { sameAs } : {}),
            };
          };
          // Several movements are asked a weight each, on one card — people often go heavier on one
          // than the other, and "Same weight for all" on the pad is one tap when they didn't (owner,
          // 2026-12-06). A complex is one bar for every movement, so it has one weight.
          if (group.length > 1 && !r.exercise.complex) {
            for (const lift of group) {
              const own = weightSlot([lift]);
              if (toAsk(own.id, loadAnswered(lift))) push(list(loads), own);
            }
            break;
          }
          const together = weightSlot(group);
          if (!toAsk(together.id, group.every(loadAnswered))) break;
          push(list(loads), said(together));
          break;
        }
        case 'max_set': {
          if (!toAsk(`${key}.maxset`, (r.maxReps ?? 0) > 0)) break;
          push(list(loads), said(maxSetSlot(r, key, i)));
          break;
        }
        case 'distance': {
          if (r.kind === 'distance') {
            if (toAsk(`${key}.distance`, (r.distanceValue ?? 0) > 0)) {
              push(list(scores), said({ id: `${key}.distance`, kind: 'distance', exerciseIndex: i, subject: r.exercise.name, asked: true }));
            }
            break;
          }
          for (const row of rows) {
            const id = `${key}.count.${row.movement.name.toLowerCase()}`;
            if (!toAsk(id, (row.distance ?? 0) > 0)) continue;
            push(list(isScoredKind(r) ? scores : loads), said({
              id, kind: 'count', exerciseIndex: i, subject: stripMovementRolePrefix(row.movement.name), movementNames: [row.movement.name],
              metric: 'distance', ...(row.movement.unit && row.movement.unit !== 'm' ? { lengthUnit: row.movement.unit } : {}),
              total: countedWhole(r, row.movement, 'distance'), per: isScoredKind(r) || r.kind === 'intervals' ? 'round' : 'set', asked: true,
            }));
          }
          break;
        }
        case 'hold': {
          if (!toAsk(`${key}.duration`, (r.durationSeconds ?? 0) > 0)) break;
          push(list(scores), said({
            id: `${key}.duration`, kind: 'duration', exerciseIndex: i, asked: true,
            subject: rows.length > 0 ? stripMovementRolePrefix(rows[0].movement.name) : r.exercise.name,
          }));
          break;
        }
        case 'choice': {
          // The AI asked which one: it is asked. Folding it into the weight card because the two
          // names share a family dropped "twin dumbbells or kettlebells?" on push presses.
          for (const mr of rows.filter((row) => row.movement.alternative?.name)) {
            const id = `${key}.choice.${mr.movement.name.toLowerCase()}`;
            if (!toAsk(id, Boolean(mr.substitution))) continue;
            const alternative = mr.movement.alternative!.name;
            const habit = habits.get(habitKey(mr.movement.name));
            push(list(choices), said({
              id, kind: 'choice', exerciseIndex: i,
              subject: mr.sectionType === 'cash_out' ? 'Cash-out' : mr.sectionType === 'buy_in' ? 'Buy-in' : mr.movement.name,
              movementNames: [mr.movement.name],
              options: [mr.movement.name, alternative], asked: true,
              ...(habit && habitKey(habit.usually) === habitKey(alternative) ? { usually: alternative } : {}),
            }));
          }
          break;
        }
        case 'times': {
          // A loop repeated as far as they got that the score doesn't count: the loop the covered
          // movements sit in. Unanswered, it isn't counted.
          const recipe = r.exercise.recipe;
          if (!recipe) break;
          const paths = rows.map((row) => row.movement.recipePath).filter((p): p is string => p != null);
          const loopPath = athleteLoops(recipe).counted.find((loop) => paths.some((p) => p.startsWith(`${loop}.`)));
          if (loopPath == null) {
            // Nothing here was repeated as far as they got, so there is no count to keep — "what
            // were your times for the 5 sets?". Still the AI's question: asked as the part's result.
            // OPEN: the card holds one answer, so a question about every set isn't put in its words.
            if (!toAsk(`${key}.score`, Boolean(r.timeSeconds || r.rounds || r.repsTotal || r.weight))) break;
            const slot = said({ id: `${key}.score`, kind: 'score', exerciseIndex: i, subject: part, asked: true });
            push(list(scores), ask.per === 'set' ? { ...slot, prompt: undefined } : slot);
            break;
          }
          const id = `${key}.times.${loopPath}`;
          if (!toAsk(id, r.loopCounts?.[loopPath] != null)) break;
          push(list(scores), said({ id, kind: 'times', exerciseIndex: i, subject: loopName(recipeBlockAt(recipe, loopPath)), loopPath, asked: true }));
          break;
        }
        case 'free': {
          if (!toAsk(`${key}.score`, Boolean(r.timeSeconds || r.rounds || r.repsTotal || r.weight))) break;
          push(list(scores), said({ id: `${key}.score`, kind: 'score', exerciseIndex: i, subject: part, asked: true }));
          break;
        }
      }
    }
    scope = undefined;
    // Partner work split between athletes: the score is the team's, the work is theirs. How much of
    // it they did — an even split is one tap; unanswered, the save takes the even split.
    const evenShare = splitShare(r);
    if (evenShare != null && toAsk(`${key}.share`, r.ownShare != null)) {
      push(scores, {
        id: `${key}.share`, kind: 'share', exerciseIndex: i, subject: part, asked: true,
        evenShare: Math.round(evenShare * 100),
        ...(r.kind === 'score_rounds' && (r.rounds ?? 0) > 0 ? { teamRounds: r.rounds } : {}),
      });
    }
    // Swaps aren't asked — Rx unless they say otherwise — but the athlete mentions them all the
    // time ("switched the run to echo bike"), so every movement is open to one. The exception is a
    // swap they make most times: that one is asked, their usual answer first. A movement with a
    // board choice is left to the choice question, so it's never asked about twice.
    for (const mr of distinctMovements(r)) {
      if (mr.substitution) {
        // A swap nothing converts (300m of run → singles) has no number of its own — asked, so the
        // row never saves the run's metres under the singles' name. A board that wrote no number
        // ("max double-unders") has nothing to convert: the count they give is the swap's own.
        if (mr.substitution.adjustedValue == null && (mr.substitution.originalValue ?? 0) > 0) {
          push(choices, {
            id: `${key}.amount.${mr.movement.name.toLowerCase()}`, kind: 'amount', exerciseIndex: i,
            subject: mr.substitution.selectedName, movementNames: [mr.movement.name], asked: true,
          });
        }
        continue;
      }
      const habit = mr.movement.alternative?.name ? undefined : habits.get(habitKey(mr.movement.name));
      const usualAmount = habit ? usualAmountFor(r, mr, habit) : undefined;
      push(habit ? choices : optional, {
        id: `${key}.swap.${mr.movement.name.toLowerCase()}`, kind: 'swap', exerciseIndex: i,
        subject: stripMovementRolePrefix(mr.movement.name), movementNames: [mr.movement.name], asked: !!habit,
        ...(habit ? { usually: habit.usually } : {}),
        ...(usualAmount ? { usualAmount } : {}),
      });
    }

    // Done as written unless they say otherwise — toLegacyResult already reads a blank as "all".
    if (!isScoredKind(r) && r.setsCompleted == null && r.intervalsCompleted == null && r.setsTotal > 1) {
      push(optional, { id: `${key}.sets`, kind: 'sets', exerciseIndex: i, subject: r.exercise.name, asked: false });
    }
    asked.push(...structure, ...scores, ...loads, ...choices);
  };

  for (const r of results) {
    if (r.skipped || r.kind === 'fixed_dose' || r.kind === 'note') continue;
    const earlierParts = results.slice(0, results.indexOf(r));
    // A part made of separately scored blocks is asked block by block — each its own score.
    const blocks = getScoredBlocks(r.exercise);
    if (blocks.length > 1) {
      const scoped = blocks.map((b) => scopeResultToBlock(r, b));
      const shared = asksByBlock(r.exercise.asks ?? [], scoped);
      blocks.forEach((b, n) => askPart(scoped[n], shared[n], earlierParts, `${r.exerciseIndex}.b${b.sectionIndex}`, b.displayName, b.sectionIndex));
    } else {
      askPart(r, r.exercise.asks ?? [], earlierParts, `${r.exerciseIndex}`, multiPart ? r.exercise.name : 'the workout');
    }
  }

  // A weight was given and nothing says kg or lb — not the board, not their profile, not them.
  // One question for the workout: the answer is the unit they lift in, so it moves every load the
  // board left silent (setLoadUnit). Only ever reached by an athlete with no profile unit yet.
  const unsure = results
    .filter((r) => !r.skipped)
    .flatMap((r) => (r.movementResults ?? [])
      .filter((mr) => mr.kind === 'load' && !knownLoadUnit(mr.movement)
        && ((usesResultLevelLoad(r) ? r.weight : mr.weight) ?? 0) > 0)
      .map((mr) => ({ exerciseIndex: r.exerciseIndex, name: mr.movement.name })));
  if (unsure.length > 0 && !closed.has('unit')) {
    asked.push({
      id: 'unit', kind: 'unit', exerciseIndex: unsure[0].exerciseIndex, subject: 'weight unit',
      movementNames: [...new Set(unsure.map((u) => u.name))], asked: true,
    });
  }

  return [...asked, ...optional];
}


/**
 * What the board reader couldn't settle, as questions — asked before anything else, because the
 * answer can change what the rest of the questions are (a clock length, who did which part). The
 * reader decides WHAT is unclear on any board in any language; this only turns each into a slot.
 */
export function clarifySlots(workout: ParsedWorkout | null | undefined): ChatSlot[] {
  return askableUncertainty(workout).map((flag) => ({
    id: `clarify.${flag.field}`,
    kind: 'clarify',
    exerciseIndex: Number(/^exercises\[(\d+)\]/.exec(flag.field)?.[1] ?? 0),
    subject: flag.question ?? '',
    ...(flag.answer === 'choice' && flag.options?.length ? { options: flag.options.map((o) => o.label) } : {}),
    asked: true,
    uncertainty: flag,
  }));
}

// ─── Applying an answer ──────────────────────────────────────────

function patchResult(
  results: StoryExerciseResult[],
  index: number,
  patch: (r: StoryExerciseResult) => Partial<StoryExerciseResult>,
): StoryExerciseResult[] {
  return results.map((r) => (r.exerciseIndex === index ? { ...r, ...patch(r) } : r));
}

function patchMovements(
  r: StoryExerciseResult,
  slot: Pick<ChatSlot, 'movementNames' | 'movementKeys'>,
  patch: (mr: MovementResult) => Partial<MovementResult>,
): Partial<StoryExerciseResult> {
  const names = new Set((slot.movementNames ?? []).map((n) => n.toLowerCase()));
  const rows = slot.movementKeys ? new Set(slot.movementKeys) : undefined;
  const writes = (mr: MovementResult): boolean => (rows ? rows.has(mr.movementKey) : names.has(mr.movement.name.toLowerCase()));
  return {
    movementResults: (r.movementResults ?? []).map((mr) => (writes(mr) ? { ...mr, ...patch(mr) } : mr)),
  };
}

interface LoadAnswer {
  weight: number | undefined;
  weightEnd: number | undefined;
  loadMode: 'same' | 'range' | 'per_set' | 'bodyweight';
  setWeights: number[] | undefined;
}

/**
 * One weight for every set, a start → end build, or a weight for each set — the three ways an
 * athlete says what they lifted. Every patch states setWeights, so moving from one shape to
 * another never leaves a stale per-set list behind.
 */
function loadPatch(answer: SlotAnswer): LoadAnswer | null {
  // No load at all: answered, with nothing to weigh — any number given before is gone.
  if (answer.noLoad) return { weight: undefined, weightEnd: undefined, loadMode: 'bodyweight', setWeights: undefined };
  const listed = (answer.weights ?? []).filter((w) => w > 0);
  if (listed.length >= 3 && new Set(listed).size > 1) {
    return { weight: listed[0], weightEnd: listed[listed.length - 1], loadMode: 'per_set', setWeights: listed };
  }
  const start = answer.weight ?? listed[0];
  if (start == null || start <= 0) return null;
  const endCandidate = answer.weightEnd ?? (listed.length > 1 ? listed[listed.length - 1] : undefined);
  const end = endCandidate != null && endCandidate > 0 && endCandidate !== start ? endCandidate : undefined;
  return end != null
    ? { weight: start, weightEnd: end, loadMode: 'range', setWeights: undefined }
    : { weight: start, weightEnd: start, loadMode: 'same', setWeights: undefined };
}

/**
 * The slot's movement done as `target` instead. `amount` is for ONE occurrence; the others keep
 * the same ratio to their own board number — a 200m run swapped for 600m of bike makes the 300m
 * one 900m, not 600m.
 */
function swapMovement(
  results: StoryExerciseResult[],
  slot: ChatSlot,
  target: string,
  amount: number | null,
  unit: SwapUnit | null,
): StoryExerciseResult[] {
  const name = (slot.movementNames ?? [])[0]?.toLowerCase();
  let scale: { factor: number; unit: SwapUnit | undefined } | undefined;
  return patchResult(results, slot.exerciseIndex, (r) => patchMovements(r, slot, (mr) => {
    if (mr.movement.name.toLowerCase() !== name) return {};
    if (scale) {
      const board = namedSwap(mr, target).originalValue;
      const sub = board
        ? namedSwap(mr, target, Math.round(board * scale.factor), scale.unit)
        : namedSwap(mr, target);
      return buildSubstitutionPatch(mr, sub);
    }
    const sub = namedSwap(mr, target, amount ?? undefined, unit ?? undefined);
    if (sub.adjustedValue != null && sub.originalValue) {
      scale = {
        factor: sub.adjustedValue / sub.originalValue,
        unit: sub.targetUnit === 'time' ? undefined : sub.targetUnit,
      };
    }
    return buildSubstitutionPatch(mr, sub);
  }));
}

/**
 * Put one answer on the workout, with the same fields the form inputs write — a weight typed into
 * the chat and a weight typed on the stepper must land identically. Returns the new results and
 * whether the slot is now closed (answered or skipped). An answer that carries nothing usable
 * leaves the slot open, so the question comes around again rather than being quietly dropped.
 */
export function applyAnswer(
  results: StoryExerciseResult[],
  slot: ChatSlot,
  answer: SlotAnswer,
): { results: StoryExerciseResult[]; closed: boolean } {
  if (answer.skipped) return { results, closed: true };
  // An answer about the board changes the board, not the results — the chat writes it there
  // (answerUncertainty) and rebuilds the results from it.
  if (slot.kind === 'clarify') return { results, closed: false };
  const i = slot.exerciseIndex;

  // A block's answer is applied to the block as a part of its own, then folded back into the
  // part — the form's block pages take the same two steps, so both save it the same way.
  if (slot.block != null) {
    const whole = results.find((r) => r.exerciseIndex === i);
    const block = whole && getScoredBlocks(whole.exercise).find((b) => b.sectionIndex === slot.block);
    if (!whole || !block) return { results, closed: false };
    const scoped = scopeResultToBlock(whole, block);
    const outcome = applyAnswer([scoped], { ...slot, block: undefined }, answer);
    const after = outcome.results[0];
    const changed = Object.fromEntries(
      Object.entries(after).filter(([field, value]) => scoped[field as keyof StoryExerciseResult] !== value),
    ) as Partial<StoryExerciseResult>;
    return { results: patchResult(results, i, () => mergeBlockPatch(whole, block, changed)), closed: outcome.closed };
  }

  switch (slot.kind) {
    // How the work was done is never written here — the part is read again with their words.
    case 'structure':
      return { results, closed: false };
    case 'time':
      if (!answer.seconds || answer.seconds <= 0) return { results, closed: false };
      // Nobody finishes after the cap: a time past it is the cap, the same answer as its one tap.
      return { results: patchResult(results, i, () => ({ timeSeconds: Math.round(Math.min(answer.seconds!, slot.cap ?? Infinity)) })), closed: true };

    case 'rounds': {
      const isExtraOnly = slot.id.endsWith('.extra');
      if (isExtraOnly) {
        if (!answer.extraReps || answer.extraReps <= 0) return { results, closed: false };
        return { results: patchResult(results, i, () => ({ partialReps: answer.extraReps! })), closed: true };
      }
      if (!answer.count || answer.count <= 0) return { results, closed: false };
      // Per interval × the athlete's own windows — the same total the form's per-interval stepper
      // writes. Extra reps can't be spread across windows, so a per-interval answer carries none.
      const perInterval = answer.perInterval && slot.intervals != null && slot.intervals > 1;
      return {
        results: patchResult(results, i, () => ({
          rounds: Math.round(answer.count! * (perInterval ? slot.intervals! : 1)),
          ...(!perInterval && answer.extraReps && answer.extraReps > 0 ? { partialReps: answer.extraReps } : {}),
        })),
        closed: true,
      };
    }

    case 'reps': {
      if (!answer.count || answer.count <= 0) return { results, closed: false };
      const n = Math.round(answer.count);
      return {
        results: patchResult(results, i, (r) => {
          if (r.kind !== 'score_open_reps') return { maxReps: n };
          // Window by window — the field the save reads (toLegacyResult) and the form's per-window
          // input writes. A total is spread evenly; the poster prints only the sum, with its "~".
          const windows = Math.max(1, slot.intervals ?? 1);
          const perWindow = answer.perInterval
            ? Array.from({ length: windows }, () => n)
            : spreadEvenly(n, windows);
          return { maxRepsPerInterval: perWindow, maxReps: perWindow.reduce((sum, v) => sum + v, 0) };
        }),
        closed: true,
      };
    }

    case 'count': {
      if (answer.count == null || answer.count < 0) return { results, closed: false };
      const metric = slot.metric ?? 'reps';
      const value = metric === 'distance' ? answer.count : Math.round(answer.count);
      // A number for each set ("8, 8, 6, 6") stays set by set, on the movement like its weights.
      const eachSet = metric === 'reps' && !slot.total && answer.counts && answer.counts.length > 1
        ? answer.counts.map((n) => Math.round(n))
        : undefined;
      return {
        results: patchResult(results, i, (r) => patchMovements(r, slot, () => ({ [metric]: value, ...(eachSet ? { setReps: eachSet } : {}) }))),
        closed: true,
      };
    }

    case 'ladder': {
      // Their answer is the rung's own number ("the 12s"); the result keeps how many rungs that is.
      // Any rung of the climb counts, not just the buttons: someone who reached the 26s types 26.
      const rung = answer.count;
      const at = rung != null ? ladderIndex(slot.rungs ?? [], Math.round(rung)) : -1;
      if (at < 0) return { results, closed: false };
      const climbed = patchResult(results, i, () => ({ ladderStep: at + 1, partialMovements: undefined, partialReps: undefined }));
      // The level card says the moves of the next level too ([] = none of it), so that isn't asked
      // again; a typed level leaves them to their own question.
      if (answer.moves == null) return { results: climbed, closed: true };
      const said = new Set(answer.moves.map((m) => m.trim().toLowerCase()));
      return {
        results: patchResult(climbed, i, (r) => {
          const rows = ladderPartialRows(r);
          const done = rows.filter((row) => said.has(row.name.toLowerCase()));
          // Every move of the next level is that level finished.
          if (rows.length > 0 && done.length === rows.length) return { ladderStep: (r.ladderStep ?? 0) + 1, partialMovements: [] };
          const reps = done.reduce((sum, row) => sum + row.reps, 0);
          return { partialMovements: done.map((row) => row.name), partialReps: reps > 0 ? reps : undefined };
        }),
        closed: true,
      };
    }

    case 'partial': {
      // Each move they finished, whatever order they did them in; each adds its own reps.
      if (answer.moves == null) return { results, closed: false };
      const options = slot.options ?? [];
      const said = new Set(answer.moves.map((m) => m.trim().toLowerCase()));
      const done = options.filter((o) => said.has(o.toLowerCase()));
      if (done.length < said.size) return { results, closed: false };
      // Every move of it is the whole round (or rung) — one more, with nothing left over.
      if (options.length > 0 && done.length === options.length) {
        return {
          results: patchResult(results, i, (r) => ({
            ...((r.exercise.ladderReps ?? []).length > 0 ? { ladderStep: (r.ladderStep ?? 0) + 1 } : { rounds: (r.rounds ?? 0) + 1 }),
            partialMovements: undefined,
            partialReps: undefined,
          })),
          closed: true,
        };
      }
      return {
        results: patchResult(results, i, (r) => {
          const reps = partialMoves(r).filter((m) => done.includes(m.name)).reduce((sum, m) => sum + m.reps, 0);
          return {
            partialMovements: done.length > 0 ? done : undefined,
            partialReps: reps > 0 ? reps : undefined,
          };
        }),
        closed: true,
      };
    }

    case 'distance':
      if (!answer.count || answer.count <= 0) return { results, closed: false };
      return { results: patchResult(results, i, () => ({ distanceValue: answer.count!, distanceUnit: 'm' })), closed: true };

    case 'duration':
      if (!answer.seconds || answer.seconds <= 0) return { results, closed: false };
      return { results: patchResult(results, i, () => ({ durationSeconds: Math.round(answer.seconds!) })), closed: true };

    case 'score': {
      const value: Partial<StoryExerciseResult> | null =
        answer.seconds && answer.seconds > 0 ? { freeScoreType: 'time', timeSeconds: Math.round(answer.seconds) }
        : answer.weight && answer.weight > 0 ? { freeScoreType: 'load', weight: answer.weight }
        : answer.count && answer.count > 0 ? { freeScoreType: 'reps', repsTotal: Math.round(answer.count) }
        : null;
      if (!value) return { results, closed: false };
      return { results: patchResult(results, i, () => value), closed: true };
    }

    case 'weight': {
      const load = loadPatch(answer);
      if (!load) return { results, closed: false };
      // On a "with or without the load" movement the answer also says which side was done: no
      // weight is the board's other side, a weight is the movement as written.
      const side = (mr: MovementResult): Partial<MovementResult> => (
        slot.orBodyweight ? buildSubstitutionPatch(mr, load.loadMode === 'bodyweight' ? alternativeSubstitution(mr) : null) : {}
      );
      const weighed = patchResult(results, i, (r) => (
        usesResultLevelLoad(r)
          // The lone movement carries it too, so the result reads as filled everywhere.
          ? { ...load, ...patchMovements(r, slot, (mr) => ({ ...side(mr), ...load })) }
          : patchMovements(r, slot, (mr) => ({ ...side(mr), ...load }))
      ));
      // "53 lb" says the unit too — the same as answering the unit question.
      return {
        results: answer.unit ? setLoadUnit(weighed, i, slot.movementNames, answer.unit) : weighed,
        closed: true,
      };
    }

    case 'maxset': {
      // The reps ARE the max set; a bar alone says nothing about it, so the question stays open.
      if (!answer.count || answer.count <= 0) return { results, closed: false };
      // A max set the AI pinned to its own piece ("max reps @ 40kg" before and after the working
      // sets) is that piece's set: its reps and bar go on its own rows, never on the part.
      const maxed = slot.movementKeys ? patchResult(results, i, (r) => patchMovements(r, slot, () => ({
        reps: Math.round(answer.count!),
        setReps: [Math.round(answer.count!)],
        ...(answer.weight && answer.weight > 0 ? { weight: answer.weight } : {}),
      }))) : patchResult(results, i, () => ({
        maxReps: Math.round(answer.count!),
        ...(answer.weight && answer.weight > 0 ? { maxRepsWeight: answer.weight } : {}),
      }));
      return {
        results: answer.unit ? setLoadUnit(maxed, i, slot.movementNames, answer.unit) : maxed,
        closed: true,
      };
    }

    case 'unit':
      if (!answer.unit) return { results, closed: false };
      return { results: setLoadUnit(results, i, slot.movementNames, answer.unit), closed: true };

    case 'choice': {
      const picked = answer.choice?.trim().toLowerCase();
      const [asWritten, alternative] = (slot.options ?? []).map((o) => o.toLowerCase());
      if (!picked) return { results, closed: false };
      // As written: the board's own movement is what gets saved — and a correction back to it
      // undoes the other option picked earlier.
      if (picked === asWritten) {
        return {
          results: patchResult(results, i, (r) => patchMovements(r, slot, (mr) => (
            mr.substitution ? buildSubstitutionPatch(mr, null) : {}
          ))),
          closed: true,
        };
      }
      if (picked !== alternative) return { results, closed: false };
      return {
        results: patchResult(results, i, (r) => patchMovements(r, slot, (mr) => (
          buildSubstitutionPatch(mr, alternativeSubstitution(mr))
        ))),
        closed: true,
      };
    }

    case 'swap': {
      const target = answer.swapTo?.trim();
      if (!target) return { results, closed: false };
      return { results: swapMovement(results, slot, target, answer.swapAmount, answer.swapUnit), closed: true };
    }

    case 'amount': {
      // The swap is already made; this is its number. A bare "60" arrives as a count.
      const amount = answer.swapAmount ?? answer.count;
      const target = results.find((r) => r.exerciseIndex === i)?.movementResults
        ?.find((mr) => mr.movement.name === slot.movementNames?.[0])?.substitution?.selectedName;
      if (!amount || amount <= 0 || !target) return { results, closed: false };
      return { results: swapMovement(results, slot, target, amount, answer.swapUnit), closed: true };
    }

    case 'share': {
      // A percentage of the split work. Over 100 isn't a share of anything.
      const pct = answer.count;
      if (pct == null || pct <= 0 || pct > 100) return { results, closed: false };
      return { results: patchResult(results, i, () => ({ ownShare: pct / 100 })), closed: true };
    }

    case 'times': {
      const times = answer.count;
      if (times == null || times < 0 || !slot.loopPath) return { results, closed: false };
      return {
        results: patchResult(results, i, (r) => ({ loopCounts: { ...r.loopCounts, [slot.loopPath!]: Math.round(times) } })),
        closed: true,
      };
    }

    case 'sets': {
      if (!answer.count || answer.count <= 0) return { results, closed: false };
      const n = Math.round(answer.count);
      return {
        results: patchResult(results, i, (r) => (
          r.kind === 'intervals' ? { intervalsCompleted: n } : { setsCompleted: n }
        )),
        closed: true,
      };
    }
  }
}

// ─── Asking ──────────────────────────────────────────────────────

export interface ChatChip {
  label: string;
  answers: SlotAnswer[];
  /** A chip that answers nothing yet and asks this instead ("Something else" → "What did you do instead…?"). */
  then?: ChatQuestion;
}

export interface ChatQuestion {
  text: string;
  /** How to answer, shown small and dim under the question — an example, never part of it. */
  hint?: string;
  /**
   * How to answer by typing instead, shown as the message box's placeholder while this question
   * is open — where the typing happens, not as another line in the bubble.
   */
  placeholder?: string;
  slotIds: string[];
  chips: ChatChip[];
  /**
   * Boxes to type the answer into, when it is several numbers — a start and a peak, a max set's
   * reps and bar. Another way to give the SAME answers a chip or a typed message gives
   * (panelAnswer), never a second path to the workout.
   */
  panel?: ChatPanel;
  /** Moves to tick, any number in any order, then one confirm (pickAnswer) — the partial round. */
  pick?: ChatPick;
  /** A ladder's level and the moves of the next one, on the form's own picker (ChatLadderCard). */
  ladder?: ChatLadder;
}

export interface ChatLadder {
  slotId: string;
  /** The part as it stands — the picker reads its levels and moves from it. */
  result: StoryExerciseResult;
  /** Levels offered past the board's — the same reach as the typed answer's suggestion. */
  extraRungs: number;
}

/** The level card's answer: the last level finished and the moves done of the next ([] = none). */
export function ladderAnswer(card: ChatLadder, ladderStep: number, moves: readonly string[]): ChatChip {
  const ladder = card.result.exercise.ladderReps ?? [];
  const level = getLadderRungValue(ladder, ladderStep - 1);
  const label = moves.length > 0
    ? `Level ${level} + ${moves.map(stripMovementRolePrefix).join(', ')}`
    : `Level ${level}`;
  return { label, answers: [{ id: card.slotId, ...EMPTY_ANSWER, count: level, moves: [...moves] }] };
}

export interface ChatPick {
  slotId: string;
  /** In board order. `value` is the answer; `label` is what the athlete reads. */
  options: { value: string; label: string }[];
  /** What confirming with nothing ticked means, in the score's own words — "Just 6 rounds". */
  none: string;
  /** What every move ticked means — "That's 7 full rounds". */
  all: string;
}

/**
 * The confirm under a pick, for what's ticked — said as what it saves: "Just 6 rounds" with
 * nothing, "Confirm 2 moves", "That's 7 full rounds" with every move (one more round, not a
 * partial one). `chip` is the answer; in the thread a partial is said as the moves themselves,
 * "Echo Bike + Box Step-up".
 */
export function pickAnswer(pick: ChatPick, ticked: readonly string[]): { button: string; chip: ChatChip } {
  const done = pick.options.filter((o) => ticked.includes(o.value));
  const all = done.length > 0 && done.length === pick.options.length;
  const button = done.length === 0 ? pick.none
    : all ? pick.all
    : `Confirm ${done.length} ${done.length === 1 ? 'move' : 'moves'}`;
  return {
    button,
    chip: {
      label: done.length === 0 ? pick.none : all ? pick.all : done.map((o) => o.label).join(' + '),
      answers: [{ id: pick.slotId, ...EMPTY_ANSWER, moves: done.map((o) => o.value) }],
    },
  };
}

/** One box: the slot it answers and which number of that answer it holds. */
export interface ChatPanelField {
  slotId: string;
  /** `minutes` and `seconds` are one clock reading — the answer's `seconds`, said "17:24". */
  field: 'weight' | 'weightEnd' | 'count' | 'minutes' | 'seconds';
  /** Over the box: "start", "peak", "reps", "min", "sec". */
  label: string;
  unit: string;
}

/** Boxes read together, left to right with the joiner between them: "70 → 85", "20 @ 50". */
export interface ChatPanelGroup {
  title: string;
  /** What the number is, beside the name wherever it's shown: "reps", "weight". A title that already says it ("Time") has none. */
  measure?: string;
  /**
   * `weight`: start → peak for a lift in sets (the peak suggested from the start by the standard
   * screen's own rule, utils/peakSuggestion), one weight otherwise. `bells`: a kettlebell, picked
   * from the sizes a gym has (`sizes`). `boxes`: plain numbers. `clock`: a finish time, typed
   * "1724" for 17:24. All answered on the dock's pad (usePanelDock).
   */
  control: 'weight' | 'bells' | 'boxes' | 'clock';
  /** What a weight is lifted on (barbell, dumbbell, kettlebell…), when the board says. */
  kit?: string;
  /** A `bells` load's sizes, lightest first — seven around the likeliest bell (utils/stepGrid weightRow). */
  sizes?: number[];
  /** A pair — the answer is per bell, said "2 × 16 kg". */
  pair?: boolean;
  /**
   * −/+ on the pad for every box of this answer: what one press moves a weight by (the standard
   * screen's step for this implement and unit; reps move by one), and where + starts on an empty
   * weight (the board's lightest Rx — never shown as a value). Every weight has it; a bell picks.
   */
  stepper?: { step: number; altStep: number; base?: number; row: Record<LoadUnit, KitRow> };
  /** The board's Rx in the board's own unit — said beside the weight when the athlete lifts in the other. */
  rx?: { weights: number[]; unit: LoadUnit };
  /** The unit the answer carries when nothing else said it — last time's, shown on the card. */
  answerUnit?: LoadUnit;
  joiner: '→' | '@' | ':';
  /** How the athlete's reply starts ("max 20 reps @ 50 kg"). */
  prefix: string;
  fields: ChatPanelField[];
  /**
   * Where the boxes start, by field (panelFieldKey): the athlete's own last load for this lift,
   * never a guess. The commit button names it ("Log 60 → 65 kg"), so one tap saves exactly what
   * it says. Empty when there's no history.
   */
  start: Readonly<Record<string, number>>;
  /**
   * This load's likely answers, one tap each: the load an earlier movement or part was given
   * ("Same · 16 kg"), and the board's Rx when there's no last time to start on. On a card of one
   * load the tap is the answer; on a card of several it fills this load's pills.
   */
  quick: ChatChip[];
  /**
   * "No weight" is an answer for this load — a band, bodyweight — offered beside the pills.
   * `start`: last time had none, so the card starts on it and the button says so.
   */
  noLoad?: { start: boolean };
  /**
   * The board's own either/or for this movement ("Double unders / singles"), picked on the card
   * beside its number. Starts on the board's side — Rx unless they say otherwise. It answers the
   * movement's 'choice' slot, so the choice is never asked again on a card of its own.
   */
  choice?: { slotId: string; options: string[]; labels: string[]; /** Each side's own one-tap numbers, when they differ. */ quick?: ChatChip[][] };
}

export interface ChatPanel {
  /** Which section of the class the card is on — "Strength", "Metcon" — so the athlete never loses their place. */
  title: string;
  /** Beside the title: the part as the board has it — "Every 4:15 x 8 · EMOM". */
  meta?: string;
  groups: ChatPanelGroup[];
  /** Asked a move at a time, each with its own buttons, all sent together at the end (ChatMoveSteps). */
  byMove?: boolean;
}

export const panelFieldKey = (field: ChatPanelField): string => `${field.slotId}:${field.field}`;

/**
 * What the boxes say, as the answers a chip would carry and the words of the athlete's reply.
 * Every group answers one slot; a group in `unloaded` (by slot) is "no weight". A group left empty is a skip — they saw the boxes and moved on,
 * and asking again would be nagging. A peak with no start is one weight for every set.
 */
export function panelAnswer(
  panel: ChatPanel,
  values: Readonly<Record<string, number | undefined>>,
  unloaded: ReadonlySet<string> = NO_IDS,
  picked: Readonly<Record<string, string>> = {},
  /** kg or lb switched on the pad, by slot. */
  units: Readonly<Record<string, LoadUnit>> = {},
): { label: string; answers: SlotAnswer[] } {
  const answers: SlotAnswer[] = [];
  const said: string[] = [];
  // The reply is what stays of the card — a reopened chat keeps only the words — so a card of
  // several names each one, the side picked on an either/or, and a box left empty ("Double
  // Under —"). One group is the question's own subject: its number alone says it.
  const several = panel.groups.length > 1;
  let gave = false;
  for (const group of panel.groups) {
    const slotId = group.fields[0].slotId;
    // The either/or first: a count typed for singles lands on the singles, not the double unders.
    let name = several ? group.title : '';
    if (group.choice) {
      const choice = picked[group.choice.slotId] ?? group.choice.options[0];
      answers.push({ id: group.choice.slotId, ...EMPTY_ANSWER, choice });
      const at = group.choice.options.indexOf(choice);
      if (at > 0 || several) name = group.choice.labels[at];
      // The other side is a choice made — said even with its box left empty.
      if (at > 0) gave = true;
    }
    const side = name ? `${name} ` : '';
    if (unloaded.has(slotId)) {
      answers.push({ id: slotId, ...EMPTY_ANSWER, noLoad: true });
      said.push(`${side}no weight`);
      gave = true;
      continue;
    }
    if (group.control === 'clock') {
      const part = (field: ChatPanelField['field']): number => {
        const box = group.fields.find((f) => f.field === field);
        return (box ? values[panelFieldKey(box)] : undefined) ?? 0;
      };
      const seconds = part('minutes') * 60 + part('seconds');
      if (seconds > 0) {
        answers.push({ id: slotId, ...EMPTY_ANSWER, seconds });
        said.push(side + formatClock(seconds));
        gave = true;
      } else {
        answers.push({ id: slotId, ...EMPTY_ANSWER, skipped: true });
        if (several) said.push(`${side}—`);
      }
      continue;
    }
    const given = group.fields
      .map((field) => ({ field, value: values[panelFieldKey(field)] }))
      .filter((entry): entry is { field: ChatPanelField; value: number } => entry.value != null && entry.value > 0);
    if (given.length === 0) {
      answers.push({ id: slotId, ...EMPTY_ANSWER, skipped: true });
      if (several) said.push(`${side}—`);
      continue;
    }
    gave = true;
    const unit = units[slotId] ?? group.answerUnit;
    const answer: SlotAnswer = { id: slotId, ...EMPTY_ANSWER, ...(unit ? { unit } : {}) };
    // A weight box reads in the unit switched to, if any.
    const unitFor = (field: ChatPanelField): string => (units[slotId] && (field.field === 'weight' || field.field === 'weightEnd') ? units[slotId] : field.unit);
    // Minutes only come in a clock, read whole above.
    for (const { field, value } of given) if (field.field !== 'minutes') answer[field.field] = value;
    if (answer.weight == null && answer.weightEnd != null) answer.weight = answer.weightEnd;
    if (answer.weightEnd === answer.weight) answer.weightEnd = null;
    answers.push(answer);
    // A peak equal to the start is one weight, said once.
    const shown = given.filter(({ field, value }) => !(field.field === 'weightEnd' && answer.weightEnd == null && value === answer.weight && given.length > 1));
    said.push(side + group.prefix + shown
      .map(({ field, value }, index) => {
        const next = shown[index + 1];
        return next && unitFor(next.field) === unitFor(field) ? `${value}` : `${value} ${unitFor(field)}`;
      })
      .join(` ${group.joiner} `));
  }
  return { label: gave ? said.join(' · ') : 'Skip', answers };
}

/** The set a block ends on, taken to max reps: its reps and its bar, side by side. */
function maxSetGroup(maxSet: ChatSlot, name: string, unit: string): ChatPanelGroup {
  return {
    title: 'Max set',
    control: 'boxes',
    // Reps move by one, the weight by its implement's step.
    stepper: weightStepper(name, maxSet.equipment, unit, maxSet.rxWeights),
    joiner: '@',
    prefix: '',
    start: {},
    quick: [],
    fields: [
      { slotId: maxSet.id, field: 'count', label: 'reps', unit: 'reps' },
      { slotId: maxSet.id, field: 'weight', label: 'weight', unit },
    ],
  };
}

/** A weight's −/+: the standard screen's step for this implement and unit; + on an empty box starts at the board's lightest Rx. */
/** How a weight's one-tap row runs in one unit: its step, and where it sits with nothing else to go on. */
export interface KitRow {
  step: number;
  home?: number;
}

/**
 * How kit comes, for the row of one-tap weights: plates every 5 kg / 10 lb, dumbbells every
 * 2.5 kg / 5 lb, and a usual weight to start from. Other kit steps by its −/+ step and has no usual
 * weight — with no last time and no Rx, its pad opens instead.
 */
const KIT_ROWS: Partial<Record<MovementEquipment, Record<LoadUnit, Required<KitRow>>>> = {
  barbell: { kg: { step: 5, home: 40 }, lb: { step: 10, home: 95 } },
  dumbbell: { kg: { step: 2.5, home: 15 }, lb: { step: 5, home: 35 } },
};

function weightStepper(name: string, equipment: ChatSlot['equipment'], unit: string, rx: number[] | undefined): NonNullable<ChatPanelGroup['stepper']> {
  const lb = unit === 'lb';
  const kit = equipment ? KIT_ROWS[equipment] : undefined;
  return {
    row: {
      kg: kit?.kg ?? { step: getWeightStep(name, equipment, 'kg') },
      lb: kit?.lb ?? { step: getWeightStep(name, equipment, 'lb') },
    },
    step: getWeightStep(name, equipment, lb ? 'lb' : 'kg'),
    // The step after kg ↔ lb is switched on the pad.
    altStep: getWeightStep(name, equipment, lb ? 'kg' : 'lb'),
    ...(rx?.length ? { base: Math.min(...rx) } : {}),
  };
}

/**
 * What a load starts on and offers: last time (its starting numbers), the load an earlier
 * movement or part was given, and the board's Rx.
 */
interface LikelyLoads {
  last: LastLoad | undefined;
  same?: EarlierLoad;
}

function likelyFor(slot: ChatSlot, lastLoads: ReadonlyMap<string, LastLoad>, inSets = false): LikelyLoads {
  return {
    last: lastLoadFor(slot, lastLoads, inSets),
    ...(slot.sameAs ? { same: slot.sameAs } : {}),
  };
}

/**
 * The weights for one load: start → peak for a lift done in sets, one weight otherwise —
 * in last time's unit when nothing else has said one. With history it starts on last time's load
 * and says so beside it; without, it starts empty and its likely loads are one tap each.
 */
function weightGroup(slot: ChatSlot, name: string, unit: string, title: string, inSets: boolean, likely: LikelyLoads): ChatPanelGroup {
  const weighed = likely.last && !likely.last.noLoad ? likely.last : undefined;
  const answerUnit = !slot.unit && weighed ? weighed.unit : undefined;
  const shown = answerUnit ?? unit;
  const fields: ChatPanelField[] = inSets
    ? [
        { slotId: slot.id, field: 'weight', label: 'start', unit: shown },
        { slotId: slot.id, field: 'weightEnd', label: 'peak', unit: shown },
      ]
    : [{ slotId: slot.id, field: 'weight', label: 'weight', unit: shown }];
  const [startField, peakField] = fields;
  const last = likely.last;
  const same = likely.same;
  // A load the board never weighed, on kit that isn't a weight by nature (a band, a plate, "other")
  // — "No weight" is an answer here. A barbell, dumbbell or kettlebell always carries a weight.
  // And on any movement the board itself said could be done without it ("or bodyweight").
  const mayBeUnloaded = slot.orBodyweight === true || (!slot.rxWeights?.length && !WEIGHTED_KIT.has(slot.equipment ?? 'other'));
  // A load given as a weight per set has no pill to land in; a build from one weight to another
  // lands only where there's a peak to hold it.
  const sameFits = same && !same.weights?.length && (inSets || same.weightEnd == null);
  // A kettlebell is one of the sizes a gym has — picked from them, not stepped to.
  const bells = !inSets && slot.equipment === 'kettlebell';
  const kit = KIT_LABEL[slot.equipment ?? ''];
  return {
    title,
    control: bells ? 'bells' : 'weight',
    ...(slot.equipment ? { kit: slot.equipment } : {}),
    // Centered on the likeliest bell — last time's, the one an earlier part used, the board's —
    // so it is one tap; never picked for them.
    ...(bells ? {
      sizes: weightRow(
        weighed?.start ?? (sameFits ? same?.weight : undefined) ?? (slot.rxWeights?.length ? Math.min(...slot.rxWeights) : undefined) ?? (shown === 'lb' ? 35 : 16),
        KETTLEBELLS[shown === 'lb' ? 'lb' : 'kg'],
      ),
    } : {}),
    // What the number is, with what it's lifted on: "barbell weight", "weight per bell" for a pair.
    measure: !kit ? 'weight' : slot.pair ? `weight ${kit.pair}` : `${kit.one} weight`,
    ...(slot.pair ? { pair: true } : {}),
    // Every weight gets −/+: it starts on last time, which is close, so one or two taps beat typing
    // (owner, 2026-11-08). A bell is picked from its sizes instead.
    ...(bells ? {} : { stepper: weightStepper(name, slot.equipment, shown, slot.rxWeights) }),
    ...(answerUnit ? { answerUnit } : {}),
    ...(slot.rxWeights?.length && slot.rxUnit ? { rx: { weights: slot.rxWeights, unit: slot.rxUnit } } : {}),
    joiner: '→',
    prefix: slot.pair ? '2 × ' : '',
    fields,
    start: weighed
      ? {
          [panelFieldKey(startField)]: weighed.start,
          ...(peakField ? { [panelFieldKey(peakField)]: weighed.peak ?? weighed.start } : {}),
        }
      : {},
    ...(mayBeUnloaded ? { noLoad: { start: Boolean(last?.noLoad) } } : {}),
    // The board's Rx and last time are on the weight row; the bell row holds every likely size.
    quick: !bells && sameFits && same ? [{
      label: `Same · ${describeLoad(same, shown)}`,
      answers: [{ id: slot.id, ...EMPTY_ANSWER, weight: same.weight, weightEnd: same.weightEnd }],
    }] : [],
  };
}

const NO_LAST_LOADS: ReadonlyMap<string, LastLoad> = new Map();

/**
 * The weight they most likely lifted again: their own logged load for this lift, never a guess —
 * the last time it was done the same way (in sets, or in a metcon), else the last time at all. Only
 * in the unit being asked, or —
 * when nothing has said the unit yet — in the unit they logged it in, which the answer then carries.
 */
function lastLoadFor(slot: ChatSlot, lastLoads: ReadonlyMap<string, LastLoad>, inSets = false): LastLoad | undefined {
  const name = slot.movementNames?.[0];
  const last = name ? lastLoads.get(lastLoadKeyFor(name, inSets)) ?? lastLoads.get(lastLoadKey(name)) : undefined;
  if (!last || last.noLoad) return last;
  return slot.unit && slot.unit !== last.unit ? undefined : last;
}

const WEIGHTED_KIT: ReadonlySet<string> = new Set(['barbell', 'dumbbell', 'kettlebell']);

const KIT_LABEL: Record<string, { one: string; pair: string }> = {
  barbell: { one: 'barbell', pair: 'barbell' },
  dumbbell: { one: 'dumbbell', pair: 'per dumbbell' },
  kettlebell: { one: 'kettlebell', pair: 'per bell' },
};

const skipChip = (ids: string[]): ChatChip => ({
  label: 'Skip',
  answers: ids.map((id) => ({ id, ...EMPTY_ANSWER, skipped: true })),
});

function formatClock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * What the part is, beside its name on its card — "AMRAP", "For time · 6 rds" — in the poster's
 * own words (FORMAT_LABELS). It was "For time" on every card, so an AMRAP's rounds card said
 * FOR TIME (GRIND, 2026-11-19). The rounds only for a for-time part of one block: an AMRAP's
 * rounds are its score, and blocks each carry their own. Null when the part names no format.
 */
const SECTION_NAMES: Record<WorkoutPartKind, string> = {
  warmup: 'Warm-up', skill: 'Skill', strength: 'Strength', metcon: 'Metcon', accessory: 'Accessory', cooldown: 'Cooldown',
};

/**
 * A card's heading: the section of the class its part is (the reader's own kind for it), numbered
 * when the session has two of one kind — and under it the part as the board has it. However the
 * board was written, or left unheaded, the athlete always knows where they are.
 */
function sectionHeading(result: StoryExerciseResult | undefined, results: readonly StoryExerciseResult[], first: ChatSlot): Pick<ChatPanel, 'title' | 'meta'> {
  if (!result) return { title: first.subject };
  const kind = result.exercise.partKind;
  const same = results.filter((r) => r.exercise.partKind === kind);
  // A part read before the reader named its kind keeps its own name.
  const title = !kind ? result.exercise.name : same.length > 1 ? `${SECTION_NAMES[kind]} ${same.indexOf(result) + 1}` : SECTION_NAMES[kind];
  const meta = [result.exercise.name, partMeta(result)].filter((m): m is string => Boolean(m) && m !== title).join(' · ');
  return meta ? { title, meta } : { title };
}

function partMeta(result: StoryExerciseResult): string | null {
  const { sections, suggestedSets, loggingMode } = result.exercise;
  const label = FORMAT_LABELS[loggingMode ?? ''];
  if (!label) return null;
  const rounds = loggingMode === 'for_time' && !sections?.length && suggestedSets > 1 ? ` · ${suggestedSets} rds` : '';
  return `${label}${rounds}`;
}

/** The unit the board wrote this movement in — the first positive quantity. */
/** "400 m", "20 cal", "15 reps" — the movement's own number on the board. Null when it has none. */
function boardAmount(mr: MovementResult): string | null {
  const unit = boardUnit(mr);
  const value = { distance: mr.movement.distance, calories: mr.movement.calories, reps: mr.movement.reps }[unit];
  return typeof value === 'number' && value > 0 ? formatSwapAmount(value, unit) : null;
}

function boardUnit(mr: MovementResult): SwapUnit {
  if ((mr.movement.distance ?? 0) > 0) return 'distance';
  if ((mr.movement.calories ?? 0) > 0) return 'calories';
  return 'reps';
}

/** "900 m", "20 cal", "15 reps". */
function formatSwapAmount(value: number, unit: SwapUnit): string {
  return unit === 'distance' ? `${value} m` : unit === 'calories' ? `${value} cal` : `${value} reps`;
}

/** "1200–4800 m": the smallest and biggest piece of a swap the board writes at several lengths. */
function formatSwapRange(low: number, high: number, unit: SwapUnit): string {
  return unit === 'distance' ? `${low}–${high} m` : unit === 'calories' ? `${low}–${high} cal` : `${low}–${high} reps`;
}

/** "20 kg", "60 to 80 kg", "60, 65, 70 kg" — an earlier load the way the athlete gave it. */
function describeLoad(load: EarlierLoad, unit: string): string {
  if (load.weights && load.weights.length > 0) return `${load.weights.join(', ')} ${unit}`;
  if (load.weightEnd != null) return `${load.weight} to ${load.weightEnd} ${unit}`;
  return `${load.weight} ${unit}`;
}

/**
 * A metcon count's likely answers on the pad, one tap each (the Stations design: 10 · 12 · 15 · 18
 * cal) — the round numbers a station's work usually lands on, by what's counted. An open count has
 * no board number to offer (that's why it's asked), so these are taps only, never where the pad
 * starts. A total over the whole piece has no usual size, so it gets none.
 */
const LIKELY_COUNTS: Record<'reps' | 'calories' | 'distance', number[]> = {
  calories: [10, 12, 15, 18],
  reps: [8, 10, 12, 15],
  distance: [100, 150, 200, 250],
};

function countChips(slot: ChatSlot, numbers = slot.picks ?? (slot.total ? [] : LIKELY_COUNTS[slot.metric ?? 'reps'])): ChatChip[] {
  return numbers.map((n) => ({ label: String(n), answers: [{ id: slot.id, ...EMPTY_ANSWER, count: n }] }));
}

/** Same part, and the same block of it. */
const sameSpot = (a: ChatSlot, b: ChatSlot): boolean => a.exerciseIndex === b.exerciseIndex && a.block === b.block;

const slotName = (slot: ChatSlot): string => stripMovementRolePrefix(slot.movementNames?.[0] ?? slot.subject);

/**
 * A lift already weighed in an earlier part of the session — the snatch practised, then the
 * metcon's snatches — isn't asked again: the athlete said it a minute ago, for the same lift. Its
 * weight is carried over and said ("Kettlebell Snatch · 2 × 16 kg — same as earlier"), with Change
 * on it. Only when it's the next thing to ask, so it lands where the question would have; never
 * for a weight they're changing (`reopened`), and never for a DIFFERENT movement — that is asked.
 */
export function carriedLoads(slots: ChatSlot[], reopened: ReadonlySet<string> = NO_IDS): { answers: SlotAnswer[]; text: string } | null {
  const first = slots.find((s) => s.asked);
  const carries = (s: ChatSlot): boolean => s.asked && s.kind === 'weight' && Boolean(s.sameAs?.sameLift) && !reopened.has(s.id);
  if (!first || !carries(first)) return null;
  const carried = slots.filter((s) => carries(s) && sameSpot(s, first));
  return {
    answers: carried.map((s) => ({ id: s.id, ...EMPTY_ANSWER, weight: s.sameAs!.weight, weightEnd: s.sameAs!.weightEnd, weights: s.sameAs!.weights })),
    text: `${carried.map((s) => `${slotName(s)} · ${s.pair ? '2 × ' : ''}${describeLoad(s.sameAs!, s.unit ?? 'kg')}`).join(', ')} — same as earlier.`,
  };
}

/** The movements a load is for, as the card names them — lifts on one bar share it. */
const loadName = (slot: ChatSlot): string => (slot.movementNames?.length
  ? slot.movementNames.map(stripMovementRolePrefix).join(' + ')
  : stripMovementRolePrefix(slot.subject));

/** The rows a load question writes to. */
const slotRows = (slot: ChatSlot, result: StoryExerciseResult): MovementResult[] => (result.movementResults ?? [])
  .filter((mr) => (slot.movementKeys
    ? slot.movementKeys.includes(mr.movementKey)
    : slot.movementNames?.some((name) => sameMovement(name, mr.movement.name))));

/** How many sets one load question is about: its own pieces' sets when the part is done in pieces. */
function setsAsked(slot: ChatSlot, result: StoryExerciseResult): number {
  const pieces = distinctPieceSections(result.exercise);
  if (!pieces) return result.setsTotal;
  const paths = new Set(slotRows(slot, result).flatMap((mr) => mr.movement.recipePath ?? []));
  return pieces
    .filter((piece) => piece.movements.some((m) => m.recipePath != null && paths.has(m.recipePath)))
    .reduce((sum, piece) => sum + sectionSetCount(piece), 0);
}

/**
 * A load that can climb: a lift done over several sets, whatever it is lifted with and whether or
 * not the sets start on a clock. A metcon's rounds are not sets — one load is carried through them.
 */
function canBuild(slot: ChatSlot, result: StoryExerciseResult | undefined): boolean {
  if (!result) return false;
  const doneInSets = result.kind === 'load' || (result.kind === 'intervals' && result.exercise.partKind !== 'metcon');
  return doneInSets && setsAsked(slot, result) > 1;
}

/**
 * Every load a part still needs, as boxes on one card: a weight for each, start → peak for a
 * lift done in sets, and the max set's reps and bar when the block ends on one. A
 * weight the athlete already gave for the same lift earlier today is left out when the card is
 * about something else first — it is said back on its own (carriedLoads), never asked again.
 */
function loadGroups(
  first: ChatSlot,
  slots: readonly ChatSlot[],
  results: readonly StoryExerciseResult[],
  lastLoads: ReadonlyMap<string, LastLoad>,
): ChatPanelGroup[] {
  const carried = (s: ChatSlot): boolean => first.kind !== 'weight' && Boolean(s.sameAs?.sameLift);
  const groups = slots
    .filter((s) => s.asked && s.kind === 'weight' && sameSpot(s, first) && !carried(s))
    .map((s) => {
      const builds = canBuild(s, slotResult(results, s));
      return weightGroup(s, loadName(s), s.unit ?? 'kg', loadName(s), builds, likelyFor(s, lastLoads, builds));
    });
  // A max set pinned to its own piece is its own card, asked in the AI's words; a part's one
  // closing max set rides with its loads.
  if (first.kind === 'maxset' && first.movementKeys) return [maxSetGroup(first, loadName(first), first.unit ?? 'kg')];
  const maxSet = slots.find((s) => s.asked && s.kind === 'maxset' && sameSpot(s, first) && !s.movementKeys);
  return maxSet ? [...groups, maxSetGroup(maxSet, loadName(maxSet), maxSet.unit ?? 'kg')] : groups;
}

/** An open range in the same spot as this question. */
const rangeBeside = (first: ChatSlot, slots: readonly ChatSlot[]): ChatSlot | undefined => (
  slots.find((s) => s.asked && s.range && sameSpot(s, first)));

const countUnit = (s: ChatSlot): string => (s.metric === 'calories' ? 'cal' : s.metric === 'distance' ? s.lengthUnit ?? 'm' : 'reps');
const countHow = (s: ChatSlot): string => (s.total ? 'in total' : `each ${s.per ?? 'round'}`);

/** Every open count of a part, a box each, with the slots they answer. */
function countGroups(first: ChatSlot, slots: readonly ChatSlot[]): { counts: ChatSlot[]; slotIds: string[]; sameHow: boolean; groups: ChatPanelGroup[] } {
  const counts = slots.filter((s) => s.asked && s.kind === 'count' && sameSpot(s, first));
  // A station with the board's own either/or picks its side right beside its number.
  const choiceFor = (s: ChatSlot): ChatSlot | undefined => slots.find((c) => c.asked && c.kind === 'choice'
    && sameSpot(c, s) && c.movementNames?.[0] === s.movementNames?.[0] && (c.options?.length ?? 0) > 1);
  const choices = counts.map(choiceFor).filter((c): c is ChatSlot => c != null);
  const sameHow = counts.every((s) => countHow(s) === countHow(first));
  return {
    counts,
    slotIds: [...counts.map((s) => s.id), ...choices.map((c) => c.id)],
    sameHow,
    groups: counts.map((s): ChatPanelGroup => {
      const either = choiceFor(s);
      return {
        title: slotName(s),
        measure: sameHow ? countUnit(s) : `${countUnit(s)} ${countHow(s)}`,
        control: 'boxes',
        joiner: '@',
        prefix: '',
        start: {},
        quick: countChips(s),
        fields: [{ slotId: s.id, field: 'count', label: countUnit(s), unit: countUnit(s) }],
        ...(either?.options ? { choice: {
          slotId: either.id, options: either.options, labels: either.options.map(stripMovementRolePrefix),
          ...(s.otherPicks?.length ? { quick: [countChips(s), countChips(s, s.otherPicks)] } : {}),
        } } : {}),
      };
    }),
  };
}

/**
 * A part whose board gives ranges: one movement at a time, its number and its weight together, in
 * board order, sent together at the end (owner, 2027-01-01).
 */
function moveQuestion(range: ChatSlot, slots: readonly ChatSlot[], results: readonly StoryExerciseResult[], lastLoads: ReadonlyMap<string, LastLoad>): ChatQuestion {
  const { slotIds, sameHow, groups: counts } = countGroups(range, slots);
  const loads = loadGroups(range, slots, results, lastLoads);
  const result = slotResult(results, range);
  const order = (result?.movementResults ?? []).map((mr) => stripMovementRolePrefix(mr.movement.name));
  const place = (group: ChatPanelGroup): number => { const at = order.indexOf(group.title); return at < 0 ? order.length : at; };
  return {
    text: `How many${sameHow ? ` ${countHow(range)}` : ''}${loads.length > 0 ? ', and what weight' : ''}?`,
    hint: 'Roughly is fine. Skip any you don’t remember.',
    placeholder: 'Or say it — e.g. 18 swings at 24, 14 step-ups',
    slotIds: [...slotIds, ...loads.flatMap((g) => [...new Set(g.fields.map((f) => f.slotId))])],
    chips: [],
    panel: { ...sectionHeading(result, results, range), byMove: true, groups: [...counts, ...loads].sort((a, b) => place(a) - place(b)) },
  };
}

/**
 * A card about a part's result, with the part's loads below it: one card for everything the part
 * left open, answered one number at a time on the dock. Its question asks for the weights too.
 */
function withPartLoads(
  question: ChatQuestion,
  first: ChatSlot,
  slots: readonly ChatSlot[],
  results: readonly StoryExerciseResult[],
  lastLoads: ReadonlyMap<string, LastLoad>,
): ChatQuestion {
  // Where the board gives ranges, each weight is asked with its own movement's number.
  if (rangeBeside(first, slots)) return question;
  const loads = loadGroups(first, slots, results, lastLoads);
  if (!question.panel || loads.length === 0) return question;
  const weights = loads.filter((g) => g.control === 'weight' || g.control === 'bells').length;
  return {
    ...question,
    text: weights === 0 ? question.text : `${question.text} And the weight${weights > 1 ? 's' : ''}?`,
    slotIds: [...question.slotIds, ...loads.flatMap((g) => [...new Set(g.fields.map((f) => f.slotId))])],
    panel: { ...question.panel, groups: [...question.panel.groups, ...loads] },
  };
}

/**
 * The next question, in words. One card for each part: its result, then every weight it needs —
 * each with its likely loads one tap away, an earlier load among them ("Same · 20 kg") — often
 * the same implement, not always, so it's offered, never assumed. The dock walks the card a
 * number at a time. "20 for both" typed still answers them all: the reader fills every open slot
 * it covers.
 */
export function nextQuestion(
  slots: ChatSlot[],
  results: StoryExerciseResult[],
  lastLoads: ReadonlyMap<string, LastLoad> = NO_LAST_LOADS,
): ChatQuestion | null {
  const first = slots.find((s) => s.asked);
  if (!first) return null;
  const range = rangeBeside(first, slots);
  if (range && (first.kind === 'count' || first.kind === 'weight' || first.kind === 'choice')) return moveQuestion(range, slots, results, lastLoads);
  const result = slotResult(results, first);
  // A block is named even on a one-part board: two blocks asked the same words read as one question twice.
  const onPart = results.length > 1 || first.block != null ? ` on ${first.subject}` : '';

  switch (first.kind) {
    case 'structure':
      // Typed, in their own words — "4 rounds of 6", "5 sets of 5, then 2 of 3".
      return {
        text: first.prompt ?? `How many rounds or sets on ${first.subject}, and how many reps each?`,
        placeholder: 'Say it how you did it — e.g. 4 rounds of 6',
        slotIds: [first.id],
        chips: [skipChip([first.id])],
      };
    case 'clarify': {
      const notSure: ChatChip = { label: 'Not sure', answers: [{ id: first.id, ...EMPTY_ANSWER, skipped: true }] };
      const how = first.uncertainty?.answer;
      return {
        text: first.subject,
        slotIds: [first.id],
        ...(how === 'duration' ? { placeholder: 'How long — e.g. 20 min' } : how === 'number' ? { placeholder: 'Type a number' } : {}),
        chips: [
          ...(first.options ?? []).map((label) => ({ label, answers: [{ id: first.id, ...EMPTY_ANSWER, choice: label }] })),
          notSure,
        ],
      };
    }
    case 'time': {
      // Minutes : seconds on one card, starting empty — a metcon has no last time to start on,
      // and a guess would be a time nobody did. The cap is one tap; typing "17:24" still works.
      const cap = first.cap;
      return withPartLoads({
        text: first.prompt ?? `What was your time${onPart}?`,
        placeholder: 'Or type it — e.g. 17:24',
        slotIds: [first.id],
        // Skip is on the card itself.
        chips: [],
        panel: {
          ...sectionHeading(result, results, first),
          groups: [{
            title: 'Time',
            control: 'clock',
            joiner: ':',
            prefix: '',
            start: {},
            quick: cap ? [{ label: `Hit the cap · ${formatClock(cap)}`, answers: [{ id: first.id, ...EMPTY_ANSWER, seconds: cap }] }] : [],
            fields: [
              { slotId: first.id, field: 'minutes', label: 'min', unit: 'min' },
              { slotId: first.id, field: 'seconds', label: 'sec', unit: 'sec' },
            ],
          }],
        },
      }, first, slots, results, lastLoads);
    }
    case 'rounds': {
      // Full rounds only. How far into the next one is its own question — the moves finished
      // ('partial'), never a rep count across different moves. "About 4 each round" can be typed.
      const windows = first.intervals ?? 1;
      return {
        text: `How many rounds did you get${onPart}?`,
        ...(windows > 1 ? {} : { hint: 'Full rounds — the one you didn’t finish comes next.' }),
        placeholder: windows > 1 ? 'Or how many each round — e.g. about 4' : 'Or type it — e.g. 8',
        slotIds: [first.id],
        // Skip is on the card itself.
        chips: [],
        panel: {
          ...sectionHeading(result, results, first),
          groups: [{
            title: 'Rounds',
            control: 'boxes',
            joiner: '@',
            prefix: '',
            start: {},
            quick: [],
            fields: [{ slotId: first.id, field: 'count', label: 'rounds', unit: 'rounds' }],
          }],
        },
      };
    }
    case 'reps': {
      const name = first.movementNames?.[0];
      const what = name ? pluralizeMovementLabel(stripMovementRolePrefix(name)).toLowerCase() : 'reps';
      const windows = first.intervals ?? 1;
      return {
        // Several timed windows: a round's count is the number an athlete carries out of the
        // workout, so that is what's asked — the app multiplies (applyAnswer). A total is typed.
        text: windows > 1 ? `Roughly how many ${what} each round${onPart}?` : first.prompt ?? `How many ${what} did you get${onPart}?`,
        ...(windows > 1 ? { placeholder: 'Or your total — e.g. 40 in total' } : {}),
        slotIds: [first.id],
        chips: [skipChip([first.id])],
      };
    }
    case 'count': {
      // Every open movement of the part on one card, a box each — a station board is one answer.
      const { counts, slotIds, sameHow, groups } = countGroups(first, slots);
      const one = counts.length === 1;
      return withPartLoads({
        text: !one ? `How many at each one${sameHow ? `, ${countHow(first)}` : ''}?`
          : first.metric === 'calories' ? `How many calories on the ${slotName(first)} ${countHow(first)}?`
          : first.metric === 'distance' ? `How far on the ${slotName(first)} ${countHow(first)}?`
          : `How many ${pluralizeMovementLabel(slotName(first)).toLowerCase()} ${countHow(first)}?`,
        hint: 'Roughly is fine — nobody counts perfectly mid-workout.',
        // A swap the board didn't offer is said, not picked — the box below says so.
        placeholder: 'Did something else? Say it — e.g. lunges instead of step-ups',
        slotIds,
        // Skip is on the card itself.
        chips: [],
        panel: {
          ...sectionHeading(result, results, first),
          groups,
        },
      }, first, slots, results, lastLoads);
    }
    case 'ladder': {
      const rungs = first.rungs ?? [];
      return {
        // "Level" and the board's own number: "rung" and "the 4s" read as jargon (owner, 2026-12-05).
        text: `Which level did you finish${onPart}?`,
        hint: 'The board’s numbers — tap the last level you got all the way through.',
        placeholder: `Went further? Type it — e.g. ${getLadderRungValue(rungs, rungs.length)}`,
        slotIds: [first.id],
        chips: [skipChip([first.id])],
        // The form's own level picker, on a card: tap the level, tick the moves of the next one,
        // confirm — one answer for both (owner, 2026-12-06: "the same design we had").
        ...(result ? { ladder: { slotId: first.id, result, extraRungs: rungs.length - (result.exercise.ladderReps?.length ?? 0) } } : {}),
      };
    }
    case 'partial': {
      // Each move is tapped on its own, in any order — people start a round on different moves,
      // so "everything up to X" is a guess (GRIND, 2026-11-18: two moves done, one could be said).
      const ladder = result?.exercise.ladderReps ?? [];
      const rounds = result?.rounds ?? 0;
      const rung = ladder.length > 0 ? getLadderRungValue(ladder, result?.ladderStep ?? 0) : null;
      const into = !result ? 'the next one' : rung != null ? `the next level (${rung})` : `round ${rounds + 1}`;
      // The confirm says what it saves, in the score's own words (the "wodi Poster Carousel"
      // canvas, ConfirmStates).
      const ends = rung != null || !result
        ? { none: 'None of it', all: rung != null ? `Finished level ${rung}` : 'The whole round' }
        : { none: `Just ${rounds} ${rounds === 1 ? 'round' : 'rounds'}`, all: `That's ${rounds + 1} full rounds` };
      return {
        text: `And into ${into} — which moves did you finish?`,
        slotIds: [first.id],
        chips: [],
        pick: {
          slotId: first.id,
          options: (first.options ?? []).map((option) => ({ value: option, label: stripMovementRolePrefix(option) })),
          ...ends,
        },
      };
    }
    case 'score':
      return { text: first.prompt ?? `What was your score${onPart}?`, slotIds: [first.id], chips: [skipChip([first.id])] };
    case 'distance':
      return { text: first.prompt ?? `How far did you go on ${first.subject}?`, slotIds: [first.id], chips: [skipChip([first.id])] };
    case 'duration':
      return { text: first.prompt ?? `How long did you hold ${first.subject}?`, slotIds: [first.id], chips: [skipChip([first.id])] };
    case 'weight':
    case 'maxset': {
      // Every load the part still needs — one lift or several, and the set taken to max — on one
      // card. How many lifts a part has never changes how its loads are asked.
      const groups = loadGroups(first, slots, results, lastLoads);
      const weights = groups.filter((g) => g.control !== 'boxes').length;
      const withMaxSet = groups.length > weights;
      const name = result ? result.exercise.name : loadName(first);
      // A weight's subject is its movement: the card's part is named by the part itself.
      const onThisPart = onPart && result ? ` on ${result.exercise.name}` : onPart;
      // One weight is named by its lift; several by their part.
      const lone = weights === 1 ? slots.find((s) => s.id === groups[0].fields[0].slotId) : undefined;
      const asked = weights === 0 ? first.prompt ?? `And the max set on ${name}?`
        : lone ? (first.kind === 'weight' ? first.prompt : undefined) ?? `What weight did you use for ${loadName(lone)}?`
        : `What weights did you use${onThisPart}?`;
      const builds = groups.some((g) => g.fields.some((f) => f.field === 'weightEnd'));
      const unit = first.unit ?? 'kg';
      return {
        text: withMaxSet && weights > 0 ? `${asked} And the max set?` : asked,
        // A weight for each set has no pill of its own — it's typed, and the message box says how.
        ...(builds ? { placeholder: `Or type each set: ${unit === 'lb' ? '135, 145, 155' : '60, 65, 70'}` } : {}),
        slotIds: [...new Set(groups.flatMap((g) => g.fields.map((f) => f.slotId)))],
        // Skip is on the card itself; "Same weight for all" is on the pad (usePanelDock).
        chips: [],
        // The card is titled by its section, like every other card; the rows below name the moves.
        panel: { ...sectionHeading(result ?? undefined, results, first), groups },
      };
    }
    case 'times':
      return {
        // The subject is the loop, so the part is named by its own title.
        text: first.prompt ?? `How many times did you do the ${first.subject}${results.length > 1 && result ? ` on ${result.exercise.name}` : ''}?`,
        hint: 'Just yours — the team’s score is already in.',
        placeholder: 'Type a number — e.g. 4',
        slotIds: [first.id],
        chips: [skipChip([first.id])],
      };
    case 'share': {
      const even = first.evenShare ?? 50;
      const pick = (label: string, pct: number): ChatChip => ({ label, answers: [{ id: first.id, ...EMPTY_ANSWER, count: pct }] });
      // In pairs the likely answers are half, a bit less, a bit more; in a bigger team, the even split.
      const chips = even === 50
        ? [pick('Even split', 50), pick('About a third', 33), pick('About two thirds', 67)]
        : [pick(`Even split · ${even}%`, even)];
      return {
        text: `How much of the work was yours${onPart}?`,
        hint: 'The score is the team’s — your stats count what you did.',
        placeholder: first.teamRounds ? `Or type your rounds — e.g. ${Math.round(first.teamRounds * even / 100)} of ${first.teamRounds}` : 'Or type a percentage — e.g. 40%',
        slotIds: [first.id],
        chips: [...chips, skipChip([first.id])],
      };
    }
    case 'choice': {
      const [asWritten, alternative] = first.options ?? [];
      // The options are the answer values; what the athlete reads is the movement's own name.
      const [writtenLabel, alternativeLabel] = [asWritten, alternative].map((o) => stripMovementRolePrefix(o ?? ''));
      // Which movement, nothing more: the board's number is no part of the question — and on a
      // partner board it's the team's, not theirs.
      const sides: ChatChip[] = [
        { label: writtenLabel, answers: [{ id: first.id, ...EMPTY_ANSWER, choice: asWritten }] },
        { label: alternativeLabel, answers: [{ id: first.id, ...EMPTY_ANSWER, choice: alternative }] },
      ];
      const prefix = first.subject === first.movementNames?.[0] ? '' : `${first.subject}: `;
      // Their usual side goes first and is named as usual — still a question, never a pre-fill.
      return first.usually
        ? {
            text: `${prefix}${alternativeLabel} again, or ${writtenLabel} today?`,
            slotIds: [first.id],
            chips: [sides[1], sides[0], skipChip([first.id])],
          }
        : {
            text: first.prompt ?? `${prefix}${writtenLabel} or ${alternativeLabel}?`,
            slotIds: [first.id],
            chips: [...sides, skipChip([first.id])],
          };
    }
    case 'swap': {
      // Only asked when it's their habit (see openSlots). "As written" closes it with nothing
      // changed — the same as a skip, which is exactly what doing the board's movement means.
      const usual = first.usually;
      if (!usual) return null;
      const asWritten: ChatChip = { label: `Did the ${first.subject}`, answers: [{ id: first.id, ...EMPTY_ANSWER, skipped: true }] };
      // A habit is a guess about today, never a fence: whatever else they did is one tap away.
      const somethingElse: ChatChip = {
        label: 'Something else',
        answers: [],
        then: {
          text: `What did you do instead of the ${first.subject}?`,
          hint: 'e.g. singles, row 500m, 20 burpees',
          slotIds: [first.id],
          chips: [],
        },
      };
      const amount = first.usualAmount;
      if (!amount) {
        return {
          text: `${usual} again instead of the ${first.subject}?`,
          slotIds: [first.id],
          chips: [{ label: `${usual} again`, answers: [{ id: first.id, ...EMPTY_ANSWER, swapTo: usual }] }, somethingElse, asWritten],
        };
      }
      // Their usual swap at their usual scale is ONE tap; another amount is asked, then typed.
      const howMuch = formatSwapAmount(amount.value, amount.unit);
      // Several lengths are said as their range, so the tap plainly covers every one of them.
      const said = amount.range ? formatSwapRange(amount.range.low, amount.range.high, amount.unit) : howMuch;
      // A typed amount is for the first piece (swapMovement scales the rest), so that one is named.
      const firstPiece = amount.range ? result?.movementResults?.find((m) => m.movement.name === first.movementNames?.[0]) : undefined;
      const board = firstPiece ? boardAmount(firstPiece) : null;
      return {
        text: `${usual} again instead of the ${first.subject}?`,
        slotIds: [first.id],
        chips: [
          {
            label: `${usual} · ${said}`,
            answers: [{ id: first.id, ...EMPTY_ANSWER, swapTo: usual, swapAmount: amount.value, swapUnit: amount.unit }],
          },
          {
            label: `${usual} · different amount`,
            answers: [],
            then: {
              text: `How much ${usual} instead of the ${first.subject}?`,
              hint: board
                ? `For the first ${board} ${first.subject} — the others follow at the same scale. Last time's would be ${howMuch}.`
                : `Last time's scale would be ${howMuch} — type yours, e.g. 20 cal or 900 m.`,
              slotIds: [first.id],
              chips: [],
            },
          },
          somethingElse,
          asWritten,
        ],
      };
    }
    case 'amount': {
      const mr = result?.movementResults?.find((m) => m.movement.name === first.movementNames?.[0]);
      const sub = mr?.substitution;
      const board = sub?.originalValue && mr ? formatSwapAmount(sub.originalValue, boardUnit(mr)) : '';
      const original = stripMovementRolePrefix(sub?.originalName ?? first.movementNames?.[0] ?? '');
      return {
        text: `How many ${first.subject} for each ${board ? `${board} ` : ''}${original}?`,
        hint: 'A number is enough — or say the unit, e.g. 20 cal.',
        slotIds: [first.id],
        chips: [skipChip([first.id])],
      };
    }
    case 'unit': {
      const unitChip = (unit: LoadUnit): ChatChip => ({ label: unit, answers: [{ id: first.id, ...EMPTY_ANSWER, unit }] });
      return {
        text: 'Was that kg or lb?',
        hint: "I'll remember it for next time.",
        slotIds: [first.id],
        chips: [unitChip('kg'), unitChip('lb'), skipChip([first.id])],
      };
    }
    case 'sets':
      return null;
  }
}

/**
 * What the app read, said back in Wodi's reply ("Got it — 2:13."), so a typo is visible on the
 * spot: a bare "Got it." let "213" for 21:30 go by unseen (HAUL, 2026-10-12). Null for an
 * answer with nothing to repeat.
 */
export function describeAnswer(slot: ChatSlot, answer: SlotAnswer): string | null {
  switch (slot.kind) {
    case 'time':
    case 'duration':
      return answer.seconds ? formatClock(answer.seconds) : null;
    case 'rounds':
      if (slot.id.endsWith('.extra')) return answer.extraReps ? `+${answer.extraReps} reps` : null;
      if (!answer.count) return null;
      return `${answer.count} round${answer.count === 1 ? '' : 's'}${answer.extraReps ? ` + ${answer.extraReps} reps` : ''}`;
    case 'reps':
      return answer.count ? `${answer.count} reps${answer.perInterval ? ' each round' : ''}` : null;
    case 'count': {
      if (answer.count == null) return null;
      const unit = slot.metric === 'calories' ? 'cal' : slot.metric === 'distance' ? slot.lengthUnit ?? 'm' : 'reps';
      if (answer.counts && answer.counts.length > 1) return `${answer.counts.join('-')} ${unit}`;
      return `${answer.count} ${unit} ${slot.total ? 'in total' : `each ${slot.per ?? 'round'}`}`;
    }
    case 'ladder':
      return answer.count ? `through level ${answer.count}` : null;
    case 'times':
      return answer.count != null ? `${answer.count} time${answer.count === 1 ? '' : 's'}` : null;
    case 'share':
      return answer.count ? (answer.count === slot.evenShare ? 'even split' : `${Math.round(answer.count)}% of the work`) : null;
    case 'distance':
      return answer.count ? `${answer.count} m` : null;
    case 'weight': {
      if (answer.noLoad) return 'no weight';
      if (answer.weight == null) return null;
      const unit = answer.unit ?? slot.unit ?? '';
      return describeLoad({ movement: '', weight: answer.weight, weightEnd: answer.weightEnd, weights: answer.weights }, unit).trim();
    }
    case 'clarify':
      switch (slot.uncertainty?.answer) {
        case 'duration': return answer.seconds ? describeDuration(answer.seconds) : null;
        case 'number': return answer.count != null ? String(answer.count) : null;
        case 'choice': return answer.choice ? answer.choice.toLowerCase() : null;
        default: return null;
      }
    default:
      return null;
  }
}

/** "20 min", "90 sec", "1:30" — a length of time the way it was said. */
function describeDuration(seconds: number): string {
  if (seconds < 60) return `${seconds} sec`;
  return seconds % 60 === 0 ? `${seconds / 60} min` : formatClock(seconds);
}

const NUM = '(\\d+(?:[.,]\\d+)?)';
const UNIT = '(kg|kgs|kilos?|lb|lbs|pounds?)';
const toNum = (text: string): number => Number(text.replace(',', '.'));
const toUnit = (text: string | undefined): LoadUnit | null => (!text ? null : /^(lb|lbs|pounds?)$/.test(text) ? 'lb' : 'kg');

/**
 * The answers the app reads WITHOUT the AI: a plain number, a clock, a weight or a range — the
 * common answers, each with one meaning. Sent to the model, a bare "2130" came back as 2,130
 * seconds: a 21:30 workout saved as 35:30 (2026-10-11). Read here they are exact and free, and
 * the AI gets only real sentences ("19, legs were dead", "same as last time").
 */
export function readAnswerLocally(slot: ChatSlot | undefined, text: string): SlotAnswer | null {
  if (!slot) return null;
  const t = text.trim().toLowerCase().replace(/\s+/g, ' ');
  const answer = (fields: Partial<SlotAnswer>): SlotAnswer => ({ id: slot.id, ...EMPTY_ANSWER, ...fields });
  let m: RegExpMatchArray | null;
  switch (slot.kind) {
    case 'time': {
      const seconds = readClockAnswer(t);
      return seconds == null ? null : answer({ seconds });
    }
    case 'rounds':
      m = t.match(/^(\d{1,3})(?: ?rounds?)?(?: ?\+ ?(\d{1,3})(?: ?reps?)?)?$/);
      return m ? answer({ count: Number(m[1]), extraReps: m[2] ? Number(m[2]) : null }) : null;
    case 'reps':
      // Over several windows the question asks for one round's count, so a bare number is that.
      m = t.match(/^(\d{1,4})(?: ?reps?)?$/);
      return m ? answer({ count: Number(m[1]), perInterval: (slot.intervals ?? 1) > 1 }) : null;
    case 'count': {
      m = t.match(/^(\d{1,5}(?:[.,]\d+)?)(?: ?(reps?|cals?|calories|m|meters?|metres?|km|kilometers?|kilometres?|mi|miles?))?$/);
      if (!m) return null;
      // A distance is stored in the row's own unit: "8 km" on a metres row is 8,000, "800 m" on a km row 0.8.
      const said = m[2] && /^(km|kilomet)/.test(m[2]) ? 'km' : m[2] && /^mi/.test(m[2]) ? 'mi' : m[2] && /^m/.test(m[2]) ? 'm' : null;
      const count = toNum(m[1]);
      return answer({ count: slot.metric === 'distance' && said ? toMetres(count, said) / toMetres(1, slot.lengthUnit ?? 'm') : count });
    }
    case 'ladder':
      m = t.match(/^(?:the )?(\d{1,3})(?:'?s)?$/);
      return m ? answer({ count: Number(m[1]) }) : null;
    case 'distance':
      m = t.match(/^(\d{1,6})(?: ?(?:m|meters?|metres?))?$/);
      return m ? answer({ count: Number(m[1]) }) : null;
    case 'duration': {
      // A hold: a bare number is SECONDS ("45"), a clock is minutes:seconds ("1:30").
      m = t.match(/^(\d{1,3})(?: ?(?:s|sec|secs|seconds?))?$/);
      if (m) return answer({ seconds: Number(m[1]) });
      m = t.match(/^(\d{1,2}):(\d{2})$/);
      return m && Number(m[2]) < 60 ? answer({ seconds: Number(m[1]) * 60 + Number(m[2]) }) : null;
    }
    case 'clarify':
      return readClarifyLocally(slot, t, answer);
    case 'times':
      m = t.match(/^(\d{1,3})(?: ?(?:times?|x|laps?|sets?|rounds?))?$/);
      return m ? answer({ count: Number(m[1]) }) : null;
    case 'share': {
      if (/^(even|half|50 ?50|same|split evenly|even split)$/.test(t)) return answer({ count: slot.evenShare ?? 50 });
      m = t.match(/^(\d{1,3})(?: ?(%|percent))?$/);
      if (!m) {
        // "8 of 14", "8 rounds"
        const of = t.match(/^(\d{1,3})(?: ?rounds?)?(?: ?(?:of|out of|\/) ?(\d{1,3}))?(?: ?rounds?)?$/);
        const team = of?.[2] ? Number(of[2]) : slot.teamRounds;
        return of && team && Number(of[1]) <= team ? answer({ count: (Number(of[1]) / team) * 100 }) : null;
      }
      const n = Number(m[1]);
      // A bare number on a rounds AMRAP is their own rounds; a percentage is said, or is all that's left.
      if (!m[2] && slot.teamRounds && n <= slot.teamRounds) return answer({ count: (n / slot.teamRounds) * 100 });
      return n > 0 && n <= 100 ? answer({ count: n }) : null;
    }
    case 'weight': {
      m = t.match(new RegExp(`^${NUM} ?${UNIT}?$`));
      if (m) return answer({ weight: toNum(m[1]), unit: toUnit(m[2]) });
      m = t.match(new RegExp(`^${NUM} ?${UNIT}? ?(?:-|–|→|->|to) ?${NUM} ?${UNIT}?$`));
      if (m) return answer({ weight: toNum(m[1]), weightEnd: toNum(m[3]), unit: toUnit(m[2] ?? m[4]) });
      m = t.match(new RegExp(`^${NUM}(?: ?, ?${NUM}){2,}(?: ?${UNIT})?$`));
      if (m) {
        const weights = (t.match(/\d+(?:[.,]\d+)?/g) ?? []).map(toNum);
        return answer({ weights, weight: weights[0], weightEnd: weights[weights.length - 1], unit: toUnit(t.match(new RegExp(`${UNIT}$`))?.[1]) });
      }
      return null;
    }
    default:
      return null;
  }
}

/**
 * A plain answer to a board question, read by the app. How long a clock ran is said in MINUTES
 * ("20", "20 min", "20:00"); seconds only when said ("90 sec"). A tapped option or its exact words
 * pick it. Anything else is a sentence, and goes to the reader.
 */
function readClarifyLocally(
  slot: ChatSlot,
  t: string,
  answer: (fields: Partial<SlotAnswer>) => SlotAnswer,
): SlotAnswer | null {
  let m: RegExpMatchArray | null;
  switch (slot.uncertainty?.answer) {
    case 'duration':
      m = t.match(/^(\d{1,3})(?: ?(?:m|min|mins|minutes?))?$/);
      if (m) return answer({ seconds: Number(m[1]) * 60 });
      m = t.match(/^(\d{1,4}) ?(?:s|sec|secs|seconds?)$/);
      if (m) return answer({ seconds: Number(m[1]) });
      m = t.match(/^(\d{1,3}):(\d{2})$/);
      return m && Number(m[2]) < 60 ? answer({ seconds: Number(m[1]) * 60 + Number(m[2]) }) : null;
    case 'number':
      m = t.match(/^(\d+(?:[.,]\d+)?)$/);
      return m ? answer({ count: toNum(m[1]) }) : null;
    case 'choice': {
      const picked = slot.options?.find((o) => o.toLowerCase() === t);
      return picked ? answer({ choice: picked }) : null;
    }
    default:
      return null;
  }
}

/**
 * "Did it differently?" — on every question about a part with movements: the way in to say what
 * they changed (another movement, a version of it, another amount) without knowing to type it.
 * It asks; the reply is read like any other, against that part's swap questions. Never on its own
 * follow-up, and never counted as a judgement: the app records what was done, not "scaled".
 */
export function scaledChips(slots: readonly ChatSlot[], question: ChatQuestion): ChatChip[] {
  const own = slots.filter((s) => question.slotIds.includes(s.id));
  if (own.length === 0 || own.every((s) => s.kind === 'swap' || s.kind === 'amount')) return [];
  const part = own[0].exerciseIndex;
  const swaps = slots.filter((s) => s.exerciseIndex === part && s.kind === 'swap');
  if (swaps.length === 0) return [];
  return [{
    label: 'Did it differently?',
    answers: [],
    then: {
      text: 'What did you do differently?',
      hint: 'e.g. step-ups instead of box jumps · 10 burpees, not 15 · a 20 in box',
      placeholder: 'Say what you changed',
      slotIds: swaps.map((s) => s.id),
      chips: [],
    },
  }];
}
