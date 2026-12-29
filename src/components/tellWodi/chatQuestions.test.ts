import { describe, expect, it } from 'vitest';
import type { ParsedExercise, ParsedMovement } from '../../types';
import { createBlankResult, initStoryResults, type StoryExerciseResult } from '../logging/story/types';
import { toLegacyResult } from '../logging/story/legacyResult';
import { EMPTY_ANSWER, applyAnswer, carriedLoads, describeAnswer, nextQuestion, openSlots, panelAnswer, pickAnswer, readAnswerLocally, type SlotAnswer } from './chatQuestions';
import { weightRow } from '../../utils/stepGrid';
import { buildWorkloadBreakdownFromResults, type ExerciseResult } from '../../services/workloadFromResults';
import { buildSavedExercises } from '../../services/buildSavedExercises';
import type { ExerciseLoggingMode, ParsedWorkout, Workout } from '../../types';
import type { Ask, AskType } from '../../services/recipe/types';

/** What the AI would ask about a part — the chat asks exactly these. */
const ask = (type: AskType, covers: string[] = [], extra: Partial<Ask> = {}): Ask => ({ type, covers, optional: false, question: '', ...extra });
import { habitKey, swapHabits } from '../../services/wodiAgent/athleteHabits';
import { buildLastLoadMap, type LastLoad } from '../../utils/lastLoadHistory';

// The Ladder, 2026-09-22: 3 / 2 / 1 rounds of the same four movements, then 200 DU or 400 singles.
const rx = { male: 22.5, female: 15, unit: 'kg' as const };
const tier = (rounds: number, run: number, reps: number) => ({
  sectionType: 'rounds' as const,
  rounds,
  movements: [
    { name: 'Run', distance: run, inputType: 'distance', equipment: 'none', countingMode: 'per_round', scoreEntryMode: 'per_round' },
    { name: 'Alt Dumbbell Snatch', reps, rxWeights: rx, inputType: 'weight', equipment: 'dumbbell', implementCount: 1, countingMode: 'per_round' },
    { name: 'Weighted Alt Box Step-up', reps, rxWeights: rx, inputType: 'weight', equipment: 'dumbbell', implementCount: 1, countingMode: 'per_round' },
    { name: 'Toes to Bar', reps, inputType: 'none', equipment: 'none', countingMode: 'per_round' },
  ] as ParsedMovement[],
});
const cashOut = {
  name: 'Double Under', reps: 200, inputType: 'none', equipment: 'none', countingMode: 'once', role: 'cash_out',
  alternative: { name: 'Single Under', reps: 400 },
} as ParsedMovement;

const ladder = {
  name: '3-2-1 Rounds For Time',
  type: 'wod',
  loggingMode: 'for_time',
  asks: [ask('time'), ask('weight', ['Alt Dumbbell Snatch']), ask('weight', ['Weighted Alt Box Step-up']), ask('choice', ['Double Under'])],
  prescription: 'For time: 3 rounds, 2 rounds, 1 round; cash out 200 DU / 400 singles. 25 minute cap',
  rawText: '3 rounds / 2 rounds / 1 round … Cash out: 200 Double Under / 400 singles',
  suggestedSets: 6,
  movements: [...tier(3, 200, 8).movements, cashOut],
  sections: [tier(3, 200, 8), tier(2, 300, 12), tier(1, 600, 24), { sectionType: 'cash_out', rounds: 1, movements: [cashOut] }],
} as unknown as ParsedExercise;

const blank = () => [createBlankResult(ladder, 0, 'for_time', 'male', undefined, true, { blankAnswers: true })];
const answer = (id: string, fields: Partial<SlotAnswer>): SlotAnswer => ({ id, ...EMPTY_ANSWER, ...fields });
/** Nothing left to ask out loud. */
const nothingAsked = (slots: { asked: boolean }[]): boolean => !slots.some((s) => s.asked);

