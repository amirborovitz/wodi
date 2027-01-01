import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ParsedWorkout } from '../../types';
import { buildSavedWorkoutTotals, sessionPartnerScope } from '../savedWorkout';
import { logAsWritten, ATHLETE } from '../../../scripts/lib/asWritten';
import type { BoardLine, BoardPart, BoardReading, LineWork } from './reading';

const TODAYS = { title: 'read by today\'s reader', exercises: [] } as unknown as ParsedWorkout;
const { photo, words, model } = vi.hoisted(() => ({ photo: vi.fn(), words: vi.fn(), model: vi.fn() }));
vi.mock('../openai', async (original) => ({ ...await original<typeof import('../openai')>(), parseWorkoutImage: photo, parseWorkoutSession: words }));
vi.mock('../parseModel', async (original) => ({ ...await original<typeof import('../parseModel')>(), completeParse: model }));
const { readBoard, readingToWorkout, setNewReader } = await import('./readBoard');

const kept = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); },
});

const work = (movement: string, amounts: number[], times: number | null = 1, more: Partial<LineWork> = {}): LineWork => ({
  movement, unit: 'reps', amounts, times, eachSide: false, split: false, loadedWith: 'none', pair: false, weight: null, ...more,
});
const line = (group: number, w: LineWork[], answer: string | null = null): BoardLine => ({ from: [], heading: false, text: w.map((x) => x.movement).join(' + '), group, answer, work: w });
const part = (kind: BoardPart['kind'], lines: BoardLine[], more: Partial<BoardPart> = {}): BoardPart => ({
  title: null, kind, timing: null, partners: 1, result: null, rounds: null, clock: { cap: null, window: null, rest: null, windows: null }, lines, ...more,
});
const bar = { loadedWith: 'barbell' } as const;

/** Empty-bar snatches, working snatches that build, then work for time — and 45 minutes of class around it. */
const READING: BoardReading = {
  copied: ['10 x empty bar', '5 x 3 power snatch', '21-15-9 thruster, pull-up'], leftOut: [], day: '2026-12-31',
  parts: [
    part('strength', [
      line(0, [work('Power Snatch', [5], 2, bar)]),
      line(1, [work('Power Snatch', [3], 5, bar)], 'snatch'),
    ], { title: 'Power Snatch' }),
    part('for time', [
      line(0, [work('Thruster', [21, 15, 9], 1, { ...bar, weight: { women: 30, men: 43, unit: 'kg' } })], 'thruster'),
      line(0, [work('Pull-up', [21, 15, 9])]),
    ], { result: 'time', clock: { cap: 600, window: null, rest: null, windows: null } }),
  ],
  questions: [
    { id: 'snatch', ask: 'What did you build to?', answer: 'weight_build', movements: ['Power Snatch'], options: [] },
    { id: 'time', ask: 'What was your time?', answer: 'time', movements: [], options: [] },
    { id: 'thruster', ask: 'What weight on the thrusters?', answer: 'weight', movements: ['Thruster'], options: [] },
  ],
};

const save = (reading: BoardReading) => {
  const parsed = readingToWorkout(reading);
  const asked: string[] = [];
  const answers = logAsWritten(parsed, (q) => asked.push(q));
  const scope = sessionPartnerScope(parsed);
  const totals = buildSavedWorkoutTotals(parsed, answers, scope.partnerFactor, ATHLETE.sex);
  const reps = Object.fromEntries(totals.breakdownFromResults.movements.map((m) => [m.name, m.totalReps]));
  return { parsed, asked, totals, reps };
};

describe('who reads the board', () => {
  beforeEach(() => {
    kept.clear();
    [photo, words, model].forEach((f) => f.mockReset());
    photo.mockResolvedValue(TODAYS);
    words.mockResolvedValue(TODAYS);
    model.mockResolvedValue({ text: JSON.stringify(READING) });
  });

  it('is today\'s reader for everyone, photo or words', async () => {
    expect(await readBoard({ photo: 'AAAA' }, { isAdmin: false })).toBe(TODAYS);
    expect(await readBoard({ text: '5 burpees' }, { isAdmin: true })).toBe(TODAYS);
    expect(model).not.toHaveBeenCalled();
  });

  it('is never the new reader for someone who is not an admin, even with the switch left on', async () => {
    setNewReader(true);
    expect(await readBoard({ photo: 'AAAA' }, { isAdmin: false })).toBe(TODAYS);
    expect(model).not.toHaveBeenCalled();
  });

  it('is the new reader for an admin who turned it on, in one call', async () => {
    setNewReader(true);
    const read = await readBoard({ photo: 'AAAA' }, { isAdmin: true });
    expect(read.exercises.map((e) => e.name)).toEqual(['Power Snatch', 'Metcon']);
    expect(model).toHaveBeenCalledTimes(1);
    expect(photo).not.toHaveBeenCalled();
  });

  it('is today\'s reader again when the new one fails', async () => {
    setNewReader(true);
    model.mockResolvedValue({ text: '{"copied": [' });
    expect(await readBoard({ photo: 'AAAA' }, { isAdmin: true })).toBe(TODAYS);
  });

  it('does not ask twice when the AI is out of requests', async () => {
    setNewReader(true);
    model.mockRejectedValue({ status: 429, message: 'rate limit' });
    await expect(readBoard({ photo: 'AAAA' }, { isAdmin: true })).rejects.toMatchObject({ status: 429 });
    expect(photo).not.toHaveBeenCalled();
  });
});

