/**
 * What this device remembers about someone's first days: that they were new here, whether they put
 * the first-time tiles away, and how many visits they've had since their first poster.
 * No record = they were never new on this device, so nothing first-time is ever shown to them.
 */
export interface FirstTimeRecord {
  tilesHidden: boolean;
  /** Visits since the first poster, counting the one it was made in. 0 = no poster yet. */
  visitsSincePoster: number;
}

export type FirstTimePhase = 'checking' | 'first' | 'returning';

/** The formats Wodi reads, shown as things to say. */
export const WORKOUT_EXAMPLES = ['Fran 4:12 Rx', '12 min AMRAP, 5 + 6', 'Back squat 5×5 @ 100 kg'] as const;
/** After the first poster: Wodi answers questions too. */
export const QUESTION_EXAMPLES = ["How's my squat going?"] as const;
const QUESTION_VISITS = 3;

export const NEW_HERE: FirstTimeRecord = { tilesHidden: false, visitsSincePoster: 0 };

/** Before the account's workouts are read: what is already known. */
export function knownPhase(totalWorkouts: number, record: FirstTimeRecord | null): FirstTimePhase {
  if (totalWorkouts > 0 || (record && record.visitsSincePoster > 0)) return 'returning';
  return record ? 'first' : 'checking';
}

export function examplesFor(phase: FirstTimePhase, record: FirstTimeRecord | null): readonly string[] {
  if (phase === 'first') return WORKOUT_EXAMPLES;
  const visits = phase === 'returning' ? record?.visitsSincePoster ?? 0 : 0;
  return visits >= 1 && visits <= QUESTION_VISITS ? QUESTION_EXAMPLES : [];
}

const keyFor = (uid: string): string => `wodi:first-time:${uid}`;

function readFirstTime(uid: string): FirstTimeRecord | null {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(keyFor(uid)) ?? 'null');
    if (!parsed || typeof parsed !== 'object') return null;
    const { tilesHidden, visitsSincePoster } = parsed as Partial<FirstTimeRecord>;
    return { tilesHidden: tilesHidden === true, visitsSincePoster: typeof visitsSincePoster === 'number' ? visitsSincePoster : 0 };
  } catch { return null; }
}

const thisVisit = new Map<string, FirstTimeRecord | null>();

/** The record as this visit begins: once there is a first poster, opening the app is one more visit. */
export function openFirstTime(uid: string, hasWorkouts: boolean): FirstTimeRecord | null {
  const opened = thisVisit.get(uid);
  if (opened !== undefined) return opened;
  let record = readFirstTime(uid);
  if (record && (hasWorkouts || record.visitsSincePoster > 0)) {
    record = { ...record, visitsSincePoster: record.visitsSincePoster + 1 };
    writeFirstTime(uid, record);
  }
  thisVisit.set(uid, record);
  return record;
}

export function writeFirstTime(uid: string, record: FirstTimeRecord): void {
  try { localStorage.setItem(keyFor(uid), JSON.stringify(record)); } catch { /* storage blocked: it holds for this visit */ }
}