describe('Tell Wodi — what the chat asks', () => {
  it('pre-fills nothing the athlete has to answer', () => {
    const [result] = blank();
    expect(result.timeSeconds).toBeUndefined();
    expect(result.movementResults?.filter((mr) => mr.kind === 'load').every((mr) => mr.weight == null)).toBe(true);
  });

  it('the forms still open on the board numbers (unchanged)', () => {
    const [result] = [createBlankResult(ladder, 0, 'for_time', 'male', undefined, true)];
    expect(result.timeSeconds).toBe(25 * 60);
    expect(result.movementResults?.find((mr) => mr.movement.name === 'Alt Dumbbell Snatch')?.weight).toBe(22.5);
  });

  it('asks the time and each lift\'s weight on one card, then DU or singles', () => {
    const results = blank();
    const slots = openSlots(results, new Set());
    expect(slots.filter((s) => s.asked).map((s) => s.id)).toEqual([
      '0.time',
      '0.weight.alt dumbbell snatch',
      '0.weight.weighted alt box step-up',
      '0.choice.double under',
    ]);

    // One card for the part: its time, then every weight it needs — answered a number at a time.
    const first = nextQuestion(slots, results)!;
    expect(first.text).toBe('What was your time? And the weights?');
    expect(first.slotIds).toEqual(['0.time', '0.weight.alt dumbbell snatch', '0.weight.weighted alt box step-up']);
    expect(first.panel!.meta).toBe('FOR TIME');
    // A card: minutes : seconds, starting empty — never a guessed time — with the cap one tap.
    const clock = first.panel!.groups[0];
    expect(clock).toMatchObject({ control: 'clock', joiner: ':', start: {} });
    expect(clock.quick.map((c) => c.label)).toEqual(['Hit the cap · 25:00']);
    expect(first.chips).toEqual([]);
    const timeOnly = { ...first.panel!, groups: [clock] };
    const typed = panelAnswer(timeOnly, { '0.time:minutes': 17, '0.time:seconds': 24 });
    expect(typed.label).toBe('17:24');
    expect(typed.answers).toEqual([{ id: '0.time', ...EMPTY_ANSWER, seconds: 1044 }]);
    // Minutes alone is a time on the minute; nothing set is a skip.
    expect(panelAnswer(timeOnly, { '0.time:minutes': 18 }).label).toBe('18:00');
    expect(panelAnswer(timeOnly, {}).answers[0].skipped).toBe(true);

    // Both loads below the time, each with the board's dumbbells on its weight row; nothing assumed.
    const weights = first.panel!.groups.slice(1);
    expect(weights.map((g) => g.title)).toEqual(['Alt Dumbbell Snatch', 'Weighted Alt Box Step-up']);
    expect(weights.map((g) => weightRow(g.stepper!.base!, g.stepper!.row.kg.step))).toEqual([
      [7.5, 10, 12.5, 15, 17.5, 20, 22.5],
      [7.5, 10, 12.5, 15, 17.5, 20, 22.5],
    ]);
    expect(weights.map((g) => g.start)).toEqual([{}, {}]);
    // One answer for all three — the reply names each number it saves.
    const filled = panelAnswer(first.panel!, {
      '0.time:minutes': 17, '0.time:seconds': 24,
      '0.weight.alt dumbbell snatch:weight': 17.5, '0.weight.weighted alt box step-up:weight': 15,
    });
    expect(filled.label).toBe('Time 17:24 · Alt Dumbbell Snatch 17.5 kg · Weighted Alt Box Step-up 15 kg');
    expect(filled.answers.map((a) => [a.id, a.seconds, a.weight])).toEqual([
      ['0.time', 1044, null],
      ['0.weight.alt dumbbell snatch', null, 17.5],
      ['0.weight.weighted alt box step-up', null, 15],
    ]);

    const afterWeights = openSlots(results, new Set(['0.time', '0.weight.alt dumbbell snatch', '0.weight.weighted alt box step-up']));
    const choice = nextQuestion(afterWeights, results)!;
    expect(choice.text).toBe('Cash-out: Double Under or Single Under?');
    expect(choice.chips.map((c) => c.label)).toEqual(['Double Under', 'Single Under', 'Skip']);
  });

  it('a finished chat saves what a form save would: the time, both loads, and 400 singles', () => {
    let results = blank();
    const closed = new Set<string>();
    const give = (a: SlotAnswer): void => {
      const slot = openSlots(results, closed).find((s) => s.id === a.id)!;
      const outcome = applyAnswer(results, slot, a);
      results = outcome.results;
      if (outcome.closed) closed.add(a.id);
    };
    give(answer('0.time', { seconds: 22 * 60 }));
    give(answer('0.weight.alt dumbbell snatch', { weight: 17.5 }));
    give(answer('0.weight.weighted alt box step-up', { weight: 17.5 }));
    give(answer('0.choice.double under', { choice: 'Single Under' }));

    expect(nothingAsked(openSlots(results, closed))).toBe(true);
    const saved = toLegacyResult(results[0]);
    expect(saved.completionTime).toBe(1320);
    expect(saved.movementWeights?.['Alt Dumbbell Snatch']).toBe(17.5);
    expect(saved.movementWeights?.['Weighted Alt Box Step-up']).toBe(17.5);
    expect(saved.movementAlternatives?.['Double Under']).toBe('Single Under');
    expect(saved.movementReps?.['Double Under']).toBe(400);
  });

  it('a skipped question is never asked again, and leaves the number blank', () => {
    const results = blank();
    const slot = openSlots(results, new Set()).find((s) => s.id === '0.time')!;
    const outcome = applyAnswer(results, slot, answer('0.time', { skipped: true }));
    expect(outcome.closed).toBe(true);
    expect(outcome.results[0].timeSeconds).toBeUndefined();
    expect(openSlots(outcome.results, new Set(['0.time'])).some((s) => s.id === '0.time')).toBe(false);
  });

  it('a time past the cap is the cap — nobody finishes after it', () => {
    const results = blank();
    const slot = { ...openSlots(results, new Set()).find((s) => s.id === '0.time')!, cap: 720 };
    expect(applyAnswer(results, slot, answer('0.time', { seconds: 900 })).results[0].timeSeconds).toBe(720);
    expect(applyAnswer(results, slot, answer('0.time', { seconds: 689 })).results[0].timeSeconds).toBe(689);
  });

  it('an answer with nothing in it keeps the question open', () => {
    const results = blank();
    const slot = openSlots(results, new Set()).find((s) => s.id === '0.time')!;
    expect(applyAnswer(results, slot, answer('0.time', {})).closed).toBe(false);
  });

  it('a build ("100 105 110") saves as a start→end range', () => {
    let results = blank();
    const slot = openSlots(results, new Set()).find((s) => s.id === '0.weight.alt dumbbell snatch')!;
    results = applyAnswer(results, slot, answer(slot.id, { weight: 15, weightEnd: 22.5 })).results;
    const snatch = results[0].movementResults?.find((mr) => mr.movement.name === 'Alt Dumbbell Snatch');
    expect(snatch).toMatchObject({ weight: 15, weightEnd: 22.5, loadMode: 'range' });
  });

  it('"I switched the run to echo bike" saves the bike, converted, on every tier — and says nothing is asked about it', () => {
    let results = blank();
    const slot = openSlots(results, new Set()).find((s) => s.id === '0.swap.run')!;
    expect(slot.asked).toBe(false);
    const outcome = applyAnswer(results, slot, answer(slot.id, { swapTo: 'echo bike' }));
    expect(outcome.closed).toBe(true);
    results = outcome.results;
    const run = results[0].movementResults?.find((mr) => mr.movement.name === 'Run');
    expect(run?.substitution).toMatchObject({ selectedName: 'Echo Bike', targetUnit: 'distance', adjustedValue: 600 });

    const workout = { title: 'L', type: 'for_time', format: 'for_time', exercises: [ladder], rawText: '' } as unknown as ParsedWorkout;
    const saved = buildWorkloadBreakdownFromResults([toLegacyResult({ ...results[0], timeSeconds: 1320 })] as unknown as ExerciseResult[], workout, 1);
    const bike = saved.movements.find((m) => m.name === 'Echo Bike');
    expect(bike?.totalDistance).toBe(5400);
    expect(saved.movements.some((m) => m.name === 'Run')).toBe(false);
  });

  describe('habits — offered, never filled in', () => {
    const bikeHabit = new Map([[habitKey('Run'), { movement: 'Run', usually: 'Echo Bike', times: 3, seen: 4, lastDate: '2026-09-20' }]]);
    const singlesHabit = new Map([[habitKey('Double Under'), { movement: 'Double Under', usually: 'Single Under', times: 2, seen: 2, lastDate: '2026-09-20' }]]);
    const closedUpTo = new Set(['0.time', '0.weight.alt dumbbell snatch', '0.weight.weighted alt box step-up', '0.choice.double under']);

    it('a swap they usually make is asked, their usual answer first — and nothing is changed until they answer', () => {
      const results = blank();
      const slots = openSlots(results, closedUpTo, bikeHabit);
      const question = nextQuestion(slots, results)!;
      expect(question.text).toBe('Echo Bike again instead of the Run?');
      expect(question.chips.map((c) => c.label)).toEqual(['Echo Bike again', 'Something else', 'Did the Run']);
      expect(results[0].movementResults?.find((mr) => mr.movement.name === 'Run')?.substitution).toBeFalsy();
    });

    it('their usual swap at their usual scale is ONE tap — and every tier keeps that scale', () => {
      // Last time: 400m of run → 20 cal on the bike. Today's first tier is 200m → 10 cal.
      const scaled = new Map([[habitKey('Run'), {
        movement: 'Run', usually: 'Echo Bike', times: 3, seen: 4, lastDate: '2026-09-20',
        scale: { from: 'distance' as const, to: 'calories' as const, ratio: 0.05 },
      }]]);
      const results = blank();
      const slots = openSlots(results, closedUpTo, scaled);
      const question = nextQuestion(slots, results)!;
      expect(question.text).toBe('Echo Bike again instead of the Run?');
      // The runs are 200 / 300 / 600 m: the tap says the bike's range, never just the first piece.
      expect(question.chips.map((c) => c.label)).toEqual(['Echo Bike · 10–30 cal', 'Echo Bike · different amount', 'Something else', 'Did the Run']);
      expect(question.chips[1].then?.text).toBe('How much Echo Bike instead of the Run?');
      expect(question.chips[1].then?.hint).toBe('For the first 200 m Run — the others follow at the same scale. Last time\'s would be 10 cal.');

      const after = applyAnswer(results, slots.find((s) => s.id === '0.swap.run')!, question.chips[0].answers[0]).results;
      const bike = after[0].movementResults!.find((mr) => mr.substitution?.selectedName === 'Echo Bike');
      expect(bike?.substitution).toMatchObject({ targetUnit: 'calories', adjustedValue: 10 });
      // 3×200 + 2×300 + 1×600 = 1800m of run, at 20 cal per 400m.
      const workout = { title: 'L', type: 'for_time', format: 'for_time', exercises: [ladder], rawText: '' } as unknown as ParsedWorkout;
      const saved = buildWorkloadBreakdownFromResults([toLegacyResult({ ...after[0], timeSeconds: 1320 })] as unknown as ExerciseResult[], workout, 1);
      expect(saved.movements.find((m) => m.name === 'Echo Bike')).toMatchObject({ totalCalories: 90 });
    });

    it('a chipper that writes the run at several lengths says the bike as its range', () => {
      // משה בסגנון, 2026-10-23: 400 / 800 / 1200 / 1600 m of run, the button said only "1200 m".
      const chipper = {
        name: 'For Time', type: 'wod', loggingMode: 'for_time', prescription: 'For time', rawText: '', suggestedSets: 1,
        asks: [ask('time')],
        movements: [400, 800, 1200, 1600].map((distance) => ({ name: 'Run', distance, inputType: 'distance', equipment: 'none' })),
      } as unknown as ParsedExercise;
      const bike = new Map([[habitKey('Run'), {
        movement: 'Run', usually: 'Echo Bike', times: 3, seen: 4, lastDate: '2026-10-20',
        scale: { from: 'distance' as const, to: 'distance' as const, ratio: 3 },
      }]]);
      const results = [createBlankResult(chipper, 0, 'for_time', 'male', undefined, true, { blankAnswers: true })];
      const slots = openSlots(results, new Set(['0.time']), bike);
      const question = nextQuestion(slots, results)!;
      expect(question.chips[0].label).toBe('Echo Bike · 1200–4800 m');
    });

    it('the habit is never a fence: "Something else" asks what they did instead', () => {
      const results = blank();
      const question = nextQuestion(openSlots(results, closedUpTo, bikeHabit), results)!;
      expect(question.chips.map((c) => c.label)).toEqual(['Echo Bike again', 'Something else', 'Did the Run']);
      expect(question.chips[1].answers).toEqual([]);
      expect(question.chips[1].then?.text).toBe('What did you do instead of the Run?');
    });

    it('singles instead of the run: nothing converts metres to reps, so it asks how many — then every tier scales', () => {
      let results = blank();
      const swapSlot = openSlots(results, closedUpTo, bikeHabit).find((s) => s.id === '0.swap.run')!;
      results = applyAnswer(results, swapSlot, answer('0.swap.run', { swapTo: 'Singles' })).results;
      const closed = new Set([...closedUpTo, '0.swap.run']);

      const slots = openSlots(results, closed, bikeHabit);
      const question = nextQuestion(slots, results)!;
      expect(question.text).toBe('How many Single-under for each 200 m Run?');
      expect(question.slotIds).toEqual(['0.amount.run']);

      results = applyAnswer(results, slots.find((s) => s.id === '0.amount.run')!, answer('0.amount.run', { count: 60 })).results;
      expect(nothingAsked(openSlots(results, new Set([...closed, '0.amount.run']), bikeHabit))).toBe(true);
      const workout = { title: 'L', type: 'for_time', format: 'for_time', exercises: [ladder], rawText: '' } as unknown as ParsedWorkout;
      const saved = buildWorkloadBreakdownFromResults([toLegacyResult({ ...results[0], timeSeconds: 1320 })] as unknown as ExerciseResult[], workout, 1);
      // 60 per 200m: 3×60 + 2×90 + 1×180, all reps — none of the run's metres left behind.
      expect(saved.movements.find((m) => m.name === 'Single-under')).toMatchObject({ totalReps: 540, totalDistance: 0 });
    });

    it('"Did the Run" closes it with the run as written', () => {
      const results = blank();
      const slots = openSlots(results, closedUpTo, bikeHabit);
      const ran = nextQuestion(slots, results)!.chips.find((c) => c.label === 'Did the Run')!;
      const slot = slots.find((s) => s.id === '0.swap.run')!;
      const outcome = applyAnswer(results, slot, ran.answers[0]);
      expect(outcome.closed).toBe(true);
      expect(outcome.results[0].movementResults?.find((mr) => mr.movement.name === 'Run')?.substitution).toBeFalsy();
    });

    it('what the chat saves for "Echo Bike again" is what the habit reads back next time', () => {
      let results = blank();
      const slots = openSlots(results, closedUpTo, bikeHabit);
      const [again] = nextQuestion(slots, results)!.chips;
      results = applyAnswer(results, slots.find((s) => s.id === '0.swap.run')!, again.answers[0]).results;

      const workout = { title: 'L', type: 'for_time', format: 'for_time', exercises: [ladder], rawText: '' } as unknown as ParsedWorkout;
      const breakdown = buildWorkloadBreakdownFromResults([toLegacyResult({ ...results[0], timeSeconds: 1320 })] as unknown as ExerciseResult[], workout, 1);
      const saved = (day: number): Workout => ({
        id: `w${day}`, userId: 'u', date: new Date(2026, 8, day), title: 'L', type: 'for_time', status: 'completed',
        exercises: [], workloadBreakdown: breakdown, createdAt: new Date(), updatedAt: new Date(),
      });
      expect(swapHabits([saved(28), saved(21)]).get(habitKey('Run'))).toMatchObject({ usually: 'Echo Bike', times: 2 });
    });

    it('a board choice puts their usual side first, and the swap question stays silent for it', () => {
      const results = blank();
      const slots = openSlots(results, new Set(['0.time', '0.weight.alt dumbbell snatch', '0.weight.weighted alt box step-up']), singlesHabit);
      expect(slots.find((s) => s.id === '0.swap.double under')?.asked).toBe(false);
      const choice = nextQuestion(slots, results)!;
      expect(choice.text).toBe('Cash-out: Single Under again, or Double Under today?');
      expect(choice.chips.map((c) => c.label)).toEqual(['Single Under', 'Double Under', 'Skip']);
    });

    it('no habit, no extra question', () => {
      expect(openSlots(blank(), closedUpTo, new Map()).filter((s) => s.asked)).toEqual([]);
    });
  });

  it('an amount they said wins, and the other tiers keep its ratio', () => {
    let results = blank();
    const slot = openSlots(results, new Set()).find((s) => s.id === '0.swap.run')!;
    results = applyAnswer(results, slot, answer(slot.id, { swapTo: 'Echo Bike', swapAmount: 400 })).results;
    const run = results[0].movementResults?.find((mr) => mr.movement.name === 'Run');
    expect(run?.substitution?.adjustedValue).toBe(400);
  });
});


