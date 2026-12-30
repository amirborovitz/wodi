import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeAll } from 'vitest';
import type { ParsedWorkout, Workout } from './types';
import { initStoryResults, type StoryExerciseResult } from './components/logging/story/types';
import { boardResults } from './components/tellWodi/boardResults';
import { openSlots, applyAnswer, nextQuestion, panelAnswer, EMPTY_ANSWER, type ChatSlot, type SlotAnswer } from './components/tellWodi/chatQuestions';
import { ATHLETE, asWritten, logAsWritten, savedAsWrittenTotals } from '../scripts/lib/asWritten';
import { describeBoardToPoster } from '../scripts/lib/boardToPoster';
import { buildSavedWorkoutTotals, sessionPartnerScope } from './services/savedWorkout';
import { reopenLogged } from './services/loggedRecord';
import { removeUndefined } from './utils/firestoreUtils';
import { recipeIndex } from './services/recipe/totals';
import { toMetres } from './utils/distanceUnits';

/**
 * WHAT THE ATHLETE ENDS UP SEEING — every corpus board, logged through the chat and saved.
 *
 * The parse corpus checks how a board is READ. It passed on a typed VOLT board whose save then
 * stored 1,800 m of bike where the athlete rode 7,200 (2026-10-11): the bug lived after the
 * reading. This plays the athlete instead — the app's own parse, its own chat seeding and
 * questions, its own save (buildSavedWorkoutTotals, the function AddWorkoutScreen calls) — and
 * checks the stored totals, which are what the poster, the stats and EP read.
 *
 * Each fixed-work board carries `expectSaved`: what an athlete who did it AS WRITTEN must end up
 * with — every total traced to the board (4 sets × 1,800 m = 7,200 m; 10/10 per side × 3 sets =
 * 60). Not the parse-time calculator's numbers: it disagrees with the save in places, and where
 * they disagree the board decides. AMRAPs and max tests are skipped — there the score IS the work.
 */

const FIXED_WORK_KINDS = new Set<StoryExerciseResult['kind']>(['score_time', 'intervals', 'load', 'reps']);

/** Every fixed-work part's stored totals, keyed "part:Movement:field" — what expectSaved holds. */
function savedAsWritten(parsed: ParsedWorkout): Record<string, number> {
  const results = logAsWritten(parsed);
  const saved = savedAsWrittenTotals(parsed, results);
  const out: Record<string, number> = {};
  results.forEach((result, part) => {
    if (!FIXED_WORK_KINDS.has(result.kind)) return;
    for (const row of saved.movements.filter((m) => m.exerciseIndex === part)) {
      for (const field of ['totalReps', 'totalDistance', 'totalCalories'] as const) {
        if ((row[field] ?? 0) > 0) out[`${part}:${row.name}:${field}`] = Math.round(row[field]!);
      }
    }
  });
  return out;
}

/** Numbers the AI read that the poster drops today — see the poster check below. Only shrinks. */
const POSTER_DROPS_KNOWN = [
  'board-amrap-cal-row-gendered — part 1 Row: 12 not on its line',
  'board-e2mom-complex — part 1 Power Clean: 1 not on its line',
  'board-e2mom-complex — part 1 Front Squat: 1 not on its line',
  'board-e2mom-complex — part 1 Split Jerk: 1 not on its line',
  'board-five-three-one-and-metcon — part 1 Front Squat: 5 not on its line',
  'board-five-three-one-and-metcon — part 1 Front Squat: 3 not on its line',
  'board-five-three-one-and-metcon — part 1 Front Squat: 1 not on its line',
  'board-team-of-5-30rft-6-each — part 3 Echo Bike: 8 not on its line',
  'board-tempo-strength — part 1 Strict Press: 6 not on its line',
  'pair-paced-amrap — part 1 Front Squat: 3 not on its line',
  'thrust-interval-amrap-run-buyin — part 1 Back Squat: 3 not on its line',
  // New boards of 29 Dec 2026: the numbers are on the page, in the set line or the heading above the rows
  // ([2-4-6-8-10…]) — except the tabata hold's 20 seconds.
  'board-bench-fixed-loads — part 1 Bench Press: 10 not on its line',
  'board-bench-fixed-loads — part 1 Bench Press: 4 not on its line',
  'board-bench-fixed-loads — part 1 Bench Press: 6 not on its line',
  'board-bench-fixed-loads — part 1 Bench Press: 8 not on its line',
  'board-hebrew-mixed — part 1 Back Squat: 5 not on its line',
  'board-ladder-up-down — part 1 Bar Facing Burpee: 10 not on its line',
  'board-ladder-up-down — part 1 Bar Facing Burpee: 4 not on its line',
  'board-ladder-up-down — part 1 Bar Facing Burpee: 6 not on its line',
  'board-ladder-up-down — part 1 Bar Facing Burpee: 8 not on its line',
  'board-ladder-up-down — part 1 Thruster: 10 not on its line',
  'board-ladder-up-down — part 1 Thruster: 4 not on its line',
  'board-ladder-up-down — part 1 Thruster: 6 not on its line',
  'board-ladder-up-down — part 1 Thruster: 8 not on its line',
  'board-tabata-mix — part 1 Hollow Hold: 20 not on its line',
  // "12/9 Cal Bike" prints the athlete's own side of the pair (12) in a round read as one block.
  'board-emom-odd-even-max — part 1 Bike: 9 not on its line',
];

