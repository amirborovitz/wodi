import type { ParsedWorkout } from '../../src/types/index';
import type { LoadUnit } from '../../src/utils/loadUnits';
import type { SwapHabit } from '../../src/services/wodiAgent/athleteHabits';
import { boardResults } from '../../src/components/tellWodi/boardResults';
import { buildBoardPreview, type BoardPreview } from '../../src/components/tellWodi/boardPreview';
import type { LastLoad } from '../../src/utils/lastLoadHistory';
import type { LoggedWorkout } from '../../src/services/loggedRecord';
import { EMPTY_ANSWER, openSlots, pickAnswer, readAnswerLocally, describeAnswer, type ChatChip, type ChatQuestion, type ChatSlot, type SlotAnswer } from '../../src/components/tellWodi/chatQuestions';
import { CHANGEABLE, answeredSlots, applySessionAnswers, fixPart, sessionQuestions, sessionSlots, startSession, type ChatSessionContext, type ChatSessionState } from '../../src/components/tellWodi/chatSession';
import { buildSavedWorkoutTotals, buildWorkoutDocument, sessionPartnerScope, type SavedWorkoutTotals, type WorkoutDocument } from '../../src/services/savedWorkout';

/**
 * Logging a board from ChatGPT — the app's own conversation engine (chatSession.ts), with no
 * Firestore and no network, so it can be tested on real boards. ChatGPT relays Wodi's questions
 * and the athlete's answers; it never writes the workout's shape itself. The service only keeps
 * this state between tool calls and writes the finished document.
 */

export interface BoardAthlete {
  sex?: 'male' | 'female' | 'other' | 'prefer_not_to_say';
  weightUnit?: LoadUnit;
  habits: ReadonlyMap<string, SwapHabit>;
  /** Their own last load per lift (buildLastLoadMap) — where a weight starts, one tap, as in the app. */
  lastLoads?: ReadonlyMap<string, LastLoad>;
}

/** One question, as Wodi's chat would ask it. */
export interface BoardQuestion {
  text: string;
  hint?: string;
  /** What the question is about — answer each of these by its id. */
  slots: { slot_id: string; about: string; kind: ChatSlot['kind']; choices?: string[]; /** A lift done in sets: the weight it started at and its peak. */ start_and_peak?: true }[];
  /** One-tap answers, exactly as the app offers them — send one back as `option`. */
  options: string[];
}

export interface BoardTurn {
  board: BoardPreview;
  /** Nothing left that Wodi needs — the workout can be saved. */
  done: boolean;
  /**
   * Everything still open as ONE message, ready to send. The published plugin's own instructions relay
   * `question.text` one question at a time, so the one question is all of them.
   */
  question: { text: string } | null;
  /** Every question still open, in Wodi's order, in the short form ChatGPT asks them in — all in one message. */
  open_questions: BoardQuestion[];
  /**
   * Every question still open, exactly as the app's chat builds them — chips, panels, picks — for
   * Wodi's answer card, which shows them all at once and answers with `card_answers`.
   */
  questions: ChatQuestion[];
}

/** An answer from Wodi's card: a chip's, panelAnswer's or pickAnswer's — the fields it gives; the rest are blank. */
export type CardAnswer = Partial<SlotAnswer> & { id: string };

/** An answer as ChatGPT sends it: the athlete's own words, a chosen option, or plain values. */
export interface AnswerInput {
  slot_id: string;
  /** The athlete's words for this one question ("90 to 120", "18:30", "yes, all 4"). Read by the app. */
  text?: string;
  /** One of the question's options, by its label. */
  option?: string;
  skipped?: boolean;
  seconds?: number;
  count?: number;
  extra_reps?: number;
  weight?: number;
  weight_end?: number;
  weights?: number[];
  unit?: LoadUnit;
  no_load?: boolean;
  choice?: string;
  swap_to?: string;
  swap_amount?: number;
  /** The partial round: the moves finished of the round not completed, from the slot's choices. [] = none. */
  moves?: string[];
  /** A rounds count given per interval ("about 4 each round") rather than the total. */
  per_interval?: boolean;
}

const context = (athlete: BoardAthlete): ChatSessionContext => ({
  buildResults: (workout) => boardResults(workout, { sex: athlete.sex, weightUnit: athlete.weightUnit }),
  habits: athlete.habits,
});