// PLATE STORM, 2026-11-03: a 35-minute AMRAP saved as "8 rounds" — the chat never asked about the
// round they were part-way through, because extra reps were only read if typed as "8+12".
describe('Tell Wodi — PLATE STORM (AMRAP rounds + extra reps)', () => {
  const storm = {
    name: '35 minutes AMRAP', type: 'wod', loggingMode: 'amrap',
    asks: [ask('rounds_reps')],
    prescription: '35 minutes AMRAP: 300m run, 18 Sit-up, 15 plate Ground to Overhead, 12 alt\' Overhead Lunge (plate), 9 Burpee to plate',
    workDuration: 2100,
    movements: [
      { name: 'Run', distance: 300, inputType: 'distance', equipment: 'none', countingMode: 'per_round' },
      { name: 'Sit-up', reps: 18, inputType: 'none', equipment: 'none', countingMode: 'per_round' },
      { name: 'Burpee to Plate', reps: 9, inputType: 'none', equipment: 'none', countingMode: 'per_round' },
    ],
  } as unknown as ParsedExercise;
  const results = () => [createBlankResult(storm, 0, 'amrap', 'male', undefined, true, { blankAnswers: true })];

  // 2026-11-11: an "extra reps" box asked for one rep count across a run, sit-ups and burpees.
  // The unfinished round is asked the way the form's checklist asks it: the moves finished.
  it('asks full rounds, then how far into the next round — by move, never a rep count', () => {
    let rs = results();
    const question = nextQuestion(openSlots(rs, new Set()), rs)!;
    expect(question.text).toBe('How many rounds did you get?');
    // The card says what the part is — an AMRAP, never "For time" (GRIND, 2026-11-19).
    expect(question.panel!.meta).toBe('AMRAP');
    const [group] = question.panel!.groups;
    expect(group.fields.map((f) => [f.field, f.label])).toEqual([['count', 'rounds']]);

    const rounds = panelAnswer(question.panel!, { '0.rounds:count': 8 });
    expect(rounds.label).toBe('8 rounds');
    const roundsSlot = openSlots(rs, new Set()).find((s) => s.id === '0.rounds')!;
    rs = applyAnswer(rs, roundsSlot, rounds.answers[0]).results;
    expect(rs[0].rounds).toBe(8);

    const closed = new Set(['0.rounds']);
    const partial = nextQuestion(openSlots(rs, closed), rs)!;
    expect(partial.text).toBe('And into round 9 — which moves did you finish?');
    // Every move on its own, tapped in any order — never "everything up to X" (GRIND, 2026-11-18).
    expect(partial.chips).toEqual([]);
    const pick = partial.pick!;
    const moves = pick.options.map((o) => o.value);
    expect(moves.slice(0, 2)).toEqual(['Run', 'Sit-up']);

    const partialSlot = openSlots(rs, closed).find((s) => s.id === '0.partial')!;
    // Started the round on the sit-ups: the run before them was never done.
    const sitUps = pickAnswer(pick, ['Sit-up']);
    expect(sitUps.button).toBe('Confirm 1 move');
    expect(sitUps.chip.label).toBe('Sit-up');
    const later = applyAnswer(rs, partialSlot, sitUps.chip.answers[0]);
    expect(later.closed).toBe(true);
    expect(later.results[0]).toMatchObject({ rounds: 8, partialMovements: ['Sit-up'], partialReps: 18 });

    const twoMoves = pickAnswer(pick, ['Sit-up', 'Run']);
    expect(twoMoves.chip.label).toBe('Run + Sit-up');
    expect(applyAnswer(rs, partialSlot, twoMoves.chip.answers[0]).results[0]).toMatchObject({ partialMovements: ['Run', 'Sit-up'], partialReps: 18 });

    const none = pickAnswer(pick, []);
    expect(none.button).toBe('Just 8 rounds');
    const nothing = applyAnswer(rs, partialSlot, none.chip.answers[0]);
    expect(nothing.closed).toBe(true);
    expect(nothing.results[0].partialMovements).toBeUndefined();
    expect(nothing.results[0].partialReps).toBeUndefined();

    // Every move ticked is one more round, nothing left over.
    const all = pickAnswer(pick, moves);
    expect(all.button).toBe("That's 9 full rounds");
    expect(applyAnswer(rs, partialSlot, all.chip.answers[0]).results[0]).toMatchObject({ rounds: 9, partialMovements: undefined, partialReps: undefined });
  });

  it('a typed "8 + 12" still lands, and the next-round question is not asked again', () => {
    let rs = results();
    const slot = openSlots(rs, new Set()).find((s) => s.id === '0.rounds')!;
    rs = applyAnswer(rs, slot, readAnswerLocally(slot, '8 + 12')!).results;
    expect(rs[0]).toMatchObject({ rounds: 8, partialReps: 12 });
    expect(openSlots(rs, new Set(['0.rounds'])).some((s) => s.id === '0.partial' && s.asked)).toBe(false);
  });
});

// THRUST, 2026-10-02: [3:00 AMRAP / 1:00 rest] x 5 — 200m run, then 6 DB thrusters @12.5/20kg x2, 6 box jumps.
describe('Tell Wodi — THRUST (AMRAP intervals)', () => {
  const thrust = {
    name: '3:00 AMRAP x 5', type: 'wod', loggingMode: 'amrap_intervals',
    asks: [ask('rounds_reps'), ask('weight', ['Dumbbell Thruster'])],
    prescription: '[03:00 AMRAP / 01:00 REST] x 5 rounds: 200m Run into AMRAP of 6 Dumbbell Thrusters @12.5/20kg x2 and 6 Box Jumps',
    intervalCount: 5, workDuration: 900, restDuration: 300,
    movements: [
      { name: 'Run', distance: 200, inputType: 'distance', equipment: 'none', role: 'buy_in', countingMode: 'per_interval' },
      { name: 'Dumbbell Thruster', reps: 6, rxWeights: { male: 20, female: 12.5, unit: 'kg' }, inputType: 'weight', equipment: 'dumbbell', implementCount: 2, countingMode: 'per_round' },
      { name: 'Box Jump', reps: 6, inputType: 'none', equipment: 'none', countingMode: 'per_round' },
    ],
  } as unknown as ParsedExercise;
  const results = () => [createBlankResult(thrust, 0, 'amrap_intervals', 'male', undefined, true, { blankAnswers: true })];

  it('"around 4 per round" is the score — 4 × 5 windows = 20 rounds, and the question closes', () => {
    const slot = openSlots(results(), new Set()).find((s) => s.id === '0.rounds')!;
    expect(slot.intervals).toBe(5);
    const outcome = applyAnswer(results(), slot, answer(slot.id, { count: 4, perInterval: true }));
    expect(outcome.closed).toBe(true);
    expect(outcome.results[0].rounds).toBe(20);
  });

  it('asks the rounds on the pad — no extra reps: they can\'t be spread across windows', () => {
    const question = nextQuestion(openSlots(results(), new Set()), results())!;
    expect(question.panel!.groups[0].fields.map((f) => f.field)).toEqual(['count']);
  });

  it('a whole-workout total is kept as said', () => {
    const slot = openSlots(results(), new Set()).find((s) => s.id === '0.rounds')!;
    expect(applyAnswer(results(), slot, answer(slot.id, { count: 20 })).results[0].rounds).toBe(20);
  });

  it('offers every dumbbell between the two Rx weights — on the weight row, in 2.5 kg', () => {
    const slots = openSlots(results(), new Set(['0.rounds']));
    const group = nextQuestion(slots, results())!.panel!.groups[0];
    expect(group.rx).toEqual({ weights: [12.5, 20], unit: 'kg' });
    expect(group.stepper?.row.kg).toEqual({ step: 2.5, home: 15 });
    // The row the dock draws, centred on the lighter Rx: both Rx weights and every dumbbell between.
    expect(weightRow(group.stepper!.base!, group.stepper!.row.kg.step)).toEqual([5, 7.5, 10, 12.5, 15, 17.5, 20]);
    // No second row of the same weights.
    expect(group.quick).toEqual([]);
  });
});

