import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { splitResultValue } from './PosterComponents';
import type { ParsedWorkout } from '../../../../types';

// Every corpus board, read, logged as written, saved — and drawn by the poster builder the skins
// use, last step included. 29 Dec 2026: board-to-poster.txt said "1 × 10" and "8-8-6-6-4-4" while
// the athlete's card said "7 × 1" and "7 sets", because that dump stops before the last step.
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>();
  return { ...react, useMemo: (build: () => unknown) => build(), useCallback: (fn: unknown) => fn };
});
vi.mock('../../../../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'athlete', sex: 'male', weight: 70 } }),
}));

const { useCelebrationData } = await import('../../../../hooks/useCelebrationData');
const { buildPosterWodPages, rowsOf } = await import('./posterData');
const { buildSavedWorkoutTotals, buildWorkoutDocument, sessionPartnerScope } = await import('../../../../services/savedWorkout');
const { ATHLETE, logAsWritten } = await import('../../../../../scripts/lib/asWritten');
type PosterWod = import('./posterData').PosterWod;

function postersOf(parsed: ParsedWorkout): PosterWod[] {
  const results = logAsWritten(parsed);
  const scope = sessionPartnerScope(parsed);
  const totals = buildSavedWorkoutTotals(parsed, results, scope.partnerFactor, ATHLETE.sex);
  const doc = buildWorkoutDocument(parsed, totals, scope, { userId: 'athlete', date: new Date('2026-11-26') });
  return buildPosterWodPages(useCelebrationData('detail', undefined, { ...doc, date: new Date('2026-11-26') } as never));
}

const linesOf = (wod: PosterWod): string[] => rowsOf(wod).flatMap((row) => (row.kind === 'line' ? [row.rx] : []));

