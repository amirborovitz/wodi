import { describe, expect, it } from 'vitest';
import type { ParsedExercise, ParsedMovement, ParsedWorkout } from '../../types';
import { EMPTY_ANSWER, clarifySlots, nextQuestion, openSlots, type SlotAnswer } from './chatQuestions';
import { boardResults } from './boardResults';
import { answeredSlots, applySessionAnswers, fixPart, reopenSlots, sessionQuestions, sessionSlots, startSession, type ChatSessionContext } from './chatSession';

// The real session of 2026-11-19, part B: every 3:00 × 4 — 200m run, into 2 rounds of
// 5 T&G power cleans + 5 burpees (the recipe's fold: reps 10, recipeFold 2).
const metcon = {
  name: 'Every 03:00 x 4 Rounds', type: 'wod', loggingMode: 'emom', partKind: 'metcon',
  prescription: 'Every 03:00 min x 4 rounds:\n200m run\nInto, 2 rounds:\n5 Touch-and-Go Power Clean\n5 Burpee',
  rawText: 'B. METCON (Intervals)\nEvery 03:00 min x 4 rounds:\n200m run\nInto, 2 rounds:\n5 Touch-and-Go Power Clean\n5 Burpee\n< WEIGHT: 40/60kg >',
  intervalCount: 4, intervalSeconds: 180, workDuration: 720, suggestedSets: 4,
  asks: [{ type: 'weight', covers: ['Touch-and-Go Power Clean'], optional: false, question: '' }],
  movements: [
    { name: 'Run', equipment: 'none', implementCount: 1, recipePath: '0', scoreEntryMode: 'per_round', distance: 200, unit: 'm', inputType: 'distance' },
    { name: 'Touch-and-Go Power Clean', equipment: 'barbell', implementCount: 1, recipePath: '1.0', recipeFold: 2, scoreEntryMode: 'per_round', reps: 10, rxWeights: { male: 60, female: 40, unit: 'kg' }, inputType: 'weight' },
    { name: 'Burpee', equipment: 'none', implementCount: 1, recipePath: '1.1', recipeFold: 2, scoreEntryMode: 'per_round', reps: 10, inputType: 'none' },
  ] as ParsedMovement[],
} as unknown as ParsedExercise;

const workout = (uncertain?: ParsedWorkout['uncertain']): ParsedWorkout => ({
  title: 'Every 03:00 x 4 Rounds', type: 'emom', format: 'emom', exercises: [metcon],
  ...(uncertain ? { uncertain } : {}),
} as ParsedWorkout);

const ctx: ChatSessionContext = {
  buildResults: (w) => boardResults(w, { sex: 'male', weightUnit: 'kg' }),
  habits: new Map(),
};
const answer = (id: string, fields: Partial<SlotAnswer>): SlotAnswer => ({ id, ...EMPTY_ANSWER, ...fields });
const askedIds = (slots: { id: string; asked: boolean }[]): string[] => slots.filter((s) => s.asked).map((s) => s.id);

