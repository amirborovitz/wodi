import { createHash, randomUUID } from 'node:crypto';
import { FieldValue, Timestamp, type DocumentReference, type Firestore } from 'firebase-admin/firestore';
import type { Bucket } from '@google-cloud/storage';
import type { WorkoutWithStats } from '../../src/hooks/useWorkouts';
import type { ParsedWorkout, PosterSkinId, PersonalRecord, Workout, WorkoutPartKind } from '../../src/types/index';
import { extractNewPRs } from '../../src/services/achievementDetection';
import { swapHabits } from '../../src/services/wodiAgent/athleteHabits';
import { buildLastLoadMap } from '../../src/utils/lastLoadHistory';
import { byNewestTrained, parseSourceDate, todayIn } from '../../src/utils/workoutDate';
import type { ChatSlot, SlotAnswer } from '../../src/components/tellWodi/chatQuestions';
import type { PosterRenderer } from './renderer';
import type { SavedOn } from '../../src/services/savedWorkout';
import { reopenLogged } from '../../src/services/loggedRecord';
import type { ChatSessionState } from '../../src/components/tellWodi/chatSession';
import {
  answerBoard, boardTurn, changeableSlots, deserializeBoard, fixBoardPart, sessionSlotIds, wordsForReader, finishBoard, reopenBoard, serializeBoard, startBoard, BoardNotFinished,
  type AnswerInput, type CardAnswer, type BoardAthlete, type BoardTurn, type FinishedBoard,
} from './boardFlow';

/** One answer of a saved workout that can change: answer_board takes a new one by its slot_id. */
interface ChangeableAnswer {
  slot_id: string;
  about: string;
  kind: ChatSlot['kind'];
  /** What the athlete said, when this conversation heard it. */
  answered?: string;
  choices?: string[];
}

export class ToolError extends Error {}
const id = (value: string): string => {
  if (!/^[\w-]{1,128}$/.test(value)) throw new ToolError('Invalid identifier');
  return value;
};
const clean = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Reads a board's words into the app's workout — the app's own reader (readBoard). */
export type BoardReader = (board: { text: string; note?: string; today?: string }, athlete: BoardAthlete) => Promise<ParsedWorkout>;
/** Reads an athlete's sentence onto Wodi's questions — the app chat's own AI reader (readAthleteMessage). */
export type WordsReader = (input: { boardText: string; slots: ChatSlot[]; message: string; parts: { name: string; prescription: string }[] }) => Promise<WordsReading>;
/** What the athlete's words answered — and the part they say how it was done (or was), in their words. */
export interface WordsReading { answers: SlotAnswer[]; fixPart: number | null; fixNote: string | null }
/** Reads one part again with the athlete's words — the app's reparseWorkoutPart. */
export type PartReader = (partText: string, kind: WorkoutPartKind | undefined, athleteNote: string) => Promise<ParsedWorkout>;

/** A board being logged from ChatGPT lives this long between the athlete's answers. */
const DRAFT_HOURS = 24;
/** Workouts read for the athlete's usual swaps — the same signal the app's chat uses. */
const HABIT_WORKOUTS = 40;

export interface BoardTurnResult extends BoardTurn {
  board_id: string;
}

export class WodiService {
  constructor(private db: Firestore, private bucket: Bucket, private renderer: PosterRenderer, private readBoardText: BoardReader, private readWords: WordsReader, private readPart: PartReader) {}

  /** The athlete as the chat knows them: their column of a women/men pair, their unit, their usual swaps. */
  private async athlete(uid: string): Promise<BoardAthlete> {
    const profile = await this.db.doc(`users/${uid}`).get();
    if (!profile.exists) throw new ToolError('Finish Wodi account setup first');
    const recent = await this.db.collection('workouts').where('userId', '==', uid).orderBy('date', 'desc').limit(HABIT_WORKOUTS).get();
    const workouts = recent.docs.map((doc) => ({ ...doc.data(), id: doc.id, date: doc.get('date').toDate() }) as Workout);
    return { sex: profile.get('sex'), weightUnit: profile.get('weightUnit'), habits: swapHabits(workouts), lastLoads: buildLastLoadMap(workouts) };
  }

