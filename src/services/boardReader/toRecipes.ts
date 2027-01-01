/**
 * The new reader's reading → one recipe per part: the form the chat, the save, EP, records, recaps
 * and posters already run on. A translation, never a reading — every value is the AI's.
 */

import type { WorkoutPartKind } from '../../types';
import type { Amount, Ask, PartLogging, PartRecipe, PartResult, QuantityKind, RecipeBlock, RecipeItem, RecipeMovement } from '../recipe/types';
import type { BoardLine, BoardPart, BoardQuestion, BoardReading, LineWork } from './reading';

export interface ReadPart { kind: WorkoutPartKind; text: string; recipe: PartRecipe }

const KIND: Record<LineWork['unit'], QuantityKind> = { reps: 'reps', cal: 'calories', m: 'distance', sec: 'seconds' };

const PART_KIND: Record<BoardPart['kind'], WorkoutPartKind> = {
  strength: 'strength', skill: 'skill', accessory: 'accessory', mobility: 'cooldown',
  'for time': 'metcon', amrap: 'metcon', emom: 'metcon', intervals: 'metcon', cardio: 'metcon',
};

const SCORE: Partial<Record<BoardQuestion['answer'], PartLogging['score']>> = {
  time: 'time', rounds: 'rounds', number: 'reps', weight: 'load', weight_build: 'load',
};

const SCORE_WORDS: Partial<Record<BoardQuestion['answer'], string>> = {
  time: 'finish time', rounds: 'rounds', weight: 'weight', weight_build: 'heaviest weight',
};

/** Two movements on a line that one choice question picks between: the first, or the other instead. */
function isEitherOr(line: BoardLine, questions: BoardQuestion[]): boolean {
  return questions.some((q) => line.answers.includes(q.id) && q.answer === 'choice' && line.work.length > 1 && line.work.length === q.options.length);
}

/** The board's number: one, or both ends of a range. None is an open effort when the athlete is asked for it. */
function amountOf(work: LineWork, step: number, asked: boolean): Amount {
  const value = work.amounts[step];
  if (value == null) return asked ? { max: true } : {};
  return isRange(work) ? { low: value, high: work.upTo! } : { value };
}

const isRange = (work: LineWork): boolean => work.upTo != null && work.amounts.length === 1 && work.upTo > work.amounts[0];

function movementOf(work: LineWork, amount: Amount, part: BoardPart): RecipeMovement {
  return {
    name: work.movement,
    kind: KIND[work.unit],
    amount,
    ...(work.unit === 'm' ? { distanceUnit: 'm' as const } : {}),
    equipment: work.loadedWith,
    ...(work.weight ? { load: { women: work.weight.women, men: work.weight.men, unit: work.weight.unit } } : {}),
    ...(work.pair ? { implements: 2 as const } : {}),
    ...(work.eachSide ? { perSide: true } : {}),
    ...(part.partners > 1 ? { shared: work.split ? 'split' as const : 'together' as const } : {}),
  };
}

/** What a line asks for at one step of its numbers. A line with fewer steps has nothing left to do there. */
function lineItems(line: BoardLine, step: number, part: BoardPart, questions: BoardQuestion[]): RecipeItem[] {
  const asked = questions.some((q) => line.answers.includes(q.id) && q.answer === 'number');
  const at = (work: LineWork): RecipeMovement | undefined => (
    step < Math.max(1, work.amounts.length) ? movementOf(work, amountOf(work, step, asked), part) : undefined);
  if (isEitherOr(line, questions)) {
    const [first, other] = line.work.map(at);
    if (!first) return [];
    return [{ movement: other ? { ...first, alternative: { name: other.name, kind: other.kind, amount: other.amount } } : first }];
  }
  return line.work.flatMap((work) => { const movement = at(work); return movement ? [{ movement }] : []; });
}

interface Run { times: number | null; lines: BoardLine[] }

const stepsOfLine = (line: BoardLine): number => Math.max(...line.work.map((w) => Math.max(1, w.amounts.length)));

/**
 * Lines done in turn are one block; the block repeats as often as its lines do. Lines in turn take
 * the same number of steps: 200 jump ropes before a 30-20-10 are not part of its first round.
 */
function runsOf(part: BoardPart): Run[] {
  const runs: Run[] = [];
  for (const line of part.lines) {
    if (line.work.length === 0) continue;
    // Work on one line that comes round a different number of times can't share a block.
    for (const times of new Set(line.work.map((w) => w.times))) {
      const own = { ...line, work: line.work.filter((w) => w.times === times) };
      const last = runs[runs.length - 1];
      if (last && last.times === times && last.lines[last.lines.length - 1].group === line.group && stepsOfLine(last.lines[0]) === stepsOfLine(own)) last.lines.push(own);
      else runs.push({ times, lines: [own] });
    }
  }
  return runs;
}

const stepsOf = (run: Run): number => Math.max(...run.lines.map(stepsOfLine));

