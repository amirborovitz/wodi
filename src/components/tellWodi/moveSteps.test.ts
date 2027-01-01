import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readingToWorkout } from '../../services/boardReader/readBoard';
import type { BoardLine, BoardReading, LineWork } from '../../services/boardReader/reading';
import { rangeChoices } from '../../services/recipe/boardNumbers';
import { buildSavedWorkoutTotals, sessionPartnerScope } from '../../services/savedWorkout';
import { ATHLETE } from '../../../scripts/lib/asWritten';
import { boardResults } from './boardResults';
import { applyAnswer, nextQuestion, openSlots, type ChatPanel } from './chatQuestions';
import { choicesFor, emptyMoves, moveMissing, movesOf, movesReply, moveTitle, moveValue, rowLabel, withOther, withSide, withTap, type MoveDraft } from './moveSteps';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } });
beforeEach(() => store.clear());

const work = (movement: string, low: number, high: number | null, more: Partial<LineWork> = {}): LineWork => ({
  movement, unit: 'reps', amounts: [low], upTo: high, times: 6, eachSide: false, split: false, loadedWith: 'none', pair: false, weight: null, ...more,
});
const line = (answers: string[], ...w: LineWork[]): BoardLine => ({ from: [], heading: false, text: w.map((x) => x.movement).join(' / '), group: 0, answers, work: w });
const bell = { loadedWith: 'kettlebell' as const, weight: { women: 24, men: 32, unit: 'kg' as const } };
/** The owner's EMOM of 29 Dec 2026. */
const EMOM: BoardReading = {
  copied: [], leftOut: [], day: null,
  parts: [{ title: 'Endurance', kind: 'emom', timing: 'EMOM 36 min', partners: 1, result: null, rounds: null, clock: { cap: null, window: 60, rest: null, windows: 36 }, lines: [
    line(['kb'], work('Russian Kettlebell Swing', 16, 20, bell)),
    line(['step'], work('Box Step-up', 12, 16, { loadedWith: 'dumbbell' })),
    line(['rope'], work('Double Under', 40, 60), work('Single Under', 60, 80)),
    line(['gob'], work('Goblet Squat', 12, 16, { loadedWith: 'kettlebell' })),
    line([], work('Echo Bike', 8, 12, { unit: 'cal' })),
    line([], work('Hollow Hold', 40, null, { unit: 'sec' })),
  ] }],
  questions: [
    { id: 'kb', ask: 'Swing weight?', answer: 'weight', movements: [], options: [] },
    { id: 'step', ask: 'Step-up weight?', answer: 'weight', movements: [], options: [] },
    { id: 'gob', ask: 'Goblet weight?', answer: 'weight', movements: [], options: [] },
    { id: 'rope', ask: 'Doubles or singles?', answer: 'choice', movements: [], options: ['Double Under', 'Single Under'] },
  ],
};

const open = () => {
  const parsed = readingToWorkout(EMOM);
  const results = boardResults(parsed, ATHLETE);
  const slots = openSlots(results, new Set(), new Map());
  const question = nextQuestion(slots, results)!;
  return { parsed, results, slots, question, panel: question.panel! };
};
const at = (panel: ChatPanel, title: string, kind: 'count' | 'weight') => {
  const group = panel.groups.find((g) => g.title === title && g.fields[0].field === kind)!;
  return [group, group.fields[0]] as const;
};
const tap = (panel: ChatPanel, draft: MoveDraft, title: string, kind: 'count' | 'weight', n: number): MoveDraft => withTap(draft, ...at(panel, title, kind), n);