describe('a reading becomes the workout the app saves', () => {
  it('counts every set and round, and keeps the day', () => {
    const { parsed, reps } = save(READING);
    expect(reps).toMatchObject({ 'Power Snatch': 25, Thruster: 45, 'Pull-up': 45 });
    expect(parsed.sourceDate).toBe('2026-12-31');
  });

  it('puts a typed weight on the sets it was asked about, never on the empty bar', () => {
    const { totals } = save(READING);
    const sets = totals.breakdownFromResults.movements.find((m) => m.name === 'Power Snatch');
    expect(JSON.stringify(sets)).toContain('70');
    expect(save(READING).asked).toHaveLength(2);
  });

  it('counts an AMRAP by the rounds the athlete says', () => {
    const { reps } = save({ ...READING, parts: [part('amrap', [line(0, [work('Burpee', [10], null)]), line(0, [work('Sit-up', [20], null)])], { result: 'r', clock: { cap: null, window: 720, rest: null, windows: 1 } })],
      questions: [{ id: 'r', ask: 'How many rounds?', answer: 'rounds', movements: [], options: [] }] });
    expect(reps).toMatchObject({ Burpee: 50, 'Sit-up': 100 });
  });

  it('halves only the work partners divide, and doubles work done on each side', () => {
    const { reps } = save({ ...READING, questions: [], parts: [part('for time', [
      line(0, [work('Burpee', [100], 1, { split: true })]), line(1, [work('Box Jump', [20])]), line(2, [work('Lunge', [10], 1, { eachSide: true })]),
    ], { partners: 2 })] });
    expect(reps).toMatchObject({ Burpee: 50, 'Box Jump': 20, Lunge: 20 });
  });

  it('keeps a buy-in out of the rounds after it, whatever the grouping says', () => {
    const { parsed, reps } = save({ ...READING, questions: [], parts: [part('for time', [
      line(0, [work('Double Under', [200])]), line(0, [work('Box Jump', [30, 20, 10])]), line(0, [work('Wall Ball', [30, 20, 10])]),
    ])] });
    expect(reps).toMatchObject({ 'Double Under': 200, 'Box Jump': 60, 'Wall Ball': 60 });
    expect(parsed.exercises[0].sections?.map((s) => s.movements.map((m) => m.name))).toEqual([['Double Under'], ['Box Jump', 'Wall Ball']]);
  });

  it('never calls work without a number a max effort unless the athlete is asked for it', () => {
    const { parsed } = save({ ...READING, questions: [], parts: [part('emom', [line(0, [work('Goblet Squat', [], 2)])])] });
    expect(parsed.exercises[0].movements?.[0].isMaxReps).toBeUndefined();
  });

  it('asks nothing whose answer would have to be kept as the score', () => {
    const { parsed } = save({ ...READING, parts: [part('for time', [line(0, [work('Row', [10])], 'which')], { result: 't' })],
      questions: [{ id: 't', ask: 'Time?', answer: 'time', movements: [], options: [] }, { id: 'which', ask: 'Which version?', answer: 'choice', movements: [], options: ['A', 'B'] }] });
    expect(parsed.exercises[0].asks?.map((a) => a.type)).toEqual(['time']);
  });

  it('counts one of two offered movements, not both', () => {
    const { reps } = save({ ...READING, parts: [part('for time', [line(0, [work('Push-up', [30]), work('Pull-up', [30])], 'c')])],
      questions: [{ id: 'c', ask: 'Push-ups or pull-ups?', answer: 'choice', movements: [], options: ['Push-up', 'Pull-up'] }] });
    expect(reps).toEqual({ 'Push-up': 30 });
  });
});