/** Words for the athlete's rounds: the question that asks them, whether or not they are the score. */
function roundsQuestion(part: BoardPart, questions: BoardQuestion[]): string | null {
  return part.rounds ?? (questions.find((q) => q.id === part.result)?.answer === 'rounds' ? part.result : null);
}

function recipeBlockOf(part: BoardPart, questions: BoardQuestion[]): { root: RecipeBlock; blocksOf: Map<string, string[]> } {
  const blocksOf = new Map<string, string[]>();
  const name = (line: BoardLine, id: string): void => {
    for (const answer of line.answers) blocksOf.set(answer, [...new Set([...(blocksOf.get(answer) ?? []), id])]);
  };
  const blocks = runsOf(part).map((run, r): RecipeBlock => {
    const steps = Array.from({ length: stepsOf(run) }, (_, s): RecipeBlock => ({
      id: `b${r}s${s}`, repeat: 1, repeatBy: 'board',
      items: run.lines.flatMap((line) => lineItems(line, s, part, questions)),
    }));
    run.lines.forEach((line) => name(line, `b${r}`));
    return {
      id: `b${r}`,
      ...(run.times == null ? { repeatBy: 'athlete' as const } : { repeat: run.times, repeatBy: 'board' as const }),
      items: steps.length === 1 ? steps[0].items : steps.map((block) => ({ block })),
    };
  });
  const [only] = blocks;
  const root: RecipeBlock = blocks.length === 1 ? only : {
    id: 'part', repeat: 1, repeatBy: 'board',
    // Work done once, line after line, is the part's own list, not a block each.
    items: blocks.flatMap((block): RecipeItem[] => (
      block.repeat === 1 && block.items.every((item) => 'movement' in item) && !needsOwnBlock(part, block, blocksOf) ? block.items : [{ block }])),
  };
  return { root, blocksOf };
}

/** A block a question must be able to point at: its movement is also done elsewhere, where the answer doesn't belong. */
function needsOwnBlock(part: BoardPart, block: RecipeBlock, blocksOf: Map<string, string[]>): boolean {
  const names = new Set(block.items.flatMap((item) => ('movement' in item ? [item.movement.name.toLowerCase()] : [])));
  const answersFor = new Set(part.lines.filter((l) => l.work.some((w) => names.has(w.movement.toLowerCase()))).map((l) => l.answers.join()));
  return answersFor.size > 1 && [...blocksOf.values()].some((ids) => ids.includes(block.id!));
}

/**
 * A question as the chat's ask. Undefined when its answer has no place of its own in the save: it
 * would be kept as the part's score, over the real one, so it is not asked.
 */
function askOf(question: BoardQuestion, part: BoardPart, questions: BoardQuestion[], rounds: string | null, blocks: string[] | undefined): Ask | undefined {
  const lines = part.lines.filter((l) => l.answers.includes(question.id));
  const works = lines.flatMap((l) => (isEitherOr(l, questions) ? l.work.slice(0, 1) : l.work));
  const covers = [...new Set(works.map((w) => w.movement))];
  const about = { covers, optional: false, question: question.ask, ...(blocks?.length ? { blocks } : {}) };
  const whole = { covers: [], optional: false, question: question.ask };
  const inTheirWords: Ask | undefined = question.id === part.result ? { ...whole, type: 'free' } : undefined;
  switch (question.answer) {
    case 'time': return { ...whole, type: 'time' };
    case 'rounds': return question.id === rounds ? { ...whole, type: 'rounds_reps' } : inTheirWords;
    case 'weight':
    case 'weight_build': return { ...about, type: 'weight' };
    case 'number': {
      if (works.length > 0 && works.every((w) => w.unit === 'sec')) return { ...about, type: 'hold' };
      return { ...about, type: 'count', per: 'round' };
    }
    case 'choice': return lines.some((l) => isEitherOr(l, questions)) ? { ...about, type: 'choice' } : inTheirWords;
    case 'words': return inTheirWords;
  }
}

/** What they did inside each range. A lift's sets are about the weight: there it is kept only when they say it. */
function rangeAsks(part: BoardPart, questions: BoardQuestion[]): Ask[] {
  return part.lines.flatMap((line) => (isEitherOr(line, questions) ? line.work.slice(0, 1) : line.work))
    .filter((work) => isRange(work) && work.unit !== 'sec')
    .map((work) => ({ type: 'count', covers: [work.movement], per: 'round', range: true, optional: part.kind === 'strength', question: '' }));
}

/** A weight on the board is the coach's plan: what the athlete used is asked, whether or not the reader thought to. */
function plannedWeightAsks(part: BoardPart, questions: BoardQuestion[]): Ask[] {
  const weighs = (line: BoardLine): boolean => questions.some((q) => line.answers.includes(q.id) && (q.answer === 'weight' || q.answer === 'weight_build'));
  const asked = new Set(part.lines.filter(weighs).flatMap((line) => line.work.map((w) => w.movement.toLowerCase())));
  const planned = part.lines.flatMap((line) => line.work).filter((w) => w.weight && w.loadedWith !== 'none' && !asked.has(w.movement.toLowerCase()));
  return [...new Set(planned.map((w) => w.movement))].map((movement) => ({ type: 'weight', covers: [movement], optional: false, question: '' }));
}

