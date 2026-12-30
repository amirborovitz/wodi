import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import OpenAI from 'openai';
import { requestKey } from '../../scripts/aiReplay';
import { parseWorkoutImage, parseWorkoutSession, validateSegmentedWorkout } from './openai';

/**
 * THE AI SAYS WHICH DAY. A board headed "Monday Dec. 28, 2026" was filed on Dec 30 (30 Dec 2026):
 * our own date reader knew only dates written in numbers. The AI reads the whole board, in any
 * language, and is told today's date; the app takes its answer and never looks for a date itself.
 */
type Body = { messages: { content: { type: string; text?: string }[] }[] };
const completions = (OpenAI as unknown as { Chat: { Completions: { prototype: { create: (body: Body) => Promise<unknown> } } } }).Chat.Completions.prototype;
const PART = { label: 'A', kind: 'metcon', text: '21-15-9 Thruster' };
let sent: string[] = [];
let answer: Record<string, unknown> = {};

beforeEach(() => {
  process.env.OPENAI_API_KEY ??= 'replay-only';
  sent = [];
  vi.useFakeTimers({ now: new Date(2026, 11, 30, 12), toFake: ['Date'] });
  for (const quiet of ['info', 'log', 'warn'] as const) vi.spyOn(console, quiet).mockImplementation(() => {});
  vi.spyOn(completions, 'create').mockImplementation(async (body) => {
    if (requestKey(body).startsWith('recipe|')) {
      const recipe = { title: 'x', kind: 'metcon', prescription: '', logging: { mode: 'for_time' }, recipe: { items: [] }, totals: [], asks: [] };
      return { choices: [{ message: { content: JSON.stringify(recipe) } }] };
    }
    sent.push(body.messages[0].content.map((c) => c.text ?? '').join('\n'));
    return { choices: [{ message: { content: JSON.stringify(answer) } }] };
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('the day the workout was done', () => {
  it('is the day the AI says, kept only when it is a real calendar day', () => {
    expect(validateSegmentedWorkout({ date: '2026-12-28', parts: [PART] })).toMatchObject({ date: '2026-12-28' });
    for (const date of ['2026-02-31', 'Monday', '', null, 28]) {
      expect(validateSegmentedWorkout({ date, parts: [PART] })).not.toHaveProperty('date');
    }
  });

  it('the AI is told what day today is, for a board\'s words and for a photo', async () => {
    answer = { error: 'Could not parse workout' };
    await parseWorkoutSession('I did Fran yesterday').catch(() => undefined);
    await parseWorkoutImage('AAAA').catch(() => undefined);
    expect(sent).toHaveLength(2);
    for (const request of sent) expect(request).toContain('Today is Wednesday, 2026-12-30');
  });
});
