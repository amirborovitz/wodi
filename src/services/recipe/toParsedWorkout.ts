/**
 * A recipe → the ParsedWorkout shape the logging screens and posters read today.
 *
 * A TRANSLATION, never a reading: every value here is the AI's, moved into the field that holds
 * it. Nothing is inferred from text, and nothing here is counted — the saved totals come from the
 * recipe itself (`recipeTotals`), so this shape only has to drive the screens. It goes away once
 * the screens read the recipe directly.
 *
 * Where the old shape cannot hold the board's nesting ("every 3:00 x 4: run, into 2 rounds of…"),
 * inner repeats are folded into the amounts of one round (2 rounds of 5 cleans → 10 cleans per
 * round). That is exactly what one round of the outer block is, so it reads true on screen.
 */

import type {
  ExerciseType, ParsedExercise, ParsedMovement, ParsedSection, ParsedWorkout, ScoreType,
  WorkoutFormat, WorkoutType,
} from '../../types';
import type { Amount, PartRecipe, RecipeBlock, RecipeItem, RecipeMovement, QuantityKind } from './types';
import { recipeBlockAt, recipeIndex, type RecipePath } from './totals';
import { distinctPieceSections } from '../../utils/sectionShape';
import { askBlockPaths, isInsideBlocks } from './askScope';

const childPath = (path: RecipePath, index: number): RecipePath => (path === '' ? String(index) : `${path}.${index}`);

const scaled = (n: number | undefined, factor: number): number | undefined => (n == null ? undefined : n * factor);

/** The board's number for one round, as display text, when one number can't say it. */
function amountDisplay(amount: Amount, factor: number): string | undefined {
  if (amount.women != null && amount.men != null) return `${amount.women * factor}/${amount.men * factor}`;
  if (amount.low != null && amount.high != null) return `${amount.low * factor}-${amount.high * factor}`;
  if (amount.start != null && amount.step != null) return [0, 1, 2].map((k) => amount.start! + k * amount.step!).join('-') + '…';
  return undefined;
}

/**
 * The one number the old shape has room for — only when the board wrote one. A pair or a range has
 * none: the athlete's number is theirs to give (the chat offers the board's numbers, and the
 * row's `repsDisplay` shows them), and a number put here would read as their answer.
 */
function amountNumber(amount: Amount, factor: number): number | undefined {
  if (amount.value != null) return amount.value * factor;
  if (amount.women != null && amount.men == null) return amount.women * factor;
  if (amount.men != null && amount.women == null) return amount.men * factor;
  return undefined;
}

const QUANTITY_FIELD: Record<QuantityKind, 'reps' | 'calories' | 'distance' | 'time'> = {
  reps: 'reps', calories: 'calories', distance: 'distance', seconds: 'time',
};