describe('the weight unit — asked only when nothing says it', () => {
  // SURGE: the board writes no load for the swings; step-ups and burpees are bodyweight.
  const surge = {
    name: 'SURGE', type: 'wod', loggingMode: 'for_time', prescription: 'For time, 35 min cap',
    asks: [ask('time'), ask('weight', ['Kettlebell Swing'])],
    movements: [
      { name: 'Kettlebell Swing', reps: 30, inputType: 'weight', equipment: 'kettlebell' },
      { name: 'Step-up', reps: 30, inputType: 'none', equipment: 'none' },
      { name: 'Burpee', reps: 30, inputType: 'none', equipment: 'none' },
    ],
  } as unknown as ParsedExercise;
  const surgeWorkout = { type: 'for_time', format: 'for_time', scoreType: 'time', exercises: [surge] } as unknown as ParsedWorkout;
  const start = (weightUnit?: 'kg' | 'lb') =>
    initStoryResults(surgeWorkout, ['for_time'], 'male', undefined, { blankAnswers: true, weightUnit });
  const answerAll = (rs: ReturnType<typeof start>, given: SlotAnswer[]) => given.reduce((acc, a) => {
    const slot = openSlots(acc, new Set()).find((s) => s.id === a.id)!;
    return applyAnswer(acc, slot, a).results;
  }, rs);
  const swing = (rs: ReturnType<typeof start>) => rs[0].movementResults!.find((mr) => mr.movement.name === 'Kettlebell Swing')!.movement;

  it('asks the kettlebell weight only — never the step-ups', () => {
    const asked = openSlots(start('kg'), new Set()).filter((s) => s.asked).map((s) => s.id);
    expect(asked).toEqual(['0.time', '0.weight.kettlebell swing']);
  });

  it('no profile unit and a bare "24": asks kg or lb, once', () => {
    const rs = answerAll(start(), [answer('0.time', { seconds: 1620 }), answer('0.weight.kettlebell swing', { weight: 24 })]);
    const slots = openSlots(rs, new Set(['0.time', '0.weight.kettlebell swing']));
    expect(slots.filter((s) => s.asked).map((s) => s.id)).toEqual(['unit']);
    const question = nextQuestion(slots, rs)!;
    expect(question.text).toBe('Was that kg or lb?');
    expect(question.chips.map((c) => c.label)).toEqual(['kg', 'lb', 'Skip']);
    const after = applyAnswer(rs, slots.find((s) => s.id === 'unit')!, answer('unit', { unit: 'lb' })).results;
    expect(swing(after).loadUnit).toBe('lb');
    expect(nothingAsked(openSlots(after, new Set(['0.time', '0.weight.kettlebell swing', 'unit'])))).toBe(true);
  });

  it('"53 lb" says the unit too — no unit question', () => {
    const rs = answerAll(start(), [answer('0.time', { seconds: 1620 }), answer('0.weight.kettlebell swing', { weight: 53, unit: 'lb' })]);
    expect(swing(rs).loadUnit).toBe('lb');
    expect(openSlots(rs, new Set(['0.time', '0.weight.kettlebell swing'])).some((s) => s.id === 'unit')).toBe(false);
  });

  it('a profile unit is enough — no unit question', () => {
    const rs = answerAll(start('kg'), [answer('0.time', { seconds: 1620 }), answer('0.weight.kettlebell swing', { weight: 24 })]);
    expect(openSlots(rs, new Set(['0.time', '0.weight.kettlebell swing'])).some((s) => s.id === 'unit')).toBe(false);
    expect(swing(rs).loadUnit).toBe('kg');
  });

  it('nothing is asked about a unit before a weight is given', () => {
    expect(openSlots(start(), new Set()).some((s) => s.id === 'unit')).toBe(false);
  });

  it('a board that writes its load in lb is never asked about', () => {
    const lbBoard = { ...surge, movements: [{ ...surge.movements![0], rxWeights: { male: 53, female: 35, unit: 'lb' } }] } as ParsedExercise;
    const rs = initStoryResults({ ...surgeWorkout, exercises: [lbBoard] }, ['for_time'], 'male', undefined, { blankAnswers: true });
    const given = answerAll(rs, [answer('0.weight.kettlebell swing', { weight: 53 })]);
    expect(openSlots(given, new Set(['0.weight.kettlebell swing'])).some((s) => s.id === 'unit')).toBe(false);
  });
});

describe('a second weighted movement — same weight, or another', () => {
  // ENDURANCE, 2026-10-08: swings @20/28kg, then 30 weighted step-ups with no load on the board.
  // The chat put the swing's 20 on the step-ups without asking.
  const endurance = {
    name: '3 Rounds For Time', type: 'wod', loggingMode: 'for_time', prescription: '3 RFT',
    asks: [ask('time'), ask('weight', ['American Kettlebell Swing']), ask('weight', ['Weighted Step-up'])],
    movements: [
      { name: 'Echo Bike', calories: 18, inputType: 'none', equipment: 'none' },
      { name: 'American Kettlebell Swing', reps: 30, rxWeights: { male: 28, female: 20, unit: 'kg' }, inputType: 'weight', equipment: 'kettlebell', implementCount: 1 },
      { name: 'Weighted Step-up', reps: 30, inputType: 'weight', equipment: 'other' },
      { name: 'Burpee', reps: 30, inputType: 'none', equipment: 'none' },
    ],
  } as unknown as ParsedExercise;
  const workout = { type: 'for_time', format: 'for_time', scoreType: 'time', exercises: [endurance] } as unknown as ParsedWorkout;
  const swingId = '0.weight.american kettlebell swing';
  const stepId = '0.weight.weighted step-up';
  const afterSwing = () => {
    const rs = initStoryResults(workout, ['for_time'], 'female', undefined, { blankAnswers: true, weightUnit: 'kg' });
    const slot = openSlots(rs, new Set()).find((s) => s.id === swingId)!;
    return applyAnswer(rs, slot, answer(swingId, { weight: 20 })).results;
  };
  const weightOf = (rs: ReturnType<typeof afterSwing>, name: string) =>
    rs[0].movementResults!.find((mr) => mr.movement.name === name)!.weight;

  it('the swings and the step-ups are asked together, on one card', () => {
    const rs = initStoryResults(workout, ['for_time'], 'female', undefined, { blankAnswers: true, weightUnit: 'kg' });
    const q = nextQuestion(openSlots(rs, new Set(['0.time'])), rs)!;
    expect(q.text).toBe('What weights did you use?');
    expect(q.slotIds).toEqual([swingId, stepId]);
  });

  it('swings already said: the step-ups offer "Same · 20 kg" as one tap, and nothing is filled until they answer', () => {
    const rs = afterSwing();
    expect(weightOf(rs, 'Weighted Step-up')).toBeUndefined();
    const slots = openSlots(rs, new Set(['0.time', swingId]));
    const q = nextQuestion(slots, rs)!;
    expect(q.text).toBe('What weight did you use for Weighted Step-up?');
    const same = q.panel!.groups[0].quick[0];
    expect(same.label).toBe('Same · 20 kg');
    const done = applyAnswer(rs, slots.find((s) => s.id === stepId)!, same.answers[0]).results;
    expect(weightOf(done, 'Weighted Step-up')).toBe(20);
  });

  it('a different weight lands on the step-ups only', () => {
    const rs = afterSwing();
    const slot = openSlots(rs, new Set(['0.time', swingId])).find((s) => s.id === stepId)!;
    const other = applyAnswer(rs, slot, answer(stepId, { weight: 12 })).results;
    expect(weightOf(other, 'Weighted Step-up')).toBe(12);
    expect(weightOf(other, 'American Kettlebell Swing')).toBe(20);
  });
});

// SNATCH RUN, 2026-10-18: 6 strict press with the bar, then side bends and a suitcase carry with a
// kettlebell. The chat offered the press's 37.5 → 40 kg on the side bends.
describe('"same weight" — only in a metcon, and only from the same kind of load', () => {
  const press = {
    name: '4 Sets Press Strength', type: 'strength', loggingMode: 'strength', suggestedSets: 4,
    asks: [ask('weight', ['Strict Press']), ask('weight', ['Standing Side Bend']), ask('weight', ['Suitcase Carry'])],
    movements: [
      { name: 'Strict Press', reps: 6, inputType: 'weight', equipment: 'barbell', countingMode: 'per_round' },
      { name: 'Band Pull Apart', reps: 15, inputType: 'none', equipment: 'none', countingMode: 'per_round' },
      { name: 'Standing Side Bend', reps: 10, perSide: true, inputType: 'weight', equipment: 'other', countingMode: 'per_round' },
      { name: 'Suitcase Carry', distance: 10, unit: 'm', perSide: true, inputType: 'weight', equipment: 'other', implementCount: 1, countingMode: 'per_round' },
    ],
  } as unknown as ParsedExercise;
  const metcon = {
    name: '5 Rounds For Time', type: 'wod', loggingMode: 'for_time', prescription: '5 RFT',
    asks: [ask('time'), ask('weight', ['Thruster']), ask('weight', ['Weighted Step-up'])],
    movements: [
      { name: 'Thruster', reps: 10, rxWeights: { male: 43, female: 30, unit: 'kg' }, inputType: 'weight', equipment: 'barbell', countingMode: 'per_round' },
      { name: 'Weighted Step-up', reps: 20, inputType: 'weight', equipment: 'other', countingMode: 'per_round' },
    ],
  } as unknown as ParsedExercise;
  const give = (rs: StoryExerciseResult[], id: string, w: number): StoryExerciseResult[] =>
    applyAnswer(rs, openSlots(rs, new Set()).find((s) => s.id === id)!, answer(id, { weight: w })).results;
  const fresh = (ex: ParsedExercise, mode: 'strength' | 'for_time'): StoryExerciseResult[] =>
    initStoryResults({ type: mode, exercises: [ex] } as unknown as ParsedWorkout, [mode], 'female', undefined, { blankAnswers: true, weightUnit: 'kg' });
  const slot = (rs: StoryExerciseResult[], id: string) => openSlots(rs, new Set()).find((s) => s.id === id)!;

  it('a strength block asks every lift its own weight — even two kettlebell movements in a row', () => {
    const afterPress = give(fresh(press, 'strength'), '0.weight.strict press', 37.5);
    expect(slot(afterPress, '0.weight.standing side bend').sameAs).toBeUndefined();
    const rs = give(afterPress, '0.weight.standing side bend', 16);
    expect(slot(rs, '0.weight.suitcase carry').sameAs).toBeUndefined();
  });

  it('in a metcon, a barbell total is never offered for a handheld movement', () => {
    const rs = give(fresh(metcon, 'for_time'), '0.weight.thruster', 30);
    expect(slot(rs, '0.weight.weighted step-up').sameAs).toBeUndefined();
  });
});