describe('chat session — the one engine behind Wodi\'s chat and the ChatGPT plugin', () => {
  it('asks exactly what the chat\'s own building blocks ask', () => {
    const board = workout();
    const state = startSession(board, ctx);
    const direct = [...clarifySlots(board), ...openSlots(ctx.buildResults(board), new Set(), ctx.habits, board.teamSize)];
    expect(sessionSlots(state, ctx)).toEqual(direct);
    expect(askedIds(sessionSlots(state, ctx)).length).toBeGreaterThan(0);
  });

  it('an answer closes its question and is remembered; the next question moves on', () => {
    const state = startSession(workout(), ctx);
    const slots = sessionSlots(state, ctx);
    const weight = slots.find((s) => s.asked && s.kind === 'weight')!;
    const out = applySessionAnswers(state, [answer(weight.id, { weight: 45 })], slots, ctx);
    expect(out.applied).toBe(1);
    expect(out.state.closed.has(weight.id)).toBe(true);
    expect(out.state.given.map((a) => a.id)).toEqual([weight.id]);
    expect(askedIds(sessionSlots(out.state, ctx))).not.toContain(weight.id);
    // The state passed in is never touched.
    expect(state.closed.size).toBe(0);
  });

  it('an answer about a question nobody asked is ignored, not guessed onto another', () => {
    const state = startSession(workout(), ctx);
    const out = applySessionAnswers(state, [answer('no-such-slot', { weight: 45 })], sessionSlots(state, ctx), ctx);
    expect(out.applied).toBe(0);
    expect(out.state).toBe(state);
  });

  it('a reopened answer is asked again, and the new value is said back as a correction', () => {
    let state = startSession(workout(), ctx);
    const slots = sessionSlots(state, ctx);
    const weight = slots.find((s) => s.asked && s.kind === 'weight')!;
    state = applySessionAnswers(state, [answer(weight.id, { weight: 45 })], slots, ctx).state;
    expect(answeredSlots(state, ctx).map((s) => s.id)).toContain(weight.id);

    state = reopenSlots(state, [weight.id]);
    expect(askedIds(sessionSlots(state, ctx))).toContain(weight.id);

    const again = applySessionAnswers(state, [answer(weight.id, { weight: 50 })], sessionSlots(state, ctx), ctx);
    expect(again.state.closed.has(weight.id)).toBe(true);
    expect(again.state.reopened.has(weight.id)).toBe(false);
  });

  it('all the questions at once are exactly the ones the chat asks one turn at a time', () => {
    const start = startSession(workout(), ctx);
    const all = sessionQuestions(start, ctx);
    expect(all.length).toBeGreaterThan(0);
    let state = start;
    const oneByOne: string[] = [];
    for (;;) {
      const slots = sessionSlots(state, ctx);
      const q = nextQuestion(slots, state.results);
      if (!q) break;
      oneByOne.push(q.text);
      state = applySessionAnswers(state, q.slotIds.map((id) => answer(id, { skipped: true })), slots, ctx).state;
    }
    expect(all.map((q) => q.text)).toEqual(oneByOne);
  });

  it('the list stops at a board question — its answer can change everything after it', () => {
    const clock = {
      field: 'exercises[0].workDuration', reason: 'no length', kind: 'missing' as const,
      question: 'How long was it?', answer: 'duration' as const,
    };
    const all = sessionQuestions(startSession(workout([clock]), ctx), ctx);
    expect(all.map((q) => q.text)).toEqual(['How long was it?']);
  });

  it('settling a board question rewrites the board and keeps every answer already given', () => {
    const clock = {
      field: 'exercises[0].workDuration', reason: 'no length', kind: 'missing' as const,
      question: 'How long was it?', answer: 'duration' as const,
    };
    let state = startSession(workout([clock]), ctx);
    const slots = sessionSlots(state, ctx);
    const weight = slots.find((s) => s.asked && s.kind === 'weight')!;
    state = applySessionAnswers(state, [answer(weight.id, { weight: 45 })], slots, ctx).state;

    const question = sessionSlots(state, ctx).find((s) => s.kind === 'clarify')!;
    const out = applySessionAnswers(state, [answer(question.id, { seconds: 720 })], sessionSlots(state, ctx), ctx);
    expect(out.boardChanged).toBe(true);
    expect(out.state.workout?.exercises[0].workDuration).toBe(720);
    // The weight given before the board changed is still on the rebuilt results.
    expect(askedIds(sessionSlots(out.state, ctx))).not.toContain(weight.id);
    const clean = out.state.results[0].movementResults?.find((mr) => mr.movement.name === 'Touch-and-Go Power Clean');
    expect(clean?.weight).toBe(45);
  });
});