function toMovement(m: RecipeMovement, path: RecipePath, factor: number, stationLabel?: string): ParsedMovement {
  const field = QUANTITY_FIELD[m.kind];
  const movement: ParsedMovement = {
    name: m.name,
    equipment: m.equipment,
    implementCount: m.implements ?? 1,
    recipePath: path,
    ...(factor !== 1 ? { recipeFold: factor } : {}),
    // A row is one round of its block, so what the athlete enters on it is one round's number —
    // except on work the clock sets ("30 min bike"), where what they measured is the whole of it.
    ...(m.kind !== 'seconds' ? { scoreEntryMode: 'per_round' as const } : {}),
  };
  const n = amountNumber(m.amount, factor);
  if (n != null) movement[field] = n;
  const display = amountDisplay(m.amount, factor);
  if (display) movement.repsDisplay = display;
  if (m.kind === 'calories' && (m.amount.women != null || m.amount.men != null)) {
    movement.rxCalories = { male: scaled(m.amount.men, factor), female: scaled(m.amount.women, factor) };
  }
  // An open effort the athlete counts ("max sit-ups", "max cal"). An open-ended hold ("holds a plank
  // while the partner works") has no number to earn: it stays on the board and the poster, and is
  // never asked or counted.
  if (m.amount.max && m.kind !== 'seconds') {
    movement.isMaxReps = true;
    movement.maxMetric = m.kind;
  }
  if (m.kind === 'distance') movement.unit = m.distanceUnit ?? 'm';
  if (m.kind === 'calories') movement.unit = 'cal';
  if (m.load) {
    const { value, women, men, unit } = m.load;
    if (value != null || women != null || men != null) {
      movement.rxWeights = { male: men ?? value, female: women ?? value, unit };
    }
    if (m.load.note) movement.loadAsWritten = m.load.note;
  }
  // Loaded when it sits on an implement or the board gives it a weight. A note alone ("@0-1 RIR",
  // "@B.W.") is how to do it, not a load.
  const weighted = m.equipment !== 'none' || movement.rxWeights != null;
  movement.inputType = weighted
    ? 'weight'
    : m.kind === 'calories' ? 'calories' : m.kind === 'distance' ? 'distance' : 'none';
  if (!weighted) movement.isBodyweight = true;
  if (m.perSide) movement.perSide = true;
  if (m.shared === 'together') {
    movement.together = true;
    movement.sharedLabel = 'together';
  }
  if (m.alternative) {
    const altField = QUANTITY_FIELD[m.alternative.kind];
    const altN = amountNumber(m.alternative.amount, factor);
    const altDisplay = altN == null ? amountDisplay(m.alternative.amount, factor) : undefined;
    movement.alternative = {
      name: m.alternative.name,
      ...(altN != null && altField !== 'time' ? { [altField]: altN } : {}),
      ...(altDisplay ? { repsDisplay: altDisplay } : {}),
    };
  }
  if (stationLabel) movement.stationLabel = stationLabel;
  return movement;
}

/**
 * Every movement of a block as one round of it: inner board repeats fold into the amounts, a
 * labelled inner block names its first movement's station.
 */
function flatten(block: RecipeBlock, path: RecipePath, factor: number): ParsedMovement[] {
  return block.items.flatMap((item, index) => {
    const itemPath = childPath(path, index);
    if ('movement' in item) return [toMovement(item.movement, itemPath, factor)];
    const inner = item.block;
    const innerFactor = inner.repeatBy === 'board' ? factor * (inner.repeat ?? 1) : factor;
    const movements = flatten(inner, itemPath, innerFactor);
    if (inner.label && movements.length > 0 && !movements[0].stationLabel) {
      movements[0] = { ...movements[0], stationLabel: inner.label };
    }
    return movements;
  });
}

const timesOf = (block: RecipeBlock): number => (block.repeatBy === 'board' ? block.repeat ?? 1 : 1);

/** Strip wrappers that say nothing: a block done once holding exactly one block. */
function unwrap(block: RecipeBlock, path: RecipePath): { block: RecipeBlock; path: RecipePath } {
  let current = block;
  let currentPath = path;
  while (
    current.repeatBy === 'board' && (current.repeat ?? 1) === 1 && !current.score
    && current.items.length === 1 && 'block' in current.items[0]
  ) {
    current = current.items[0].block;
    currentPath = childPath(currentPath, 0);
  }
  return { block: current, path: currentPath };
}

const nameSequence = (movements: ParsedMovement[]): string => movements.map((m) => m.name.toLowerCase()).join('|');

/**
 * Consecutive blocks of the same movements with their own numbers — "5-5-4-4-3", "21-15-9" —
 * as one set list. Only when each set gives every movement the same rep count, which is what a
 * per-set rep list can say.
 */