  /** A board between tool calls. `workoutId`: the saved workout it is changing (editWorkout), absent for a new one. */
  private async draft(uid: string, boardId: string): Promise<{ timeZone?: string; ref: DocumentReference; json: string; workoutId?: string }> {
    const ref = this.db.collection('chatgptDrafts').doc(id(boardId));
    const doc = await ref.get();
    if (!doc.exists || doc.get('userId') !== uid) throw new ToolError('Board not found — read it again with read_board');
    if ((doc.get('expiresAt') as Timestamp).toMillis() < Date.now()) throw new ToolError('This board expired — read it again with read_board');
    return { ref, json: doc.get('sessionJson') as string, workoutId: doc.get('workoutId') as string | undefined, timeZone: doc.get('timeZone') as string | undefined };
  }

  private async keepDraft(uid: string, state: ChatSessionState, keep: { workoutId?: string; timeZone?: string }): Promise<string> {
    const boardId = randomUUID();
    const now = Date.now();
    await this.db.collection('chatgptDrafts').doc(boardId).set({
      userId: uid,
      sessionJson: serializeBoard(state),
      ...clean(keep),
      createdAt: Timestamp.fromMillis(now),
      expiresAt: Timestamp.fromMillis(now + DRAFT_HOURS * 3_600_000),
    });
    return boardId;
  }

  /** Wodi reads the board's words with the app's own reader and asks its first question. */
  async readBoard(uid: string, input: { board_text: string; athlete_note?: string }, timeZone?: string): Promise<BoardTurnResult> {
    const text = input.board_text.trim();
    if (!text) throw new ToolError("Send the board's words");
    const athlete = await this.athlete(uid);
    let workout: ParsedWorkout;
    try {
      workout = await this.readBoardText({ text, note: input.athlete_note?.trim() || undefined, today: todayIn(timeZone) }, athlete);
    } catch {
      throw new ToolError('Wodi could not read that board — send its words again, exactly as written');
    }
    if (!workout.exercises?.length) throw new ToolError('Wodi found no workout in that text');
    const state = startBoard(workout, athlete);
    const boardId = await this.keepDraft(uid, state, { timeZone });
    return { board_id: boardId, ...boardTurn(state, athlete) };
  }

  /**
   * A saved workout, opened to change it — the app's "Edit workout": the board and the answers
   * exactly as saved (reopenLogged). Returns every answer that can change; answer_board changes
   * them, save_board writes the workout again in place.
   */
  async editWorkout(uid: string, workoutId: string): Promise<{ board_id: string; workout_id: string; title: string; trained_on: string; board: BoardTurn['board']; saved: unknown[]; changeable: ChangeableAnswer[] }> {
    const saved = await this.workout(uid, workoutId);
    const athlete = await this.athlete(uid);
    const state = reopenBoard(reopenLogged(saved, athlete.sex), athlete);
    const boardId = await this.keepDraft(uid, state, { workoutId: saved.id });
    return {
      board_id: boardId,
      workout_id: saved.id,
      title: saved.title,
      trained_on: parseSourceDate(saved.sourceDate) ? saved.sourceDate! : saved.date.toISOString().slice(0, 10),
      board: boardTurn(state, athlete).board,
      saved: saved.exercises,
      changeable: changeableSlots(state, athlete).map((s) => ({
        slot_id: s.id, about: s.subject, kind: s.kind,
        ...(s.answered ? { answered: s.answered } : {}),
        ...(s.options?.length ? { choices: s.options } : {}),
      })),
    };
  }