// 2026-12-19: "4 sets of strict press" — they forgot the reps, and the chat asked for a max set.
// Telling Wodi it read that part wrong re-reads THAT part only: the metcon they already answered
// keeps its answers, and the corrected part is asked again from its new reading.
describe('chat session — fixing how one part was read', () => {
  const press = (asks: ParsedExercise['asks']): ParsedExercise => ({
    name: 'Strict Press 4 Sets', type: 'strength', loggingMode: 'strength', partKind: 'strength',
    prescription: '4 sets of Strict Press', rawText: '4 sets of Strict Press', suggestedSets: 4, asks,
    movements: [{ name: 'Strict Press', equipment: 'barbell', implementCount: 1, inputType: 'weight' }] as ParsedMovement[],
  } as unknown as ParsedExercise);
  const misread = press([
    { type: 'weight', covers: ['Strict Press'], optional: false, question: '' },
    { type: 'max_set', covers: ['Strict Press'], optional: false, question: '' },
  ]);
  const reread = press([
    { type: 'count', covers: ['Strict Press'], per: 'set', optional: false, question: '' },
    { type: 'weight', covers: ['Strict Press'], optional: false, question: '' },
  ]);
  const board = { title: 'Session', type: 'strength', format: 'strength', exercises: [metcon, misread] } as ParsedWorkout;

  it('asks the fixed part from its new reading, and keeps every answer given on the other parts', () => {
    let state = startSession(board, ctx);
    const slots = sessionSlots(state, ctx);
    const metconWeight = slots.find((s) => s.exerciseIndex === 0 && s.kind === 'weight')!;
    const pressWeight = slots.find((s) => s.exerciseIndex === 1 && s.kind === 'weight')!;
    expect(slots.some((s) => s.exerciseIndex === 1 && s.kind === 'maxset')).toBe(true);
    state = applySessionAnswers(state, [answer(metconWeight.id, { weight: 50 }), answer(pressWeight.id, { weight: 40 })], slots, ctx).state;

    const fixed = fixPart(state, 1, { title: 'Strict Press 4 Sets', exercises: [reread] } as ParsedWorkout, "I didn't do a max set, I just forgot the reps", ctx);

    expect(fixed.workout!.exercises[1].asks).toEqual(reread.asks);
    expect(fixed.workout!.exercises[0]).toBe(metcon);
    const after = sessionSlots(fixed, ctx);
    // The metcon's weight stays answered: it isn't asked again.
    expect(fixed.closed.has(metconWeight.id)).toBe(true);
    expect(after.some((s) => s.id === metconWeight.id && s.asked)).toBe(false);
    // The press is asked again from its new reading: reps a set and the weight — no max set.
    const pressAsked = after.filter((s) => s.exerciseIndex === 1 && s.asked).map((s) => s.kind);
    expect(pressAsked).toEqual(expect.arrayContaining(['count', 'weight']));
    expect(pressAsked).not.toContain('maxset');
    expect(fixed.given.map((a) => a.id)).toEqual([metconWeight.id]);
  });

  it('a part read as two keeps the later parts\' answers on their own parts', () => {
    const later = { ...metcon, name: 'Later' } as ParsedExercise;
    let state = startSession({ ...board, exercises: [misread, later] } as ParsedWorkout, ctx);
    const slots = sessionSlots(state, ctx);
    const laterWeight = slots.find((s) => s.exerciseIndex === 1 && s.kind === 'weight')!;
    state = applySessionAnswers(state, [answer(laterWeight.id, { weight: 50 })], slots, ctx).state;

    const fixed = fixPart(state, 0, { title: 'x', exercises: [reread, reread] } as ParsedWorkout, 'two lifts', ctx);

    expect(fixed.workout!.exercises.map((e) => e.name)).toEqual(['Strict Press 4 Sets', 'Strict Press 4 Sets', 'Later']);
    const moved = sessionSlots(fixed, ctx).find((s) => s.exerciseIndex === 2 && s.kind === 'weight');
    expect(moved).toBeUndefined();
    expect([...fixed.closed].some((id) => id.startsWith('2.'))).toBe(true);
  });

  it('a reading that comes back empty leaves the board and every answer as they were', () => {
    const state = startSession(board, ctx);
    expect(fixPart(state, 1, { title: 'x', exercises: [] } as unknown as ParsedWorkout, 'note', ctx)).toBe(state);
  });
});