function setScheme(blocks: { block: RecipeBlock; path: RecipePath }[]): { movements: ParsedMovement[]; repsPerSet: number[] } | undefined {
  if (blocks.length < 2 || blocks.some(({ block }) => block.repeatBy !== 'board' || block.score)) return undefined;
  const rounds = blocks.map(({ block, path }) => flatten(block, path, 1));
  const sequence = nameSequence(rounds[0]);
  if (rounds.some((round) => nameSequence(round) !== sequence)) return undefined;
  const repsPerSet: number[] = [];
  for (const [i, round] of rounds.entries()) {
    const reps = new Set(round.map((m) => m.reps));
    const only = [...reps][0];
    if (reps.size !== 1 || only == null) return undefined;
    for (let r = 0; r < timesOf(blocks[i].block); r++) repsPerSet.push(only);
  }
  // One line stands for every set, so it carries a board load only when every set has that one.
  const movements = rounds[0].map((movement, m) => {
    const isShared = (of: (mov: ParsedMovement) => unknown): boolean => (
      rounds.every((round) => JSON.stringify(of(round[m])) === JSON.stringify(of(movement))));
    return {
      ...movement,
      ...(isShared((mov) => mov.rxWeights) ? {} : { rxWeights: undefined }),
      ...(isShared((mov) => mov.loadAsWritten) ? {} : { loadAsWritten: undefined }),
    };
  });
  return { movements, repsPerSet };
}

/**
 * A ladder: the part the AI says is scored by the rung reached (`ladder_rung`). Whether it IS a
 * ladder is the AI's answer, never a test of the recipe's shape — the shape test ("every movement
 * climbs") turned "4-6-8… + 200m run after each round" into rounds on 5 Dec 2026, because the run
 * doesn't climb.
 *
 * The rungs are the numbers the AI read on the board's climbing amount (start, +step) — what the
 * screens ask "which rung did you finish?" from. Six rungs; the chat offers more past them. Work in
 * the round that doesn't climb rides along every rung. A ladder with no climbing number has no
 * rungs to offer, and is asked as rounds.
 */
function ladderOf(part: PartRecipe): { rungs: number[]; riding: Set<RecipePath> } | undefined {
  if (!part.asks?.some((ask) => ask.type === 'ladder_rung')) return undefined;
  const { movements } = recipeIndex(part);
  const climbs = [...movements].filter(([, m]) => m.amount.start != null && (m.amount.step ?? 0) > 0);
  if (climbs.length === 0) return undefined;
  const [, { amount }] = climbs[0];
  return {
    rungs: Array.from({ length: 6 }, (_, k) => amount.start! + k * amount.step!),
    riding: new Set([...movements.keys()].filter((path) => !climbs.some(([climbing]) => climbing === path))),
  };
}

/**
 * Marks the work that rides along a ladder's rungs: the screens' word for it is `perRound: false`
 * — the ladder's add-on, never one of the climbing movements (13 Sep's "200m run after each set").
 */
function rideAlong(shape: Shape, riding: Set<RecipePath> | undefined): Shape {
  if (!riding || riding.size === 0) return shape;
  const mark = (movements: ParsedMovement[]): ParsedMovement[] => movements.map((m) => (
    m.recipePath != null && riding.has(m.recipePath) ? { ...m, perRound: false } : m
  ));
  return {
    ...shape,
    movements: mark(shape.movements),
    ...(shape.sections ? { sections: shape.sections.map((s) => ({ ...s, movements: mark(s.movements) })) } : {}),
  };
}

interface Shape {
  sets: number;
  movements: ParsedMovement[];
  sections?: ParsedSection[];
  repsPerSet?: number[];
}

/** "15 empty bar / 5 @ 40% / 3 @ 60%" — one movement written again on every line. */
function isOneMovementLineByLine(block: RecipeBlock): boolean {
  const names = block.items.map((item) => ('movement' in item ? item.movement.name.toLowerCase() : undefined));
  return names.length > 1 && names[0] != null && names.every((name) => name === names[0]);
}