  /** The athlete's answers, laid on the board by the app's engine; Wodi's next question back. */
  async answerBoard(uid: string, input: { board_id: string; answers?: AnswerInput[]; card_answers?: CardAnswer[] }): Promise<BoardTurnResult & { understood: string[]; not_understood: string[] }> {
    const athlete = await this.athlete(uid);
    const { ref, json } = await this.draft(uid, input.board_id);
    const state = deserializeBoard(json);
    const typed = input.answers ?? [];
    // As in the app: Wodi's exact reader first; words it can't take go to the app's AI reader.
    const { words, slots } = wordsForReader(state, typed, athlete);
    const reading: WordsReading = words.length
      ? await this.readWords({
        boardText: state.workout?.rawText ?? '', slots, message: words.map((w) => w.text ?? w.option).join('\n'),
        parts: (state.workout?.exercises ?? []).map((e) => ({ name: e.name, prescription: e.prescription ?? '' })),
      })
      : { answers: [], fixPart: null, fixNote: null };
    // As in the app: their words say how a part was done (or what it was) — that part is read again
    // with them, and what else the message answered lands on the new reading.
    let board = state;
    let read = reading.answers;
    if (reading.fixPart != null && reading.fixNote && board.workout) {
      const part = board.workout.exercises[reading.fixPart];
      const partText = part?.rawText?.trim() || board.workout.rawText?.trim();
      if (part && partText) {
        const note = [board.workout.userContext, reading.fixNote].filter(Boolean).join('\n');
        board = fixBoardPart(board, reading.fixPart, await this.readPart(partText, part.partKind, note), reading.fixNote, athlete);
        const open = new Set(sessionSlotIds(board, athlete));
        read = read.filter((a) => open.has(a.id));
      }
    }
    const readIds = new Set(read.map((a) => a.id));
    const rest = typed.filter((t) => !(words.includes(t) && (readIds.has(t.slot_id) || board !== state)));
    const out = answerBoard(board, rest, athlete, [...(input.card_answers ?? []), ...read]);
    await ref.update({ sessionJson: serializeBoard(out.state) });
    return { board_id: input.board_id, ...boardTurn(out.state, athlete), understood: out.understood, not_understood: out.not_understood };
  }

