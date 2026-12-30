import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, test, vi } from 'vitest';
import { ATHLETE, logAsWritten, asWritten, savedAsWrittenTotals } from '../../scripts/lib/asWritten';
import type { SlotAnswer } from '../../src/components/tellWodi/chatQuestions';
import type { ParsedWorkout } from '../../src/types/index';
import { fromLoggedJson } from '../../src/services/loggedRecord';
import { answerBoard, boardTurn, changeableSlots, deserializeBoard, finishBoard, reopenBoard, serializeBoard, startBoard, wordsForReader, BoardNotFinished, type AnswerInput, type BoardAthlete } from '../src/boardFlow';

// Every board here is one of the app's own (fixtures/wods), read by replaying the AI's recorded
// answers — the same readings the app is tested on. This file once kept its own copy of a reading;
// it went stale the day the AI began naming the questions, and eight tests were red for a month.
const readings = new Map<string, ParsedWorkout>();
beforeAll(async () => {
  process.env.OPENAI_API_KEY ??= 'replay-only';
  const { installReplay, restoreOpenAI } = await import('../../scripts/aiReplay');
  const { parseWorkoutSession } = await import('../../src/services/openai');
  const quiet = (['info', 'warn', 'log', 'table'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
  const dir = resolve('fixtures/wods');
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    const fixture = JSON.parse(readFileSync(resolve(dir, file), 'utf8').replace(/^\uFEFF/, ''));
    installReplay(fixture.aiResponses);
    try { readings.set(file.replace('.json', ''), await parseWorkoutSession(fixture.rawText)); } finally { restoreOpenAI(); }
  }
  quiet.forEach((spy) => spy.mockRestore());
  board = readings.get('board-dead-heat-nested-intervals')!;
  amrap = readings.get('board-amrap-cal-row-gendered')!;
}, 120_000);

/** AMRAP 12: 15/12 cal row, 12 kettlebell swings, 9 box jumps. */
let amrap: ParsedWorkout;
// The board of 2026-11-19: A. deadlift 4×3 + LU raises between
// sets; B. every 3:00 × 4 — 200m run, into 2 rounds of 5 T&G power cleans + 5 burpees. Logged
// through the old ChatGPT path it saved 3 deadlifts, 20 cleans and 20 burpees with "estimated"
// totals; logged in the app, 12 / 40 / 40.
let board: ParsedWorkout;

const athlete: BoardAthlete = { sex: 'male', weightUnit: 'kg', habits: new Map() };

/** How the athlete answered in the app, by what Wodi asks about. */
function answerFor(slot: { slot_id: string; about: string; kind: string }): AnswerInput {
  const about = slot.about.toLowerCase();
  if (slot.kind === 'weight' && about.includes('deadlift')) return { slot_id: slot.slot_id, text: '90 to 120' };
  if (slot.kind === 'weight') return { slot_id: slot.slot_id, text: '45' };
  if (slot.kind === 'unit') return { slot_id: slot.slot_id, unit: 'kg' };
  return { slot_id: slot.slot_id, skipped: true };
}

test('the Nov 19 board, logged through ChatGPT, saves what the app saves', () => {
  let state = startBoard(board, athlete);
  const asked: string[] = [];
  for (let turn = boardTurn(state, athlete); !turn.done; turn = boardTurn(state, athlete)) {
    assert.ok(turn.open_questions[0], 'an open board always has a next question');
    asked.push(`${turn.open_questions[0].text} [${turn.open_questions[0].slots.map((s) => s.kind).join(', ')}]`);
    assert.ok(asked.length < 20, `Wodi keeps asking: ${asked.join(' | ')}`);
    // ChatGPT keeps nothing between calls — the state rides as a JSON draft.
    state = deserializeBoard(serializeBoard(state));
    const out = answerBoard(state, turn.open_questions[0].slots.map(answerFor), athlete);
    assert.deepEqual(out.not_understood, []);
    state = out.state;
  }
  console.log('Wodi asked:\n  ' + asked.join('\n  '));

  const { document, totals } = finishBoard(state, athlete, { userId: 'u1', date: new Date('2026-11-23T08:00:00Z') });
  const moved = (name: string) => totals.breakdownFromResults.movements.find((m) => m.name.toLowerCase().includes(name));
  assert.equal(moved('deadlift')?.totalReps, 12);
  assert.equal(moved('power clean')?.totalReps, 40);
  assert.equal(moved('burpee')?.totalReps, 40);
  assert.equal(totals.breakdownFromResults.estimated, undefined, 'totals are counted, not estimated — the poster shows them');
  assert.equal(document.date.toISOString(), '2026-11-23T08:00:00.000Z', 'the day it was logged, not a date ChatGPT chose');
  assert.equal(document.userId, 'u1');
});

test("Wodi's answer card: every question at once, answered in ONE call, saves what the app saves", () => {
  const state = startBoard(board, athlete);
  const turn = boardTurn(state, athlete);
  // The card shows them all: the deadlift's start → peak and the cleans' weight, as the app builds them.
  assert.ok(turn.questions.length >= 2, `one question only: ${turn.questions.map((q) => q.text).join(' | ')}`);
  assert.ok(turn.open_questions[0].text.startsWith(turn.questions[0].text), 'the card and the typed path start on the same question');
  assert.ok(turn.questions.every((q) => q.panel || q.chips.length || q.pick), 'every question has a control to tap');
  // The card sends the answers its controls build (the app's panelAnswer), all in one call.
  const cardAnswers = turn.questions.flatMap((q) => q.slotIds.map((id) => {
    const deadlift = q.panel?.groups.some((g) => g.title.toLowerCase().includes('deadlift'));
    return deadlift ? { id, weight: 90, weightEnd: 120 } : { id, weight: 45 };
  }));
  const out = answerBoard(deserializeBoard(serializeBoard(state)), [], athlete, cardAnswers as never);
  assert.deepEqual(out.not_understood, []);
  const after = boardTurn(out.state, athlete);
  assert.ok(after.done, `still asking: ${after.open_questions[0]?.text}`);
  const { totals } = finishBoard(out.state, athlete, { userId: 'u1', date: new Date() });
  const moved = (name: string) => totals.breakdownFromResults.movements.find((m) => m.name.toLowerCase().includes(name));
  assert.deepEqual([moved('deadlift')?.totalReps, moved('power clean')?.totalReps, moved('burpee')?.totalReps], [12, 40, 40]);
  // A card answer for a question Wodi isn't asking is refused, never guessed onto another.
  const stray = answerBoard(state, [], athlete, [{ id: 'made-up', weight: 45 }] as never);
  assert.equal(stray.not_understood.length, 1);
});

// A board as today's reader writes it — the AI says what to ask about each part (`asks`): a
// deadlift strength piece, and the Nov 19 intervals (200m run, into 2 × 5 T&G power cleans + 5 burpees).
const askedBoard = {
  title: 'Deadlift + Intervals', type: 'emom', format: 'emom',
  exercises: [
    {
      name: 'Deadlift', type: 'strength', loggingMode: 'strength', partKind: 'strength', prescription: 'Deadlift 4 x 3',
      suggestedSets: 4, suggestedReps: 3,
      asks: [{ type: 'weight', covers: ['Deadlift'], optional: false, question: '' }],
      movements: [{ name: 'Deadlift', equipment: 'barbell', implementCount: 1, reps: 3, inputType: 'weight' }],
    },
    {
      name: 'Every 03:00 x 4 Rounds', type: 'wod', loggingMode: 'emom', partKind: 'metcon',
      prescription: 'Every 03:00 min x 4 rounds:\n200m run\nInto, 2 rounds:\n5 Touch-and-Go Power Clean\n5 Burpee',
      intervalCount: 4, intervalSeconds: 180, workDuration: 720, suggestedSets: 4,
      asks: [{ type: 'weight', covers: ['Touch-and-Go Power Clean'], optional: false, question: '' }],
      movements: [
        { name: 'Run', equipment: 'none', implementCount: 1, recipePath: '0', scoreEntryMode: 'per_round', distance: 200, unit: 'm', inputType: 'distance' },
        { name: 'Touch-and-Go Power Clean', equipment: 'barbell', implementCount: 1, recipePath: '1.0', recipeFold: 2, scoreEntryMode: 'per_round', reps: 10, rxWeights: { male: 60, female: 40, unit: 'kg' }, inputType: 'weight' },
        { name: 'Burpee', equipment: 'none', implementCount: 1, recipePath: '1.1', recipeFold: 2, scoreEntryMode: 'per_round', reps: 10, inputType: 'none' },
      ],
    },
  ],
} as unknown as ParsedWorkout;

test('a saved workout reopens exactly as saved, and a change touches only what the athlete changed', () => {
  // Saved first: deadlift 100, cleans 45 — every question answered as ChatGPT relays it.
  let state = startBoard(askedBoard, athlete);
  for (let turn = boardTurn(state, athlete), n = 0; !turn.done; turn = boardTurn(state, athlete), n++) {
    assert.ok(turn.open_questions[0] && n < 10, `Wodi keeps asking: ${turn.open_questions[0]?.text}`);
    state = answerBoard(state, turn.open_questions[0].slots.map((s): AnswerInput => (s.kind === 'weight'
      ? { slot_id: s.slot_id, text: s.about.toLowerCase().includes('deadlift') ? '100' : '45', weight: s.about.toLowerCase().includes('deadlift') ? 100 : 45 }
      : { slot_id: s.slot_id, skipped: true })), athlete).state;
  }
  const saved = finishBoard(state, athlete, { userId: 'u1', date: new Date() });
  const logged = fromLoggedJson(saved.document.loggedJson);
  assert.ok(logged, 'the saved workout keeps its board and answers');

  // Reopened: nothing left to ask, and saving it untouched writes the same workout.
  const reopened = deserializeBoard(serializeBoard(reopenBoard(logged, athlete)));
  const turn = boardTurn(reopened, athlete);
  assert.ok(turn.done, `a saved workout asks again: ${turn.open_questions[0]?.text}`);
  assert.equal(finishBoard(reopened, athlete, { userId: 'u1', date: new Date() }).document.loggedJson, saved.document.loggedJson);

  // Every saved weight can change; the cleans were 50, not 45.
  const changeable = changeableSlots(reopened, athlete);
  const clean = changeable.find((s) => s.kind === 'weight' && s.subject.toLowerCase().includes('clean'));
  assert.ok(clean, `no clean weight to change: ${changeable.map((s) => `${s.kind} ${s.subject}`).join(' | ')}`);
  const out = answerBoard(reopened, [{ slot_id: clean.id, text: '50', weight: 50 }], athlete);
  assert.deepEqual(out.not_understood, []);
  assert.ok(boardTurn(out.state, athlete).done, 'a change asks nothing else');
  const moved = (totals: typeof saved.totals, name: string) => totals.breakdownFromResults.movements.find((m) => m.name.toLowerCase().includes(name));
  const edited = finishBoard(out.state, athlete, { userId: 'u1', date: new Date() }).totals;
  assert.deepEqual([moved(saved.totals, 'deadlift')?.weight, moved(saved.totals, 'power clean')?.weight], [100, 45]);
  assert.equal(moved(edited, 'power clean')?.weight, 50, 'the cleans were 50');
  assert.deepEqual(moved(edited, 'deadlift'), moved(saved.totals, 'deadlift'), 'the deadlift is untouched');
  assert.deepEqual(moved(edited, 'power clean')?.totalReps, moved(saved.totals, 'power clean')?.totalReps, 'the reps are untouched');
  assert.ok(edited.totalVolume > saved.totals.totalVolume, 'more weight moved');
});

test('the partial round offers Wodi\'s own "Just 9 rounds", and picking it is understood', () => {
  let state = startBoard(amrap, athlete);
  const rounds = boardTurn(state, athlete).open_questions[0];
  const roundsSlot = rounds.slots.find((s) => s.kind === 'rounds');
  assert.ok(roundsSlot, `first question: ${rounds.text} [${rounds.slots.map((s) => s.kind)}]`);
  state = answerBoard(state, [{ slot_id: roundsSlot.slot_id, text: '9' }], athlete).state;
  const partial = boardTurn(state, athlete).open_questions[0];
  const partialSlot = partial.slots.find((s) => s.kind === 'partial');
  assert.ok(partialSlot, `after rounds: ${partial.text} [${partial.slots.map((s) => s.kind)}]`);
  const justRounds = partial.options.find((o) => /^just 9 rounds$/i.test(o));
  assert.ok(justRounds, `options: ${partial.options.join(' | ')}`);
  const out = answerBoard(state, [{ slot_id: partialSlot.slot_id, option: justRounds }], athlete);
  assert.deepEqual(out.not_understood, []);
  assert.ok(boardTurn(out.state, athlete).open_questions[0]?.slots.every((s) => s.kind !== 'partial'), 'the partial round is not asked again');
});

test('words Wodi\'s exact reader can\'t take go to the app\'s AI reader — "No extra reps" is not refused', () => {
  let state = startBoard(amrap, athlete);
  const roundsSlot = boardTurn(state, athlete).open_questions[0].slots.find((s) => s.kind === 'rounds')!;
  state = answerBoard(state, [{ slot_id: roundsSlot.slot_id, text: '9' }], athlete).state;
  const partialSlot = boardTurn(state, athlete).open_questions[0].slots.find((s) => s.kind === 'partial')!;
  const typed = [{ slot_id: partialSlot.slot_id, text: 'No extra reps' }];
  const { words, slots } = wordsForReader(state, typed, athlete);
  assert.deepEqual(words, typed, 'the sentence goes to the AI reader');
  assert.ok(slots.some((s) => s.id === partialSlot.slot_id), 'with the question it answers');
  // Plain answers never do: "9" is read by the app itself.
  assert.deepEqual(wordsForReader(startBoard(amrap, athlete), [{ slot_id: roundsSlot.slot_id, text: '9' }], athlete).words, []);
  // What the AI reader returns ("none of the next round") lands like any card answer.
  const out = answerBoard(state, [], athlete, [{ id: partialSlot.slot_id, moves: [] }]);
  assert.deepEqual(out.not_understood, []);
});

test("ChatGPT's own understanding answers first — checked against the question, no extra AI call", () => {
  let state = startBoard(amrap, athlete);
  const roundsSlot = boardTurn(state, athlete).open_questions[0].slots.find((s) => s.kind === 'rounds')!;
  // "nine full rounds" isn't a plain answer, but ChatGPT understood it: count 9.
  const nine = [{ slot_id: roundsSlot.slot_id, text: 'nine full rounds', count: 9 }];
  assert.deepEqual(wordsForReader(state, nine, athlete).words, [], 'no AI call — ChatGPT already understood it');
  state = answerBoard(state, nine, athlete).state;
  const partial = boardTurn(state, athlete).open_questions[0].slots.find((s) => s.kind === 'partial')!;
  assert.ok(partial.choices?.length, 'ChatGPT is told the moves it may pick from');
  // "No extra reps": ChatGPT sends moves [] — none of the next round.
  const none = [{ slot_id: partial.slot_id, text: 'No extra reps', moves: [] }];
  assert.deepEqual(wordsForReader(state, none, athlete).words, []);
  const out = answerBoard(state, none, athlete);
  assert.deepEqual(out.not_understood, []);
  // "Got through the run and the cleans": moves from the choices, in any case.
  const two = [{ slot_id: partial.slot_id, text: 'run and cleans', moves: partial.choices!.slice(0, 2).map((m) => m.toUpperCase()) }];
  assert.deepEqual(answerBoard(state, two, athlete).not_understood, []);
  // A value that doesn't answer THIS question isn't taken: a weight on the rounds question.
  const wrong = [{ slot_id: roundsSlot.slot_id, text: 'about 50', weight: 50 }];
  assert.equal(wordsForReader(startBoard(amrap, athlete), wrong, athlete).words.length, 1, 'goes to the AI reader instead');
  // A move that isn't one of this round's is refused, not guessed.
  const made = [{ slot_id: partial.slot_id, text: 'deadlifts', moves: ['Deadlift'] }];
  assert.equal(wordsForReader(state, made, athlete).words.length, 1);
});

// The plugin runs the app's own conversation and save, so the same answers must store the same
// workout — on every board, not one. What the app itself stores is pinned in corpusSave.test.ts.
test('every board, answered the same way, is saved by ChatGPT exactly as by the app', () => {
  assert.ok(readings.size > 40);
  const wrong: string[] = [];
  for (const [name, parsed] of readings) {
    const given = new Map<string, SlotAnswer | null>();
    const app = savedAsWrittenTotals(parsed, logAsWritten(parsed, undefined, (slot) => {
      const answer = asWritten(slot);
      given.set(slot.id, answer);
      return answer;
    }));
    try {
      const who: BoardAthlete = { ...ATHLETE, habits: new Map() };
      let state = startBoard(parsed, who);
      for (let turn = boardTurn(state, who), n = 0; !turn.done; turn = boardTurn(state, who), n += 1) {
        assert.ok(turn.open_questions[0] && n < 40, `keeps asking: ${turn.open_questions[0]?.text}`);
        const peaks = new Set(turn.questions[0].panel?.groups.flatMap((g) => g.fields.filter((f) => f.field === 'weightEnd').map((f) => f.slotId)) ?? []);
        const cards = turn.open_questions[0].slots.map(({ slot_id: id, kind }) => {
          const answer = given.get(id);
          if (answer === undefined) throw new Error(`asks what the app does not: ${turn.open_questions[0].text}`);
          if (!answer) return { id, skipped: true };
          return kind === 'weight' && answer.weight != null && peaks.has(id) ? { ...answer, weightEnd: answer.weight + 20 } : answer;
        });
        const out = answerBoard(deserializeBoard(serializeBoard(state)), [], who, cards);
        assert.deepEqual(out.not_understood, []);
        state = out.state;
      }
      const { totals } = finishBoard(state, who, { userId: 'u1', date: new Date() });
      assert.deepEqual(totals.breakdownFromResults, app);
    } catch (error) {
      wrong.push(`${name}: ${(error as Error).message.split('\n').slice(0, 12).join(' / ')}`);
    }
  }
  assert.deepEqual(wrong, []);
});

test('saving refuses while Wodi still has a question', () => {
  const state = startBoard(board, athlete);
  assert.throws(() => finishBoard(state, athlete, { userId: 'u1', date: new Date() }), BoardNotFinished);
});

test('a sentence Wodi cannot read lands through the value ChatGPT read from it', () => {
  const state = startBoard(board, athlete);
  const question = boardTurn(state, athlete).open_questions[0];
  const slot = question.slots[0];
  const out = answerBoard(state, [{ slot_id: slot.slot_id, text: 'I went 90 then worked up to 120 on the deadlifts', weight: 90, weight_end: 120, unit: 'kg' }], athlete);
  assert.deepEqual(out.not_understood, []);
  assert.equal(out.understood.length, 1);
  // An option that isn't one of Wodi's is just words: read like any other answer, not dropped.
  const offList = answerBoard(state, [{ slot_id: slot.slot_id, option: '90 to 120' }], athlete);
  assert.deepEqual(offList.not_understood, []);
});

test('an answer Wodi cannot read is said back, never guessed', () => {
  const state = startBoard(board, athlete);
  const question = boardTurn(state, athlete).open_questions[0];
  const out = answerBoard(state, [{ slot_id: question.slots[0].slot_id, text: 'it was pretty heavy honestly' }], athlete);
  assert.equal(out.not_understood.length, 1);
  assert.equal(out.state, state);
  const unknown = answerBoard(state, [{ slot_id: 'made-up', text: '45' }], athlete);
  assert.equal(unknown.not_understood.length, 1);
});

test('typed in the chat: ChatGPT gets every open question at once, and one message answers them all', () => {
  const state = startBoard(board, athlete);
  const turn = boardTurn(state, athlete);
  assert.ok(turn.open_questions.length >= 2, 'more than one question is open');
  assert.equal(turn.open_questions.length, turn.questions.length, 'the same questions the card shows');
  turn.open_questions.forEach((q, i) => assert.ok(q.text.startsWith(turn.questions[i].text), q.text));
  // The published plugin relays question.text, one question at a time: that one text is all of them.
  turn.open_questions.forEach((q, i) => assert.ok(turn.question?.text.includes(`${i + 1}. ${q.text}`), q.text));
  const out = answerBoard(state, turn.open_questions.flatMap((q) => q.slots.map(answerFor)), athlete);
  assert.deepEqual(out.not_understood, []);
  assert.ok(boardTurn(out.state, athlete).done, 'one message was enough');
});

test('a lift done in sets is asked for its start and peak, as the card asks it, and both are saved', () => {
  let lifts = 0;
  for (const [name, reading] of readings) {
    const turn = boardTurn(startBoard(reading, athlete), athlete);
    turn.questions.forEach((q, i) => {
      const peaks = new Set((q.panel?.groups ?? []).flatMap((g) => g.fields).filter((f) => f.field === 'weightEnd').map((f) => f.slotId));
      lifts += peaks.size;
      const asked = turn.open_questions[i];
      assert.equal(/start → peak/.test(asked.text), peaks.size > 0, `${name}: ${asked.text}`);
      asked.slots.forEach((s) => assert.equal(s.start_and_peak === true, peaks.has(s.slot_id), `${name}: ${s.about}`));
    });
  }
  assert.ok(lifts > 20, `only ${lifts} lifts checked`);

  const squat = readings.get('board-squat-empty-bar-then-e3m-buyin-21-15-9')!;
  const state = startBoard(squat, athlete);
  const slot = boardTurn(state, athlete).open_questions.flatMap((q) => q.slots).find((s) => s.start_and_peak)!;
  const out = answerBoard(state, [{ slot_id: slot.slot_id, text: '70 to 100' }], athlete);
  assert.deepEqual(out.not_understood, []);
  assert.match(out.understood.join(), /70.*100/);
});

test('a question that needs several answers names each one', () => {
  const text = boardTurn(startBoard(readings.get('board-hyrox-sim')!, athlete), athlete).question!.text;
  for (const name of ['Time', 'Sled Push', 'Wall Ball']) assert.ok(text.includes(name), text);
});

test('an offered option is understood on any open question, not only the first', () => {
  let checked = 0;
  for (const [name, reading] of readings) {
    const state = startBoard(reading, athlete);
    const turn = boardTurn(state, athlete);
    turn.questions.forEach((q, i) => {
      const chip = i > 0 && q.slotIds.length === 1 ? q.chips.find((c) => !c.then && c.answers.some((a) => a.id === q.slotIds[0])) : undefined;
      if (!chip) return;
      checked += 1;
      const out = answerBoard(state, [{ slot_id: q.slotIds[0], option: chip.label }], athlete);
      assert.deepEqual(out.not_understood, [], `${name}: "${chip.label}" to "${q.text}"`);
      const tapped = answerBoard(state, [], athlete, chip.answers.filter((a) => a.id === q.slotIds[0]));
      assert.deepEqual(JSON.parse(serializeBoard(out.state)), JSON.parse(serializeBoard(tapped.state)), `${name}: typed is not the tap`);
    });
  }
  assert.ok(checked > 5, `only ${checked} options checked`);
});