describe('the poster every corpus board ends up with', () => {
  const boards: { name: string; parsed: ParsedWorkout }[] = [];

  beforeAll(async () => {
    process.env.OPENAI_API_KEY ??= 'replay-only';
    const { installReplay, restoreOpenAI } = await import('../../../../../scripts/aiReplay');
    const { parseWorkoutSession } = await import('../../../../services/openai');
    for (const method of ['info', 'warn', 'log', 'table'] as const) vi.spyOn(console, method).mockImplementation(() => {});
    try {
      const dir = path.resolve('fixtures/wods');
      for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
        const fixture = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8').replace(/^﻿/, ''));
        installReplay(fixture.aiResponses);
        try {
          boards.push({ name: fixture.name, parsed: await parseWorkoutSession(fixture.rawText) });
        } finally {
          restoreOpenAI();
        }
      }
    } finally {
      vi.restoreAllMocks();
    }
  }, 300_000);

  it.runIf(!!process.env.POSTER_DUMP)('dumps the strength pages', () => {
    fs.writeFileSync(process.env.POSTER_DUMP!, boards.flatMap(({ name, parsed }) => postersOf(parsed)
      .filter((wod) => wod.type === 'STRENGTH')
      .map((wod) => `${name}: ${wod.title} | ${wod.format} | reps: ${wod.repsScheme ?? '-'}\n${rowsOf(wod)
        .map((row) => (row.kind === 'line' ? `    ${row.rx} | ${row.mine}` : `    [${row.label} ${row.cap ?? ''}]`)).join('\n')}`)).join('\n'));
  });

  it('a lift written in several stretches prints each stretch as the board wrote it, once', () => {
    const board = boards.find(({ name }) => name === 'board-skill-squat-percent-sets-then-21-15-9')!;
    const page = postersOf(board.parsed).find((wod) => wod.title === 'BACK SQUAT')!;
    expect(linesOf(page)).toEqual(['10 reps · empty barbell', '8-8-6-6-4-4']);
    expect(page.repsScheme).toBeUndefined();
  });

  it('a header that only repeats the pill, the cap and the rows is not printed', () => {
    // Owner's phone, 29 Dec 2026: "12 MIN CAP", then "[21-15-9] FOR TIME (12 MIN CAP)" under it.
    const board = boards.find(({ name }) => name === 'board-skill-squat-percent-sets-then-21-15-9')!;
    const page = postersOf(board.parsed).find((wod) => wod.type === 'FOR TIME')!;
    expect(page.sub).toBe('12 MIN CAP');
    expect(rowsOf(page).flatMap((row) => (row.kind === 'block' && row.label ? [row.label] : []))).toEqual(['BUY-IN', 'CASH-OUT']);
  });

  it('sets written line by line keep their own counts', () => {
    const board = boards.find(({ name }) => name === 'board-press-warmup-bar-build')!;
    const page = postersOf(board.parsed).find((wod) => wod.title === 'STRICT PRESS')!;
    expect(linesOf(page)).toEqual(['1 × 15', '5 reps · 40%', '5 reps · 50%', '3 reps · 60%', '4 × 4']);
  });

  it('sets done before the clock starts stand above it, say their load, and are not its sets', () => {
    for (const name of ['board-skill-squat-percent-sets-then-21-15-9', 'board-squat-empty-bar-then-e3m-buyin-21-15-9']) {
      const page = postersOf(boards.find((b) => b.name === name)!.parsed).find((wod) => wod.title === 'BACK SQUAT')!;
      expect(page.format).toBe('6 SETS');
      const told = rowsOf(page).map((row) => (row.kind === 'line' ? row.rx : row.label || row.cap)).filter(Boolean);
      expect(told).toEqual(['10 reps · empty barbell', 'EVERY 3:00', '8-8-6-6-4-4']);
    }
  });

  it('a piece with no name whose movements share one rep scheme is titled by it, and says it once', () => {
    // Owner, 30 Dec 2026: "21-15-9" is on the board and said like a name; "12 MIN CAP" and "3 ROUNDS" are not names.
    const metconOf = (board: string): PosterWod => postersOf(boards.find(({ name }) => name === board)!.parsed).find((wod) => wod.type === 'FOR TIME')!;
    const expected: Record<string, [string, string[]]> = {
      'board-squat-empty-bar-then-e3m-buyin-21-15-9': ['21-15-9', ['400m Run', 'Single Arm DB Hang C&J @ 50/35\u00a0lb']],
      'partner-work-while-hold': ['21-15-9', ['Thruster @ 43/30\u00a0kg', 'Bar Facing Burpee']],
      'board-ladder-up-down': ['2-4-6-8-10-8-6-4-2', ['Thrusters + Bar Facing Burpees']],
    };
    for (const [name, [title, rows]] of Object.entries(expected)) {
      const wod = metconOf(name);
      expect(wod.title, name).toBe(title);
      expect(linesOf(wod), name).toEqual(expect.arrayContaining(rows));
      const under = [wod.format, wod.sub, ...rowsOf(wod).map((row) => (row.kind === 'line' ? row.rx : `${row.label} ${row.cap ?? ''}`))].join(' | ');
      expect(under, name).not.toContain(title);
      expect(under, name).not.toMatch(/\d+ ROUNDS/i);
    }
  });

  it('a board that names the piece keeps its name, and different schemes per movement title nothing', () => {
    const first = (board: string): PosterWod => postersOf(boards.find(({ name }) => name === board)!.parsed)[0];
    expect(first('board-fran-style-lbs').title).toBe('FRAN');
    expect(linesOf(first('board-fran-style-lbs'))).toEqual(['21-15-9 Thrusters + Pull-ups']);
    for (const board of ['per-movement-ladder-flat-collapse', 'board-ascending-ladder-amrap', 'board-bodyweight-rounds', 'board-chipper-descending']) {
      expect(first(board).title, board).toBeNull();
    }
  });

  it('the top set reads as one thing, its weight and its reps, beside the big number in every look', () => {
    const tops = boards.flatMap(({ name, parsed }) => postersOf(parsed).filter((wod) => wod.result.label === 'TOP SET').map((wod) => ({ name, wod })));
    const withReps = tops.filter(({ wod }) => / × \d+$/.test(wod.result.value));
    expect(withReps.length).toBeGreaterThan(10);
    for (const { name, wod } of tops) expect(wod.result.meta ?? '', name).not.toMatch(/^×/);
    for (const { name, wod } of withReps) {
      const { primary, unit } = splitResultValue(wod.result.value);
      expect(primary, name).toMatch(/^[\d.]+$/);
      expect(unit, name).toMatch(/^(kg|lb) × \d+$/);
    }
  });

  it('work the AI calls strength leads with the top set, never a bare tick, once a weight is told', () => {
    const hasStrength = boards.filter(({ parsed }) => parsed.exercises.some((e) => e.type === 'strength' || e.partKind === 'strength'));
    const wrong = hasStrength.flatMap(({ name, parsed }) => postersOf(parsed)
      .filter((wod) => wod.type === 'STRENGTH' && wod.result.label === 'DONE'
        && rowsOf(wod).some((row) => row.kind === 'line' && /\d\s*(?:kg|lb)/i.test(row.mine)))
      .map((wod) => `${name}: ${wod.title}`));
    expect(wrong).toEqual([]);
  });

  it('a lift that climbed shows where it started and where it finished, whatever its part is called', () => {
    const minesOf = (name: string): string[] => postersOf(boards.find((b) => b.name === name)!.parsed)
      .flatMap((wod) => rowsOf(wod).flatMap((row) => (row.kind === 'line' ? [row.mine] : [])));
    // Read as strength one day and as accessory the next: the athlete's weights are the same.
    expect(minesOf('board-superset-a1-a2-rpe')).toEqual(['50→70\u00a0kg', '50→70\u00a0kg']);
    expect(minesOf('board-ez-bar-accessory')[0]).toBe('50→70\u00a0kg');
  });

  it('each stretch shows the weights of its own sets, never the whole climb', () => {
    const weights = (name: string, title: string): string[] => rowsOf(postersOf(boards.find((b) => b.name === name)!.parsed)
      .find((wod) => wod.title === title)!).flatMap((row) => (row.kind === 'line' ? [row.mine] : []));
    // Told 50 → 70 over eight sets: the first was 50, the last 70, and nobody said what came between.
    expect(weights('board-press-warmup-bar-build', 'STRICT PRESS')).toEqual(['50\u00a0kg', '', '', '', '70\u00a0kg']);
    expect(weights('board-wendler-531-plus', 'DEADLIFT')).toEqual(['50→70\u00a0kg', '50\u00a0kg × 10']);
    expect(weights('board-skill-squat-percent-sets-then-21-15-9', 'BACK SQUAT')).toEqual(['', '50→70\u00a0kg']);
  });

  it('working sets between max sets count only themselves', () => {
    const board = boards.find(({ name }) => name === 'board-squat-max-sets-around-working-sets')!;
    const page = postersOf(board.parsed).find((wod) => wod.title === 'BACK SQUAT')!;
    expect(linesOf(page)).toEqual(['Max Back Squat', '5 × 3', 'Max Back Squat']);
  });

  it('the reps line of the whole part is never printed under each of its rows', () => {
    const repeated = boards.flatMap(({ name, parsed }) => postersOf(parsed)
      .filter((wod) => wod.repsScheme && linesOf(wod).length > 1)
      .map((wod) => `${name} — ${wod.repsScheme} under ${linesOf(wod).length} rows`));
    expect(repeated).toEqual([]);
  });
});