// SNATCH RUN, 2026-10-18: 6 minutes of twin kettlebell snatch practice, then the metcon with the
// same snatches. The chat asked the bells' weight twice, as if it had never heard the first answer.
describe('a lift already weighed in an earlier part is one tap', () => {
  const practice = {
    name: 'Twin Kettlebell Snatch Practice', type: 'skill', loggingMode: 'strength', isSecondary: true,
    asks: [ask('weight', ['Twin Kettlebell Snatch'])],
    movements: [{ name: 'Twin Kettlebell Snatch', inputType: 'weight', equipment: 'kettlebell', implementCount: 2 }],
  } as unknown as ParsedExercise;
  const metcon = {
    name: 'Ladder For Time', type: 'wod', loggingMode: 'for_time', prescription: 'For time: 20-18-16-14-12-10',
    asks: [ask('time'), ask('weight', ['Kettlebell Snatch'])],
    movements: [
      { name: 'Kettlebell Snatch', reps: 20, rxWeights: { male: 20, female: 12, unit: 'kg' }, inputType: 'weight', equipment: 'kettlebell', implementCount: 2, countingMode: 'per_round' },
      { name: 'Sit-up', reps: 20, inputType: 'none', equipment: 'none', countingMode: 'per_round' },
    ],
  } as unknown as ParsedExercise;
  const workout = { type: 'wod', exercises: [practice, metcon] } as unknown as ParsedWorkout;
  const practiceId = '0.weight';
  const metconId = '1.weight.kettlebell snatch';

  it('the metcon offers the practice\'s 16 kg in the middle of its bell row', () => {
    const fresh = initStoryResults(workout, ['strength', 'for_time'], 'male', undefined, { blankAnswers: true, weightUnit: 'kg' });
    const practiceSlot = openSlots(fresh, new Set()).find((s) => s.id === practiceId)!;
    const rs = applyAnswer(fresh, practiceSlot, answer(practiceId, { weight: 16 })).results;
    const slots = openSlots(rs, new Set([practiceId, '1.time']));
    const q = nextQuestion(slots, rs)!;
    expect(q.text).toBe('What weight did you use for Kettlebell Snatch?');
    expect(q.slotIds).toEqual([metconId]);
    // The bell row: seven sizes around the practice's 16 kg — one tap, never picked for them.
    expect(q.panel?.groups[0]).toMatchObject({ control: 'bells', sizes: [6, 8, 12, 16, 20, 24, 28], pair: true, measure: 'weight per bell', start: {} });
    // Said the way the board writes a pair.
    expect(panelAnswer(q.panel!, { [`${metconId}:weight`]: 16 }).label).toBe('2 × 16 kg');
  });

  const afterPractice = () => {
    const fresh = initStoryResults(workout, ['strength', 'for_time'], 'male', undefined, { blankAnswers: true, weightUnit: 'kg' });
    const practiceSlot = openSlots(fresh, new Set()).find((s) => s.id === practiceId)!;
    return applyAnswer(fresh, practiceSlot, answer(practiceId, { weight: 16 })).results;
  };

  it('is said, not asked — the same lift, weighed a minute ago', () => {
    const rs = afterPractice();
    const carried = carriedLoads(openSlots(rs, new Set([practiceId, '1.time'])))!;
    expect(carried.text).toBe('Kettlebell Snatch · 2 × 16 kg — same as earlier.');
    expect(carried.answers).toEqual([expect.objectContaining({ id: metconId, weight: 16 })]);
  });

  it('a build is never carried — it was several weights, and the next part lifts one', () => {
    // 25 Nov 2026: deadlift sets built 100 → 117.5 kg, then 7 deadlifts a round @ 40/60kg in the
    // metcon. "Deadlift · 100 to 117.5 kg — same as earlier" saved the build on the metcon.
    const fresh = initStoryResults(workout, ['strength', 'for_time'], 'male', undefined, { blankAnswers: true, weightUnit: 'kg' });
    const practiceSlot = openSlots(fresh, new Set()).find((s) => s.id === practiceId)!;
    const built = applyAnswer(fresh, practiceSlot, answer(practiceId, { weight: 16, weightEnd: 24 })).results;
    const slots = openSlots(built, new Set([practiceId, '1.time']));
    expect(carriedLoads(slots)).toBeNull();
    expect(slots.find((s) => s.id === metconId)?.sameAs).toBeUndefined();
  });

  it('waits its turn — the time on the metcon is asked first', () => {
    expect(carriedLoads(openSlots(afterPractice(), new Set([practiceId])))).toBeNull();
  });

  it('stays off the time\'s card — it is said once the time is in, never asked again', () => {
    const rs = afterPractice();
    const timeCard = nextQuestion(openSlots(rs, new Set([practiceId])), rs)!;
    expect(timeCard.slotIds).toEqual(['1.time']);
    expect(timeCard.text).not.toContain('weight');
    expect(carriedLoads(openSlots(rs, new Set([practiceId, '1.time'])))).not.toBeNull();
  });

  it('a weight they tapped Change on is asked, on the bell row', () => {
    const slots = openSlots(afterPractice(), new Set([practiceId, '1.time']));
    expect(carriedLoads(slots, new Set([metconId]))).toBeNull();
  });
});

// VOLT, 2026-10-08: "Back Squat 4 sets, 5th max reps". The chat used to hand this to the form.
// 2026-12-19: "4 sets of strict press", the reps forgotten. The AI asked a weight and the reps of
// each set; the app's own rule ("an open count alone in a strength block = a max set") turned
// that into "your max set: reps @ weight". Whether a block ends on a max set is the AI's to say.
describe('Tell Wodi — a max set only when the AI asked for one', () => {
  const press = {
    name: 'Strict Press',
    type: 'strength',
    loggingMode: 'strength',
    asks: [ask('weight', ['Strict Press']), ask('count', ['Strict Press'], { per: 'set' })],
    prescription: '4 sets of strict press',
    rawText: '4 sets of strict press',
    suggestedSets: 4,
    movements: [{ name: 'Strict Press', inputType: 'weight', equipment: 'barbell', implementCount: 1, isMaxReps: true, maxMetric: 'reps', countingMode: 'per_round', loadUnit: 'kg' }],
  } as unknown as ParsedExercise;
  const fresh = () => [createBlankResult(press, 0, 'strength', 'male', undefined, true, { blankAnswers: true })];

  it('asks the weight and the reps of a set — never a max set the AI didn\'t ask', () => {
    const results = fresh();
    const slots = openSlots(results, new Set()).filter((s) => s.asked);
    expect(slots.map((s) => s.kind)).not.toContain('maxset');
    expect(slots.map((s) => s.kind)).toEqual(['weight', 'count']);
  });

  it('saves all four sets as sets — none of them a max set', () => {
    const saved = toLegacyResult(fresh()[0]);
    expect(saved.sets).toHaveLength(4);
    expect(saved.sets.some((set) => set.isMax)).toBe(false);
  });

  it('the reps they give for a set are saved on every set', () => {
    let results = fresh();
    const count = openSlots(results, new Set()).find((s) => s.kind === 'count')!;
    results = applyAnswer(results, count, answer(count.id, { count: 8 })).results;
    expect(toLegacyResult(results[0]).sets.map((set) => set.actualReps)).toEqual([8, 8, 8, 8]);
  });

  it('a different number each set ("8, 8, 6, 6") is saved set by set, and said back the same way', () => {
    let results = fresh();
    const count = openSlots(results, new Set()).find((s) => s.kind === 'count')!;
    const said = answer(count.id, { count: 7, counts: [8, 8, 6, 6] });
    results = applyAnswer(results, count, said).results;
    expect(toLegacyResult(results[0]).sets.map((set) => set.actualReps)).toEqual([8, 8, 6, 6]);
    expect(describeAnswer(count, said)).toContain('8-8-6-6');
  });
});

describe('Tell Wodi — a strength block that ends on a max set stays in the chat', () => {
  const squat = {
    name: 'Back Squat',
    type: 'strength',
    loggingMode: 'strength',
    asks: [ask('weight', ['Back Squat']), ask('max_set', ['Back Squat'])],
    prescription: 'Back Squat 4 sets, 5th set max reps',
    rawText: 'Back Squat 4 sets\n5th max reps',
    suggestedSets: 5,
    movements: [{ name: 'Back Squat', inputType: 'weight', equipment: 'barbell', implementCount: 1, countingMode: 'per_round', loadUnit: 'kg' }],
    sections: [
      { sectionType: 'rounds', rounds: 4, movements: [{ name: 'Back Squat', inputType: 'weight', equipment: 'barbell', implementCount: 1, countingMode: 'per_round', loadUnit: 'kg' }] },
      { sectionType: 'rounds', rounds: 1, label: '5th max reps', scoreType: 'reps', movements: [{ name: 'Back Squat', inputType: 'weight', equipment: 'barbell', implementCount: 1, isMaxReps: true, maxMetric: 'reps', countingMode: 'per_round', loadUnit: 'kg' }] },
    ],
  } as unknown as ParsedExercise;
  const fresh = () => [createBlankResult(squat, 0, 'strength', 'male', undefined, true, { blankAnswers: true })];

  it('asks the working weights and the max set in ONE panel of boxes — never "open the form"', () => {
    const results = fresh();
    const slots = openSlots(results, new Set());
    expect(slots.filter((s) => s.asked).map((s) => s.id)).toEqual(['0.weight', '0.maxset']);
    const q = nextQuestion(slots, results)!;
    expect(q.slotIds).toEqual(['0.weight', '0.maxset']);
    expect(q.panel?.groups.map((g) => g.fields.map((f) => `${f.slotId}:${f.field}`))).toEqual([
      ['0.weight:weight', '0.weight:weightEnd'],
      ['0.maxset:count', '0.maxset:weight'],
    ]);
  });

  it('the boxes save exactly what the form saves: 70 → 85 kg, then the max set, 20 @ 50 kg', () => {
    let results = fresh();
    const slots = openSlots(results, new Set());
    const q = nextQuestion(slots, results)!;
    const filled = panelAnswer(q.panel!, { '0.weight:weight': 70, '0.weight:weightEnd': 85, '0.maxset:count': 20, '0.maxset:weight': 50 });
    expect(filled.label).toBe('Back Squat 70 → 85 kg · Max set 20 reps @ 50 kg');
    for (const a of filled.answers) {
      const outcome = applyAnswer(results, slots.find((s) => s.id === a.id)!, a);
      expect(outcome.closed).toBe(true);
      results = outcome.results;
    }
    const saved = toLegacyResult(results[0]);
    expect(saved.sets.map((s) => [s.weight ?? null, s.isMax ?? false, s.actualReps ?? null])).toEqual([
      [70, false, null], [null, false, null], [null, false, null], [85, false, null], [50, true, 20],
    ]);
  });

  it('a group left empty is a skip, not a question asked again', () => {
    const results = fresh();
    const q = nextQuestion(openSlots(results, new Set()), results)!;
    const filled = panelAnswer(q.panel!, { '0.weight:weight': 80 });
    // The empty box is said, never dropped: the reply is what stays of the card.
    expect(filled.label).toBe('Back Squat 80 kg · Max set —');
    expect(filled.answers).toEqual([
      { id: '0.weight', ...EMPTY_ANSWER, weight: 80 },
      { id: '0.maxset', ...EMPTY_ANSWER, skipped: true },
    ]);
  });

  it('typed instead: "20 at 50" answers the max set on its own', () => {
    const results = fresh();
    const slot = openSlots(results, new Set()).find((s) => s.id === '0.maxset')!;
    const outcome = applyAnswer(results, slot, answer('0.maxset', { count: 20, weight: 50 }));
    expect(outcome.closed).toBe(true);
    expect(outcome.results[0]).toMatchObject({ maxReps: 20, maxRepsWeight: 50 });
  });
});

