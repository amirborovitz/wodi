/**
 * scoreboard.ts — how often the app gets a real board RIGHT, end to end.
 *
 * Every board in fixtures/scoreboard/ carries an answer key written by a person who knows
 * CrossFit, in plain words: what the athlete did, which questions the chat should ask them, and
 * what one athlete's totals are. The board is read by the AI (recorded answers, offline), the
 * athlete's answers are played through the app's own chat, and the save is compared with the key.
 *
 * It MEASURES; it does not freeze. A board the app gets wrong stays in, listed as wrong, until
 * the app gets it right. Never edit a key to match what the app does — only to match the board.
 *
 *   npm run scoreboard                 every board, offline (recorded AI reads)
 *   npm run scoreboard -- --live       read boards with no recorded AI answer live, and record them
 *                                      (costs OpenAI credits — ask the owner first)
 *
 * Writes fixtures/scoreboard-report.txt, plain words, one block per board.
 *
 * The key speaks in TOPICS, never the app's internals, so it survives any refactor:
 *   "<part> · <topic>" — part is 1, 2, … in board order; topic is one of
 *   time · rounds · unfinished round · rung · <Movement> weight · <Movement> reps · <Movement> cal ·
 *   <Movement> distance · <Movement> seconds · my share · times · <Movement> choice · score
 * Only this file maps today's chat questions to topics (`topicOf`). A refactor changes that one
 * function, never a key.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { ParsedWorkout, MovementTotal } from '../src/types';
import type { StoryExerciseResult } from '../src/components/logging/story/types';
import { boardResults } from '../src/components/tellWodi/boardResults';
import { openSlots, applyAnswer, nextQuestion, EMPTY_ANSWER, type ChatSlot, type SlotAnswer } from '../src/components/tellWodi/chatQuestions';
import { buildSavedWorkoutTotals, sessionPartnerScope } from '../src/services/savedWorkout';
import { installRecorder, installReplay, restoreOpenAI, type RecordedResponses } from './aiReplay';

type Value = number | string | string[] | { each?: number; total?: number } | { to: string; amount?: number; unit?: 'reps' | 'distance' | 'calories' };

interface KeyedBoard {
  name: string;
  /** Whose board: "owner" or where it came from. Boards from other boxes are the point. */
  box: string;
  board: string;
  /** What the athlete did, in words — the story the answers below tell. */
  story: string;
  athlete?: { sex: 'male' | 'female' };
  /** The athlete's answer to each topic the chat should ask. Every one of them must be asked. */
  answers: Record<string, Value>;
  /** Questions that are fine to ask or not (a ball's weight the board doesn't name). Not graded. */
  mayAsk?: string[];
  /** Said by the athlete without being asked ("did the run on the echo bike"): topic → swap. */
  volunteered?: Record<string, Value>;
  expect: {
    /** How many parts the board has — left out when the board can fairly be read either way. */
    parts?: number;
    /** One athlete's totals: "<part> · <Movement>" → "16 reps @ 100→120 kg", "1200 m", "40 reps". */
    saved: Record<string, string>;
  };
  /** The AI's recorded reads, keyed as aiReplay keys them. Absent = read live with --live. */
  aiResponses?: RecordedResponses;
  /** Or: borrow the recorded reads of a corpus board (fixtures/wods/<name>.json). */
  corpus?: string;
}

const DIR = path.resolve('fixtures/scoreboard');
const REPORT = path.resolve('fixtures/scoreboard-report.txt');
const live = process.argv.includes('--live');

// ─── Today's chat questions → topics (the ONE place that knows the app's internals) ──────────