/**
 * A part read again with the athlete's words — what the board left out, or what it really was —
 * through the app chat's own engine (chatSession.fixPart). Unchanged when the re-read gave nothing.
 */
export function fixBoardPart(state: ChatSessionState, index: number, reread: ParsedWorkout, note: string, athlete: BoardAthlete): ChatSessionState {
  return fixPart(state, index, reread, note, context(athlete));
}

/** The ids of the questions Wodi has open on the board now. */
export function sessionSlotIds(state: ChatSessionState, athlete: BoardAthlete): string[] {
  return sessionSlots(state, context(athlete)).map((s) => s.id);
}

/** A board Wodi has just read: blank answers, its first question waiting. */
export function startBoard(workout: ParsedWorkout, athlete: BoardAthlete): ChatSessionState {
  return startSession(workout, context(athlete));
}

/**
 * A saved workout, opened to change what was saved — the app's "Edit workout": the board as Wodi
 * read it and the answers exactly as saved (reopenLogged). Every question counts as answered; a
 * change lands on the one it touches, as a correction does in the app chat (answerBoard).
 */
export function reopenBoard(logged: LoggedWorkout, athlete: BoardAthlete): ChatSessionState {
  const ctx = context(athlete);
  const blank = startSession(logged.parsed, ctx);
  return { ...blank, results: logged.results, closed: new Set(sessionSlots(blank, ctx).map((s) => s.id)) };
}

/**
 * Every answered question an athlete can change, with what they said when this conversation
 * heard it — the questions a correction ("oops, 45 not 40") or an edit of a saved workout lands on.
 */
export function changeableSlots(state: ChatSessionState, athlete: BoardAthlete): ChatSlot[] {
  const ctx = context(athlete);
  const heard = new Map(answeredSlots(state, ctx).map((s) => [s.id, s]));
  return openSlots(state.results, new Set(), ctx.habits, state.workout?.teamSize, state.closed)
    .filter((s) => state.closed.has(s.id) && CHANGEABLE.has(s.kind))
    .map((s) => heard.get(s.id) ?? { ...s, asked: false });
}

/** Where the conversation stands: the board as Wodi read it, and everything Wodi still asks. */
export function boardTurn(state: ChatSessionState, athlete: BoardAthlete): BoardTurn {
  if (!state.workout) throw new Error('No board');
  const ctx = context(athlete);
  const slots = sessionSlots(state, ctx);
  const questions = sessionQuestions(state, ctx, athlete.lastLoads);
  const done = !slots.some((s) => s.asked);
  const texts = questions.map(askedInWords);
  return {
    board: buildBoardPreview(state.workout),
    done,
    questions: done ? [] : questions,
    question: done || !texts.length ? null : { text: texts.length === 1 ? texts[0] : texts.map((text, i) => `${i + 1}. ${text}`).join('\n') },
    open_questions: done ? [] : questions.map((asked, i) => ({
      text: texts[i],
      ...(asked.hint ? { hint: asked.hint } : {}),
      slots: asked.slotIds.map((id) => {
        const slot = slots.find((s) => s.id === id);
        return { slot_id: id, about: slot?.subject ?? '', kind: slot?.kind ?? 'score', ...(slot?.options?.length ? { choices: slot.options } : {}), ...(hasPeak(asked, id) ? { start_and_peak: true as const } : {}) };
      }),
      options: offeredChips(asked).map((c) => c.label),
    })),
  };
}

const hasPeak = (question: ChatQuestion, slotId: string): boolean =>
  !!question.panel?.groups.some((g) => g.fields.some((f) => f.slotId === slotId && f.field === 'weightEnd'));

/**
 * A question in words alone. On the card its boxes say what to fill in — each lift's name, start
 * and peak — and its chips what to pick; typed in a chat, the sentence has to.
 */
function askedInWords(question: ChatQuestion): string {
  const groups = question.panel?.groups ?? [];
  const boxes = groups.map((g) => {
    const peak = g.fields.some((f) => f.field === 'weightEnd') ? 'start → peak' : '';
    return groups.length > 1 ? [g.title, peak].filter(Boolean).join(' ') : peak;
  }).filter(Boolean);
  const picks = question.chips.map((c) => c.label).filter((label) => label !== 'Skip');
  const wanted = [boxes.join(', '), picks.join(' / ')].filter(Boolean).join('; ');
  return wanted ? `${question.text} (${wanted})` : question.text;
}