function shapeOf(part: PartRecipe): Shape {
  const { block: body, path } = unwrap(part.recipe, '');
  const hasBlocks = body.items.some((item) => 'block' in item);
  // The whole part repeats as one unit, or has no inner blocks: one round of it is the list —
  // unless every line is the same movement again, which is its sets, one after another.
  if ((!hasBlocks && !isOneMovementLineByLine(body)) || timesOf(body) > 1 || body.repeatBy === 'athlete') {
    return { sets: timesOf(body), movements: flatten(body, path, 1) };
  }

  // Work before, between and after the repeated blocks, each where the board put it. What a
  // stretch IS — a buy-in, a cash-out, one of the parts the board sets apart — is the AI's
  // answer (block.role); work it gave no role is just done once, there, and named nothing.
  const sections: ParsedSection[] = [];
  let partCount = 0;
  const pieceOf = pieceSignature(part);
  const walk = (items: RecipeItem[], basePath: RecipePath, part?: number): void => {
    const inPart = (section: ParsedSection): ParsedSection => (part != null ? { ...section, part } : section);
    let loose: ParsedMovement[] = [];
    let run: { block: RecipeBlock; path: RecipePath }[] = [];
    const closeLoose = (): void => {
      if (loose.length > 0) {
        const paths = loose.flatMap((m) => (m.recipePath != null ? [m.recipePath] : []));
        sections.push(inPart({ sectionType: 'once', movements: loose, ...(paths.length === loose.length ? { piece: pieceOf.ofPaths(paths) } : {}) }));
      }
      loose = [];
    };
    const closeRun = (): void => {
      sections.push(...runSections(run, pieceOf).map(inPart));
      run = [];
    };
    const visit = (item: RecipeItem, itemPath: RecipePath): void => {
      if ('movement' in item) {
        closeRun();
        // The same movement on the next line is its next set, not more work in this one.
        if (loose[loose.length - 1]?.name.toLowerCase() === item.movement.name.toLowerCase()) closeLoose();
        loose.push(toMovement(item.movement, itemPath, 1));
        return;
      }
      const { block } = item;
      if (block.role === 'buy_in' || block.role === 'cash_out') {
        closeRun();
        closeLoose();
        sections.push(roleSection(block, itemPath, block.role));
        return;
      }
      if (block.role === 'part' && part == null) {
        closeRun();
        closeLoose();
        const n = partCount++;
        // A part done once that holds blocks of its own is its own stretch of sections; a part
        // that repeats, or holds only movements, is one section. Its name rides on its first.
        if (timesOf(block) === 1 && block.repeatBy === 'board' && block.items.some((inner) => 'block' in inner)) {
          const first = sections.length;
          walk(block.items, itemPath, n);
          if (block.label && sections[first]) sections[first] = { ...sections[first], label: block.label };
        } else {
          sections.push({ ...blockSection({ block, path: itemPath }), part: n, piece: pieceOf(block, itemPath) });
        }
        return;
      }
      // A group done once that holds only blocks adds no repeat of its own: its blocks are the
      // structure, read in place — "21-15-9" is the same ladder whether or not the AI wrapped its
      // steps in one more block.
      if (timesOf(block) === 1 && block.repeatBy === 'board' && !block.score && block.items.length > 0
        && block.items.every((inner) => 'block' in inner)) {
        block.items.forEach((inner, i) => visit(inner, childPath(itemPath, i)));
        return;
      }
      closeLoose();
      run.push({ block, path: itemPath });
    };
    items.forEach((item, index) => visit(item, childPath(basePath, index)));
    closeRun();
    closeLoose();
  };
  walk(body.items, path);

  // The part's sets are its set list's: a part that is ONLY a set list is that lift in sets, and
  // a part that holds one beside other work ("5-5-4-4-3, 3 x 15 pull-aparts in between") keeps
  // the list as its sets, the other work as its own sections. A list whose lift is also done
  // elsewhere in the part (an empty bar first, a lighter piece after) is one piece of that lift's
  // sets, not all of them: every piece keeps its own, and the part claims none.
  const schemes = sections.filter((section) => section.repsPerSet);
  const [scheme] = schemes;
  const isWholeSetList = schemes.length === 1 && !sections.some((section) => (
    section !== scheme && nameSequence(section.movements) === nameSequence(scheme.movements)
  ));
  if (sections.length === 1 && scheme) return { sets: scheme.repsPerSet!.length, movements: scheme.movements, repsPerSet: scheme.repsPerSet };
  return {
    sets: isWholeSetList ? scheme.repsPerSet!.length : 1,
    sections,
    movements: sections.flatMap((section) => section.movements),
    ...(isWholeSetList ? { repsPerSet: scheme.repsPerSet } : {}),
  };
}