describe('a board of ranges, a move at a time', () => {
  it('asks each movement once, its reps and weight together, in board order', () => {
    const { question, panel } = open();
    expect(question.text).toBe('How many each round, and what weight?');
    expect(movesOf(panel).map((m) => [m.title, m.groups.map((g) => g.fields[0].field)])).toEqual([
      ['Russian Kettlebell Swing', ['count', 'weight']], ['Box Step-up', ['count', 'weight']], ['Double Under', ['count']],
      ['Goblet Squat', ['count', 'weight']], ['Echo Bike', ['count']],
    ]);
  });

  it('offers the board\'s numbers, even steps through a long range, and never picks one', () => {
    const { panel } = open();
    const draft = emptyMoves(panel);
    const offered = (title: string, kind: 'count' | 'weight'): number[] => choicesFor(...at(panel, title, kind), draft.state);
    expect(offered('Russian Kettlebell Swing', 'count')).toEqual([16, 17, 18, 19, 20]);
    expect(offered('Russian Kettlebell Swing', 'weight')).toContain(24);
    expect(offered('Double Under', 'count')).toEqual([40, 45, 50, 55, 60].filter((n) => rangeChoices(40, 60).includes(n)));
    expect(movesOf(panel).map((m) => moveValue(draft, m))).toEqual([null, null, null, null, null]);
  });

  it.each([[16, 20], [10, 15], [40, 60], [60, 80], [200, 400], [8, 12], [10, 37]])('keeps both ends of %i-%i on a few buttons', (low, high) => {
    const numbers = rangeChoices(low, high);
    expect([numbers[0], numbers.at(-1)]).toEqual([low, high]);
    expect(numbers.length).toBeLessThanOrEqual(6);
  });

  it('switching to singles changes the numbers and drops the one picked for doubles', () => {
    const { panel } = open();
    const [group, field] = at(panel, 'Double Under', 'count');
    const draft = withSide(tap(panel, emptyMoves(panel), 'Double Under', 'count', 50), group, 1);
    expect(choicesFor(group, field, draft.state)[0]).toBe(60);
    expect(moveValue(draft, movesOf(panel)[2])).toBeNull();
    expect(moveTitle(movesOf(panel)[2], draft.state)).toBe('Single Under');
  });

  it('sends everything at once, and the save has every number given', () => {
    const { parsed, results, slots, panel } = open();
    let draft = emptyMoves(panel);
    draft = tap(panel, draft, 'Russian Kettlebell Swing', 'count', 18);
    draft = tap(panel, draft, 'Russian Kettlebell Swing', 'weight', 24);
    draft = tap(panel, draft, 'Box Step-up', 'weight', 10);
    draft = withSide(draft, at(panel, 'Double Under', 'count')[0], 1);
    draft = tap(panel, draft, 'Double Under', 'count', 70);
    draft = withOther(draft, ...at(panel, 'Echo Bike', 'count'), '13 cal');
    const reply = movesReply(panel, draft);
    expect(reply.words).toBeUndefined();
    expect(reply.label.split('\n')).toEqual([
      'Russian Kettlebell Swing 18 reps · 24 kg', 'Box Step-up 10 kg', 'Single Under 70 reps', 'Goblet Squat —', 'Echo Bike 13 cal',
    ]);
    const done = reply.answers.reduce((r, a) => applyAnswer(r, slots.find((s) => s.id === a.id)!, a).results, results);
    const { breakdownFromResults: workload } = buildSavedWorkoutTotals(parsed, done, sessionPartnerScope(parsed).partnerFactor, 'male');
    const of = (name: string) => workload.movements.find((m) => m.name === name);
    expect(of('Russian Kettlebell Swing')).toMatchObject({ totalReps: 108, weight: 24 });
    expect(of('Single Under')).toMatchObject({ totalReps: 420 });
    expect(of('Echo Bike')).toMatchObject({ totalCalories: 78 });
    expect(of('Box Step-up')).toMatchObject({ weight: 10 });
    expect(of('Box Step-up')?.totalReps ?? 0).toBe(0);
  });

  it('asks the weight the board prints even when the reader did not', () => {
    const [part] = EMOM.parts;
    const reading = { ...EMOM, parts: [{ ...part, lines: part.lines.map((l, n) => (n === 0 ? { ...l, answers: [] } : l)) }] };
    const results = boardResults(readingToWorkout(reading), ATHLETE);
    const panel = nextQuestion(openSlots(results, new Set(), new Map()), results)!.panel!;
    expect(movesOf(panel)[0].groups.map((g) => g.fields[0].field)).toEqual(['count', 'weight']);
  });

  it('offers weights to tap on kit the board does not name', () => {
    const [part] = EMOM.parts;
    const reading = { ...EMOM, parts: [{ ...part, lines: part.lines.map((l, n) => (n === 1 ? { ...l, work: [{ ...l.work[0], loadedWith: 'other' as const }] } : l)) }] };
    const results = boardResults(readingToWorkout(reading), ATHLETE);
    const panel = nextQuestion(openSlots(results, new Set(), new Map()), results)!.panel!;
    const [group, field] = at(panel, 'Box Step-up', 'weight');
    expect(group.noLoad).toBeDefined();
    expect(choicesFor(group, field, emptyMoves(panel).state)).toEqual([5, 10, 15, 20, 25]);
  });

  it('says on each row what it asks and what the board wrote', () => {
    const results = boardResults(readingToWorkout(EMOM), ATHLETE);
    const panel = nextQuestion(openSlots(results, new Set(), new Map()), results)!.panel!;
    const labels = movesOf(panel).map((m) => m.groups.map((g) => rowLabel(g, g.fields[0], emptyMoves(panel).state)));
    expect(labels[0][0]).toBe('Reps · board says 16-20');
    expect(labels[0][1]).toMatch(/^Weight, kg · Rx /);
    expect(labels.flat()).toContain('Calories · board says 8-12');
  });

  it('says what a half-answered move still lacks', () => {
    const results = boardResults(readingToWorkout(EMOM), ATHLETE);
    const panel = nextQuestion(openSlots(results, new Set(), new Map()), results)!.panel!;
    const [swing] = movesOf(panel);
    const [reps, weight] = swing.groups;
    const half = withTap(emptyMoves(panel), weight, weight.fields[0], 20);
    expect(moveMissing(emptyMoves(panel), swing)).toBeNull();
    expect(moveMissing(half, swing)).toBe('no reps yet');
    expect(moveMissing(withTap(half, reps, reps.fields[0], 20), swing)).toBeNull();
  });

  it('keeps words for Wodi and leaves that question open', () => {
    const { panel } = open();
    const [group, field] = at(panel, 'Goblet Squat', 'count');
    const reply = movesReply(panel, withOther(emptyMoves(panel), group, field, '16 then 12 at the end'));
    expect(reply.words).toBe('Goblet Squat, reps: 16 then 12 at the end');
    expect(reply.answers.map((a) => a.id)).not.toContain(field.slotId);
  });

  it('reads "no weight" itself, and a weight typed after it', () => {
    const { panel } = open();
    const step = at(panel, 'Box Step-up', 'weight');
    const none = withOther(emptyMoves(panel), ...step, 'no weight');
    expect(movesReply(panel, none).words).toBeUndefined();
    expect(movesReply(panel, none).answers.find((a) => a.id === step[1].slotId)).toMatchObject({ noLoad: true });
    expect(moveValue(withOther(none, ...step, '22.5'), movesOf(panel)[1])).toBe('22.5 kg');
  });

  it('asks nothing again once the card is skipped', () => {
    const { results, slots, panel } = open();
    const reply = movesReply(panel, emptyMoves(panel));
    expect(reply.label).toBe('Skip');
    const closed = new Set(reply.answers.map((a) => a.id));
    expect(openSlots(results, closed, new Map()).filter((s) => s.asked)).toEqual([]);
    expect(slots.length).toBeGreaterThan(0);
  });
});