function topicOf(slot: ChatSlot): string | null {
  const part = `${slot.exerciseIndex + 1}`;
  const name = (slot.movementNames?.[0] ?? slot.subject).replace(/^.*?:\s*/, '');
  const t = (topic: string): string => `${part} · ${topic}`;
  switch (slot.kind) {
    case 'time': return t('time');
    case 'rounds': return slot.id.endsWith('.extra') ? null : t('rounds');
    case 'partial': return t('unfinished round');
    case 'ladder': return t('rung');
    case 'reps': return t(`${slot.movementNames?.[0] ?? 'score'} reps`);
    case 'count': return t(`${name} ${slot.metric === 'calories' ? 'cal' : slot.metric === 'distance' ? 'distance' : 'reps'}`);
    case 'weight': return t(`${name} weight`);
    case 'maxset': return t(`${name} max set`);
    case 'distance': return t('distance');
    case 'duration': return t(`${slot.subject} seconds`);
    case 'score': return t('score');
    case 'share': return t('my share');
    case 'times': return t('times');
    case 'choice': return t(`${name} choice`);
    case 'swap': return t(`${name} swap`);
    case 'amount': return t(`${name} amount`);
    case 'sets': return t('sets done');
    case 'clarify': return t(`clarify: ${slot.subject}`);
    case 'unit': return null;
    default: return t(slot.kind);
  }
}

const norm = (s: string): string => s.toLowerCase().replace(/[-_]/g, ' ').replace(/\s+/g, ' ').trim()
  .split(' ').map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)).join(' ');

/** A key topic may name its alternatives: "2 · Bar Muscle-up reps|2 · Pull-up reps". */
const matches = (key: string, topic: string): boolean => key.split('|').some((k) => norm(k) === norm(topic));

function findKey<T>(record: Record<string, T> | undefined, topic: string): string | undefined {
  if (!record) return undefined;
  return Object.keys(record).find((k) => matches(k, topic));
}