function modeOf(part: BoardPart, result: BoardQuestion | undefined): PartLogging['mode'] {
  const works = part.lines.flatMap((l) => l.work);
  const loaded = works.some((w) => w.loadedWith !== 'none');
  switch (part.kind) {
    case 'strength': return 'strength';
    case 'amrap': return (part.clock.windows ?? 1) > 1 ? 'amrap_intervals' : 'amrap';
    case 'emom': return 'emom';
    case 'intervals': return result?.answer === 'time' ? 'intervals' : 'emom';
    case 'for time': return 'for_time';
    case 'cardio': {
      const [only] = works;
      if (works.length !== 1 || only.amounts.length > 0) return 'for_time';
      return only.unit === 'm' ? 'cardio_distance' : 'cardio';
    }
    case 'skill': case 'accessory': case 'mobility': return loaded ? 'sets' : 'bodyweight';
  }
}

function loggingOf(part: BoardPart, result: BoardQuestion | undefined): PartLogging {
  const { cap, window, rest, windows } = part.clock;
  const score = result ? SCORE[result.answer] : undefined;
  const count = windows ?? (window != null ? 1 : undefined);
  return {
    mode: modeOf(part, result),
    ...(score ? { score } : {}),
    ...(cap != null ? { timeCapSeconds: cap } : {}),
    ...(window != null && count !== 1 ? { intervalSeconds: window, intervalCount: count } : {}),
    ...(rest != null ? { intervalRestSeconds: rest } : {}),
    ...(window != null && count != null ? { workSeconds: window * count } : {}),
  };
}

const SECTION_NAME: Record<WorkoutPartKind, string> = {
  strength: 'Strength', skill: 'Skill', accessory: 'Accessory', metcon: 'Metcon', warmup: 'Warm-up', cooldown: 'Mobility',
};

function recipeOf(reading: BoardReading, part: BoardPart): PartRecipe {
  const { questions } = reading;
  const rounds = roundsQuestion(part, questions);
  const { root, blocksOf } = recipeBlockOf(part, questions);
  const ids = new Set([part.result, part.rounds, ...part.lines.flatMap((l) => l.answers)]);
  const mine = questions.flatMap((question) => {
    const ask = ids.has(question.id) ? askOf(question, part, questions, rounds, blocksOf.get(question.id)) : undefined;
    return ask ? [{ question, ask }] : [];
  });
  const resultAt = mine.findIndex(({ question }) => question.id === part.result);
  const scored = mine[resultAt]?.question;
  const result: PartResult | null = scored
    ? { words: SCORE_WORDS[scored.answer] ?? (scored.movements.join(' and ') || 'result'), from: [resultAt], combine: 'as_given' }
    : null;
  const kind = PART_KIND[part.kind];
  const lifts = part.lines.filter((l) => l.work.length > 0);
  // Several lifts written as one line of a strength part are one set of one bar: a complex.
  const complex = part.kind === 'strength' && lifts.length > 0
    && lifts.every((l) => l.work.length > 1 && !isEitherOr(l, questions) && l.work.every((w) => w.loadedWith === 'barbell'));
  return {
    title: part.title ?? (kind === 'strength' ? lifts[0]?.work[0].movement : undefined) ?? SECTION_NAME[kind],
    kind,
    prescription: [part.timing, ...part.lines.map((l) => l.text)].filter(Boolean).join('\n'),
    ...(part.title && kind === 'metcon' ? { wodName: part.title } : {}),
    ...(complex ? { complex: true } : {}),
    logging: loggingOf(part, scored),
    ...(part.timing ? { clock: part.timing } : {}),
    ...(part.partners > 1 ? { teamSize: part.partners, share: 1 / part.partners } : {}),
    recipe: root,
    totals: [],
    asks: [...mine.map(({ ask }) => ask), ...plannedWeightAsks(part, questions), ...rangeAsks(part, questions)],
    result,
  };
}

/** The board's own words for a part, from the AI's copy — what a later correction is read against. */
function partText(reading: BoardReading, part: BoardPart): string {
  const from = [...new Set(part.lines.flatMap((l) => l.from))].sort((a, b) => a - b);
  return [part.title, part.timing, ...from.map((i) => reading.copied[i])].filter(Boolean).join('\n');
}

/** Every part with work in it. A part that only names the session holds nothing to keep. */
export function readingToParts(reading: BoardReading): ReadPart[] {
  return reading.parts
    .filter((part) => part.lines.some((l) => l.work.length > 0))
    .map((part) => ({ kind: PART_KIND[part.kind], text: partText(reading, part), recipe: recipeOf(reading, part) }));
}
