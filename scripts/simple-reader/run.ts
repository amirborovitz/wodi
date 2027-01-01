/** Reads the test photos live with the app's new reader and scores what the app would save. tsx run.ts <token|dry> <photoDir> <outFile> [repeats]. Env: CAP = most dollars to spend, EXAM_ONLY, WORDS = a finished run whose copied lines are sent as text, as ChatGPT does, BOARDS = 22,12 (a board without known totals is read and shown, not scored). Stops at the first refusal; resumes. */
import fs from 'node:fs';
import { boardRequest, readingToWorkout } from '../../src/services/boardReader/readBoard';
import type { BoardReading } from '../../src/services/boardReader/reading';
import { openAIRequest } from '../../src/services/parseModel';
import { buildSavedWorkoutTotals, sessionPartnerScope } from '../../src/services/savedWorkout';
import { ATHLETE, logAsWritten } from '../lib/asWritten';
import { TRUTH, amountOf, type Total } from './truth';

interface Out { ms: number; tokens: [number, number]; reading: BoardReading }
const [tokenFile, dir, file, repeats = '1'] = process.argv.slice(2);
const dry = tokenFile === 'dry';
const token = dry ? '' : fs.readFileSync(tokenFile, 'utf8').replace(/^\uFEFF/, '').trim();
const out: Record<string, Out> = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
const boards = process.env.BOARDS ? process.env.BOARDS.split(',').map(Number) : Object.keys(TRUTH).map(Number).filter((n) => !process.env.EXAM_ONLY || n > 11);
const words: Record<string, Out> | null = process.env.WORDS ? JSON.parse(fs.readFileSync(process.env.WORDS, 'utf8')) : null;
const CAP = Number(process.env.CAP ?? 1), RESERVE = 0.12;
let spent = 0, flying = 0, refused = '';

async function read(n: number): Promise<Out> {
  const body = openAIRequest(boardRequest(words ? { text: words[`${n}.1`].reading.copied.join('\n') } : { photo: fs.readFileSync(`${dir}/s${n}.jpg`).toString('base64') }, { sex: 'male', weightUnit: n === 11 ? 'lb' : 'kg' }, '2027-01-01'), 'gpt-5.5');
  const started = Date.now();
  const res = await fetch('https://us-central1-wodboard-17f3d.cloudfunctions.net/wodiModel', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ data: { body } }) });
  const j = await res.json() as { result?: { choices: { message: { content: string } }[]; usage: { prompt_tokens: number; completion_tokens: number } }; error?: { message: string } };
  if (!res.ok || !j.result) { refused = `${res.status} ${j.error?.message}`; throw new Error(refused); }
  // List price, nothing counted as cached: the real bill is never higher.
  spent += (j.result.usage.prompt_tokens * 5 + j.result.usage.completion_tokens * 30) / 1e6;
  return { ms: Date.now() - started, tokens: [j.result.usage.prompt_tokens, j.result.usage.completion_tokens], reading: JSON.parse(j.result.choices[0].message.content) };
}

/** What the app saves for an athlete who did the board as written (5 rounds where it leaves them open). */
function saved(reading: BoardReading): { totals: Total[]; cards: number } {
  const parsed = readingToWorkout(reading);
  let cards = 0;
  const answers = logAsWritten(parsed, () => { cards += 1; });
  const { movements } = buildSavedWorkoutTotals(parsed, answers, sessionPartnerScope(parsed).partnerFactor, ATHLETE.sex).breakdownFromResults;
  return { cards, totals: movements.flatMap((m) => ([['reps', m.totalReps], ['cal', m.totalCalories], ['m', m.totalDistance]] as const).flatMap(([unit, value]) => (value ? [{ name: m.name, unit, value }] : []))) };
}

const jobs = Array.from({ length: Number(repeats) }, (_, r) => boards.map((n) => ({ n, key: `${n}.${r + 1}` }))).flat().filter((j) => !out[j.key]);
if (dry) console.log(`${jobs.length} readings to do`);
else await Promise.all(Array.from({ length: 6 }, async () => {
  for (let job = jobs.shift(); job && !refused; job = jobs.shift()) {
    if (spent + (flying + 1) * RESERVE > CAP) { refused = `spending limit $${CAP} reached`; break; }
    flying += 1;
    try { out[job.key] = await read(job.n); fs.writeFileSync(file, JSON.stringify(out, null, 1)); } catch (e) { console.log('failed', job.key, (e as Error).message.slice(0, 160)); } finally { flying -= 1; }
  }
}));
let right = 0, all = 0; const ms: number[] = [], cards: number[] = [];
for (const [key, o] of Object.entries(out)) {
  const truth = TRUTH[parseInt(key, 10)] ?? [];
  try {
    const got = saved(o.reading);
    cards.push(got.cards); ms.push(o.ms);
    for (const t of truth) { const v = amountOf(t, got.totals, truth); all += 1; if (v === t[2] || (t[3] != null && v === t[3])) right += 1; else console.log(`miss #${key} ${t[0]} ${v ?? '-'} (right ${t[2]})`); }
  } catch (e) { all += truth.length; console.log(`#${key} could not be saved: ${(e as Error).message}`); }
}
const mid = (l: number[]): number => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)] ?? 0;
console.log(`saved totals right ${right}/${all}; cards middle ${mid(cards)} most ${Math.max(0, ...cards)}; time middle ${Math.round(mid(ms) / 1000)}s slowest ${Math.round(Math.max(0, ...ms) / 1000)}s; spent at most $${spent.toFixed(2)}${refused ? `; STOPPED ${refused}` : ''}`);