/** A block the AI calls a buy-in or a cash-out: done as many times as it says (once, as a rule). */
function roleSection(block: RecipeBlock, path: RecipePath, role: 'buy_in' | 'cash_out'): ParsedSection {
  return {
    sectionType: role,
    ...(timesOf(block) > 1 ? { rounds: timesOf(block) } : {}),
    movements: flatten(block, path, 1),
    ...(block.label ? { label: block.label } : {}),
  };
}

/** One block as a section of its part. */
function blockSection({ block, path }: { block: RecipeBlock; path: RecipePath }): ParsedSection {
  return {
    sectionType: 'rounds',
    ...(block.repeatBy === 'board' ? { rounds: block.repeat ?? 1 } : {}),
    movements: flatten(block, path, 1),
    ...(block.label ? { label: block.label } : {}),
    ...(block.score ? { scoreType: block.score } : {}),
  };
}

/**
 * Consecutive blocks as sections: each longest stretch of them that is one set list ("5-5-4-4-3"
 * written a block per set) is ONE section of that many sets; every other block is its own. The
 * same blocks folded the same way wherever they sit — alone in the part, or beside work done
 * between their sets — so a set list never depends on what else the board wrote.
 */
/**
 * What makes blocks one piece of work: the same questions are about them (the AI's asks, each
 * scoped to the blocks it names). An empty bar no question is about and the working sets asked as
 * one weight are two pieces even when they are one lift; "5-5-4-4-3 @ 85%" asked as one weight is
 * one. Work no question is about is told apart by the weight the board writes on it: sets at 40 kg
 * and sets at 60 are two pieces, sets with no weight written are one. A reading whose asks name no
 * blocks asks about each lift wherever it is, so its blocks fold as they always did.
 */
function pieceSignature(part: PartRecipe): PieceOf {
  const asks = part.asks ?? [];
  const scopes = asks.map((ask) => askBlockPaths(part.recipe, ask));
  const { movements } = recipeIndex(part);
  const ofPaths = (paths: RecipePath[]): string => {
    const inside = paths.flatMap((path) => {
      const movement = movements.get(path);
      return movement ? [{ path, movement }] : [];
    });
    const covers = (i: number, name: string): boolean => asks[i].covers.some((c) => c.toLowerCase() === name.toLowerCase());
    const askedBy = scopes.flatMap((scope, i) => (
      inside.some((m) => covers(i, m.movement.name) && (scope ? isInsideBlocks(m.path, scope) : true)) ? [i] : []
    ));
    if (askedBy.length > 0) return `asked:${askedBy.join(',')}`;
    return `board:${inside.map(({ movement: { load } }) => [load?.value, load?.women, load?.men].map((n) => n ?? '').join('/')).join('|')}`;
  };
  const ofBlock = (block: RecipeBlock, path: RecipePath): string => {
    const paths: RecipePath[] = [];
    const walk = (b: RecipeBlock, at: RecipePath): void => b.items.forEach((item, i) => {
      const itemPath = childPath(at, i);
      if ('movement' in item) paths.push(itemPath);
      else walk(item.block, itemPath);
    });
    walk(block, path);
    return ofPaths(paths);
  };
  return Object.assign(ofBlock, { ofPaths });
}

type PieceOf = ((block: RecipeBlock, path: RecipePath) => string) & { ofPaths: (paths: RecipePath[]) => string };

