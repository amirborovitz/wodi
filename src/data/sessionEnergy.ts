/**
 * Roughly how many calories a session cost — THE one estimate. Today's "This week" strip shows
 * its middle ("~1,100 kcal"); the recap's energy card shows its band.
 *
 * Built from the session's PARTS, the way a CrossFit class runs:
 * - each METCON part (the AI's `type` 'wod', or a 'cardio' piece) for its own time: the athlete's
 *   finish on a for-time part, else the clock the board set;
 * - each STRENGTH part (or skill block) for its clock, or about 15 minutes when it has none;
 * - the rest of the class — warm-up, set-up — about 15 minutes.
 * A session that is nothing but metcon is metcon for all of its own time.
 *
 * Rates are per kg of body weight per minute, as a band — there is no heart rate, so the same
 * AMRAP sandbagged and emptied look identical. The metcon middle, 0.21 (≈15 kcal a minute at
 * 70 kg), was set by the owner on 2026-12-13 against an easy run (~300–350 kcal per 30 min at
 * 70 kg): a metcon is harder. Checked on his real sessions: a regular class with a strength part
 * lands about 450–600, a long metcon higher.
 */

import type { Exercise } from '../types';
import { blockClockSeconds } from '../utils/blockClock';

/** The fields of a saved part its time is read from. */
export type EnergyPart = Partial<Pick<Exercise,
  'type' | 'loggingMode' | 'sets' | 'workDuration' | 'restDuration' | 'intervalCount'
  | 'intervalSeconds' | 'intervalRestSeconds' | 'partnerWorkout' | 'partnerSplit'>>;

export interface EnergyWorkout {
  /** Minutes on the session's clock. */
  duration?: number;
  exercises?: readonly EnergyPart[];
}

interface Band {
  low: number;
  high: number;
}

/** kcal per kg per minute. */
const METCON_RATE: Band = { low: 0.18, high: 0.24 };
const STRENGTH_RATE: Band = { low: 0.08, high: 0.12 };
const CLASS_RATE: Band = { low: 0.07, high: 0.1 };

/** A strength or skill part saved without a clock of its own. */
const UNTIMED_STRENGTH_MINUTES = 15;
/** Warm-up and the rest of the class around the parts on the board. */
const CLASS_MINUTES = 15;

const isMetcon = (part: EnergyPart): boolean => part.type === 'wod' || part.type === 'cardio';

/** A part's own minutes: the athlete's finish on a for-time part, else the board's clock. 0 = none. */
function partMinutes(part: EnergyPart): number {
  const finish = part.loggingMode === 'for_time'
    ? Math.max(0, ...(part.sets ?? []).map((set) => set.time ?? 0))
    : 0;
  return (finish > 0 ? finish : blockClockSeconds(part)) / 60;
}

interface SessionMinutes {
  metcon: number;
  strength: number;
}

function sessionMinutes(w: EnergyWorkout): SessionMinutes {
  const parts = w.exercises ?? [];
  const metconParts = parts.filter(isMetcon);
  const timedMetcon = metconParts.reduce((s, p) => s + partMinutes(p), 0);
  // Nothing but metcon (or no parts saved at all): the session's own time is all metcon.
  if (metconParts.length === parts.length) return { metcon: Math.max(timedMetcon, w.duration ?? 0), strength: 0 };
  // Otherwise a part with no time of its own — a lift, a skill block, accessory sets — is about
  // a strength block's worth, never nothing.
  const strength = parts
    .filter((p) => !isMetcon(p) || partMinutes(p) === 0)
    .reduce((s, p) => s + (partMinutes(p) || UNTIMED_STRENGTH_MINUTES), 0);
  return { metcon: timedMetcon, strength };
}

export interface EnergyEstimate {
  low: number;
  high: number;
  /** The middle of the band — what Today's strip shows. */
  mid: number;
}

/** One session's calories, unrounded. */
export function sessionEnergy(w: EnergyWorkout, bodyweight: number): EnergyEstimate {
  const { metcon, strength } = sessionMinutes(w);
  const at = (pick: (b: Band) => number): number =>
    bodyweight * (metcon * pick(METCON_RATE) + strength * pick(STRENGTH_RATE) + CLASS_MINUTES * pick(CLASS_RATE));
  const low = at((b) => b.low);
  const high = at((b) => b.high);
  return { low, high, mid: (low + high) / 2 };
}

/** Many sessions, summed. */
export function periodEnergy(ws: readonly EnergyWorkout[], bodyweight: number): EnergyEstimate {
  return ws.reduce<EnergyEstimate>((sum, w) => {
    const e = sessionEnergy(w, bodyweight);
    return { low: sum.low + e.low, high: sum.high + e.high, mid: sum.mid + e.mid };
  }, { low: 0, high: 0, mid: 0 });
}

/** To a precision the estimate can support: tens under 1,000, hundreds above. */
export function roundEnergy(kcal: number): number {
  return kcal >= 1000 ? Math.round(kcal / 100) * 100 : Math.round(kcal / 10) * 10;
}
