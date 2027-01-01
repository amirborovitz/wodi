/**
 * Which reader reads a board: the one-call reader, for everyone (owner, 1 Jan 2027). When it fails
 * for any reason, the part-by-part one (openai.ts) reads the same board, so nobody is left without a
 * workout. An admin can switch back to that one on their own device, to compare.
 */

import type { ParsedWorkout } from '../../types';
import { parseSourceDate, toIsoDate } from '../../utils/workoutDate';
import { assembleBoard, isRateLimitError, isTrainingPart, parseWorkoutImage, parseWorkoutSession } from '../openai';
import { completeParse, type ParsePart, type ParseRequest } from '../parseModel';
import { recipeToParsedWorkout } from '../recipe/toParsedWorkout';
import { athleteLine, READER_PROMPT, READING_SCHEMA, type BoardReading, type ReaderAthlete } from './reading';
import { readingToParts } from './toRecipes';

export type BoardSource = { photo: string } | { text: string };

const SWITCH = 'wodi_new_reader';

export function isNewReaderOn(isAdmin: boolean): boolean {
  return !(isAdmin && localStorage.getItem(SWITCH) === 'off');
}

export function setNewReader(on: boolean): void {
  if (on) localStorage.removeItem(SWITCH);
  else localStorage.setItem(SWITCH, 'off');
}

/** A reading as the workout the app runs on. Throws when it holds no work. */
export function readingToWorkout(reading: BoardReading, boardText: string = reading.copied.join('\n')): ParsedWorkout {
  const all = readingToParts(reading);
  // The class around the training is not kept — unless it is all there was.
  const training = all.filter((part) => isTrainingPart(part.kind));
  const parts = training.length > 0 ? training : all;
  if (parts.length === 0) throw new Error('The new reader found no work on this board');
  return assembleBoard(
    boardText,
    { parts: parts.map(({ kind, text }) => ({ kind, text })), ...(reading.day && parseSourceDate(reading.day) ? { date: reading.day } : {}) },
    parts.map(({ recipe, text }) => recipeToParsedWorkout(recipe, text)),
  );
}

export function boardRequest(source: BoardSource, athlete: ReaderAthlete, today: string): ParseRequest {
  const board: ParsePart = 'photo' in source
    ? { type: 'image', mimeType: 'image/jpeg', base64: source.photo }
    : { type: 'text', text: source.text };
  return {
    parts: [
      { type: 'text', text: READER_PROMPT },
      { type: 'text', text: `${athleteLine(athlete, today)} Here is the board.` },
      board,
    ],
    schema: { name: 'board', strict: true, schema: READING_SCHEMA },
    maxOutputTokens: 10_000,
    thinking: 'medium',
    cacheKey: 'wodi-board',
  };
}

async function readWithNewReader(source: BoardSource, athlete: ReaderAthlete): Promise<ParsedWorkout> {
  const startedAt = performance.now();
  const response = await completeParse(boardRequest(source, athlete, toIsoDate(new Date())));
  console.info(`[NEW-READER] ${Math.round(performance.now() - startedAt)}ms\n${response.text}`);
  return readingToWorkout(JSON.parse(response.text) as BoardReading, 'text' in source ? source.text : undefined);
}

const readWithTodays = (source: BoardSource): Promise<ParsedWorkout> => (
  'photo' in source ? parseWorkoutImage(source.photo) : parseWorkoutSession(source.text));

export async function readBoard(source: BoardSource, athlete: ReaderAthlete & { isAdmin: boolean }): Promise<ParsedWorkout> {
  if (!isNewReaderOn(athlete.isAdmin)) return readWithTodays(source);
  try {
    return await readWithNewReader(source, athlete);
  } catch (error) {
    // Out of requests is out for both: asking again only makes the wait longer.
    if (isRateLimitError(error)) throw error;
    console.warn('[NEW-READER] failed — today\'s reader takes this board', error);
    return readWithTodays(source);
  }
}