function runSections(run: { block: RecipeBlock; path: RecipePath }[], pieceOf: PieceOf): ParsedSection[] {
  const out: ParsedSection[] = [];
  let start = 0;
  while (start < run.length) {
    let end = run.length;
    let scheme: ReturnType<typeof setScheme>;
    for (; end - start >= 2; end -= 1) {
      const stretch = run.slice(start, end);
      const piece = pieceOf(stretch[0].block, stretch[0].path);
      scheme = stretch.every(({ block, path }) => pieceOf(block, path) === piece) ? setScheme(stretch) : undefined;
      if (scheme) break;
    }
    if (scheme) {
      out.push({ sectionType: 'rounds', rounds: scheme.repsPerSet.length, movements: scheme.movements, repsPerSet: scheme.repsPerSet, piece: pieceOf(run[start].block, run[start].path) });
      start = end;
    } else {
      out.push({ ...blockSection(run[start]), piece: pieceOf(run[start].block, run[start].path) });
      start += 1;
    }
  }
  return out;
}

/**
 * Marks the pieces done outside the clock that paces the part's sets ("every 3:00"), as the AI's
 * blocks nest them. A time limit ("in 15 min") paces no sets, so nothing is outside it.
 */
function markOffClock(part: PartRecipe, sections: ParsedSection[]): ParsedSection[] {
  const pieces = distinctPieceSections({ sections });
  if (!pieces || part.logging.intervalSeconds == null) return sections;
  const isClocked = (section: ParsedSection): boolean => section.movements.some(({ recipePath }) => {
    const steps = recipePath?.split('.') ?? [];
    return steps.some((_, depth) => recipeBlockAt(part, steps.slice(0, depth).join('.'))?.clock != null);
  });
  const off = new Set(pieces.filter((section) => !isClocked(section)));
  return off.size < pieces.length ? sections.map((s) => (off.has(s) ? { ...s, offClock: true } : s)) : sections;
}

function exerciseType(part: PartRecipe): ExerciseType {
  if (part.kind === 'strength') return 'strength';
  if (part.kind === 'skill') return 'skill';
  if (part.logging.mode === 'cardio' || part.logging.mode === 'cardio_distance') return 'cardio';
  return 'wod';
}

/** The partner fields the screens read. The saved totals take the share from the recipe itself. */
function partnerFields(part: PartRecipe, shape: Shape): Partial<ParsedExercise> {
  if (!part.teamSize) return { partnerWorkout: false };
  const personal = part.share != null ? shape.sets * part.share : undefined;
  const tradesRounds = shape.sets > 1 && personal != null && Number.isInteger(personal);
  return {
    partnerWorkout: true,
    partnerSplit: tradesRounds ? 'rounds' : 'reps',
    ...(tradesRounds ? { personalRounds: personal } : {}),
    ...(part.logging.activeShare != null ? { activeShare: part.logging.activeShare } : {}),
  };
}

const isMainKind = (part: PartRecipe): boolean => part.kind === 'strength' || part.kind === 'metcon';

export function recipeToExercise(part: PartRecipe, partText: string): ParsedExercise {
  const ladder = ladderOf(part);
  const shape = rideAlong(shapeOf(part), ladder?.riding);
  const rungs = ladder?.rungs;
  const { logging } = part;
  const only = shape.movements.length === 1 ? shape.movements[0] : undefined;
  return {
    name: part.title,
    type: exerciseType(part),
    prescription: part.prescription,
    suggestedSets: shape.sets,
    ...(shape.repsPerSet ? { suggestedRepsPerSet: shape.repsPerSet } : {}),
    ...(rungs ? { ladderReps: rungs } : {}),
    ...(only?.reps != null && !shape.repsPerSet ? { suggestedReps: only.reps } : {}),
    ...(only?.rxWeights ? { rxWeights: only.rxWeights } : {}),
    ...(shape.movements.length > 0 ? { movements: shape.movements } : {}),
    ...(shape.sections ? { sections: markOffClock(part, shape.sections) } : {}),
    loggingMode: logging.mode,
    ...(logging.score ? { scoreType: logging.score } : {}),
    ...(logging.intervalCount != null ? { intervalCount: logging.intervalCount } : {}),
    ...(logging.workSeconds != null ? { workDuration: logging.workSeconds } : {}),
    ...(logging.intervalRestSeconds != null ? { restDuration: logging.intervalRestSeconds } : {}),
    ...(logging.intervalSeconds != null ? { intervalSeconds: logging.intervalSeconds } : {}),
    ...(logging.intervalRestSeconds != null ? { intervalRestSeconds: logging.intervalRestSeconds } : {}),
    ...(part.wodName ? { wodName: part.wodName } : {}),
    ...(part.complex ? { complex: true } : {}),
    rawText: partText,
    partKind: part.kind,
    ...(isMainKind(part) ? {} : { isSecondary: true }),
    ...partnerFields(part, shape),
    recipe: part,
    ...(part.asks ? { asks: part.asks } : {}),
    ...(part.result !== undefined ? { result: part.result } : {}),
    boardClock: part.clock ?? firstBlockClock(part.recipe) ?? null,
    boardNotes: blockNotes(part.recipe),
  };
}