// The board of 2026-10-09: a bench press, then a [2:00 AMRAP / 2:00 rest] x 5 with power cleans.
// The chat asked the metcon's rounds, then the bench, then the metcon's cleans — every score in
// the session first, then every load. It walks the board instead: one part at a time.
describe('Tell Wodi — the order it asks in', () => {
  const bench = {
    name: 'Bench Press', type: 'strength', loggingMode: 'strength', partKind: 'strength',
    asks: [ask('weight', ['Bench Press'])],
    prescription: 'Bench Press — 5 sets: 5-5-4-4-3', suggestedSets: 5, suggestedRepsPerSet: [5, 5, 4, 4, 3],
    movements: [{ name: 'Bench Press', inputType: 'weight', equipment: 'barbell', countingMode: 'per_round' }],
  } as unknown as ParsedExercise;
  const chief = {
    name: '2:00 AMRAP x 5', type: 'wod', loggingMode: 'amrap_intervals', partKind: 'metcon',
    asks: [ask('rounds_reps'), ask('weight', ['Power Clean'])],
    prescription: '[2:00 AMRAP / 2:00 rest] x 5: 3 Power Clean, 6 Push-up, 9 Air Squat',
    intervalCount: 5, intervalSeconds: 120, intervalRestSeconds: 120,
    movements: [
      { name: 'Power Clean', reps: 3, rxWeights: { male: 60, female: 40, unit: 'kg' }, inputType: 'weight', equipment: 'barbell', countingMode: 'per_round' },
      { name: 'Push-up', reps: 6, inputType: 'none', equipment: 'none', countingMode: 'per_round' },
      { name: 'Air Squat', reps: 9, inputType: 'none', equipment: 'none', countingMode: 'per_round' },
    ],
  } as unknown as ParsedExercise;
  const workout = { title: 'THE CHIEF INTERVALS', type: 'amrap', format: 'amrap_intervals', exercises: [bench, chief] } as unknown as ParsedWorkout;

  // What the bench and the cleans were last time — from the athlete's own saved workouts.
  const lastLoads = buildLastLoadMap([{
    id: 'prev', userId: 'u', date: new Date('2026-10-02'), title: 'W', type: 'amrap', exercises: [],
    workloadBreakdown: { movements: [
      { name: 'Bench Press', totalReps: 21, weight: 62.5, weightProgression: [60, 65], unit: 'kg' },
      { name: 'Power Clean', totalReps: 45, weight: 50, unit: 'kg' },
    ] },
  } as unknown as Workout]);
  const fresh = () => initStoryResults(workout, ['strength', 'amrap_intervals'], 'male', undefined, { blankAnswers: true, weightUnit: 'kg' });

  it('the bench card starts on last time, says so beside the name, and one tap logs exactly that', () => {
    const rs = fresh();
    const q = nextQuestion(openSlots(rs, new Set()), rs, lastLoads)!;
    // Titled by its section; the part itself is under it.
    expect(q.panel?.title).toBe('Strength');
    expect(q.panel?.meta).toContain('Bench Press');
    expect(q.panel?.groups[0].start).toEqual({ '0.weight:weight': 60, '0.weight:weightEnd': 65 });
    // With last time to start on, the Rx isn't offered too — the card is the one likely answer.
    expect(q.panel?.groups[0].quick).toEqual([]);
    // "Log 60 → 65 kg": the card's starting numbers, sent as they are.
    const filled = panelAnswer(q.panel!, q.panel!.groups[0].start);
    expect(filled.label).toBe('60 → 65 kg');
    const slot = openSlots(rs, new Set()).find((s) => s.id === q.slotIds[0])!;
    const done = applyAnswer(rs, slot, filled.answers[0]).results;
    expect(done[0].weight).toBe(60);
    expect(done[0].weightEnd).toBe(65);
  });

  it('the bench is a weight card, start and peak; Skip is on the card', () => {
    const rs = fresh();
    const q = nextQuestion(openSlots(rs, new Set()), rs, lastLoads)!;
    expect(q.panel?.groups[0]).toMatchObject({ control: 'weight' });
    expect(q.panel?.groups[0].fields.map((f) => f.field)).toEqual(['weight', 'weightEnd']);
    expect(q.chips).toEqual([]);
    // Start → peak gets −/+ on the pad, by the barbell's 2.5 kg.
    expect(q.panel?.groups[0].stepper?.step).toBe(2.5);
    // Each set different is typed — the message box says how, not another line in the bubble.
    expect(q.placeholder).toBe('Or type each set: 60, 65, 70');
  });

  it('the cleans get one weight, starting on last time', () => {
    const rs = fresh();
    const slots = openSlots(rs, new Set(['0.weight', '1.rounds']));
    const q = nextQuestion(slots, rs, lastLoads)!;
    expect(q.text).toBe('What weight did you use for Power Clean?');
    expect(q.panel?.groups.map((g) => [g.control, g.fields.map((f) => f.field)])).toEqual([['weight', ['weight']]]);
    expect(q.panel?.groups[0].start).toEqual({ '1.weight.power clean:weight': 50 });
    expect(q.chips).toEqual([]);
    // Every weight gets −/+: last time is close, so one or two taps beat typing (owner, 2026-11-08).
    expect(q.panel?.groups[0].stepper?.step).toBeGreaterThan(0);
  });

  it('a max set steps too: reps @ weight, each with −/+', () => {
    const maxSet = { id: '0.maxset', kind: 'maxset', exerciseIndex: 0, subject: 'Bench Press', movementNames: ['Bench Press'], equipment: 'barbell', asked: true } as const;
    const rs = fresh();
    const q = nextQuestion([maxSet as unknown as ReturnType<typeof openSlots>[number]], rs)!;
    const group = q.panel!.groups.find((g) => g.title === 'Max set')!;
    expect(group.fields.map((f) => f.field)).toEqual(['count', 'weight']);
    expect(group.stepper?.step).toBe(2.5);
  });

  it('with no history, nothing is invented — the boxes and the Rx only', () => {
    const rs = fresh();
    const q = nextQuestion(openSlots(rs, new Set()), rs)!;
    expect(q.panel?.groups[0].quick).toEqual([]);
  });

  it('finishes the bench before it asks about the metcon', () => {
    const rs = initStoryResults(workout, ['strength', 'amrap_intervals'], 'male', undefined, { blankAnswers: true, weightUnit: 'kg' });
    const order = openSlots(rs, new Set()).filter((s) => s.asked).map((s) => `${s.exerciseIndex}:${s.kind}`);
    expect(order).toEqual(['0:weight', '1:rounds', '1:weight']);
  });
});

describe('answers the app reads itself', () => {
  const timeSlot = { id: '1.time', kind: 'time', exerciseIndex: 1, subject: '4 Sets', asked: true } as const;
  it('"2130" to "what was your time?" is 21:30, not 2,130 seconds', () => {
    expect(readAnswerLocally(timeSlot, '2130')).toMatchObject({ id: '1.time', seconds: 1290 });
  });
  it('words still go to the AI', () => {
    expect(readAnswerLocally(timeSlot, 'about 21 and a half, brutal')).toBeNull();
  });
  it('only a time question is read this way', () => {
    expect(readAnswerLocally({ ...timeSlot, id: '1.rounds', kind: 'rounds' }, '2130')).toBeNull();
  });
});

// HAUL, 2026-10-12: "213" typed for 21:30 was read as 2:13 and answered with a bare "Got it." —
// the typo went by unseen. Wodi now says back what it read, so a wrong number shows on the spot.
describe('what Wodi says back after reading an answer', () => {
  const slot = (kind: string, extra: Record<string, unknown> = {}) =>
    ({ id: `0.${kind}`, kind, exerciseIndex: 0, subject: 'x', asked: true, ...extra }) as unknown as Parameters<typeof describeAnswer>[0];
  const heard = (kind: string, text: string, extra: Record<string, unknown> = {}) =>
    describeAnswer(slot(kind, extra), readAnswerLocally(slot(kind, extra), text)!);

  it('the typo shows: "213" reads back as 2:13, "2130" as 21:30', () => {
    expect(heard('time', '213')).toBe('2:13');
    expect(heard('time', '2130')).toBe('21:30');
  });

  it('counts, distances and loads read back the way they were given', () => {
    expect(heard('rounds', '19+5')).toBe('19 rounds + 5 reps');
    expect(heard('reps', '120')).toBe('120 reps');
    expect(heard('distance', '5000')).toBe('5000 m');
    expect(heard('weight', '45 to 50', { unit: 'kg' })).toBe('45 to 50 kg');
    expect(heard('weight', '60, 65, 70 kg')).toBe('60, 65, 70 kg');
  });
});

