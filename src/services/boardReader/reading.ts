/**
 * THE NEW READER — one AI call, with a little thinking, reads a whole board: everyone's, in the app
 * and in ChatGPT. openai.ts reads a board it fails on (see readBoard.ts).
 *
 * The AI says what the board means: the lines to print, what one athlete does on each line, and the
 * few questions worth asking. It never adds or multiplies: it gives the numbers as the board has
 * them and the app does the arithmetic (toRecipes.ts → recipe/totals.ts). It copies the board first
 * and says which copied lines each line came from, so a line that went missing can be seen. Each
 * line names the questions whose answers belong on it, so no answer can be written over another.
 */

import type { User } from '../../types';

type JsonSchema = Record<string, unknown>;
const nullable = (schema: JsonSchema): JsonSchema => ({ anyOf: [schema, { type: 'null' }] });
const str: JsonSchema = { type: 'string' };
const num: JsonSchema = { type: 'number' };
const bool: JsonSchema = { type: 'boolean' };
const list = (items: JsonSchema): JsonSchema => ({ type: 'array', items });
const oneOf = (values: readonly string[]): JsonSchema => ({ type: 'string', enum: [...values] });
const obj = (properties: Record<string, JsonSchema>): JsonSchema => ({
  type: 'object', properties, required: Object.keys(properties), additionalProperties: false,
});

const UNITS = ['reps', 'cal', 'm', 'sec'] as const;
const KINDS = ['strength', 'skill', 'for time', 'amrap', 'emom', 'intervals', 'cardio', 'accessory', 'mobility'] as const;
const ANSWERS = ['time', 'rounds', 'number', 'weight', 'weight_build', 'choice', 'words'] as const;

const LOADED_WITH = ['barbell', 'dumbbell', 'kettlebell', 'other', 'none'] as const;

export interface BoardWeight { women: number; men: number; unit: 'kg' | 'lb' }
export interface LineWork {
  movement: string; unit: typeof UNITS[number]; amounts: number[]; upTo: number | null; times: number | null; eachSide: boolean; split: boolean;
  loadedWith: typeof LOADED_WITH[number]; pair: boolean; weight: BoardWeight | null;
}
export interface BoardLine { from: number[]; heading: boolean; text: string; group: number; answers: string[]; work: LineWork[] }
/** The part's clock, in seconds and windows, each only when the board gives it. */
export interface BoardClock { cap: number | null; window: number | null; rest: number | null; windows: number | null }
export interface BoardPart {
  title: string | null; kind: typeof KINDS[number]; timing: string | null; partners: number;
  result: string | null; rounds: string | null; clock: BoardClock; lines: BoardLine[];
}
export interface BoardQuestion { id: string; ask: string; answer: typeof ANSWERS[number]; movements: string[]; options: string[] }
export interface BoardReading { copied: string[]; leftOut: number[]; day: string | null; parts: BoardPart[]; questions: BoardQuestion[] }

export const READING_SCHEMA: JsonSchema = obj({
  copied: list(str),
  leftOut: list({ type: 'integer' }),
  day: nullable(str),
  parts: list(obj({
    title: nullable(str),
    kind: oneOf(KINDS),
    timing: nullable(str),
    partners: { type: 'integer' },
    result: nullable(str),
    rounds: nullable(str),
    clock: obj({ cap: nullable(num), window: nullable(num), rest: nullable(num), windows: nullable(num) }),
    lines: list(obj({
      from: list({ type: 'integer' }),
      heading: bool,
      text: str,
      group: { type: 'integer' },
      answers: list(str),
      work: list(obj({ movement: str, unit: oneOf(UNITS), amounts: list(num), upTo: nullable(num), times: nullable(num), eachSide: bool, split: bool, loadedWith: oneOf(LOADED_WITH), pair: bool, weight: nullable(obj({ women: num, men: num, unit: oneOf(['kg', 'lb']) })) })),
    })),
  })),
  questions: list(obj({ id: str, ask: str, answer: oneOf(ANSWERS), movements: list(str), options: list(str) })),
});