/**
 * Every one-tap answer a question offers, as the app's chat offers it: its chips, and on a
 * partial-round question the pick's own ends — "Just 9 rounds" (nothing more) and "That's 10 full
 * rounds" — so ChatGPT shows Wodi's options instead of inventing its own.
 */
function offeredChips(question: ChatQuestion): ChatChip[] {
  const pick = question.pick;
  if (!pick) return question.chips;
  return [...question.chips, pickAnswer(pick, []).chip, pickAnswer(pick, pick.options.map((o) => o.value)).chip];
}

/**
 * The athlete's words that Wodi's exact reader can't take ("no extra reps", "went up to the
 * cleans"): in the app these go to its AI reader (readAthleteMessage), and here they do too. Also
 * the questions that reader may answer — open ones and answered ones, so a correction lands.
 */
export function wordsForReader(state: ChatSessionState, inputs: readonly AnswerInput[], athlete: BoardAthlete): { words: AnswerInput[]; slots: ChatSlot[] } {
  const ctx = context(athlete);
  const slots = [...sessionSlots(state, ctx), ...changeableSlots(state, athlete)];
  const questions = sessionQuestions(state, ctx, athlete.lastLoads);
  const words = inputs.filter((input) => {
    const slot = slots.find((s) => s.id === input.slot_id);
    return !!slot && !!(input.text ?? input.option) && toSlotAnswer(slot, input, chipsFor(questions, slot.id)).length === 0;
  });
  return { words, slots };
}

/** The options offered on the question this slot belongs to — any open question, not only the first. */
function chipsFor(questions: readonly ChatQuestion[], slotId: string): ChatChip[] {
  const question = questions.find((q) => q.slotIds.includes(slotId));
  return question ? offeredChips(question) : [];
}

const sameLabel = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

export interface AnswersOutcome {
  state: ChatSessionState;
  /** What Wodi understood, in words — for ChatGPT to say back. */
  understood: string[];
  /** Answers Wodi could not read — ask the athlete again, in other words. */
  not_understood: string[];
}

/**
 * Lay answers on the board through the app's engine. Nothing is guessed. `inputs` are ChatGPT's
 * (the athlete's words, read by the app first); `cardAnswers` come from Wodi's answer card, built
 * by the app's own chips and panels — the exact answers a tap gives in the app.
 */
export function answerBoard(
  state: ChatSessionState,
  inputs: readonly AnswerInput[],
  athlete: BoardAthlete,
  cardAnswers: readonly CardAnswer[] = [],
): AnswersOutcome {
  const ctx = context(athlete);
  // Answered questions too, as the app chat offers them: a correction ("oops, 45 not 40") lands —
  // and so does a change to a saved workout (reopenBoard).
  const slots = [...sessionSlots(state, ctx), ...changeableSlots(state, athlete)];
  const questions = sessionQuestions(state, ctx, athlete.lastLoads);
  const answers: SlotAnswer[] = [];
  const notUnderstood: string[] = [];
  for (const card of cardAnswers) {
    if (slots.some((s) => s.id === card.id)) answers.push({ ...EMPTY_ANSWER, ...card });
    else notUnderstood.push(`${card.id}: not a question Wodi is asking`);
  }
  for (const input of inputs) {
    const slot = slots.find((s) => s.id === input.slot_id);
    if (!slot) { notUnderstood.push(`${input.slot_id}: not a question Wodi is asking`); continue; }
    const read = toSlotAnswer(slot, input, chipsFor(questions, slot.id));
    if (read.length) answers.push(...read);
    else notUnderstood.push(`${slot.subject}: "${input.text ?? input.option ?? ''}"`);
  }
  const out = applySessionAnswers(state, answers, slots, ctx);
  const understood = answers.flatMap((a) => {
    const slot = slots.find((s) => s.id === a.id);
    const words = slot && !a.skipped ? describeAnswer(slot, a) : null;
    return words ? [`${slot!.subject}: ${words}`] : a.skipped && slot ? [`${slot.subject}: skipped`] : [];
  });
  return { state: out.state, understood, not_understood: notUnderstood };
}

/**
 * One typed answer, read in the app's order: one of Wodi's own offered options; a skip; the
 * athlete's words when Wodi's exact reader takes them ("12", "90 to 120"); then ChatGPT's own
 * understanding — the values it read — kept only when they ANSWER this question (a weight on a
 * weight question, moves that are this round's moves). Nothing fits: [] — the words then go to
 * the app's AI reader (wordsForReader), never guessed.
 */