describe('every plain answer is read by the app — the AI only gets sentences', () => {
  const slot = (kind: string, id = `0.${kind}`) => ({ id, kind, exerciseIndex: 0, subject: 'x', asked: true }) as unknown as Parameters<typeof readAnswerLocally>[0];
  const read = (kind: string, text: string) => readAnswerLocally(slot(kind), text);

  it('rounds: "19", "19 rounds", "19+5"', () => {
    expect(read('rounds', '19')).toMatchObject({ count: 19, extraReps: null });
    expect(read('rounds', '19 rounds')).toMatchObject({ count: 19 });
    expect(read('rounds', '19+5')).toMatchObject({ count: 19, extraReps: 5 });
    expect(read('rounds', '19 + 5 reps')).toMatchObject({ count: 19, extraReps: 5 });
  });

  it('reps: "120", "120 reps"', () => {
    expect(read('reps', '120')).toMatchObject({ count: 120 });
    expect(read('reps', '120 reps')).toMatchObject({ count: 120 });
  });

  it('a weight, with its unit only when typed', () => {
    expect(read('weight', '60')).toMatchObject({ weight: 60, weightEnd: null, unit: null });
    expect(read('weight', '60kg')).toMatchObject({ weight: 60, unit: 'kg' });
    expect(read('weight', '135 lb')).toMatchObject({ weight: 135, unit: 'lb' });
    expect(read('weight', '22.5')).toMatchObject({ weight: 22.5 });
  });

  it('a climbing weight: "45-50", "45 → 50 kg", "45 to 50"', () => {
    expect(read('weight', '45-50')).toMatchObject({ weight: 45, weightEnd: 50 });
    expect(read('weight', '45 → 50 kg')).toMatchObject({ weight: 45, weightEnd: 50, unit: 'kg' });
    expect(read('weight', '45 to 50')).toMatchObject({ weight: 45, weightEnd: 50 });
  });

  it('a weight for each set: "60, 65, 70"', () => {
    expect(read('weight', '60, 65, 70')).toMatchObject({ weights: [60, 65, 70], weight: 60, weightEnd: 70 });
  });

  it('a hold in seconds: "45", "1:30"', () => {
    expect(read('duration', '45')).toMatchObject({ seconds: 45 });
    expect(read('duration', '1:30')).toMatchObject({ seconds: 90 });
  });

  it('a distance in metres: "1000", "1000m"', () => {
    expect(read('distance', '1000')).toMatchObject({ count: 1000 });
    expect(read('distance', '1000m')).toMatchObject({ count: 1000 });
  });

  it('sentences still go to the AI', () => {
    expect(read('rounds', '19, legs were dead')).toBeNull();
    expect(read('weight', 'same as last time')).toBeNull();
    expect(read('weight', '20kg dumbbells, the 22.5s were taken')).toBeNull();
    expect(read('reps', 'around 100 I think')).toBeNull();
  });
});

describe('Tell Wodi — fixing an answer already given', () => {
  const slotById = (results: ReturnType<typeof blank>, id: string, reopened: ReadonlySet<string> = new Set()) =>
    openSlots(results, new Set(), undefined, undefined, reopened).find((s) => s.id === id)!;

  it('"Change" on a time asks it again — the old value no longer passes it over (it used to save it)', () => {
    let results = blank();
    results = applyAnswer(results, slotById(results, '0.time'), answer('0.time', { seconds: 18 * 60 + 30 })).results;
    const closed = new Set(['0.time']);
    // Answered: not asked again.
    expect(openSlots(results, closed).some((s) => s.id === '0.time')).toBe(false);
    // Reopened: asked first, even though the result still holds 18:30.
    // The weights were answered with it; only the time is open again.
    const weights = ['0.weight.alt dumbbell snatch', '0.weight.weighted alt box step-up'];
    const reopened = openSlots(results, new Set(weights), undefined, undefined, new Set(['0.time']));
    expect(nextQuestion(reopened, results)!.slotIds).toEqual(['0.time']);
  });

  it('a reopened weight is asked again too', () => {
    const id = '0.weight.alt dumbbell snatch';
    let results = blank();
    results = applyAnswer(results, slotById(results, id), answer(id, { weight: 22.5 })).results;
    expect(openSlots(results, new Set()).some((s) => s.id === id)).toBe(false);
    expect(openSlots(results, new Set(), undefined, undefined, new Set([id])).some((s) => s.id === id)).toBe(true);
  });

  it('a corrected time replaces the old one', () => {
    let results = blank();
    const slot = slotById(results, '0.time');
    results = applyAnswer(results, slot, answer('0.time', { seconds: 18 * 60 + 30 })).results;
    results = applyAnswer(results, slot, answer('0.time', { seconds: 19 * 60 + 30 })).results;
    expect(results[0].timeSeconds).toBe(19 * 60 + 30);
  });

  it('correcting "singles" back to double-unders undoes the singles', () => {
    const id = '0.choice.double under';
    let results = blank();
    const choice = slotById(results, id);
    results = applyAnswer(results, choice, answer(id, { choice: 'Single Under' })).results;
    const swapped = () => results[0].movementResults?.filter((mr) => mr.movement.name === 'Double Under' && mr.substitution) ?? [];
    expect(swapped().length).toBeGreaterThan(0);
    results = applyAnswer(results, choice, answer(id, { choice: 'Double Under' })).results;
    expect(swapped()).toEqual([]);
  });
});

// SNATCH RUN, 2026-10-18: "10 standing side bends" — done with a band. The board names no load and
// no kit, so the reader asked a weight; "No weight" is the answer, and next time it starts there.
describe('"No weight" — a load the board never weighed', () => {
  const block = {
    name: '4 Sets Press Strength', type: 'strength', loggingMode: 'strength', suggestedSets: 4,
    asks: [ask('weight', ['Strict Press']), ask('weight', ['Standing Side Bend'])],
    movements: [
      { name: 'Strict Press', reps: 6, inputType: 'weight', equipment: 'barbell', countingMode: 'per_round' },
      { name: 'Standing Side Bend', reps: 10, perSide: true, inputType: 'weight', equipment: 'other', countingMode: 'per_round' },
    ],
  } as unknown as ParsedExercise;
  const workout = { type: 'strength', exercises: [block] } as unknown as ParsedWorkout;
  const pressId = '0.weight.strict press';
  const bendId = '0.weight.standing side bend';
  const fresh = () => initStoryResults(workout, ['strength'], 'female', undefined, { blankAnswers: true, weightUnit: 'kg' });
  const askFor = (id: string, lastLoads?: Map<string, LastLoad>) => {
    const rs = fresh();
    const closed = new Set(openSlots(rs, new Set()).filter((s) => s.id !== id).map((s) => s.id));
    return { rs, q: nextQuestion(openSlots(rs, closed), rs, lastLoads)! };
  };

  it('is offered on the side bends, never on the barbell press', () => {
    expect(askFor(bendId).q.panel?.groups[0].noLoad).toEqual({ start: false });
    expect(askFor(pressId).q.panel?.groups[0].noLoad).toBeUndefined();
  });

  it('answers the side bends: nothing to weigh, and the question is closed', () => {
    const { rs, q } = askFor(bendId);
    const said = panelAnswer(q.panel!, {}, new Set([bendId]));
    expect(said.label).toBe('no weight');
    const slot = openSlots(rs, new Set()).find((s) => s.id === bendId)!;
    const { results, closed } = applyAnswer(rs, slot, said.answers[0]);
    expect(closed).toBe(true);
    const bend = results[0].movementResults!.find((m) => m.movement.name === 'Standing Side Bend')!;
    expect(bend).toMatchObject({ loadMode: 'bodyweight' });
    expect(bend.weight).toBeUndefined();
    expect(openSlots(results, new Set()).some((s) => s.id === bendId)).toBe(false);
  });

  it('is saved on the movement, and next time the card starts on it', () => {
    const { rs, q } = askFor(bendId);
    const slot = openSlots(rs, new Set()).find((s) => s.id === bendId)!;
    const answered = applyAnswer(rs, slot, panelAnswer(q.panel!, {}, new Set([bendId])).answers[0]).results;
    const { builtExercises } = buildSavedExercises([toLegacyResult(answered[0])]);
    expect(builtExercises[0].movements?.find((m) => m.name === 'Standing Side Bend')?.loggedWithoutLoad).toBe(true);
    expect(builtExercises[0].movements?.find((m) => m.name === 'Strict Press')?.loggedWithoutLoad).toBeUndefined();

    const last = buildLastLoadMap([{ id: 'w', userId: 'u', date: new Date('2026-10-18'), title: 'SNATCH RUN', type: 'strength', exercises: builtExercises, workloadBreakdown: { movements: [] } } as unknown as Workout]);
    const next = askFor(bendId, last).q;
    expect(next.panel?.groups[0]).toMatchObject({ noLoad: { start: true }, start: {} });
  });
});

// SNATCH RUN, 2026-10-18: the press was built 37.5 → 40; the side bends were one kettlebell for
// all four sets. A strength block builds its barbell, never its accessories.
describe('in a strength block, every lift done in sets is start → peak', () => {
  const block = {
    name: '4 Sets Press Strength', type: 'strength', loggingMode: 'strength', suggestedSets: 4,
    asks: [ask('weight', ['Strict Press']), ask('weight', ['Standing Side Bend'])],
    movements: [
      { name: 'Strict Press', reps: 6, inputType: 'weight', equipment: 'barbell', countingMode: 'per_round' },
      { name: 'Standing Side Bend', reps: 10, perSide: true, inputType: 'weight', equipment: 'kettlebell', countingMode: 'per_round' },
    ],
  } as unknown as ParsedExercise;
  const workout = { type: 'strength', exercises: [block] } as unknown as ParsedWorkout;
  const card = (id: string) => {
    const rs = initStoryResults(workout, ['strength'], 'female', undefined, { blankAnswers: true, weightUnit: 'kg' });
    const closed = new Set(openSlots(rs, new Set()).filter((s) => s.id !== id).map((s) => s.id));
    return nextQuestion(openSlots(rs, closed), rs)!;
  };

  it('the press: start and peak, and each set can be typed', () => {
    const q = card('0.weight.strict press');
    expect(q.panel?.groups[0].fields.map((f) => f.field)).toEqual(['weight', 'weightEnd']);
    expect(q.placeholder).toBe('Or type each set: 60, 65, 70');
  });

  it('the side bends: start and peak too — a kettlebell or dumbbell climbs like a bar', () => {
    const q = card('0.weight.standing side bend');
    expect(q.panel?.groups[0].fields.map((f) => f.field)).toEqual(['weight', 'weightEnd']);
    expect(q.placeholder).toBe('Or type each set: 60, 65, 70');
  });
});