const seconds = (v: string): number | null => {
  const m = v.match(/^(\d+):(\d{2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** The athlete's answer, in the chat's own answer shape. */
function toAnswer(slot: ChatSlot, value: Value): SlotAnswer {
  const a = (fields: Partial<SlotAnswer>): SlotAnswer => ({ id: slot.id, ...EMPTY_ANSWER, ...fields });
  if (value === 'skip') return a({ skipped: true });
  if (Array.isArray(value)) return a({ moves: value });
  if (typeof value === 'object' && 'to' in value) return a({ swapTo: value.to, swapAmount: value.amount ?? null, swapUnit: value.unit ?? null });
  if (typeof value === 'object') {
    // "8 each window" or "40 in total" — whichever the question asked, as the athlete would.
    if (slot.kind === 'count') return a({ count: (slot.total ? value.total : value.each) ?? value.each ?? value.total ?? null });
    return value.total != null ? a({ count: value.total }) : a({ count: value.each ?? null, perInterval: true });
  }
  if (typeof value === 'number') {
    if (slot.kind === 'weight') return a({ weight: value });
    if (slot.kind === 'share') return a({ count: value });
    return a({ count: value });
  }
  const clock = seconds(value);
  if (clock != null) return a({ seconds: clock });
  const build = value.match(/^([\d.]+)\s*→\s*([\d.]+)$/);
  if (build) return a({ weight: Number(build[1]), weightEnd: Number(build[2]) });
  const list = value.split(',').map((s) => Number(s.trim()));
  if (list.length > 1 && list.every((n) => Number.isFinite(n))) return a({ weights: list, weight: list[0], weightEnd: list[list.length - 1] });
  const rounds = value.match(/^(\d+)\s*\+\s*(\d+)$/);
  if (rounds) return a({ count: Number(rounds[1]), extraReps: Number(rounds[2]) });
  if (slot.kind === 'choice') return a({ choice: value });
  return a({ count: Number(value) || null });
}

// ─── Play ──────────────────────────────────────────────────────────────────────────────────────

interface Played { asked: string[]; results: StoryExerciseResult[] }

function play(parsed: ParsedWorkout, board: KeyedBoard): Played {
  const athlete = { sex: board.athlete?.sex ?? 'male', weightUnit: 'kg' as const };
  let results = boardResults(parsed, athlete);
  const closed = new Set<string>();
  // What the athlete says unprompted lands first, on the open slot it is about.
  for (const [topic, value] of Object.entries(board.volunteered ?? {})) {
    const slot = openSlots(results, closed, new Map(), parsed.teamSize).find((s) => { const t = topicOf(s); return t != null && matches(topic, t); });
    if (slot) { results = applyAnswer(results, slot, toAnswer(slot, value)).results; closed.add(slot.id); }
  }
  const asked: string[] = [];
  for (let guard = 0; guard < 60; guard += 1) {
    const slots = openSlots(results, closed, new Map(), parsed.teamSize);
    const question = nextQuestion(slots, results);
    if (!question) break;
    for (const id of question.slotIds) {
      const slot = slots.find((s) => s.id === id);
      if (!slot) continue;
      closed.add(slot.id);
      const topic = topicOf(slot);
      if (topic == null) { results = applyAnswer(results, slot, { id: slot.id, ...EMPTY_ANSWER, unit: 'kg' }).results; continue; }
      asked.push(topic);
      const key = findKey(board.answers, topic);
      // A question the key doesn't have is one the athlete shouldn't have been asked: they skip it.
      const answer = key ? toAnswer(slot, board.answers[key]) : { id: slot.id, ...EMPTY_ANSWER, skipped: true };
      results = applyAnswer(results, slot, answer).results;
    }
    if (!question.slotIds.some((id) => closed.has(id))) throw new Error(`"${question.text}" answers nothing`);
  }
  return { asked, results };
}

function describeRow(m: MovementTotal): string {
  const r = (x: number): number => Math.round(x);
  const amount = m.totalReps ? `${r(m.totalReps)} reps` : m.totalCalories ? `${r(m.totalCalories)} cal`
    : m.totalDistance ? `${r(m.totalDistance)} m` : '0';
  // The save stores a pair's combined weight with its count; the athlete says it per bell.
  const n = m.implementCount ?? 1;
  const each = (w: number): string => (n > 1 ? `${n}×${w / n}` : `${w}`);
  const weight = m.weightProgression && m.weightProgression.length > 1
    ? `${each(m.weightProgression[0])}→${m.weightProgression[m.weightProgression.length - 1]}`
    : m.weight ? each(m.weight) : '';
  return weight ? `${amount} @ ${weight} ${m.unit === 'lb' ? 'lb' : 'kg'}` : amount;
}

// ─── Grade ─────────────────────────────────────────────────────────────────────────────────────

interface Grade { name: string; box: string; right: boolean; lines: string[] }

function grade(board: KeyedBoard, parsed: ParsedWorkout, played: Played): Grade {
  const lines: string[] = [];
  const wrong: string[] = [];
  const scope = sessionPartnerScope(parsed);
  const saved = buildSavedWorkoutTotals(parsed, played.results, scope.partnerFactor, board.athlete?.sex ?? 'male').breakdownFromResults.movements;

  const parts = parsed.exercises.length;
  if (board.expect.parts != null && parts !== board.expect.parts) wrong.push(`read as ${parts} part(s), the board has ${board.expect.parts}`);

  const shouldAsk = Object.keys(board.answers);
  const allowed = board.mayAsk ?? [];
  const extra = played.asked.filter((t) => !shouldAsk.some((k) => matches(k, t)) && !allowed.some((k) => matches(k, t)));
  const missing = shouldAsk.filter((k) => !played.asked.some((t) => matches(k, t)));
  extra.forEach((t) => wrong.push(`asked something it shouldn't: ${t}`));
  missing.forEach((t) => wrong.push(`never asked: ${t}`));

  // Holds and rows with no amount (a range nobody was asked) are not totals anyone reads.
  const counted = saved.filter((m) => (m.totalReps ?? 0) > 0 || (m.totalCalories ?? 0) > 0 || (m.totalDistance ?? 0) > 0);
  const got = new Map(counted.map((m) => [`${(m.exerciseIndex ?? 0) + 1} · ${m.name}`, describeRow(m)]));
  // A key may name a row several ways ("2 · Shuttle Run|2 · 50 ft Shuttle Run") and accept a
  // count in either unit the board allows ("40 reps|610 m") — the naming is the AI's, the numbers aren't.
  for (const [key, want] of Object.entries(board.expect.saved)) {
    const k = [...got.keys()].find((g) => matches(key, g));
    if (!k) wrong.push(`saved nothing for ${key} (should be ${want})`);
    else if (!want.split('|').includes(got.get(k)!)) wrong.push(`${key}: saved ${got.get(k)}, should be ${want}`);
  }
  for (const k of got.keys()) {
    if (!Object.keys(board.expect.saved).some((e) => matches(e, k))) wrong.push(`saved a row nobody did: ${k} ${got.get(k)}`);
  }

  lines.push(`${wrong.length === 0 ? 'RIGHT' : 'WRONG'}  ${board.name}  (${board.box})`);
  lines.push(`  did: ${board.story}`);
  lines.push(`  asked: ${played.asked.join(' | ') || 'nothing'}`);
  lines.push(`  saved: ${[...got.entries()].map(([k, v]) => `${k} ${v}`).join(' | ') || 'nothing'}`);
  wrong.forEach((w) => lines.push(`  ✗ ${w}`));
  return { name: board.name, box: board.box, right: wrong.length === 0, lines };
}

// ─── Main ──────────────────────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  process.env.OPENAI_API_KEY ??= 'replay-only';
  const { parseWorkoutSession } = await import('../src/services/openai');
  const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).sort();
  const grades: Grade[] = [];
  const quiet = { info: console.info, warn: console.warn, log: console.log, table: console.table };

  for (const file of files) {
    const full = path.join(DIR, file);
    const board = JSON.parse(fs.readFileSync(full, 'utf8').replace(/^﻿/, '')) as KeyedBoard;
    const recorded = board.aiResponses
      ?? (board.corpus ? JSON.parse(fs.readFileSync(path.resolve('fixtures/wods', `${board.corpus}.json`), 'utf8')).aiResponses : undefined);
    let parsed: ParsedWorkout;
    Object.assign(console, { info: () => {}, warn: () => {}, log: () => {}, table: () => {} });
    try {
      if (recorded) {
        installReplay(recorded);
        parsed = await parseWorkoutSession(board.board);
      } else if (live) {
        const store = installRecorder();
        parsed = await parseWorkoutSession(board.board);
        board.aiResponses = store;
        fs.writeFileSync(full, `${JSON.stringify(board, null, 2)}\n`);
      } else {
        grades.push({ name: board.name, box: board.box, right: false, lines: [`NOT READ  ${board.name}  (${board.box}) — no recorded AI read; run with --live`] });
        continue;
      }
    } catch (error) {
      grades.push({ name: board.name, box: board.box, right: false, lines: [`WRONG  ${board.name}  (${board.box})`, `  ✗ the board could not be read: ${(error as Error).message.split('\n')[0]}`] });
      continue;
    } finally {
      restoreOpenAI();
      Object.assign(console, quiet);
    }
    grades.push(grade(board, parsed, play(parsed, board)));
  }

  const read = grades.filter((g) => !g.lines[0].startsWith('NOT READ'));
  const right = read.filter((g) => g.right).length;
  const pct = read.length ? Math.round((right / read.length) * 100) : 0;
  const group = (box: string): string => (box === 'owner' || box === 'made up' ? box : 'other boxes');
  const groups = [...new Set(read.map((g) => group(g.box)))];
  const header = [
    `SCOREBOARD — ${right} of ${read.length} boards right (${pct}%)`,
    `  ${groups.map((name) => { const of = read.filter((g) => group(g.box) === name); return `${name}: ${of.filter((g) => g.right).length}/${of.length}`; }).join(' · ')}`
      + (grades.length > read.length ? ` · not read yet: ${grades.length - read.length}` : ''),
    '',
  ];
  const report = [...header, ...grades.flatMap((g) => [...g.lines, ''])].join('\n');
  fs.writeFileSync(REPORT, report);
  console.log(header.join('\n'));
  grades.filter((g) => !g.right).forEach((g) => console.log(g.lines.filter((l) => !l.startsWith('  did') && !l.startsWith('  asked') && !l.startsWith('  saved')).join('\n')));
  console.log(`\nfull report: ${path.relative(process.cwd(), REPORT)}`);
}

main().catch((error) => { console.error(error); process.exit(1); });