interface CorpusBoard {
  name: string;
  parsed: ParsedWorkout;
  expectSaved?: Record<string, number>;
}

describe('what the athlete ends up seeing — every corpus board, logged and saved', () => {
  const boards: CorpusBoard[] = [];

  beforeAll(async () => {
    // The corpus replays recorded AI answers; no request leaves the machine.
    process.env.OPENAI_API_KEY ??= 'replay-only';
    const { installReplay, restoreOpenAI } = await import('../scripts/aiReplay');
    const { parseWorkoutSession } = await import('./services/openai');
    const quiet = { info: console.info, warn: console.warn, log: console.log, table: console.table };
    console.info = () => {}; console.warn = () => {}; console.log = () => {}; console.table = () => {};
    try {
      const dir = path.resolve('fixtures/wods');
      for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
        const fixture = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8').replace(/^﻿/, ''));
        installReplay(fixture.aiResponses);
        try {
          boards.push({ name: fixture.name, parsed: await parseWorkoutSession(fixture.rawText), expectSaved: fixture.expectSaved });
        } finally {
          restoreOpenAI();
        }
      }
    } finally {
      Object.assign(console, quiet);
    }
  }, 300_000);

  it.runIf(!!process.env.SAVE_DUMP)('dumps what is saved today (to seed a new board\'s expectSaved)', () => {
    const dump: Record<string, Record<string, number>> = {};
    for (const { name, parsed } of boards) {
      const saved = savedAsWritten(parsed);
      if (Object.keys(saved).length > 0) dump[name] = saved;
    }
    fs.writeFileSync(process.env.SAVE_DUMP!, JSON.stringify(dump, null, 1));
  });

  it('stores what the board says, for an athlete who did it as written', () => {
    expect(boards.length).toBeGreaterThan(40);
    const wrong: string[] = [];
    for (const { name, parsed, expectSaved } of boards) {
      const saved = savedAsWritten(parsed);
      if (!expectSaved) {
        // A fixed-work board must say what it stores — otherwise it isn't being checked at all.
        if (Object.keys(saved).length > 0) wrong.push(`${name}: has fixed work but no expectSaved`);
        continue;
      }
      for (const key of new Set([...Object.keys(expectSaved), ...Object.keys(saved)])) {
        if (expectSaved[key] !== saved[key]) {
          wrong.push(`${name} — ${key}: the board says ${expectSaved[key] ?? 'nothing'}, saved ${saved[key] ?? 'nothing'}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  // THE AI'S OWN ARITHMETIC IS THE CHECK ON THE APP'S. The AI states every total of every board
  // when it reads it ("Echo Bike: 36+29+24+19 men = 108"); an athlete who did the board as written
  // must end up saved with exactly those. No number here is written by hand, so a new board is
  // checked the day it joins the corpus. 6 Dec 2026: the AI said 108, the app saved 144 — nothing
  // compared the two.
  it('saves, for an athlete who did it as written, exactly the totals the AI stated', () => {
    const FIELD = { reps: 'totalReps', calories: 'totalCalories', distance: 'totalDistance' } as const;
    const wrong: string[] = [];
    for (const { name, parsed } of boards) {
      const results = logAsWritten(parsed);
      const saved = savedAsWrittenTotals(parsed, results);
      results.forEach((result, part) => {
        const recipe = parsed.exercises[part]?.recipe;
        if (!recipe || !FIXED_WORK_KINDS.has(result.kind)) return;
        const rows = saved.movements.filter((m) => m.exerciseIndex === part);
        for (const total of recipe.totals) {
          if (total.dependsOnAthlete || !(total.kind in FIELD)) continue;
          const stated = total.value ?? (ATHLETE.sex === 'male' ? total.men ?? total.women : total.women ?? total.men);
          if (stated == null) continue;
          const row = rows.find((m) => m.name.toLowerCase() === total.movement.toLowerCase());
          // The board's other option (Toes to Bar / V-up): only the side done is saved.
          if (!row) continue;
          const got = Math.round(row[FIELD[total.kind as keyof typeof FIELD]] ?? 0);
          // The AI states a distance in the board's own unit ("2 miles"); the save keeps metres.
          const unit = [...recipeIndex(recipe).movements.values()].find((m) => m.name.toLowerCase() === total.movement.toLowerCase())?.distanceUnit ?? 'm';
          const want = Math.round(total.kind === 'distance' ? toMetres(stated, unit) : stated);
          if (got !== want) wrong.push(`${name} — part ${part + 1} ${total.movement}: AI said ${stated} ${total.kind} (${total.how}), saved ${got}`);
        }
      });
    }
    expect(wrong).toEqual([]);
  });

  // EVERY NUMBER THE AI READ OFF THE BOARD IS ON THE POSTER. The poster's lines are built from the
  // app's own copy of the workout, not from the AI's reading; a number that copy has no place for
  // (a women/men calorie pair that changes round to round) was dropped without a word — 6 Dec 2026,
  // the bike's 36-29-24-19 never reached the poster. Every movement's own number, on its own line.
  it('puts every amount the AI read on the poster, on that movement\'s line', () => {
    const missing: string[] = [];
    const stems = (name: string): string[] => name.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 3).map((w) => w.slice(0, 4));
    for (const { name, parsed } of boards) {
      const lines = describeBoardToPoster(parsed);
      const poster = lines.slice(lines.indexOf('  POSTER') + 1);
      const pageStarts = poster.map((l, i) => (l.startsWith('  page ') ? i : -1)).filter((i) => i >= 0);
      const pageOf = (part: number): string[] => (pageStarts.length === 1
        ? poster
        : poster.slice(pageStarts[part] ?? poster.length, pageStarts[part + 1] ?? poster.length));
      parsed.exercises.forEach((exercise, part) => {
        if (!exercise.recipe) return;
        const page = pageOf(part).map((l) => l.toLowerCase());
        for (const movement of recipeIndex(exercise.recipe).movements.values()) {
          const numbers = [movement.amount.value, movement.amount.women, movement.amount.men]
            .filter((n): n is number => n != null && n > 0);
          if (numbers.length === 0) continue;
          const words = stems(movement.name);
          const own = page.filter((l) => words.some((w) => l.includes(w)));
          for (const n of numbers) {
            const token = new RegExp(`(^|[^0-9.])${String(n).replace('.', '\\.')}([^0-9.]|$)`);
            if (!own.some((l) => token.test(l))) missing.push(`${name} — part ${part + 1} ${movement.name}: ${n} not on its line`);
          }
        }
      });
    }
    // Known today (6 Dec 2026) — the poster's builders read the app's copy, not the AI's reading
    // (open: one amount function read from the recipe). A NEW drop fails; a fixed one must leave
    // this list, so it can only shrink.
    expect([...new Set(missing)].sort()).toEqual([...POSTER_DROPS_KNOWN].sort());
  });

  // WHAT THE CHAT ASKS, board by board, frozen in a file a person can read. A rule change that
  // alters any board's questions shows up here as a diff — the max-dips board asked "Max set:
  // reps @ weight" on the good mornings for days before anyone saw it (2026-10-21). Update with
  // `npx vitest run src/corpusSave.test.ts -u` and say in the commit why each board changed.
  it('asks every board the questions frozen in chat-decisions.txt', async () => {
    const lines: string[] = [];
    for (const { name, parsed } of boards) {
      lines.push(name);
      const cards: string[] = [];
      const results = logAsWritten(parsed, (text, card) => cards.push(card ? `${text} [${card}]` : text));
      results.forEach((r) => {
        const how = r.skipped ? 'skipped' : r.kind;
        lines.push(`  part ${r.exerciseIndex + 1} · ${r.exercise.name} · ${how}`);
      });
      cards.forEach((text) => lines.push(`    asks: ${text}`));
      if (cards.length === 0) lines.push('    asks nothing');
      lines.push('');
    }
    await expect(lines.join('\n')).toMatchFileSnapshot('../fixtures/chat-decisions.txt');
  });

  // 29 Dec 2026: squats from 50% to 85% took one weight. The card asked for a start and a finish only
  // when the PART counted several sets and ran on no clock — and a lift in pieces counts one.
  it('a lift done over several sets takes a start and a finish, whatever its clock or its pieces', () => {
    const cardsOf = (board: string): string => {
      const cards: string[] = [];
      logAsWritten(boards.find(({ name }) => name === board)!.parsed, (_, card) => { if (card) cards.push(card); });
      return cards.join('; ');
    };
    const setsOfLift: [string, string][] = [
      ['board-skill-squat-percent-sets-then-21-15-9', 'Back Squat'],
      ['board-squat-empty-bar-then-e3m-buyin-21-15-9', 'Back Squat'],
      ['board-squat-ramp-sets-then-working-sets', 'Back Squat'],
      ['board-wendler-531-plus', 'Deadlift'],
      ['board-press-warmup-bar-build', 'Strict Press'],
      ['thrust-interval-amrap-run-buyin', 'Back Squat'],
    ];
    for (const [board, lift] of setsOfLift) expect(cardsOf(board), board).toContain(`${lift}: start → peak`);
    // Each question is about its own sets: the heavy single is one, the sets after it climb.
    expect(cardsOf('board-strength-build-heavy-single')).toBe('Back Squat: weight; Back Squat: start → peak');
    expect(cardsOf('board-deadlift-top-set-backoff')).toBe('Deadlift: weight; Deadlift: start → peak');
    // One set, or one load carried through a metcon, is one weight.
    for (const board of ['board-emom-4-stations', 'plain-for-time-control', 'board-max-cj-window', 'board-ascending-ladder-amrap']) {
      expect(cardsOf(board), board).not.toContain('peak');
    }
  });

  it('a start and a finish land on the first and last set they are about, once', () => {
    const kg = (board: string): (number | undefined)[] => {
      const { parsed } = boards.find(({ name }) => name === board)!;
      const saved = buildSavedWorkoutTotals(parsed, logAsWritten(parsed), sessionPartnerScope(parsed).partnerFactor, ATHLETE.sex);
      return saved.exercises[0].sets.map((s) => s.weight);
    };
    const none = undefined;
    // The empty bar has no weight; the six squats after it climb.
    expect(kg('board-skill-squat-percent-sets-then-21-15-9')).toEqual([none, 50, none, none, none, none, 70]);
    // One answer about every stretch climbs across all of them, not again inside each.
    expect(kg('board-press-warmup-bar-build')).toEqual([50, none, none, none, none, none, none, 70]);
  });

  // 30 Dec 2026: "Monday Dec. 28, 2026" was filed on the 30th. The AI names the day (these are its own
  // answers, read live); a board that names none has none, and is filed under the day it was saved.
  it('knows the day of every board that says one, and invents none', () => {
    const days = Object.fromEntries(boards.filter(({ parsed }) => parsed.sourceDate).map(({ name, parsed }) => [name, parsed.sourceDate]));
    expect(days).toEqual({
      'board-dead-heat-nested-intervals': '2026-11-19',
      'board-partner-amrap-tuck-holds': '2026-12-24',
      'board-partner-criptmas-tuck-holds': '2026-12-24',
      'board-squat-empty-bar-then-e3m-buyin-21-15-9': '2026-12-28',
      'palindrome-partner-chipper': '2026-07-31',
      'rx-alternative-ring-row': '2026-09-15',
      'station-emom-flutter-kick-time': '2026-10-21',
      'thrust-interval-amrap-run-buyin': '2026-10-02',
    });
  });

  // BOARD → SAVE → POSTER, every board, frozen in a file a person can read. The checks above pin
  // totals; a board can keep every total and still be saved as the wrong thing — "Deadlift 5 sets
  // [5-4-3-2-2]" with front raises in between was stored as five separate deadlifts and postered
  // as five "2 Deadlift" rows (2026-11-25). Any change to what a board BECOMES shows here as a
  // diff. Update with `npx vitest run src/corpusSave.test.ts -u` and say in the commit why.
  it('turns every board into the save and poster frozen in board-to-poster.txt', async () => {
    const lines: string[] = [];
    for (const { name, parsed } of boards) lines.push(name, ...describeBoardToPoster(parsed), '');
    await expect(lines.join('\n')).toMatchFileSnapshot('../fixtures/board-to-poster.txt');
  });

  // EVERY QUESTION THE AI ASKS REACHES THE ATHLETE, as its own kind of card. The chat's rules once
  // re-decided them: a ladder_rung asked as "how many rounds?" because a run after each round
  // didn't climb (5 Dec 2026), "twin dumbbells or kettlebells?" dropped because the two names
  // share a family. What the AI asks is never overruled by a rule of ours.
  it('asks every question the AI asked, as the card for that kind of answer', () => {
    const CARDS: Record<string, string[]> = {
      time: ['time'], rounds_reps: ['rounds'], ladder_rung: ['ladder'], count: ['reps', 'count', 'maxset'],
      weight: ['weight'], max_set: ['maxset'], distance: ['distance', 'count'], hold: ['duration'],
      choice: ['choice'], times: ['times', 'score'], free: ['score'], structure: ['structure'],
    };
    const dropped: string[] = [];
    for (const { name, parsed } of boards) {
      const seen: ChatSlot[] = [];
      const results = logAsWritten(parsed, undefined, (slot) => { seen.push(slot); return asWritten(slot); });
      for (const r of results) {
        for (const ask of r.exercise.asks ?? []) {
          if (ask.optional) continue;
          // A weight asked of a movement the same reading gives no load ("4 Chin-up @0-1 RIR"):
          // the row has no weight to keep, so there is no card for it.
          const covered = (r.movementResults ?? []).filter((mr) => ask.covers.includes(mr.movement.name));
          if (ask.type === 'weight' && covered.length > 0 && covered.every((mr) => mr.kind !== 'load')) continue;
          const cards = seen.filter((s) => s.exerciseIndex === r.exerciseIndex && CARDS[ask.type].includes(s.kind));
          // A name the ask covers may be the other side of a row's either/or ("singles" on the
          // double-under row): the card for that row is its card, as the chat itself reads it.
          const rowName = (c: string): string => (r.movementResults ?? [])
            .find((mr) => mr.movement.alternative?.name.toLowerCase() === c.toLowerCase())?.movement.name ?? c;
          const named = ask.covers.length === 0 || cards.some((s) => !s.movementNames
            || s.movementNames.some((n) => ask.covers.some((c) => [c, rowName(c)].some((x) => x.toLowerCase() === n.toLowerCase()))));
          if (cards.length === 0 || !named) dropped.push(`${name} · part ${r.exerciseIndex + 1} · ${ask.type}: "${ask.question}"`);
        }
      }
    }
    expect(dropped).toEqual([]);
  });

  // Every other check answers an either/or with the board's first side. 30 Dec 2026: toes over hips
  // picked on a 21-15-9 was saved as 21 of them and 24 toes to bar.
  it('the other option, once picked, is what every round of it is saved as', () => {
    const left: string[] = [];
    let picks = 0;
    for (const { name, parsed } of boards) {
      const picked: ChatSlot[] = [];
      const results = logAsWritten(parsed, undefined, (slot) => {
        if (slot.kind !== 'choice' || !slot.options?.[1]) return asWritten(slot);
        picked.push(slot);
        return { ...asWritten(slot)!, choice: slot.options[1] };
      });
      picks += picked.length;
      const written = savedAsWrittenTotals(parsed).movements;
      const saved = savedAsWrittenTotals(parsed, results).movements;
      for (const slot of picked) {
        const [board, other] = slot.options!;
        const of = (rows: typeof saved, n: string): (typeof saved)[number] | undefined => rows
          .find((m) => m.exerciseIndex === slot.exerciseIndex && m.name.toLowerCase() === n.toLowerCase());
        if (of(written, board) && of(saved, board)) {
          left.push(`${name}: picked ${other}, still saved ${of(saved, board)!.totalReps} ${board}`);
        }
      }
    }
    expect(picks).toBeGreaterThan(8);
    expect(left).toEqual([]);
  });

  it('an edit reopens exactly what was logged, and saving it untouched changes nothing', () => {
    // Every board, every kind — AMRAPs and max tests too: the round trip isn't about the totals
    // being right, it's about an edit never turning one log into a different one.
    const drifted: string[] = [];
    let largest = 0;
    for (const { name, parsed } of boards) {
      const answers = logAsWritten(parsed);
      const { partnerFactor } = sessionPartnerScope(parsed);
      const first = buildSavedWorkoutTotals(parsed, answers, partnerFactor, ATHLETE.sex);
      largest = Math.max(largest, first.loggedJson.length);

      // Stored as Firestore stores it: undefined dropped, a fresh copy read back.
      const stored = structuredClone(removeUndefined({
        id: 'w', userId: 't', title: parsed.title ?? 'W', type: parsed.type, status: 'completed',
        date: new Date('2026-10-12'), exercises: first.exercises, workloadBreakdown: first.breakdownFromResults,
        loggedJson: first.loggedJson,
      })) as unknown as Workout;
      const reopened = reopenLogged(stored, 'male');
      if (JSON.stringify(reopened.results) !== JSON.stringify(answers)) drifted.push(`${name}: the answers reopened differently`);
      if (JSON.stringify(reopened.parsed) !== JSON.stringify(parsed)) drifted.push(`${name}: the board reopened differently`);

      const again = buildSavedWorkoutTotals(reopened.parsed, reopened.results, partnerFactor, ATHLETE.sex);
      if (JSON.stringify(again.exercises) !== JSON.stringify(first.exercises)) drifted.push(`${name}: re-save changed the sets`);
      if (JSON.stringify(again.breakdownFromResults) !== JSON.stringify(first.breakdownFromResults)) drifted.push(`${name}: re-save changed the totals`);
    }
    expect(drifted).toEqual([]);
    // A Firestore doc holds 1 MiB; the record must stay a small part of it.
    expect(largest).toBeLessThan(200_000);
  });

  // ─── Every shape the old screen logged, logged in the chat ─────────────────────────
  // Until 2026-10-22 the chat handed four of these boards to the standard screen ("easier to
  // fill in yourself"). Each test plays the chat with real answers and reads what the SAVE holds.

  /** The chat, played with the given answers by slot kind; anything else as written. */
  const play = (name: string, answers: Partial<Record<ChatSlot['kind'], (slot: ChatSlot) => Partial<SlotAnswer>>>) => {
    const board = boards.find((b) => b.name === name);
    if (!board) throw new Error(`no corpus board ${name}`);
    const cards: string[] = [];
    const results = logAsWritten(board.parsed, (text) => cards.push(text), (slot) => {
      const given = answers[slot.kind];
      return given ? { id: slot.id, ...EMPTY_ANSWER, ...given(slot) } : asWritten(slot);
    });
    const saved = buildSavedWorkoutTotals(board.parsed, results, sessionPartnerScope(board.parsed).partnerFactor, ATHLETE.sex);
    const row = (movement: string) => saved.breakdownFromResults.movements.find((m) => m.name === movement);
    return { results, cards, saved, row };
  };

  it('work done for time is never counted: flutter kicks fill their 50 s window, no box', () => {
    // Owner board 2026-10-21: "5. Flutter Kick" in an EMOM 50:10 — nobody counts flutter kicks.
    const counted: string[] = [];
    const { row } = play('station-emom-flutter-kick-time', {
      count: (slot) => {
        counted.push(...(slot.movementNames ?? []));
        return { count: 12 };
      },
    });
    expect(counted).toContain('Echo Bike');
    expect(counted).not.toContain('Flutter Kick');
    expect(row('Flutter Kick')?.totalReps ?? 0).toBe(0);
  });

  it('a swap typed on the station card, off the board\'s own either/or, lands as said', () => {
    // "Did crossovers instead of the double unders, about 25 each round" — the reader answers the
    // station's swap question, with or without the number on its count. Either way: 4 × 25.
    const board = boards.find((b) => b.name === 'station-emom-flutter-kick-time')!;
    const said: Array<Array<Partial<SlotAnswer> & { kind: ChatSlot['kind'] }>> = [
      [{ kind: 'swap', swapTo: 'Crossover', swapAmount: 25, swapUnit: 'reps' }],
      [{ kind: 'swap', swapTo: 'Crossover' }, { kind: 'count', count: 25 }],
      [{ kind: 'count', count: 25 }, { kind: 'swap', swapTo: 'Crossover' }],
    ];
    for (const answers of said) {
      // The card logged with the double-unders box left for the sentence…
      let results = logAsWritten(board.parsed, undefined, (slot) => (
        slot.kind === 'count' && slot.movementNames?.[0] === 'Double Under' ? null : asWritten(slot)
      ));
      // …and the sentence, read: every answer it carries, in the reader's order.
      const slots = openSlots(results, new Set());
      for (const { kind, ...fields } of answers) {
        const slot = slots.find((s) => s.kind === kind && s.movementNames?.[0] === 'Double Under' && s.exerciseIndex === 1)!;
        expect(slot, `${kind} slot for Double Under`).toBeDefined();
        results = applyAnswer(results, slot, { id: slot.id, ...EMPTY_ANSWER, ...fields }).results;
      }
      const rows = buildSavedWorkoutTotals(board.parsed, results, sessionPartnerScope(board.parsed).partnerFactor, ATHLETE.sex).breakdownFromResults.movements;
      expect(rows.find((m) => m.name === 'Crossover')?.totalReps, JSON.stringify(answers)).toBe(100);
      expect(rows.find((m) => m.name === 'Double Under')).toBeUndefined();
      // Nothing to convert on a "max" station — the number is the crossovers' own.
      expect(openSlots(results, new Set()).some((s) => s.asked && s.kind === 'amount')).toBe(false);
    }
  });

  it('a max-reps score typed in the chat reaches the save (it was saved as zero)', () => {
    // "Every 3:00 x 5: 400m run, max push-ups. Score = total push-ups."
    const { row, results } = play('board-every-3-max-pushups', { reps: () => ({ count: 87 }) });
    expect(results[0].maxReps).toBe(87);
    expect(row('Push-up')?.totalReps).toBe(87);
  });

  it('"about 15 each round" is fifteen in every window', () => {
    const { row } = play('board-every-3-max-pushups', { reps: () => ({ count: 15, perInterval: true }) });
    expect(row('Push-up')?.totalReps).toBe(75);
  });

  it('a station EMOM asks every station on one card and saves each one', () => {
    // EMOM (50:10) x 25 min, five stations, every one "max" — five visits each.
    const { cards, row } = play('bare-movement-station-emom', { count: () => ({ count: 12 }) });
    expect(cards).toContain('How many at each one, each round? And the weight?');
    expect(row('Echo Bike')?.totalCalories).toBe(60);
    for (const station of ['Bar Muscle-up', 'Box Jump', 'Renegade Row', 'Burpee']) {
      expect(row(station)?.totalReps).toBe(60);
    }
  });

  it('each station of a station EMOM offers its likely numbers on the pad, one tap each', () => {
    const board = boards.find((b) => b.name === 'bare-movement-station-emom')!;
    const results = boardResults(board.parsed, ATHLETE);
    // The station counts' own card (the board asks its weights and choices around it).
    const q = nextQuestion(openSlots(results, new Set()).filter((s) => s.kind === 'count'), results);
    const quick = new Map(q?.panel?.groups.map((g) => [g.title, g.quick.map((c) => c.label)]) ?? []);
    expect(quick.get('Echo Bike')).toEqual(['10', '12', '15', '18']);
    expect(quick.get('Burpee')).toEqual(['8', '10', '12', '15']);
  });

  it('a station with the board\'s either/or picks its side on the station card', () => {
    // "Bar Muscle-up / Pull-up" is one of the five stations: picked on the card, beside its count.
    const board = boards.find((b) => b.name === 'bare-movement-station-emom')!;
    let results = boardResults(board.parsed, ATHLETE);
    const closed = new Set<string>();
    let card = null as ReturnType<typeof nextQuestion>;
    for (let guard = 0; guard < 20; guard += 1) {
      const slots = openSlots(results, closed);
      const question = nextQuestion(slots, results);
      if (!question) break;
      if (question.panel?.groups.some((g) => g.choice)) {
        card = question;
        const group = question.panel.groups.find((g) => g.choice)!;
        const values = Object.fromEntries(question.panel.groups.map((g) => [`${g.fields[0].slotId}:count`, 10]));
        const { label, answers } = panelAnswer(question.panel, values, new Set(), { [group.choice!.slotId]: group.choice!.options[1] });
        expect(label).toContain('Pull-up 10 reps');
        // Every station named in the reply, a box left empty said as empty, the pick kept even
        // with no number — the reply is what stays of the card when the chat is reopened.
        const echo = question.panel.groups.find((g) => g.title === 'Echo Bike')!;
        const sparse = panelAnswer(question.panel, { [`${echo.fields[0].slotId}:count`]: 12 }, new Set(), { [group.choice!.slotId]: group.choice!.options[1] });
        expect(sparse.label).toContain('Echo Bike 12 cal');
        expect(sparse.label).toContain('Pull-up —');
        expect(panelAnswer(question.panel, {}, new Set(), { [group.choice!.slotId]: group.choice!.options[1] }).label).toContain('Pull-up —');
        for (const a of answers) {
          const slot = slots.find((s) => s.id === a.id)!;
          results = applyAnswer(results, slot, a).results;
          closed.add(a.id);
        }
        break;
      }
      question.slotIds.forEach((id) => closed.add(id));
    }
    expect(card?.panel?.groups.find((g) => g.choice)?.choice?.labels).toEqual(['Bar Muscle-up', 'Pull-up']);
    // The choice is answered on the card — never asked again on its own.
    expect(openSlots(results, closed).some((s) => s.asked && s.kind === 'choice')).toBe(false);
    // The board wrote no number for the station, so there's nothing to convert: the count typed
    // beside the pick IS the pull-ups — never "how many Pull-up for each Bar Muscle-up?".
    expect(openSlots(results, closed).some((s) => s.asked && s.kind === 'amount')).toBe(false);
    const rows = buildSavedWorkoutTotals(board.parsed, results, sessionPartnerScope(board.parsed).partnerFactor, ATHLETE.sex).breakdownFromResults.movements;
    expect(rows.find((m) => m.name === 'Pull-up')?.totalReps).toBe(50);
    expect(rows.find((m) => m.name === 'Bar Muscle-up')).toBeUndefined();
  });

  it('a ladder AMRAP is the rung finished, then how far into the next', () => {
    const { results, cards } = play('board-ascending-ladder-amrap', {
      ladder: (slot) => ({ count: slot.rungs![3] }),
      partial: (slot) => ({ moves: [slot.options![0]] }),
    });
    expect(cards[0]).toBe('Which level did you finish?');
    expect(results[0].ladderStep).toBe(4);
    expect(results[0].partialMovements).toHaveLength(1);
  });

  it('a cardio piece scored in calories asks calories, and saves them', () => {
    // "30 min Zone 2, Bike or Row" — the AI reads it as max calories, so the question is calories.
    const { cards, row } = play('board-zone2-bike', { count: () => ({ count: 310 }) });
    expect(cards).toContain('How many calories on the Bike in total?');
    expect(cards.some((text) => text.startsWith('How far'))).toBe(false);
    expect(row('Bike')?.totalCalories).toBe(310);
  });

  it('two separately scored AMRAPs are asked by name and saved as two scores', () => {
    let next = 6;
    const { results, cards } = play('board-two-scored-metcons', { rounds: () => ({ count: next-- }) });
    expect(cards.filter((text) => text.startsWith('How many rounds'))).toEqual([
      'How many rounds did you get on BLOCK A?',
      'How many rounds did you get on BLOCK B?',
    ]);
    expect(results[0].blockScores?.filter(Boolean).map((b) => b!.value)).toEqual([6, 5]);
  });
});

describe('a typed log ("I did … 4 sets of 1800 echo bike …")', () => {
  // The owner's VOLT, 2026-10-11, exactly as parsed from the chat: the model labelled every
  // movement "entered as a total" — "I did" read as a report of totals. The board's own 1,800 m
  // was then taken for a total the athlete gave, and never multiplied by the 4 sets.
  const volt = {
    title: 'VOLT', type: 'for_time', format: 'for_time', scoreType: 'time',
    exercises: [{
      name: '4 Sets For Time', type: 'wod', loggingMode: 'for_time', prescription: '4 sets for time: 1800 Echo Bike, 15 Deadlifts, 10 Burpee to Pull-ups',
      suggestedSets: 4, rounds: 4,
      movements: [
        { name: 'Echo Bike', distance: 1800, unit: 'm', inputType: 'none', equipment: 'none', countingMode: 'per_round', scoreEntryMode: 'total' },
        { name: 'Deadlift', reps: 15, inputType: 'weight', equipment: 'barbell', countingMode: 'per_round', scoreEntryMode: 'total' },
        { name: 'Burpee to Pull-up', reps: 10, inputType: 'none', equipment: 'none', countingMode: 'per_round', scoreEntryMode: 'total' },
      ],
    }],
  } as unknown as ParsedWorkout;

  it('stores 7,200 m of bike — the board\'s 1,800 per set is not something the athlete typed', () => {
    expect(savedAsWritten(volt)).toEqual({
      '0:Echo Bike:totalDistance': 7200,
      '0:Deadlift:totalReps': 60,
      '0:Burpee to Pull-up:totalReps': 40,
    });
  });
});

describe('a single lift on a clock ("5 sets every 2:00: 3 push press", 45 → 50 kg)', () => {
  // GRIND, 2026-10-11. The reps per set live on the lift itself (the model's answer), not in a rep
  // scheme. The lift screen didn't read them there, so every set went to the save with no reps —
  // and the save collapsed them into ONE summary set with no weight. Totals stayed right, so a
  // totals-only check passed; the saved SETS, which the poster and the edit screen read, did not.
  const grind = {
    title: 'GRIND', type: 'strength', format: 'emom', scoreType: 'load',
    exercises: [{
      name: '5 Sets Every 2:00', type: 'strength', loggingMode: 'emom', prescription: '5 sets every 2 min: 3 Push Press',
      suggestedSets: 5,
      movements: [{ name: 'Push Press', reps: 3, inputType: 'weight', equipment: 'barbell', countingMode: 'per_round' }],
      asks: [{ type: 'weight', covers: ['Push Press'], optional: false, question: 'What weight did you use for the push press?' }],
    }],
  } as unknown as ParsedWorkout;

  it('saves five sets of 3, climbing 45 → 50 — and the totals agree', () => {
    let results = logAsWritten(grind);
    // The athlete's actual answer: 45 → 50, not the as-written default.
    const slot = openSlots(initStoryResults(grind, ['emom'], 'male', undefined, { blankAnswers: true, weightUnit: 'kg' }), new Set()).find((s) => s.kind === 'weight')!;
    results = applyAnswer(results, slot, { id: slot.id, ...EMPTY_ANSWER, weight: 45, weightEnd: 50 }).results;
    const saved = buildSavedWorkoutTotals(grind, results, 1);
    expect(saved.exercises[0].sets.map((s) => `${s.actualReps}@${s.weight ?? '-'}`)).toEqual(['3@45', '3@-', '3@-', '3@-', '3@50']);
    expect(saved.breakdownFromResults.movements[0]).toMatchObject({ totalReps: 15, weightProgression: [45, 50] });
  });
});