describe('a metcon count on the pad', () => {
  const stations = {
    name: 'Stations', type: 'wod', loggingMode: 'emom', prescription: 'Every 1:15 x 24 min, max effort each station', suggestedSets: 4,
    asks: [ask('count', ['Echo Bike']), ask('count', ['Tuck-up'])],
    movements: [
      { name: 'Echo Bike', isMaxReps: true, maxMetric: 'calories', inputType: 'calories', equipment: 'machine', countingMode: 'per_round' },
      { name: 'Tuck-up', isMaxReps: true, maxMetric: 'reps', inputType: 'none', equipment: 'none', countingMode: 'per_round' },
    ],
  } as unknown as ParsedExercise;

  it('a count over the whole piece has no usual size, so no chips', () => {
    const results = [createBlankResult(stations, 0, 'emom', 'male', undefined, true, { blankAnswers: true })];
    const q = nextQuestion(openSlots(results, new Set()), results);
    const bike = q?.panel?.groups.find((g) => g.title.startsWith('Echo Bike'));
    expect(bike?.title).toBe('Echo Bike');
    expect(bike?.measure).toBe('cal in total');
    expect(bike?.quick).toEqual([]);
  });
});

describe('a board that says "with dumbbell or bodyweight"', () => {
  // GORILLOT, 2026-11-17: "100 Box Step-up with Dumbbell or bodyweight", in pairs. The chat asked the
  // dumbbell's weight, then "Dumbbell Box Step-up or Box Step-up?" with the team's 100 on each button.
  const stepUp = {
    name: 'Dumbbell Box Step-up', reps: 100, rxWeights: rx, inputType: 'weight', equipment: 'dumbbell', implementCount: 1,
    alternative: { name: 'Box Step-up', reps: 100 },
  } as ParsedMovement;
  const part = {
    name: 'For time', type: 'wod', loggingMode: 'for_time', prescription: 'For time', rawText: '100 Box Step-up with Dumbbell or bodyweight',
    asks: [ask('time'), ask('weight', ['Dumbbell Box Step-up'])],
    movements: [stepUp],
  } as unknown as ParsedExercise;
  const fresh = (): StoryExerciseResult[] => [createBlankResult(part, 0, 'for_time', 'male', undefined, true, { blankAnswers: true })];
  const weightSlot = (results: StoryExerciseResult[]) => openSlots(results, new Set()).find((s) => s.kind === 'weight')!;

  it('is one weight question with "No weight" on it — never a separate which-one question', () => {
    const results = fresh();
    const slots = openSlots(results, new Set());
    expect(slots.some((s) => s.kind === 'choice')).toBe(false);
    expect(weightSlot(results).orBodyweight).toBe(true);
  });

  it('no weight saves the bodyweight side; a weight saves the dumbbell side', () => {
    const bodyweight = applyAnswer(fresh(), weightSlot(fresh()), answer(weightSlot(fresh()).id, { noLoad: true }));
    const bw = bodyweight.results[0].movementResults!.find((m) => m.movement.name === 'Dumbbell Box Step-up')!;
    expect(bodyweight.closed).toBe(true);
    expect(bw.substitution?.selectedName).toBe('Box Step-up');
    expect(bw.loadMode).toBe('bodyweight');

    const loaded = applyAnswer(bodyweight.results, weightSlot(fresh()), answer(weightSlot(fresh()).id, { weight: 15 }));
    const db = loaded.results[0].movementResults!.find((m) => m.movement.name === 'Dumbbell Box Step-up')!;
    expect(db.substitution).toBeFalsy();
    expect(db.weight).toBe(15);
  });
});


// 1:00 AMRAP / 1:00 rest × 5: 7 Deadlift, 7 Front Squat, max Box Jump (2026-11-25). Asked for a
// total, the athlete said "8" meaning each round — saved as 8 jumps over the whole workout.
describe('max reps inside timed windows', () => {
  const windows = {
    name: '01:00 AMRAP / 01:00 Rest x 5', type: 'wod', loggingMode: 'amrap_intervals', partKind: 'metcon',
    asks: [ask('count', ['Box Jump'])],
    prescription: '[01:00 AMRAP, 01:00 REST] x 5: 7 Deadlift, 7 Front Squat, Max Box Jump',
    intervalCount: 5, intervalSeconds: 60, intervalRestSeconds: 60,
    movements: [{ name: 'Box Jump', isMaxReps: true, maxMetric: 'reps', inputType: 'none', equipment: 'none', countingMode: 'per_round' }],
  } as unknown as ParsedExercise;
  const results = (): StoryExerciseResult[] => [{
    ...createBlankResult(windows, 0, 'amrap_intervals', 'male', undefined, true, { blankAnswers: true }),
    kind: 'score_open_reps',
  }];
  const slot = { id: '0.reps', kind: 'reps', exerciseIndex: 0, subject: windows.name, asked: true, movementNames: ['Box Jump'], intervals: 5 } as const;
  const slots = [slot as unknown as ReturnType<typeof openSlots>[number]];

  it('asks for one round, roughly — the number an athlete remembers', () => {
    expect(nextQuestion(slots, results())!.text).toBe('Roughly how many box jumps each round?');
  });

  it('a bare number is each round, and the app multiplies', () => {
    const said = readAnswerLocally(slots[0], '8')!;
    expect(describeAnswer(slots[0], said)).toBe('8 reps each round');
    const saved = applyAnswer(results(), slots[0], said).results[0];
    expect(saved.maxRepsPerInterval).toEqual([8, 8, 8, 8, 8]);
    expect(saved.maxReps).toBe(40);
  });

  it('one window is a single number, never "each round"', () => {
    const one = { ...slots[0], intervals: undefined };
    expect(readAnswerLocally(one, '8')!.perInterval).toBe(false);
  });
});

// 2026-12-22: the deadlift card started on 45 kg — the metcon's deadlifts, saved the same day as a
// 100 → 117.5 build in sets. Each card starts on the last time the lift was done the same way.
describe('last time, the same way: in sets for sets, in a metcon for a metcon', () => {
  const strength = {
    name: 'Deadlift', type: 'strength', loggingMode: 'strength', suggestedSets: 5,
    asks: [ask('weight', ['Deadlift'])],
    movements: [{ name: 'Deadlift', reps: 5, inputType: 'weight', equipment: 'barbell', countingMode: 'per_round' }],
  } as unknown as ParsedExercise;
  const metcon = {
    name: 'Metcon', type: 'wod', loggingMode: 'for_time', prescription: '21-15-9 deadlift, burpees',
    asks: [ask('weight', ['Deadlift'])],
    movements: [{ name: 'Deadlift', reps: 45, inputType: 'weight', equipment: 'barbell', countingMode: 'once' }],
  } as unknown as ParsedExercise;
  // Saved newest first: the strength part is part 0, the metcon part 1.
  const history = (rows: unknown[]) => buildLastLoadMap([{
    id: 'prev', userId: 'u', date: new Date('2026-11-28'), title: 'W', type: 'strength',
    exercises: [{ type: 'strength', loggingMode: 'strength' }, { type: 'wod', loggingMode: 'for_time' }],
    workloadBreakdown: { movements: rows },
  } as unknown as Workout]);
  const startOn = (part: ParsedExercise, last: ReadonlyMap<string, LastLoad>, mode: ExerciseLoggingMode) => {
    const workout = { type: part.type, exercises: [part] } as unknown as ParsedWorkout;
    const rs = initStoryResults(workout, [mode], 'male', undefined, { blankAnswers: true, weightUnit: 'kg' });
    return nextQuestion(openSlots(rs, new Set()), rs, last)!.panel?.groups[0].start;
  };
  const sameDay = history([
    { name: 'Deadlift', exerciseIndex: 1, totalReps: 45, weight: 45, unit: 'kg' },
    { name: 'Deadlift', exerciseIndex: 0, totalReps: 25, weight: 100, weightProgression: [100, 105, 110, 117.5], unit: 'kg' },
  ]);

  it('sets: the build in sets, not the metcon\'s lighter bar the same day', () => {
    expect(startOn(strength, sameDay, 'strength')).toEqual({ '0.weight:weight': 100, '0.weight:weightEnd': 117.5 });
  });

  it('a metcon: the metcon\'s bar, not the heavy sets', () => {
    expect(startOn(metcon, sameDay, 'for_time')).toEqual({ '0.weight.deadlift:weight': 45 });
    // The other order too: the heavy sets saved after the metcon don't set the metcon's bar.
    const setsLast = history([
      { name: 'Deadlift', exerciseIndex: 0, totalReps: 25, weight: 100, weightProgression: [100, 117.5], unit: 'kg' },
      { name: 'Deadlift', exerciseIndex: 1, totalReps: 45, weight: 45, unit: 'kg' },
    ]);
    expect(startOn(metcon, setsLast, 'for_time')).toEqual({ '0.weight.deadlift:weight': 45 });
  });

  it('sets at one weight throughout still count as sets', () => {
    const flat = history([
      { name: 'Deadlift', exerciseIndex: 1, totalReps: 45, weight: 45, unit: 'kg' },
      { name: 'Deadlift', exerciseIndex: 0, totalReps: 25, weight: 100, unit: 'kg' },
    ]);
    expect(startOn(strength, flat, 'strength')).toEqual({ '0.weight:weight': 100, '0.weight:weightEnd': 100 });
  });

  it('never done that way: the last time at all', () => {
    expect(startOn(strength, history([{ name: 'Deadlift', exerciseIndex: 1, totalReps: 45, weight: 45, unit: 'kg' }]), 'strength'))
      .toEqual({ '0.weight:weight': 45, '0.weight:weightEnd': 45 });
  });
});