export const READER_PROMPT = `You are a CrossFit athlete's training buddy. You get a workout board from any box, in any style of writing. Read it the way an experienced CrossFit coach would, and give back the workout so the athlete can remember it and share it. Never invent a number, a weight or a unit.

COPIED: first copy the board, every written line, one entry each, exactly as written. Look at each number and word again before you write it down. Everything after this is built from your copy.

LEFT OUT: the positions in copied (counting from 0) of lines that are not part of the workout: the general warm-up, the date, announcements, other people's names and results. Warm-up or build-up sets of a lift belong to that lift and are not left out.

PARTS: the pieces of the session, in the order they are done. A piece with its own clock or its own score is its own part.
- title: the name the board gives the piece, or the lift for a strength piece. Null when it has no name: a heading that only says what kind of piece it is ("WOD", "Metcon", "For Time") is not a name.
- timing: its rounds or sets and its clock in short board language. Null when there is none.
- partners: how many athletes share the work; 1 when nobody does.
- result: the id of the question whose answer is the athlete's score. Null when the piece has no score.
- rounds: the id of the question that tells how many rounds they got, when the board leaves that open. Otherwise null.
- clock: the numbers of its clock, in seconds, each null when the board gives none. cap: the time limit on work done for time. window: one stretch of work. windows: how many stretches. rest: the rest after each stretch.

LINES: the piece as the coach wrote it, short enough to read on a poster, in order: one line for each movement or set that stands on its own. Every copied line that is not left out is in a part: in its title, its timing or a line.
- from: the positions in copied this line comes from.
- heading: true for a line that only says how the lines under it are done.
- text: movement names written out in full. An abbreviation is the movement a CrossFit coach would mean by it. Weights stay exactly as the board writes them, with a unit only if the board has one. Do not repeat the title or the timing.
- group: lines done in turn, round after round, share a number. Lines where every set is finished before the next line starts have a number each.
- answers: the ids of the questions whose answers belong on this line: its weight, its open number, which movement was done. Never two of the same kind. Empty when nothing does. The piece's result belongs to result, not to a line.
- work: one entry for each movement on the line, a movement always under the same name, in the singular. Empty for a heading and for rest. You give the numbers; the app does the arithmetic, so never add or multiply.
  - amounts: the number written for one time through. One number when it is always the same, or the numbers in order when it changes from set to set or round to round. Empty when the board leaves the number open.
  - upTo: the top of a range, when the board lets the athlete choose between two numbers of the same thing; amounts then holds only the bottom. Otherwise null.
  - times: how many times the athlete goes through amounts in this piece, counting every round and set around it; 1 when it is done once. Null when it depends on how far they get.
  - eachSide: true when the number is for one arm or leg and is done on both.
  - split: true when partners divide this number between them; false when everyone does all of it.
  - loadedWith: what the athlete's hands or back hold for it, even when the board writes no weight: barbell, dumbbell, kettlebell, other (wall ball, plate, vest). None for the body's own weight, machines and running.
  - pair: true when it is done with two dumbbells or kettlebells at once.
  - weight: the weight the board gives for it, both numbers the same when it gives one for everyone. Null when it gives none, a percentage or more than two.

QUESTIONS: what a friend who was not there would ask to remember this workout: every score, and the weights worth remembering. Each question asks for one answer. Two scores are two questions; two weights are two questions, but movements done with the same weight share one. A weight on the board is what the coach planned, not what this athlete used: everything loaded gets its weight asked, whether or not the board gives one. Otherwise ask nothing the board already says, never which number of a range they did (the app asks that itself), and nothing about an empty bar, build-up sets, or work done with the body's own weight. When open work is repeated, ask what they got in a typical round.
- answer: time; rounds; number (reps, calories or metres the board leaves open); weight; weight_build (sets of a lift that can climb: where they started and the heaviest); choice (the board offers one movement or another, listed in options; picking a weight is a weight question); words (only when nothing else fits).
- movements: the movements the answer is about.

day: the date the session was done, as YYYY-MM-DD, only when the board shows it.`;

/** Who is asking: whose numbers to take from a women/men pair, and the unit to ask weights in. */
export interface ReaderAthlete { sex?: User['sex']; weightUnit?: 'kg' | 'lb' }

export function athleteLine({ sex, weightUnit = 'kg' }: ReaderAthlete, today: string): string {
  const who = sex === 'male' || sex === 'female' ? `The athlete is a ${sex === 'male' ? 'man' : 'woman'}; where the board writes a number for women and one for men, use theirs. ` : '';
  return `${who}Ask them about weights in ${weightUnit}. Today is ${today}.`;
}
