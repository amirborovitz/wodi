import { describe, expect, it } from 'vitest';
import type { Ask, PartRecipe } from '../../services/recipe/types';
import { recipeToParsedWorkout } from '../../services/recipe/toParsedWorkout';
import { boardResults } from './boardResults';
import { EMPTY_ANSWER } from './chatQuestions';
import { applySessionAnswers, sessionQuestions, sessionSlots, startSession, type ChatSessionContext, type ChatSessionState } from './chatSession';

/**
 * Two weight questions about one lift: a typed weight is never written over by the answer to the
 * other. (Owner, 2026-12-31: 80-105 typed for the working sets was saved as the warm-up's 50,
 * because the warm-up question named the block that holds the whole part.)
 */
const ctx: ChatSessionContext = { buildResults: (w) => boardResults(w, { sex: 'male', weightUnit: 'kg' }), habits: new Map() };

const lift = (name: string, reps: number): { movement: Record<string, unknown> } => ({
  movement: { name, kind: 'reps', amount: { value: reps }, equipment: 'barbell', implements: 1 },
});
const ask = (covers: string[], blocks: string[] | undefined, question: string): Ask => (
  { type: 'weight', covers, optional: false, question, ...(blocks ? { blocks } : {}) } as Ask
);

/** A build of one lift, with light sets before it, in a part whose own block is "all". */
const board = (broad: string[] | undefined): PartRecipe => ({
  title: 'Deadlift', kind: 'strength', prescription: 'Light: 5 Deadlift + 5 Romanian Deadlift\n3 x 4 Deadlift\nE3M x 5: 3 Deadlift',
  logging: { mode: 'strength', difficulty: 6 },
  recipe: {
    id: 'all', repeat: 1, repeatBy: 'board',
    items: [
      lift('Deadlift', 5), lift('Romanian Deadlift', 5),
      { block: { id: 'build', repeat: 3, repeatBy: 'board', items: [lift('Deadlift', 4)] } },
      { block: { id: 'work', repeat: 5, repeatBy: 'board', clock: 'E3M', items: [lift('Deadlift', 3)] } },
    ],
  },
  totals: [],
  asks: [
    ask(['Deadlift', 'Romanian Deadlift'], broad, 'What did you use for the light sets?'),
    ask(['Deadlift'], ['build'], 'What weights on the way up?'),
    ask(['Deadlift'], ['work'], 'What weight for the working sets?'),
  ],
} as unknown as PartRecipe);

type Typed = [kind: 'light' | 'build' | 'work', weight: number, end?: number];

/** Answer in the given order, whatever is still open, and give back every row's start and peak. */
function weighed(broad: string[] | undefined, order: Typed[]): string[] {
  let state: ChatSessionState = startSession(recipeToParsedWorkout(board(broad), 'board'), ctx);
  const first = sessionSlots(state, ctx).filter((s) => s.kind === 'weight' && s.asked && s.subject === 'Deadlift');
  const id = (kind: Typed[0]): string => first.find((s) => (kind === 'light' ? !/\.at/.test(s.id) : s.id.includes(`.at${kind}`)))!.id;
  for (const [kind, weight, weightEnd] of order) {
    const slots = sessionSlots(state, ctx);
    expect(slots.filter((s) => s.asked).map((s) => s.id)).toContain(id(kind));
    state = applySessionAnswers(state, [{ id: id(kind), ...EMPTY_ANSWER, weight, weightEnd: weightEnd ?? null }], slots, ctx).state;
  }
  return state.results.flatMap((r) => (r.movementResults ?? []).filter((m) => m.movement.name === 'Deadlift').map((m) => `${m.weight}-${m.weightEnd}`));
}

const LIGHT: Typed = ['light', 50], BUILD: Typed = ['build', 80, 100], WORK: Typed = ['work', 105];

describe('a weight stays on the sets it was given for', () => {
  for (const [name, broad] of [['names the whole part', ['all']], ['names no block', undefined]] as const) {
    const given = broad ? [...broad] : undefined;
    it(`when the wider question ${name}, in whatever order they are answered`, () => {
      const right = ['50-50', '80-100', '105-105'];
      expect(weighed(given, [WORK, BUILD, LIGHT])).toEqual(right);
      expect(weighed(given, [LIGHT, BUILD, WORK])).toEqual(right);
      expect(weighed(given, [BUILD, LIGHT, WORK])).toEqual(right);
    });
  }

  it('the light set is asked one weight, the sets of the build a start and a peak', () => {
    const groups = sessionQuestions(startSession(recipeToParsedWorkout(board(['all']), 'board'), ctx), ctx)
      .flatMap((q) => q.panel?.groups ?? []);
    const fields = groups.filter((g) => /^Deadlift$/.test(g.title ?? '')).map((g) => g.fields.length);
    expect(fields).toEqual([1, 2, 2]);
  });
});
