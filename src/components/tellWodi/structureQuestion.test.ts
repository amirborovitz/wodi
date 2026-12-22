import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { installReplay, restoreOpenAI } from '../../../scripts/aiReplay';
import { boardResults } from './boardResults';
import { applyAnswer, EMPTY_ANSWER, nextQuestion, openSlots } from './chatQuestions';

// 2026-12-19, typed in the chat: "i did rounds of strict press then metcon…" — no round count, no
// reps. The AI asks how it was done (a structure ask) before anything else on that part; the answer
// is never written into the results — the part is read again with the athlete's words.
describe('a part that doesn\'t say how its work was done', () => {
  const load = async () => {
    const fixture = JSON.parse(fs.readFileSync('fixtures/wods/board-structure-left-out.json', 'utf8'));
    process.env.OPENAI_API_KEY ||= 'replay-only';
    installReplay(fixture.aiResponses);
    try {
      const { parseWorkoutSession } = await import('../../services/openai');
      return boardResults(await parseWorkoutSession(fixture.rawText), { sex: 'male', weightUnit: 'kg' });
    } finally {
      restoreOpenAI();
    }
  };

  it('is asked first, in the AI\'s words, typed, with Skip', async () => {
    const results = await load();
    const q = nextQuestion(openSlots(results, new Set()), results)!;
    expect(q.slotIds).toEqual(['0.structure']);
    expect(q.text).toBe('How many rounds of Strict Press did you do, and how many reps each round?');
    expect(q.panel).toBeUndefined();
    expect(q.chips.map((c) => c.label)).toEqual(['Skip']);
  });

  it('an answer never lands in the results — the re-read does', async () => {
    const results = await load();
    const slot = openSlots(results, new Set()).find((s) => s.kind === 'structure')!;
    const out = applyAnswer(results, slot, { id: slot.id, ...EMPTY_ANSWER, count: 4 });
    expect(out.closed).toBe(false);
    expect(out.results).toBe(results);
  });
});