  /**
   * Saves the finished board — the app's own totals and document (finishBoard). Trained on the
   * board's date (the app's reader keeps it as sourceDate), or the day the athlete named, else today. Idempotent per request_id: a retry after a lost reply
   * returns the workout already saved.
   *
   * A board opened from a saved workout (editWorkout) writes THAT workout again, as the app's Edit
   * does: same doc, same day (unless the athlete names another), its poster skin and test flag
   * kept; the volume stat moves by the difference only; its records are worked out afresh against
   * every other workout's. Saving it twice writes the same thing twice.
   */
  async saveBoard(uid: string, input: { board_id: string; request_id: string; trained_at?: string; is_test?: boolean }, timeZone?: string): Promise<{ workout_id: string; trained_on: string | null; edited?: true }> {
    const draft = await this.draft(uid, input.board_id);
    const editing = draft.workoutId ? await this.workout(uid, draft.workoutId) : null;
    const key = editing?.id ?? createHash('sha256').update(`${uid}:${id(input.request_id)}`).digest('hex');
    const ref = this.db.collection('workouts').doc(key);
    if (!editing) {
      const prior = await ref.get();
      if (prior.exists && prior.get('userId') === uid) return { workout_id: key, trained_on: (prior.get('sourceDate') as string | undefined) ?? null };
    }
    let date = editing?.date ?? new Date();
    if (input.trained_at != null) {
      date = new Date(input.trained_at);
      if (!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(input.trained_at) || !Number.isFinite(date.getTime())) {
        throw new ToolError('trained_at must be an ISO timestamp with timezone');
      }
    }
    const isTest = editing ? editing.isTest === true : input.is_test;
    const athlete = await this.athlete(uid);
    let finished: FinishedBoard;
    try {
      finished = finishBoard(deserializeBoard(draft.json), athlete, { userId: uid, date, isTest,
        // No date on the board: done today, where the athlete is. An edit keeps the day it has.
        doneOn: editing ? undefined : todayIn(timeZone ?? draft.timeZone) });
    } catch (error) {
      if (error instanceof BoardNotFinished) throw new ToolError(error.message);
      throw error;
    }
    // A day the athlete named outranks the board's date; its ISO day part is their local day.
    const document = input.trained_at != null ? { ...finished.document, sourceDate: input.trained_at.slice(0, 10) } : finished.document;
    const { totals } = finished;
    await this.db.runTransaction(async tx => {
      const again = await tx.get(ref);
      if (!editing && again.exists) return;
      if (editing && (!again.exists || again.get('userId') !== uid)) throw new ToolError('Workout not found');
      const profile = await tx.get(this.db.doc(`users/${uid}`));
      if (!profile.exists) throw new ToolError('Finish Wodi account setup first');
      const recordDocs = isTest ? null : await tx.get(this.db.collection('personalRecords').where('userId', '==', uid));
      const now = Timestamp.now();
      const written = { ...clean({ ...document, date: date.toISOString() }), date: Timestamp.fromDate(date), updatedAt: now };
      if (editing) {
        tx.set(ref, written, { merge: true });
      } else {
        // Same as a new poster in the app before the athlete picks a favourite.
        tx.create(ref, { ...written, posterSkin: 'sun', savedOn: 'chatgpt' satisfies SavedOn, createdAt: now });
        tx.delete(draft.ref);
      }
      if (recordDocs) {
        const before = (again.get('workloadBreakdown.grandTotalVolume') as number | undefined) ?? 0;
        const volume = editing ? totals.totalVolume - before : totals.totalVolume;
        tx.set(profile.ref, { stats: { ...(editing ? {} : { totalWorkouts: FieldValue.increment(1) }), totalVolume: FieldValue.increment(volume) } }, { merge: true });
        // This workout's own records are measured afresh — never against what it held before the change.
        const previous = recordDocs.docs.filter(doc => doc.get('workoutId') !== key).map(doc => ({ ...doc.data(), date: doc.get('date').toDate() }) as PersonalRecord);
        const records = extractNewPRs({ id: key, title: document.title, exercises: totals.exercises, date }, previous);
        const held = new Set<string>();
        for (const record of records) {
          const eventId = `${uid}_${record.movement.toLowerCase().replace(/\s+/g, '_').replace(/\//g, '_')}_${key}`;
          held.add(eventId);
          tx.set(this.db.collection('personalRecords').doc(eventId), { userId: uid, movement: record.movement, weight: record.weight, date: Timestamp.fromDate(date), workoutId: key });
        }
        // A record this workout no longer holds (the weight was corrected down) is let go.
        for (const doc of recordDocs.docs) if (doc.get('workoutId') === key && !held.has(doc.id)) tx.delete(doc.ref);
      }
    });
    return { workout_id: key, trained_on: document.sourceDate ?? null, ...(editing ? { edited: true as const } : {}) };
  }

  async workout(uid: string, workoutId: string): Promise<WorkoutWithStats> {
    const doc = await this.db.collection('workouts').doc(id(workoutId)).get();
    if (!doc.exists || doc.get('userId') !== uid) throw new ToolError('Workout not found');
    const data = doc.data()!;
    return { ...data, id: doc.id, date: data.date.toDate(), createdAt: data.createdAt.toDate(), updatedAt: data.updatedAt.toDate(),
      totalReps: data.workloadBreakdown?.grandTotalReps ?? 0, totalVolume: data.workloadBreakdown?.grandTotalVolume ?? 0 } as WorkoutWithStats;
  }