/** The first clock written on a block, read top to bottom. */
function firstBlockClock(block: RecipeBlock): string | undefined {
  if (block.clock) return block.clock;
  for (const item of block.items) {
    const clock = 'block' in item ? firstBlockClock(item.block) : undefined;
    if (clock) return clock;
  }
  return undefined;
}

/** Every note the AI read on the part's blocks, in board order, each once. */
function blockNotes(block: RecipeBlock, notes: string[] = []): string[] {
  if (block.note && !notes.includes(block.note)) notes.push(block.note);
  for (const item of block.items) if ('block' in item) blockNotes(item.block, notes);
  return notes;
}

/** THE format each of the AI's logging modes means — the save and every poster page read this. */
export const FORMAT_BY_MODE: Record<ParsedExercise['loggingMode'] & string, WorkoutFormat> = {
  strength: 'strength', sets: 'strength', bodyweight: 'strength',
  for_time: 'for_time', cardio: 'for_time', cardio_distance: 'for_time', free: 'for_time',
  amrap: 'amrap', amrap_intervals: 'amrap_intervals', intervals: 'intervals', emom: 'emom',
};

const SCORE_BY_FORMAT: Record<WorkoutFormat, ScoreType> = {
  strength: 'load', for_time: 'time', amrap: 'rounds_reps', amrap_intervals: 'rounds_reps',
  intervals: 'time_per_set', emom: 'reps', tabata: 'reps',
};

const SCORE_BY_BLOCK_SCORE: Record<NonNullable<ParsedExercise['scoreType']>, ScoreType> = {
  time: 'time', rounds: 'rounds_reps', reps: 'reps', load: 'load',
};

function workoutType(part: PartRecipe, format: WorkoutFormat): WorkoutType {
  if (format === 'strength') return 'strength';
  if (format === 'emom') return 'emom';
  if (format === 'amrap' || format === 'amrap_intervals') return 'amrap';
  if (format === 'for_time') return 'for_time';
  return part.kind === 'metcon' ? 'metcon' : 'mixed';
}

/** One part as a one-exercise workout — what structuring a part has always returned. */
export function recipeToParsedWorkout(part: PartRecipe, partText: string): ParsedWorkout {
  const exercise = recipeToExercise(part, partText);
  const format = FORMAT_BY_MODE[part.logging.mode];
  return {
    title: part.title,
    type: workoutType(part, format),
    format,
    scoreType: part.logging.score ? SCORE_BY_BLOCK_SCORE[part.logging.score] : SCORE_BY_FORMAT[format],
    exercises: [exercise],
    sets: exercise.suggestedSets,
    ...(part.logging.timeCapSeconds != null ? { timeCap: part.logging.timeCapSeconds } : {}),
    ...(part.logging.intervalSeconds != null ? { intervalTime: part.logging.intervalSeconds } : {}),
    ...(part.logging.intervalRestSeconds != null ? { restTime: part.logging.intervalRestSeconds } : {}),
    rawText: partText,
    partnerWorkout: part.teamSize != null,
    ...(part.teamSize != null ? { teamSize: part.teamSize } : {}),
    ...(part.logging.difficulty != null ? { difficultyLevel: part.logging.difficulty } : {}),
  };
}