function toSlotAnswer(slot: ChatSlot, input: AnswerInput, chips: readonly { label: string; answers: SlotAnswer[] }[]): SlotAnswer[] {
  if (input.option != null) {
    const chip = chips.find((c) => sameLabel(c.label, input.option!));
    if (chip) return chip.answers.filter((a) => a.id === slot.id);
  }
  if (input.skipped) return [{ id: slot.id, ...EMPTY_ANSWER, skipped: true }];
  for (const words of [input.text, input.option]) {
    const read = words != null ? readAnswerLocally(slot, words) : null;
    if (read) return [read];
  }
  const understood = fromValues(slot, input);
  return understood ? [understood] : [];
}

/** ChatGPT's values as an answer to THIS question — or null when they don't answer it. */
function fromValues(slot: ChatSlot, input: AnswerInput): SlotAnswer | null {
  const one = (list: readonly string[] | undefined, said: string): string | undefined => list?.find((o) => sameLabel(o, said));
  const moves = input.moves?.map((m) => one(slot.options, m));
  const choice = input.choice != null ? one(slot.options, input.choice) : undefined;
  const answer: SlotAnswer = {
    id: slot.id, ...EMPTY_ANSWER,
    seconds: input.seconds ?? null,
    count: input.count ?? null,
    extraReps: input.extra_reps ?? null,
    weight: input.weight ?? null,
    weightEnd: input.weight_end ?? null,
    weights: input.weights ?? null,
    unit: input.unit ?? null,
    noLoad: input.no_load === true,
    choice: choice ?? input.choice ?? null,
    swapTo: input.swap_to ?? null,
    swapAmount: input.swap_amount ?? null,
    perInterval: input.per_interval === true,
    moves: moves && moves.every((m) => m != null) ? (moves as string[]) : null,
  };
  const fits = ((): boolean => {
    switch (slot.kind) {
      case 'time': case 'duration': return answer.seconds != null;
      case 'rounds': case 'reps': case 'count': case 'ladder': case 'distance': case 'sets': case 'times': case 'share': return answer.count != null;
      case 'partial': return answer.moves != null;
      case 'weight': return answer.weight != null || !!answer.weights?.length || answer.noLoad;
      case 'maxset': return answer.count != null || answer.weight != null;
      case 'choice': return choice != null;
      case 'score': return answer.count != null || answer.seconds != null;
      case 'unit': return answer.unit != null;
      case 'swap': return answer.swapTo != null;
      case 'amount': return answer.swapAmount != null;
      case 'clarify': return answer.count != null || answer.seconds != null || answer.choice != null;
      // How a part was done is never an answer: the part is read again with their words.
      case 'structure': return false;
    }
  })();
  return fits ? answer : null;
}

export interface FinishedBoard {
  totals: SavedWorkoutTotals;
  document: WorkoutDocument;
}

/** The saved workout, built exactly as the app builds it. Refuses while Wodi still has a question. */
export function finishBoard(
  state: ChatSessionState,
  athlete: BoardAthlete,
  meta: { userId: string; date: Date; doneOn?: string; isTest?: boolean },
): FinishedBoard {
  const workout = state.workout;
  if (!workout) throw new Error('No board');
  const turn = boardTurn(state, athlete);
  if (!turn.done) throw new BoardNotFinished(turn.open_questions);
  const scope = sessionPartnerScope(workout);
  const totals = buildSavedWorkoutTotals(workout, state.results, scope.partnerFactor, athlete.sex);
  return { totals, document: buildWorkoutDocument(workout, totals, scope, meta) };
}

export class BoardNotFinished extends Error {
  constructor(readonly questions: readonly BoardQuestion[]) {
    super(`Wodi still needs an answer: ${questions.map((q) => q.text).join(' ')}`);
  }
}

/** The state as it rides in a Firestore draft — a JSON string, since boards hold nested arrays. */
export function serializeBoard(state: ChatSessionState): string {
  return JSON.stringify({ ...state, closed: [...state.closed], reopened: [...state.reopened] });
}

export function deserializeBoard(json: string): ChatSessionState {
  const raw = JSON.parse(json) as Omit<ChatSessionState, 'closed' | 'reopened'> & { closed: string[]; reopened: string[] };
  return { ...raw, closed: new Set(raw.closed), reopened: new Set(raw.reopened) };
}