  async generate(uid: string, workoutId: string, skin: PosterSkinId): Promise<{ poster_id: string; pages: number }> {
    const workout = await this.workout(uid, workoutId);
    const profile = await this.db.doc(`users/${uid}`).get();
    const fingerprint = createHash('sha256').update(JSON.stringify({ workout, skin, weight: profile.get('weight'), renderer: 'v1' })).digest('hex');
    const posterId = createHash('sha256').update(`${uid}:${fingerprint}`).digest('hex');
    const ref = this.db.collection('chatgptPosters').doc(posterId);
    const prior = await ref.get();
    if (prior.exists) return { poster_id: posterId, pages: prior.get('pages') as number };
    // Private photo assets are deliberately omitted: print must not fetch arbitrary URLs.
    const images = await this.renderer.render({ ...workout, posterSkin: skin, posterPhoto: undefined }, profile.get('weight') as number | undefined);
    await Promise.all(images.map((bytes, page) => this.bucket.file(`chatgpt-posters/${uid}/${posterId}/${page}.png`).save(bytes, { resumable: false, contentType: 'image/png', metadata: { cacheControl: 'private, no-store' } })));
    await ref.set({ userId: uid, workoutId, skin, pages: images.length, createdAt: Timestamp.now() });
    return { poster_id: posterId, pages: images.length };
  }

  async poster(uid: string, posterId: string): Promise<{ poster_id: string; images: string[] }> {
    const doc = await this.db.collection('chatgptPosters').doc(id(posterId)).get();
    if (!doc.exists || doc.get('userId') !== uid) throw new ToolError('Poster not found');
    // A deleted or transferred workout must not remain readable through its cached poster.
    await this.workout(uid, doc.get('workoutId') as string);
    const images = await Promise.all(Array.from({ length: doc.get('pages') as number }, async (_, page) => {
      const [bytes] = await this.bucket.file(`chatgpt-posters/${uid}/${posterId}/${page}.png`).download();
      return bytes.toString('base64');
    }));
    return { poster_id: posterId, images };
  }

  async history(uid: string, limit: number): Promise<unknown[]> {
    const docs = await this.db.collection('workouts').where('userId', '==', uid).orderBy('date', 'desc').limit(limit).get();
    // The day trained (the board's date, as the app shows it), newest trained first.
    return docs.docs
      .map(doc => ({ doc, date: doc.get('date').toDate() as Date, sourceDate: doc.get('sourceDate') as string | undefined }))
      .sort(byNewestTrained)
      .map(({ doc, date, sourceDate }) => ({ workout_id: doc.id, title: doc.get('title'), date: parseSourceDate(sourceDate) ? sourceDate : date.toISOString(), exercises: doc.get('exercises') }));
  }
  async movementHistory(uid: string, movement: string, limit: number): Promise<unknown[]> {
    const docs = await this.db.collection('workouts').where('userId', '==', uid).orderBy('date', 'desc').get();
    const sets: unknown[] = [];
    for (const doc of docs.docs) {
      const workout = await this.workout(uid, doc.id);
      for (const exercise of workout.exercises) if (exercise.name.toLowerCase() === movement.toLowerCase()) {
        for (const set of exercise.sets) if (set.completed) sets.push({ workout_id: doc.id, date: parseSourceDate(workout.sourceDate) ? workout.sourceDate : workout.date.toISOString(), movement: exercise.name, ...set });
      }
      if (sets.length >= limit) break;
    }
    return sets.slice(0, limit);
  }
  async records(uid: string, movement?: string): Promise<unknown[]> {
    const docs = await this.db.collection('personalRecords').where('userId', '==', uid).get();
    const best = new Map<string, { movement: string; weight: number; date: string }>();
    for (const doc of docs.docs) {
      const name = doc.get('movement') as string;
      if (movement && name.toLowerCase() !== movement.toLowerCase()) continue;
      const record = { movement: name, weight: doc.get('weight') as number, date: doc.get('date').toDate().toISOString() };
      const prior = best.get(name.toLowerCase());
      if (!prior || record.weight > prior.weight || (record.weight === prior.weight && record.date > prior.date)) best.set(name.toLowerCase(), record);
    }
    return [...best.values()];
  }
}
