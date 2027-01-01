/**
 * posterData.ts — PosterWod data structure + builder from CelebrationData.
 *
 * buildPosterWod() converts CelebrationData (computed by useCelebrationData)
 * into the flat PosterWod shape that the three skin components render.
 *
 * rowsOf() flattens a PosterWod into a mixed array of block-header rows and
 * movement line rows — exactly matching the design reference.
 */

import type { CelebrationData } from '../../../../hooks/useCelebrationData';
import type { ArtifactSection, ArtifactRow, StoryMovementLine, HeroResult, LinePart, RxLoad } from '../../types';
import type { Exercise, MovementTotal, Achievement, WorkoutFormat } from '../../../../types';
// Value import from helpers directly (not the useCelebrationData re-export): the hook module
// transitively initializes Firebase, which the Node poster-corpus harness must never load.
import { isClimbingScheme, shouldLogCelebrationDebug, prescribesSingleMovement, buildIntervalSchemeLine, schemeStatesRest, partFormat, abbreviateMovementForPoster } from '../../helpers';
import { formatPosterLoad } from '../../posterFormatters';
import { formatPeakLoadValue, getExercisePeakLoad } from '../../movementResolution';
import type { PeakLoad } from '../../movementResolution';
import { movementNameTokens } from '../../../../utils/movementNameMatch';
import { timeCapLabelFromText } from '../../../../utils/timeCap';
import { blockCadence, formatCadenceTitle } from '../../../../utils/blockClock';
import { isTabataBlock, isCoreTabataBlock } from '../../../../utils/coreTabata';
import { isBodyCarePart } from '../../../../utils/mobilitySession';
import { offClockSetCount } from '../../../../utils/sectionShape';
import { isMaxEffortPractice } from '../../mainPart';
import { parseSourceDate } from '../../../../utils/workoutDate';
import { prescribesUnbrokenMax } from '../../../logging/story/types';
import type { ReplayFace } from '../../../replay/figure/face';

// ─── Types ─────────────────────────────────────────────────────────────────

export interface PosterTotal {
  label: string; // 'REPS', 'KM', 'CAL', 'TONS'
  value: string;
}

export interface PosterWod {
  /**
   * How much the shared 9:16 image steps its rows down to fit (content rules §9 steps 1–2):
   * 1 or absent is full size. Set only by usePosterFrame; the result never takes it.
   */
  rowsZoom?: number;
  /**
   * The shared 9:16 image needs room (content rules §9 step 0b): the template's decoration shrinks
   * or goes before any text does — the result's number keeps its size. Set only by usePosterFrame.
   */
  compactDecor?: boolean;
  /**
   * Whose side of a "40/60kg" Rx is theirs — known only on the athlete's own workout (never on
   * someone else's poster in the feed), so it states "Rx 60" there and the pair everywhere else.
   */
  athleteSex?: 'male' | 'female';
  /** The face the replay's athlete wears (their cartoon, else photo) — only on their own workout. */
  athleteFace?: ReplayFace;
  /** Their Mini-me's drawn athlete and how it ends — only on their own workout. */
  athleteCharacter?: string;
  athleteFinish?: string;
  type: string;         // 'FOR TIME', 'AMRAP', 'STRENGTH', …
  title: string | null; // Named WOD title (CINDY, FRAN…) or null
  date: string;         // 'MAY 14 26'
  format: string;       // '12 ROUNDS', '4 SETS', '12-MIN AMRAP'
  sub: string;          // '30 MIN CAP', '12 min', …
  // Strength only: every completed set's reps spelled out in full ("6-6-5-4-3 reps"), never
  // truncated. Rendered as a quiet sub-line under the movement row, separate from `format`
  // (which states only the set count) — see formatPosterStrengthRepsSequence.
  repsScheme?: string;
  blocks: PosterBlock[];
  // meta: quiet context beside the hero score — "12:00 CAP" for a plain AMRAP, or "into round 7"
  // for a ladder AMRAP's partial reps. No rep-total field by design — the poster never carries a
  // checkable reps total for a ladder score; see buildAmrapResultMeta.
  // The hero. `scores` is present ONLY for a piece made of several independently-timed blocks
  // (two 6-minute AMRAPs, four 3-minute windows — any number): one clock, one score, and no
  // total, because adding independent scores gives a number that describes no part of the
  // workout. Skins that see it render every entry side by side in the hero slot instead of
  // `value`, and the block header rows drop their own copy so each number is printed once.
  result: { label: string; value: string; meta?: string; narrative?: string; scores?: PosterHeroScore[] };
  rx: string | null;    // "RX'D" | "PR" | null
  totals: PosterTotal[]; // Supporting stats for the brand strip
  ep: number;            // Effort Points — shown in brand strip
  teamSize: number;      // Partner workout team size (1 = solo) — SESSION-level, set once by the
                         // AI for the whole multi-part workout. Never use this alone to decide
                         // whether THIS page/card shows partner UI — a sibling part being
                         // partnered does not make this one partnered. Use isPartnerConfirmed.
  // True only when this specific card/page's own content confirmed partner/round-trade language
  // (derived from ArtifactSection.isPartnerConfirmed). Gates ALL partner-specific poster UI —
  // round ledger, TEAM|ME header, "OUR ___" hero label, format-line override. False for an
  // unconfirmed part even when teamSize > 1 at the session level (e.g. a solo strength block
  // sharing a session with a partnered metcon).
  isPartnerConfirmed: boolean;
  // This card's own part was done with a partner — the AI's answer for the part, whether or not
  // the board also split the work (isPartnerConfirmed). Says PARTNER in the format pill; nothing else.
  withPartner: boolean;
  /**
   * The piece's standout sums, one handwritten line under the last row ("3.6 km on the bike ·
   * 360 reps", content rules §4). Absent when the rows don't carry their totals.
   */
  highlight?: string;
  // A word every row's number would end in ("TOTAL"), said once above the numbers column instead
  // (rules §4). Set only by sayEachFactOnce, which takes the word off the rows at the same time.
  valueHeader?: string;
  // Partner-workout display mode. 'rounds' (partners trade whole rounds, IGUG) means skins must
  // render the round ledger (`rounds` below) instead of a per-movement personal number. 'reps'
  // (flat shared total, no round structure) keeps the existing per-movement TEAM|ME number.
  // 'sections' keeps partner hero/title treatment but renders section prescription rows without
  // a ledger or TEAM/ME header.
  // Meaningless unless isPartnerConfirmed is true.
  split: 'reps' | 'rounds' | 'sections';
  // Round-ledger chips — only present when split === 'rounds'. 'me'/'partner' = whose round;
  // 'pending' = not yet reached (time-capped/partial finish), a flat symbolic state never a
  // computed partial.
  rounds?: ('me' | 'partner' | 'pending')[];
}

export interface PosterHeroScore {
  /** Which clock this number came off — the board's own shorthand ("B.1", "A"). */
  label: string;
  value: string;
  unit?: string;
}

export interface PosterBlock {
  kind: 'block';
  label: string;
  /** The label is the section's caption (the board's structure), not a name — said elsewhere, it goes. */
  labelIsCaption?: true;
  cap?: string;
  score?: string;
  scoreSub?: string;
  /**
   * This header opens a block that ran its own clock, so skins draw a rule across the rest of
   * the row. A gap is not a boundary: without the rule, two separately-timed AMRAPs read as one
   * list with a blank line in it, and nothing on the card says where the first clock stopped.
   */
  ruled?: boolean;
  /**
   * How many times this part goes round ("4" → drawn "4×"). The structure of the piece, so
   * every skin draws it big at the right of the header — the first thing a reader finds.
   */
  repeat?: number;
  /**
   * "TOTAL", once, at the right of this header — the header over the first numbers the rows
   * total (content rules §4). Set only by sayEachFactOnce.
   */
  valueHeader?: string;
}

export interface PosterLine {
  kind: 'line';
  rx: string;   // "10 Deadlift"
  /** How the board says the load of a stretch with no weight told; ends the line (sayEachFactOnce). */
  loadAsWritten?: string;
  load: string; // "60/40kg" (prescribed)
  mine: string; // "60kg" (what user did)
  total?: string;
  team: string; // "50" — per-partner share of the prescribed total (partner workouts only)
  // True only when `team` really is a partner share (ArtifactRow.teamShare). The team/me slots
  // are also reused for unrelated "value + load" pairs on solo posters, so this is what tells a
  // genuine TEAM|ME row from that reuse — without it the pairs legend labels a total and a
  // barbell weight as if they were the two athletes' numbers.
  isPartnerShare?: boolean;
  roundLabel?: string; // "R1", "R2", "BUY-IN" — rendered as a chip, not baked into rx
  // This row IS a whole station of a rotation ("ST. 3") — one line that stands for a piece of
  // equipment the athlete visited N times, not one movement inside a round. Skins draw it as a
  // single baseline (badge · name · tally) with a rule above it, so five stations scan as a list.
  // A round chip ("R1", "BUY-IN") is NOT this: those rows are movements within one round.
  station?: boolean;
  // The board's movement, when `rx` names the athlete's substitute for it. Kept OUT of `rx` so
  // it can be drawn quieter than the movement that was actually done — see getMovementValueParts.
  swapFrom?: string;
  /** The board's line when `rx` is an easier movement: tagged SCALED, with "Rx: …" under it. */
  scaledFrom?: string;
  /** What the athlete did each round where `rx` states the board's range: a small "✓ 20" beside it. */
  did?: number;
  /** The Nth station of a rotation: its number leads the line. */
  stationNumber?: number;
  /** The board's Rx as numbers — see ArtifactRow.rxLoad. */
  rxLoad?: RxLoad;
  // Ascending-ladder AMRAP bar-chart track — see ArtifactRow.ladderTrack. When present, skins
  // render the normal rx/load/mine row AND additionally render this chart right below it.
  ladderTrack?: { reps: number[]; step: number; partial?: number; partialMoves?: { done: number; total: number }; cadence?: string; complete?: boolean };
  // The movements this line names when it names several (ArtifactRow.parts). Absent: one.
  parts?: LinePart[];
}

export type PosterRow = PosterBlock | PosterLine;

// ─── rowsOf ───────────────────────────────────────────────────────────────

/**
 * Flattens PosterWod.blocks into a mixed array of block-header + line rows.
 * Lines are synthesised from the block's own rows array (attached during build).
 */
export function rowsOf(wod: PosterWod): PosterRow[] {
  return (wod as PosterWodInternal)._rows ?? [];
}

// Internal shape — rows are stored on a hidden field during build to avoid
// bloating the public interface with a multi-level structure.
interface PosterWodInternal extends PosterWod {
  _rows: PosterRow[];
}

/** How many movement rows the poster prints. */
export function posterLineCount(wod: PosterWod): number {
  return rowsOf(wod).filter((row) => row.kind === 'line').length;
}

/**
 * The poster folded to `keepLines` movement rows: block middles first into "+N MORE" (content rules §9)
 * step 3 — how a long poster fits a fixed frame (the shared 9:16 image, Today's rail) and keeps
 * its title, block headers and result. The fold is an ordinary line, so every skin draws it in
 * its own type; the full workout is a tap away.
 */
export function collapsePosterRows(wod: PosterWod, keepLines: number): PosterWod {
  const rows = rowsOf(wod);
  const total = posterLineCount(wod);
  if (keepLines >= total) return wod;
  // Content rules §9 step 3: fold each block's rows into "+N MORE", the longest block first —
  // its middle rows go first, then its last, then its first, so a short block can fold to its
  // header and one line. Block headers, BUY-IN / CASH-OUT and the result never go. Folding h
  // rows into one "+N MORE" line saves h − 1.
  const blocks: number[][] = [];
  rows.forEach((row, i) => {
    if (row.kind === 'block' || blocks.length === 0) blocks.push([]);
    if (row.kind === 'line') blocks[blocks.length - 1].push(i);
  });
  const hidden = blocks.map(() => 0);
  const shownIn = (b: number): number => blocks[b].length - hidden[b] + (hidden[b] > 0 ? 1 : 0);
  let toSave = total - keepLines;
  while (toSave > 0) {
    let pick = -1;
    blocks.forEach((lines, b) => {
      const canFold = hidden[b] + (hidden[b] === 0 ? 2 : 1) <= lines.length;
      if (canFold && (pick < 0 || shownIn(b) > shownIn(pick))) pick = b;
    });
    if (pick < 0) break;
    hidden[pick] += hidden[pick] === 0 ? 2 : 1;
    toSave -= 1;
  }
  if (toSave === 0) {
    // Which rows a block hides, in the order it gives them up: middle, then last, then first.
    const foldOrder = (lines: number[]): number[] => [...lines.slice(1, -1), ...lines.slice(-1), lines[0]];
    const skip = new Set<number>();
    const moreAt = new Map<number, number>();
    blocks.forEach((lines, b) => {
      if (hidden[b] === 0) return;
      const gone = foldOrder(lines).slice(0, hidden[b]);
      gone.forEach((i) => skip.add(i));
      moreAt.set(Math.min(...gone), hidden[b]);
    });
    const out: PosterRow[] = [];
    rows.forEach((row, i) => {
      const folded = moreAt.get(i);
      if (folded != null) out.push({ kind: 'line', rx: `+${folded} MORE`, load: '', mine: '', team: '' });
      if (!skip.has(i)) out.push(row);
    });
    return { ...wod, _rows: out } as PosterWodInternal;
  }
  // Too few rows inside the blocks to fold that far: cut from the end, which still keeps the
  // title and the result.
  const kept: PosterRow[] = [];
  let lines = 0;
  for (const row of rows) {
    if (row.kind === 'line') {
      if (lines === keepLines) break;
      lines += 1;
    }
    kept.push(row);
  }
  while (kept.length > 0 && kept[kept.length - 1].kind === 'block') kept.pop();
  const more: PosterLine = { kind: 'line', rx: `+${total - lines} MORE`, load: '', mine: '', team: '' };
  return { ...wod, _rows: [...kept, more] } as PosterWodInternal;
}

// ─── Helpers ──────────────────────────────────────────────────────────────

const GENERIC_TITLE_PATTERNS = [
  /^today'?s\s+workout$/i,
  /^workout$/i,
  /^wod$/i,
  /^my\s+workout$/i,
  // Format-description strings that get stored as titles
  /^for\s+time$/i,
  /^amrap$/i,
  /^strength$/i,
  /^metcon$/i,
  /^emom$/i,
  /^tabata$/i,
  /^intervals?$/i,
  /^\d+\s*(?:rounds?|times?)\s+for\s+time$/i,   // "5 Rounds For Time", "8 Times For Time"
  /^\d+\s*rounds?$/i,                 // "5 Rounds"
  /^\d+\s*sections?\s+for\s+time(?:\s*[•·-]\s*.*)?$/i,
  /^\d+[-\s]min\s+amrap$/i,           // "12-Min AMRAP"
  /^amrap\s+\d+(\s*min)?$/i,          // "AMRAP 12", "AMRAP 12 Min"
  /^pairs?\s+amrap(\s+\d+)?(\s*min)?$/i, // "Pairs AMRAP 12" — pair-paced; the pairs story lives in the structure sub-line
  /^\d+[-\s]min\s+emom$/i,
  /^\d+\s*min\s+cap$/i,
];

// EMOM cadence strings (e.g. "EVERY 4:00 MIN X 4 ROUNDS") — not a WOD name, so suppress
// as the poster title, but keep for block-section blueprint rendering (structural context).
const CADENCE_TITLE_PATTERNS = [
  /^every\s+[\d:]+\s*min(?:ute)?s?\s*(?:x|×)\s*\d+/i,
];

export function isGenericTitle(title: string): boolean {
  const t = title.trim();
  return GENERIC_TITLE_PATTERNS.some((p) => p.test(t))
    || CADENCE_TITLE_PATTERNS.some((p) => p.test(t));
}

// The words a coach uses to write a scheme rather than name a workout.
const SCHEME_TITLE_VOCAB = /\b(?:amrap|emom|every|tabata|intervals?|rounds?|sets?|min(?:ute)?s?|sec(?:ond)?s?|rest|work|on|off|cap|for|time|each|alt(?:ernating)?|x)\b/gi;

/**
 * Is this "title" just the scheme in the coach's own spelling?
 *
 * A board headed "2:00 AMRAP X 4" or "[02:00 AMRAP, 02:00 REST] x 4 rounds" has not named the
 * workout — it has written the clock. Strip the scheme vocabulary and the numbers; if nothing
 * is left, there was no name. Deliberately a subtraction, not a list of notations: coaches
 * write this a dozen ways and an enumeration only ever covers the ones already seen.
 */
function isSchemeTitle(title: string): boolean {
  return title
    .replace(SCHEME_TITLE_VOCAB, ' ')
    .replace(/[\d:.,/×x[\]()+&·—–-]/g, ' ')
    .trim().length === 0;
}

/**
 * The structure line under a named headline — the name said ONCE.
 *
 * A block often names itself after the workout it is ("7 Rounds of Cindy" under a CINDY
 * headline, "Running GRACE - 3 RFT" under RUNNING GRACE). Printing that verbatim says the name
 * twice, one line apart. So the name is taken out and what remains is the structure ("7 ROUNDS"),
 * which is the whole job of this line. Null when nothing but the name was there to say.
 *
 * And only STRUCTURE: the block's name is used when it is a scheme in the coach's spelling
 * ("3 Rounds For Time"). A heading that merely labels the block — "Partner WOD", "Metcon",
 * whatever a box writes — says nothing about the clock, so the line falls back to the format
 * built from the AI's answer. Printing that heading is how "PARTNER WOD" took the place of
 * "25 MIN". Decided by isSchemeTitle's subtraction, not by a list of headings to skip.
 */
function structureUnderName(wodName: string, exName: string | null): string | null {
  if (!exName || exName === wodName) return null;
  if (!exName.includes(wodName)) return isSchemeTitle(exName) ? exName : null;
  const stripped = exName
    .replace(wodName, ' ')
    // The connectors a block name hangs on the workout's name: "7 ROUNDS OF Cindy", "Fran - 21-15-9".
    .replace(/\s*[-–—:,]\s*/g, ' ')
    .replace(/\bOF\b\s*$|^\s*\bOF\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return stripped.length >= 3 && isSchemeTitle(stripped) ? stripped : null;
}

/**
 * The card's title for an interval piece: the app's one notation ("2:00 ON / 2:00 OFF × 4").
 *
 * Applied only when the coach's title was the scheme anyway (or absent) — a workout with a real
 * name keeps it. The scheme is composed from the exercise's fields at render time, never stored,
 * so every existing poster picks up the notation on its next render and none is retitled in place.
 */
export function schemeTitleOver(
  exercise: Exercise | undefined,
  currentTitle: string | null,
  sections: ArtifactSection[],
): { schemeTitle: string | null; sections: ArtifactSection[] } {
  // Each thing said once (owner's design, 2026-11-29): a round count a block draws big ("5×") is
  // left off the title, and a title that states the rest ("1:00 OFF") takes the place of the
  // card's own "1:00 rest between" line.
  const countsOnBlocks = sections.flatMap((section) => (section.repeat != null ? [section.repeat] : []));
  const schemeLine = buildIntervalSchemeLine(exercise, undefined, countsOnBlocks);
  const schemeTitle = schemeLine && (!currentTitle || isSchemeTitle(currentTitle)) ? schemeLine.toUpperCase() : null;
  return {
    schemeTitle,
    sections: schemeTitle && schemeStatesRest(exercise) ? sections.filter((section) => !section.restBetween) : sections,
  };
}

// Suppress section headers that are just describing the workout format — but NOT round/section
// counts like "3 ROUNDS" or "6 SECTIONS FOR TIME": those are structural labels a per-section
// block header exists to show, not a redundant restatement of the page's format badge. Listed
// explicitly (not spread from GENERIC_TITLE_PATTERNS) so the two lists can't drift back together.
const FORMAT_HEADER_PATTERNS = [
  /^today'?s\s+workout$/i,
  /^workout$/i,
  /^wod$/i,
  /^my\s+workout$/i,
  /^for\s+time$/i,
  /^amrap$/i,
  /^strength$/i,
  /^metcon$/i,
  /^emom$/i,
  /^tabata$/i,
  /^intervals?$/i,
  /^\d+[-\s]min\s+amrap$/i,
  /^amrap\s+\d+(\s*min)?$/i,
  /^pairs?\s+amrap(\s+\d+)?(\s*min)?$/i,
  /^\d+[-\s]min\s+emom$/i,
  /^\d+\s*min\s+cap$/i,
  ...CADENCE_TITLE_PATTERNS,
  /^the\s+wod$/i,
  /^the\s+workout$/i,
];

function isFormatHeader(title: string): boolean {
  return FORMAT_HEADER_PATTERNS.some((p) => p.test(title.trim()));
}

function normalizePosterHeaderText(value: string | null | undefined): string {
  return (value ?? '')
    .toLowerCase()
    .replace(/[\u00d7x]/g, 'x')
    // An abbreviation is the same fact as its words: "3 RFT" = "3 rounds for time" (rules \u00a71).
    .replace(/\brft\b/g, 'rounds for time')
    .replace(/\bft\b/g, 'for time')
    .replace(/\bevery minute on the minute\b/g, 'emom')
    .replace(/\bas many rounds as possible\b/g, 'amrap')
    // A count is the same fact in any of its words ("12 TIMES" = "12 ROUNDS", "3 SETS" = "3 rounds").
    .replace(/\b(?:rounds?|sets?|times)\b/g, 'rounds')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

interface PosterHeaderContext {
  title?: string | null;
  /** The part's own name as saved — the block carrying it is the poster's headline, not a header. */
  partName?: string | null;
  type?: string;
  format?: string;
  sub?: string;
  /**
   * The hero is printing every block's score. The block header rows then carry the label and the
   * clock only — a second copy of the same number beside the prescription is what made the real
   * result look like a load annotation instead of the result.
   */
  hasScoreboard?: boolean;
}

function isDuplicatePosterHeader(value: string | null | undefined, context: PosterHeaderContext): boolean {
  const normalized = normalizePosterHeaderText(value);
  if (!normalized) return false;

  return [context.title, context.type, context.format, context.sub]
    .some((candidate) => normalizePosterHeaderText(candidate) === normalized);
}

// A "N rounds/times/sections for time" header — whether it arrives as a section title or as its
// blueprint cap — is fully restated by the poster's FOR TIME type tag plus the "N ROUNDS" format
// badge. Rendered again as a block header it just duplicates the badge (and, when both the label
// AND the cap are this phrase, duplicates itself — e.g. "8 TIMES FOR TIME" over "8 ROUNDS FOR
// TIME"). Recognise that equivalence so the redundant header is dropped even when the poster
// title is a distinct real WOD name (which stops isDuplicatePosterHeader from catching it).
function isRoundCountForTimeCoveredByFormat(
  value: string | null | undefined,
  context: PosterHeaderContext,
): boolean {
  const match = normalizePosterHeaderText(value).match(
    /^(\d+) (?:rounds?|times?|sections?) for time$/,
  );
  if (!match) return false;
  const typeIsForTime = normalizePosterHeaderText(context.type).includes('for time');
  const formatMatch = normalizePosterHeaderText(context.format).match(/^(\d+) rounds?$/);
  return typeIsForTime && !!formatMatch && formatMatch[1] === match[1];
}

// A bare cadence header ("EVERY 1:30") next to a format line that already states that cadence
// WITH its count ("8 × EVERY 1:30") is the same sentence twice, minus the useful half. Recognise
// the containment so the block header drops out and the count-bearing line speaks alone.
function isCadenceCoveredByFormat(
  value: string | null | undefined,
  context: PosterHeaderContext,
): boolean {
  const normalized = normalizePosterHeaderText(value);
  if (!normalized.startsWith('every ') && !normalized.startsWith('emom ')) return false;
  const format = normalizePosterHeaderText(context.format);
  return format !== normalized && format.endsWith(normalized);
}

/** What the AI called a part, as its badge. */
const PART_KIND_BADGE: Record<NonNullable<Exercise['partKind']>, string> = {
  warmup: 'MOBILITY', accessory: 'ACCESSORY', cooldown: 'MOBILITY', skill: 'SKILL', metcon: 'METCON', strength: 'STRENGTH',
};

/**
 * Work done in sets on no clock is not strength work for that alone (a core finisher, a mobility
 * block), nor a sibling's FOR TIME: its badge is what the AI says the part is. A part saved
 * before the AI named its kind reads as the exercise type the AI gave it, else as sets.
 */
function setsPartBadge(exercise: Exercise): string {
  const kind = exercise.partKind ?? (exercise.type === 'skill' || exercise.type === 'strength' ? exercise.type : undefined);
  return kind ? PART_KIND_BADGE[kind] : 'SETS';
}

/**
 * THE badge a carousel page wears ("FOR TIME", "EMOM", "ACCESSORY"). Exported so the poster
 * harness pins this one decision rather than a copy of it.
 */
export function posterPageBadge(exercise: Exercise, sessionFormat: WorkoutFormat | undefined): string {
  // A practice scored by a max test is neither a format nor a load story, so neither the
  // session's format nor "STRENGTH" describes it; and not "PRACTICE" — the title says so. What
  // the part IS comes from the AI; a part saved before it named one is a skill.
  if (isMaxEffortPractice(exercise)) return exercise.partKind ? PART_KIND_BADGE[exercise.partKind] : 'SKILL';
  // Only a session that is nothing else puts one of these on a poster (orderPosterParts).
  if (isBodyCarePart(exercise)) return 'MOBILITY';
  const format = posterPageFormat(exercise, sessionFormat);
  if (format === 'free') return 'WOD';
  if (format === 'strength') return setsPartBadge(exercise);
  return mapFormatToType(format);
}

export function mapFormatToType(format: string | undefined): string {
  switch (format) {
    case 'for_time':        return 'FOR TIME';
    case 'amrap':           return 'AMRAP';
    case 'amrap_intervals': return 'AMRAP';
    case 'intervals':       return 'INTERVALS';
    case 'emom':            return 'EMOM';
    case 'strength':        return 'STRENGTH';
    case 'tabata':          return 'TABATA';
    default:                return 'METCON';
  }
}

const POSTER_MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/**
 * "SEP 05 26" — the ONE way a poster writes a date, whether it came off the board, the logging
 * timestamp, or the athlete stepping it. There used to be two ("15 SEP 26" for a board date,
 * "SEP 15 26" for the logging date), so the first tap on the date stepper flipped the format.
 *
 * The day is zero-padded so the label keeps its width as the stepper walks past the 10th —
 * otherwise the › arrow shifts under the athlete's thumb.
 */
function formatPosterDate(date: Date): string {
  return `${POSTER_MONTHS[date.getMonth()]} ${String(date.getDate()).padStart(2, '0')} '${String(date.getFullYear()).slice(-2)}`;
}

/** "2026-06-11" → "JUN 11 '26"; null when the string isn't a real calendar date. */
export function formatIsoPosterDate(iso: string): string | null {
  const date = parseSourceDate(iso);
  return date ? formatPosterDate(date) : null;
}

function formatSourceDate(sourceDate: string | undefined, fallbackDate: Date): string {
  return (sourceDate ? formatIsoPosterDate(sourceDate) : null) ?? formatPosterDate(fallbackDate);
}

function getPosterCompletedStrengthSets(exercise: Exercise): NonNullable<Exercise['sets']> {
  return exercise.sets.filter((set) => set.completed && ((set.actualReps ?? set.targetReps ?? 0) > 0));
}

// The scheme line replaces the clock on a strength day — a SET COUNT, never a sets×reps
// figure. Reps almost always vary set to set on a build-up day, so "4×4" reads as a promise
// the workout doesn't keep; "4 SETS" states only what's actually constant.
// Counted from the sets DONE, not the sets that carry reps: "4 sets, 5th max reps" writes no rep
// count for the four, so counting reps called a five-set block "1 SETS" (VOLT, 2026-10-08).
function formatPosterStrengthScheme(exercise: Exercise): string | undefined {
  // Sets off the part's clock ("10x empty bar, then every 3:00 x 6") have their own line above it.
  const done = exercise.sets.filter((set) => set.completed).length - offClockSetCount(exercise);
  if (done <= 0) return undefined;
  return done === 1 ? '1 SET' : `${done} SETS`;
}

// A set's rep count is a story only when the SET IS ONE MOVEMENT ("6-6-5-4-3" on a deadlift
// build-up). When the piece puts several movements in one set — a complex ("1 squat clean +
// 1 front squat + 1 push jerk") or a strength circuit ("5 press / 10/10 DB row / 8/8 SLDL") —
// actualReps is their SUM (3, 23): a number no coach wrote and no athlete entered, which reads
// as a rep scheme and isn't one. The row name spells out each movement's own reps instead —
// buildCelebrationMovementRow gates that on the SAME predicate, so exactly one of the two
// always speaks.
//
// Every set's reps spelled out in full ("6-6-5-4-3"), never ellipsized or collapsed — the
// climbing/descending reps across sets are the whole story of a build-up day. Lives on the
// movement row as a quiet sub-line, separate from the scheme line above (which only states
// the set count).
export function formatPosterStrengthRepsSequence(exercise: Exercise): string | undefined {
  if (!prescribesSingleMovement(exercise)) return undefined;
  // A block that ends on a max set is two lines — the written sets, then the max — and each
  // states its own reps. One sequence printed under both put the max's 20 under the working sets.
  if (exercise.sets.some((set) => set.isMax)) return undefined;
  const completed = getPosterCompletedStrengthSets(exercise);
  const reps = completed
    .map((set) => set.actualReps ?? set.targetReps)
    .filter((rep): rep is number => typeof rep === 'number' && rep > 0);
  if (reps.length === 0) return undefined;
  return `${reps.join('-')} reps`;
}

/**
 * The structure line under the poster's type pill ("12 MIN", "5 × 3", "8 ROUNDS").
 *
 * Exported for tests only: it reads a part off the session and the choice of WHICH part is the
 * whole bug it exists to not have — worth a regression net without standing up a full
 * CelebrationData to reach it.
 */
export function buildFormatLine(data: CelebrationData): string {
  if (data.artifactSections[0]?.partnerDisplayMode === 'sections') {
    return 'FOR TIME';
  }
  // A partner card states its structure by the same steps as a solo one (see buildPosterWodFromPage).

  // Prefer heroResult.formatLine if it looks meaningful
  if (data.heroResult?.formatLine) {
    const fl = data.heroResult.formatLine.toUpperCase();
    if (fl && fl !== 'WORKOUT') return fl;
  }

  const fmt = data.workoutFormat;
  // Only a one-part session reaches this line — several parts make a carousel, and each page
  // builds its own — so the part `fmt` describes is the only one there is.
  const ex0 = data.exercises[0];

  // The FormatTag pill already states the format word (AMRAP/EMOM/FOR TIME/etc) — the design
  // doc's hierarchy explicitly forbids repeating it here ("NEVER: Repeat the workout name in
  // the title AND subtitle"). This line's job is to add the structure detail the pill can't
  // carry (duration, set count, rounds), not restate the format.
  if (fmt === 'amrap' || fmt === 'amrap_intervals') {
    // The scheme in the card's one notation, rest clock included. The summed clock ("16 MIN")
    // describes neither a window nor the rest, and reads as one unbroken sixteen-minute AMRAP.
    const schemeLine = buildIntervalSchemeLine(ex0);
    if (schemeLine) return schemeLine.toUpperCase();
    if (data.durationMinutes > 0) return `${data.durationMinutes} MIN`;
  }
  if (fmt === 'emom' && ex0) {
    // A station EMOM's interval count is not a set count an athlete recognises — 25 intervals is
    // five rounds through five stations, and "25 SETS" reads as 25 rounds. The blueprint block
    // above the rows already states the clock, the rounds and the work/rest, so say nothing.
    const stationCount = new Set(
      (ex0.movements ?? []).map((m) => m.stationLabel?.trim()).filter(Boolean),
    ).size;
    if (stationCount > 1) return '';
    const intervalCount = ex0.intervalCount ?? ex0.sets?.length;
    if (intervalCount && intervalCount > 1) return `${intervalCount} SETS`;
  }
  if ((fmt === 'strength' || ex0?.type === 'strength') && ex0) {
    const scheme = formatPosterStrengthScheme(ex0);
    if (scheme) return scheme;
    const sets = ex0.sets?.length;
    if (sets && sets > 0) {
      const repsPerSet = ex0.suggestedRepsPerSet?.[0] ?? ex0.sets?.[0]?.targetReps;
      if (repsPerSet) return `${sets} × ${repsPerSet}`;
      return `${sets} SETS`;
    }
  }
  if (fmt === 'for_time') {
    const rounds = ex0?.rounds;
    if (rounds && rounds > 1) return `${rounds} ROUNDS`;
    return 'FOR TIME';
  }
  if (fmt === 'intervals' && ex0) {
    const ic = ex0.intervalCount ?? ex0.sets?.length;
    if (ic && ic > 1) return `${ic} INTERVALS`;
  }

  return mapFormatToType(fmt);
}

// Sectioned partner sub-line. Counts only sections that render as blocks — the sections
// array may lead with a rows-less 'Blueprint' header section carrying the format line
// (see buildPageArtifactSections), which is not a block the athlete sees.
function buildSubLine(data: CelebrationData): string {
  // A partner piece says so in its PARTNER pill; a sub-line restating it ("you & your partner -
  // 2 blocks") is the pill again plus a count the rows already show (content rules §1, §4).
  if (data.artifactSections[0]?.isPartnerConfirmed) {
    return '';
  }
  const fmt = data.workoutFormat;
  const ex0 = data.exercises[0];
  // Nothing under a strength day or a lone max practice: their structure (the set count) is the
  // format line's. This used to print "build to heavy" on every strength poster — a coach cue no
  // coach wrote, over boards like "4 sets, 5th max reps" that finish lighter (owner, 2026-10-09).
  if (fmt === 'strength' || (data.exercises.length === 1 && ex0 && isMaxEffortPractice(ex0))) return '';
  if ((fmt === 'amrap' || fmt === 'amrap_intervals') && data.durationMinutes > 0) {
    return `${Math.round(data.durationMinutes)} min`;
  }
  const cap = explicitTimeCapSub(ex0, data.rawText);
  if (cap) return cap;
  return '';
}

/**
 * This exercise's own AMRAP clock, in minutes — this part's, never the session's, so a sibling
 * block's duration can never bleed onto this one's page.
 *
 * The AI's answer first: a single AMRAP's work window IS its clock, and the parse states it
 * (`workDuration`). The board text is read only for docs saved without it. Reading the text
 * first missed "25 min. AMRAP" — one full stop — and the poster lost its clock.
 */
function extractAmrapMinutes(exercise: CelebrationData['exercises'][number] | undefined): number | undefined {
  if (!exercise) return undefined;
  const clockMinutes = exercise.loggingMode === 'amrap' && exercise.workDuration ? exercise.workDuration / 60 : 0;
  if (Number.isInteger(clockMinutes) && clockMinutes > 0) return clockMinutes;
  const source = `${exercise.rawText ?? ''} ${exercise.prescription ?? ''} ${exercise.name ?? ''}`;
  const match = source.match(/(\d+)\s*min(?:ute)?s?\s*amrap/i) ?? source.match(/amrap\s*(\d+)\s*min/i);
  return match ? parseInt(match[1], 10) : undefined;
}

// The clock must always land on an AMRAP poster (design spec: "one round, stated plainly …
// × UNTIL CLOCK"). The format line ("20 MIN") may only be dropped when the title actually
// carries the duration — a blanket isAmrap clear erases the clock entirely both when the
// title was nulled as a duplicate of the format and when the workout has a real name.
function dedupeFormatLine(
  title: string | null,
  titleIsScheme: boolean,
  format: string,
  type: string,
  isAmrap: boolean,
  amrapMinutes: number | undefined,
): string {
  // Say it once (spec: the format appears once — the pill says the type, the title the name or
  // structure). A title that IS the scheme ("1:00 ON / 0:10 OFF × 20") already states the
  // structure, so the line under it could only say it again in another spelling
  // ("20 × EVERY 1:00") — or in the same spelling, the identical string.
  if (titleIsScheme) return '';
  if (title && format && normalizePosterHeaderText(title) === normalizePosterHeaderText(format)) return '';
  if (isAmrap && amrapMinutes) {
    const titleCarriesClock = !!title && title.toUpperCase().includes(`${amrapMinutes} MIN`);
    return titleCarriesClock ? '' : format;
  }
  // With or without a title: the pill already says the format word, and a headline that only
  // repeats it ("FOR TIME" under FOR TIME) is the same fact twice (content rules §1).
  return format.toUpperCase() === type.toUpperCase() ? '' : format;
}

function explicitTimeCapSub(exercise: CelebrationData['exercises'][number] | undefined, rawText?: string): string {
  // The block's OWN words first. The session-wide rawText is a last resort and only when this
  // part carries no text of its own to read — on a multi-part board it holds every part's cap
  // at once, and part B's "< 12 minutes T.C. >" printed itself on part C's page, a cash-out
  // with no cap at all. Same scoping extractAmrapMinutes above is written to, for the same
  // reason: a sibling's clock is not this page's.
  const own = `${exercise?.name ?? ''} ${exercise?.prescription ?? ''} ${exercise?.rawText ?? ''}`;
  if (own.trim()) return timeCapLabelFromText(own) ?? '';
  return timeCapLabelFromText(rawText ?? '') ?? '';
}

// Totals shown in the brand strip: REPS · EFFORT · KM/CAL
// Volume (TONS/KG) is replaced by Effort Points per design spec.
// Poster truth standard: derived totals never render off guessed structure. The workout as
// written and the athlete's own numbers stay; only the computed-totals layer is dropped.
// (EP and stats aggregates keep consuming the estimated numbers — approximate beats absent
// there — this gate is display-only, at the single point every skin reads from.)
function stripEstimatedTotals(rows: PosterRow[]): PosterRow[] {
  return rows.map((row) => (row.kind === 'line' && row.total ? { ...row, total: undefined } : row));
}

/**
 * Each total is said once. A hero that IS the sum of the piece's work states its parts beneath
 * it (HeroResult.breakdown), so the TOTAL row listing the same numbers goes.
 */
export function withoutTotalsTheHeroStates(rows: PosterRow[], hero: HeroResult | null | undefined): PosterRow[] {
  if (!hero?.breakdown) return rows;
  return rows.filter((row) => !(row.kind === 'line' && row.roundLabel === 'TOTAL'));
}

/** The highlight line, unless its sums are estimates or the hero already states them. */
function posterHighlight(
  sections: ArtifactSection[],
  estimated: boolean,
  hero: HeroResult | null | undefined,
): Pick<PosterWod, 'highlight'> {
  const highlight = sections.find((section) => section.highlight)?.highlight;
  return highlight && !estimated && !hero?.breakdown ? { highlight } : {};
}

function buildTotals(data: CelebrationData, heroValue: string): PosterTotal[] {
  const items: PosterTotal[] = [];

  if (data.totalReps > 0) {
    items.push({ label: 'REPS', value: data.totalReps.toLocaleString() });
  }
  if (data.totalDistance >= 1000) {
    items.push({ label: 'KM', value: (data.totalDistance / 1000).toFixed(2) });
  } else if (data.totalDistance > 0) {
    items.push({ label: 'M', value: Math.round(data.totalDistance).toString() });
  }
  if (data.totalCalories > 0) {
    items.push({ label: 'CAL', value: data.totalCalories.toLocaleString() });
  }

  return items.filter((t) => t.value !== heroValue).slice(0, 2);
}

// A partner score is the team's, never personal — "OUR ___" for any CONFIRMED-partner card,
// regardless of split type (the shared hero never changes between split types; only the
// per-movement readout above it does). Strength stays individual even in a team session.
// isPartner must come from isPartnerConfirmed (this card's own content), never raw teamSize —
// a session-level teamSize doesn't mean this specific card's block is the partnered one.
export function buildResultLabel(
  format: string | undefined,
  isPartner: boolean,
  heroUnit?: string,
  // The hero is a scoreboard of several independent clocks, so there is no total to label. "TOTAL
  // ROUNDS" over two separate AMRAP scores invites the reader to add them, which is the one thing
  // those numbers must never be.
  isScoreboard = false,
): string {
  const ours = (mine: string, team: string): string => (isPartner ? team : mine);
  // Rounds across several AMRAP windows are a SUM, and say so; one clock's rounds are just rounds.
  const rounds = ours(format === 'amrap_intervals' && !isScoreboard ? 'TOTAL ROUNDS' : 'ROUNDS', 'OUR ROUNDS');
  // THE LABEL NAMES THE NUMBER UNDER IT. The hero already says what it measured (its unit); the
  // format only knows the workout's shape. So the unit decides, every unit, and the format speaks
  // only for a hero that carries none. Deciding the clock units by format is what printed
  // "ROUNDS" over a 0:30 time, as "TOTAL ROUNDS" over a burpee count and "ROUNDS" over 3.0 km
  // had been before it — each fixed one unit at a time. One rule, no list to fall behind.
  switch (heroUnit) {
    case 'REPS':  return ours('TOTAL REPS', 'OUR REPS');
    // "EP" alone doesn't survive a screenshot — a stranger needs to read it as a score.
    case 'EP':    return 'EFFORT';
    case 'CAL':   return 'CALORIES';
    case 'KM':
    case 'M':     return 'DISTANCE';
    case 'KG':
    case 'LB':    return 'TOP SET';
    case 'KG PR': return 'PR';
    case 'MIN':   return ours('MY TIME', 'OUR TIME');
    case 'ROUNDS': return rounds;
    case undefined:
    case '':
      break;
    // An open-count hero names its own score: the movement the board declined to prescribe
    // ("BURPEES" over 46) — whatever the coach wrote, so it can't be listed above.
    default:      return ours(heroUnit, `OUR ${heroUnit}`);
  }
  switch (format) {
    case 'for_time':        return ours('MY TIME', 'OUR TIME');
    case 'amrap':
    case 'amrap_intervals':
    case 'emom':
    case 'intervals':       return rounds;
    case 'strength':        return 'TOP SET';
    case 'free':            return ours('MY SCORE', 'OUR SCORE');
    default:                return ours('MY RESULT', 'OUR RESULT');
  }
}

/**
 * The hero number, always carrying its unit somewhere the reader can see.
 *
 * Most labels state the unit themselves ("TOTAL REPS", "CALORIES"), and repeating it reads
 * "TOTAL REPS · 108 REPS" while risking a wrap at the hero's font size. But some don't —
 * "DISTANCE" over a bare "1.0" leaves the single most important question on the poster
 * unanswered, and a screenshot of it is unreadable to anyone. So: append the unit only when the
 * label doesn't already say it. ResultValue renders a trailing unit small beside the number.
 */
export function buildResultValue(hero: HeroResult | null | undefined, label: string): string {
  const raw = hero?.value ?? '--';
  if (raw === '--') return raw;
  // "~" marks a hero summed from per-window recollections ("roughly how many burpees each
  // window?"). It rides on the VALUE rather than the label so it survives every skin unchanged
  // and can never drift away from the number it qualifies. Same rule as the ghost rung: never
  // render precision the athlete didn't log.
  const value = hero?.approximate ? `~${raw}` : raw;
  // A clock states its own unit ("12:34" is not 12.34 of anything) — "12:34min" reads as noise.
  if (value.includes(':')) return value;
  // The measure only ("KG PR" is the PR badge's business; the number is in kilos).
  const unit = hero?.unit?.trim().split(/\s+/)[0];
  if (!unit) return value;
  // A value that already ends in its unit (weights arrive as "65kg") must not gain a second one.
  if (new RegExp(`${unit}$`, 'i').test(value)) return value;
  return label.toUpperCase().includes(unit.toUpperCase()) ? value : `${value}${unit.toLowerCase()}`;
}

/**
 * WHAT the aerobic hero was done on ("ECHO BIKE", "RUN"). A cardio number is meaningless without
 * its machine — "50 CAL" could be a bike, a rower or a ski, and each is a different workout. The
 * hero already resolved which movement it belongs to; this surfaces it beside the number.
 *
 * Cardio only. A strength hero's lift is already named by the movement row above it, so repeating
 * it under the number is noise.
 */
export function aerobicHeroSubject(hero: HeroResult | null | undefined): string | undefined {
  const unit = hero?.unit?.toUpperCase();
  const isAerobic = unit === 'CAL' || unit === 'KM' || unit === 'M';
  return isAerobic ? hero?.subtitle : undefined;
}

function normalizeAchievementMovementName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

// Single source of truth for "does this achievement belong to this page/part?" — a session can
// PR in one part (e.g. the deadlift) while a sibling part (e.g. the metcon) has none, so an
// achievement badge must only ever attach to the page whose movements it actually matches, never
// the whole session. Used by both the per-part poster builder and useCelebrationData's per-page
// hero result.
export function achievementMatchesMovementList(
  achievement: Pick<Achievement, 'movement'>,
  movements: MovementTotal[],
): boolean {
  if (!achievement.movement) return false;
  const achievementName = normalizeAchievementMovementName(achievement.movement);
  return movements.some((m) => {
    const movementName = normalizeAchievementMovementName(m.name);
    return (
      movementName === achievementName
      || movementName.includes(achievementName)
      || achievementName.includes(movementName)
    );
  });
}

function loadUnitOf(movements: MovementTotal[]): 'kg' | 'lb' {
  return movements.find((movement) =>
    (movement.weightProgression?.length ?? 0) > 0 || (movement.weight ?? 0) > 0,
  )?.unit === 'lb' ? 'lb' : 'kg';
}

// THE top set: the heaviest load anywhere in the exercise, over every place one is recorded.
// Never derived from the breakdown alone — see collectExerciseLoadWeights for why a repeated
// lift's peak is invisible there.
function getTopSetValue(exercise: Exercise, movements: MovementTotal[] = []): string | null {
  const peak = getExercisePeakLoad(exercise, movements);
  return peak ? `${formatPeakLoadValue(peak)}${loadUnitOf(movements)}` : null;
}

function getSingleStrengthTopSetValue(data: CelebrationData): string | null {
  if (data.workoutFormat !== 'strength') return null;
  const movements = data.activeBreakdown?.movements ?? [];
  // Heaviest load MOVED across the parts, printed per implement — same rule as within one part.
  const peak = data.exercises
    .map((exercise) => getExercisePeakLoad(exercise, movements))
    .reduce<PeakLoad | null>((best, next) => (
      next && next.weight * next.implementCount > (best ? best.weight * best.implementCount : 0) ? next : best
    ), null);
  return peak ? `${formatPeakLoadValue(peak)}${loadUnitOf(movements)}` : null;
}

/**
 * Quiet context beside an AMRAP hero score. A ladder AMRAP's rounds+partial score ("6 +10")
 * gets "into round 7" — which round the partial is logged into — never a rep total (a round is
 * often several movements, so a total can't be verified at a glance; that reconciliation belongs
 * in the log/edit view, not the shared poster). Plain AMRAPs already carry their clock in the
 * poster format line, so repeating "20:00 CAP" beside the score is redundant.
 */
function buildAmrapResultMeta(
  isAmrap: boolean,
  heroResult: HeroResult | null | undefined,
): { meta?: string } {
  if (!isAmrap) return {};
  if (heroResult?.ladderIntoRungReps != null) {
    return { meta: `into the ${heroResult.ladderIntoRungReps}s` };
  }
  return {};
}

/**
 * The one quiet line under the hero number, whichever of its three sources fills it.
 *
 * THE single producer, called by both poster builders AND the snapshot harness. It used to be
 * an inline `a ?? b` chain re-typed at each of the three call sites, and the harness's copy was
 * already a beat behind the app's — so a hero note could ship without a fixture ever showing it.
 *
 * Precedence is narrowest-first: the ladder's own rung note, then the "this is a sum" note, then
 * the machine an aerobic score was set on.
 */
export function buildHeroResultMeta(
  isAmrap: boolean,
  hero: HeroResult | null | undefined,
): string | undefined {
  return hero?.breakdown
    ?? buildAmrapResultMeta(isAmrap, hero).meta
    ?? openCountWindowsMeta(hero)
    ?? aerobicHeroSubject(hero);
}

/**
 * The note that turns an open-count hero from one effort into the sum it actually is.
 *
 * "~11 BURPEES" over a board run four times reads as eleven burpees in one go — a far smaller
 * day than the athlete had, and the loudest number on the card. This says which it is.
 *
 * Not gated on the AMRAP format: a for-time piece that ends "…then max devil press" earns the
 * same note off the same field, because the ambiguity is in the SUM, not in the clock.
 */
function openCountWindowsMeta(hero: HeroResult | null | undefined): string | undefined {
  const windows = hero?.openCountWindows;
  return windows && windows > 1 ? `total across ${windows} rounds` : undefined;
}

/**
 * Converts ArtifactSection[] → PosterRow[] (block header + lines per section).
 * Sections with empty/generic titles get no block header row.
 */
export function sectionsToRows(
  sections: ArtifactSection[],
  mineMap?: Map<string, string>,
  headerContext: PosterHeaderContext = {},
): PosterRow[] {
  const rows: PosterRow[] = [];
  // A swap is stated ONCE per poster. A round-by-round board lists the same movement on every
  // tier ("600m Echo Bike" five times over), and a note repeated behind each of them stops being
  // information and becomes wallpaper — the reader learned it on line one.
  const swapsStated = new Set<string>();

  // Whether a leg or round block is already on the poster: the first one opens it ruled.
  let pieceDrawn = false;
  for (const section of sections) {
    const rowsBeforeSection = rows.length;
    const isDuplicateTitle =
      // The block saying the poster's headline again — its name, or on an unnamed poster the
      // format line that headlines it ("12 ROUNDS" over a "12 ROUNDS" block).
      isDuplicatePosterHeader(section.title, { title: headerContext.title || headerContext.format })
      || isRoundCountForTimeCoveredByFormat(section.title, headerContext)
      // The block named after the part itself IS the poster's headline — already printed at the
      // top as the name, or as the scheme the name only spelled ("Every 03:00 x 4 Rounds" →
      // "4 × EVERY 3:00"). Known by where it came from, not by how alike two strings look.
      || (!!headerContext.partName && section.title?.trim() === headerContext.partName.trim());
    // Station sections carry their structure in the poster title ("[2:00/1:00] × 6") and in the
    // blueprint cap below — a section-level block on top would restate both.
    const hasStationRows = section.rows.some((row) => row.stationRow && row.roundLabel);
    const hasHeader =
      !hasStationRows &&
      section.title &&
      section.title !== '' &&
      !isFormatHeader(section.title);
    // The eyebrow stands in for a missing blueprint — but only when it says something. A bare
    // "WOD" or "AMRAP" is the format word the FormatTag pill already carries, and it surfaced
    // here the moment the interval blueprint stopped restating the scheme.
    const eyebrowCap = section.eyebrow && !isFormatHeader(section.eyebrow) ? section.eyebrow : '';
    const cap = section.blueprint ?? eyebrowCap;

    // 'Blueprint' is the section builders' generic placeholder title — it says nothing an
    // athlete reads. The structure cap ("EMOM 15 MIN · 5 ROUNDS") IS the header: promote it
    // into the label slot so the prescription line gets the header's visual weight.
    const isGenericTitle = /^blueprint$/i.test(section.title?.trim() ?? '');
    const capDuplicatesPosterHeader = isDuplicatePosterHeader(cap, headerContext)
      || isRoundCountForTimeCoveredByFormat(cap, headerContext)
      || isCadenceCoveredByFormat(cap, headerContext);

    // A separately-scored block (an A/B/C interval AMRAP) always gets its header row: the
    // label identifies the block and the score is the athlete's result for it. This is the
    // producer for PosterBlock.score — the slot every skin renders and nothing used to fill.
    if (section.blockScore) {
      rows.push({
        kind: 'block',
        label: section.title.toUpperCase(),
        cap: capDuplicatesPosterHeader ? '' : cap,
        ruled: true,
        ...(headerContext.hasScoreboard
          ? {}
          : { score: section.blockScore.value, scoreSub: section.blockScore.unit }),
      } satisfies PosterBlock);
    } else if (hasHeader) {
      // Suppress the label when it's just repeating the poster title, but
      // keep the cap (e.g. "8 sets") so the prescription story is visible.
      const label = isDuplicateTitle || (isGenericTitle && capDuplicatesPosterHeader)
        ? ''
        : isGenericTitle ? cap.toUpperCase() : section.title.toUpperCase();
      const visibleCap = capDuplicatesPosterHeader ? '' : cap;
      // Never emit a block with nothing to show (duplicate title AND no cap) — it renders
      // as a blank spacer row.
      if (label || visibleCap) {
        rows.push({ kind: 'block', label, cap: isGenericTitle ? '' : visibleCap, ...(isGenericTitle && label ? { labelIsCaption: true } : {}), ...(section.startsPart ? { ruled: true } : {}) } satisfies PosterBlock);
      }
    } else if (!hasStationRows && cap && !capDuplicatesPosterHeader) {
      // No label to print — the title was a bare format word ("For Time"), the clock, or empty —
      // but the caption still carries the board's structure ("[14-12-10-8-6-4] for time").
      // Whether it shows can't depend on WHY the label went.
      rows.push({ kind: 'block', label: '', cap } satisfies PosterBlock);
    } else if (hasStationRows && cap) {
      // Station rows carry only their own letter, so the clock has to be stated once above them
      // ("EMOM 25 MIN · 5 ROUNDS · 0:50 WORK / 0:10 REST"). It is the same for every station on
      // the board, which is exactly why it belongs here and not repeated on each row.
      rows.push({ kind: 'block', label: cap.toUpperCase(), cap: '', labelIsCaption: true } satisfies PosterBlock);
    }

    // A part that goes round always heads its rows, even with no name to print: its count IS
    // the header. Added to whichever header the section produced, or as one of its own.
    if (section.repeat != null) {
      // Ruled when it opens the poster or a new part; a round block that a leg leads into
      // ("400m run, into: 12 rounds") belongs to that leg's part and sits under it unruled.
      const opensPart = !pieceDrawn || section.startsPart === true;
      const opened = rows.length > 0 && rows[rows.length - 1].kind === 'block' ? rows[rows.length - 1] as PosterBlock : undefined;
      if (opened && rows.length > rowsBeforeSection) {
        opened.repeat = section.repeat;
        if (opensPart) opened.ruled = true;
      } else {
        rows.push({ kind: 'block', label: '', cap: '', repeat: section.repeat, ...(opensPart ? { ruled: true } : {}) } satisfies PosterBlock);
      }
    } else if (section.startsPart && rows.length === rowsBeforeSection) {
      // A single leg: no header, only the divider that sets it apart from the rounds around it.
      rows.push({ kind: 'block', label: '', cap: '', ruled: true } satisfies PosterBlock);
    }
    if (section.rows.length > 0) pieceDrawn = true;

    let nestGroup: string | undefined;
    for (const row of section.rows) {
      // A repeat nested in the round ("into, 2 rounds:") gets its own header, once, above its rows.
      if (row.nest && row.nest.group !== nestGroup) {
        rows.push({ kind: 'block', label: `${row.nest.times} ROUNDS`, cap: '' } satisfies PosterBlock);
      }
      nestGroup = row.nest?.group;
      // The station letter rides ON the row, as the chip every skin already renders. A station
      // is one line of whiteboard ("ST. 1 — Max Echo Bike — 40 cal"), and giving each one a
      // full-width header block above its single line turned a five-station board into eleven
      // rows of mostly label.
      const swappedFrom = row.scaledFrom ?? row.substitutedFrom;
      const swapKey = swappedFrom
        ? `${row.name}|${swappedFrom}`.toLowerCase()
        : undefined;
      const repeatSwap = swapKey != null && swapsStated.has(swapKey);
      if (swapKey != null) swapsStated.add(swapKey);
      rows.push(artifactRowToPosterLine(repeatSwap ? { ...row, substitutedFrom: undefined, scaledFrom: undefined } : row, mineMap));
    }
  }

  return rows;
}

function formatStationBlockLabel(label: string): string {
  const numeric = label.match(/\b[A-Z]\.(\d+)\b/i);
  if (numeric) return `ST. ${numeric[1]}`;
  const station = label.match(/\b(?:station|st)\.?\s*(\d+|[A-Z])\b/i);
  if (station) return `ST. ${station[1].toUpperCase()}`;
  return label.toUpperCase();
}

// Build a name→weight map from storyMovements (includes progression strings).
export function buildMineMapFromStory(storyMovements: StoryMovementLine[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const sm of storyMovements) {
    const value = formatPosterLoad(sm);
    if (value) map.set(sm.name.toLowerCase().trim(), value);
  }
  return map;
}

// Build from workload breakdown — covers weighted, distance, and calorie movements.
export function buildMineMapFromBreakdown(movements: MovementTotal[]): Map<string, string> {
  const map = new Map<string, string>();
  // Board lines claim their key first; a done name is only a second way in. A run swapped onto
  // the board's own Echo Bike is ALSO named "Echo Bike", and must not overwrite that line's value.
  const boardLines = new Set(movements.map((m) => (m.originalMovement || m.name).toLowerCase().trim()));
  for (const m of movements) {
    const key = m.name.toLowerCase().trim();
    let value = '';

    if (m.weight && m.weight > 0) {
      value = formatPosterLoad(m);
    } else if ((m.totalDistance ?? 0) > 0) {
      const dist = m.totalDistance!;
      value = dist >= 1000 ? `${(dist / 1000).toFixed(2)}km` : `${Math.round(dist)}m`;
    } else if ((m.totalCalories ?? 0) > 0) {
      value = `${m.totalCalories}cal`;
    }

    if (value) {
      if (!m.originalMovement || !boardLines.has(key)) map.set(key, value);
      if (m.originalMovement) map.set(m.originalMovement.toLowerCase().trim(), value);
    }
  }
  return map;
}

// Merged mine map: breakdown (always present) + storyMovements (richer data when available).
/**
 * The "mine" column's values, from the breakdown plus the story of the hero THIS poster prints.
 * A carousel page passes its own page hero: the session hero's story spans every part, so reading
 * it put a sibling part's reading of a movement on this page (a twin-kettlebell metcon printed
 * "40kg" instead of "2×20kg" once a warm-up joined the deck).
 */
function buildMineMap(data: CelebrationData, hero: HeroResult | null): Map<string, string> {
  const base = buildMineMapFromBreakdown(data.activeBreakdown?.movements ?? []);
  const story = hero?.storyMovements
    ? buildMineMapFromStory(hero.storyMovements)
    : new Map<string, string>();
  // Story data takes priority (has progression info); breakdown fills gaps.
  return new Map([...base, ...story]);
}

// Filter out total-recap strings ("500 total", "6.00 km total").
// Keep Rx loads ("60/40", "400m", "20/28kg", "45/30").
function isRxLoad(subNote: string): boolean {
  if (!subNote) return false;
  return !/\btotal\b/i.test(subNote);
}

// "ME" is only meaningful for partner rows when it's a personal weight —
// distance/rep/calorie "mine" values come from the same prescribed total as
// the TEAM share and would just duplicate it.
function isWeightValue(value: string): boolean {
  return /(kg|lb)\b/i.test(value);
}

// Do a row's two load readouts say the same thing? Compared loosely on purpose: the inline
// prescription and the value column are formatted by different builders, so "@ 50 kg" and
// "50kg" are the same fact and must collapse, while "35/50kg" and "50kg" are not.
function sameLoadText(a: string, b: string): boolean {
  const normalize = (value: string): string => value.toLowerCase().replace(/\s+/g, '');
  return normalize(a) === normalize(b);
}

function lookupMineValue(mineMap: Map<string, string> | undefined, rowName: string, rxLabel: string): string {
  if (!mineMap) return '';

  const exact = mineMap.get(rowName.toLowerCase().trim());
  if (exact) return exact;

  const rowWords = movementNameTokens(`${rowName} ${rxLabel}`);
  if (rowWords.length === 0) return '';

  for (const [key, value] of mineMap.entries()) {
    if (!isWeightValue(value)) continue;
    const keyWords = movementNameTokens(key);
    if (keyWords.length === 0) continue;

    const shared = keyWords.filter((word) => rowWords.includes(word)).length;
    const keyInsideRow = keyWords.every((word) => rowWords.includes(word));
    const rowInsideKey = rowWords.length <= keyWords.length && rowWords.every((word) => keyWords.includes(word));
    if (keyInsideRow || rowInsideKey || shared >= Math.min(2, keyWords.length)) {
      return value;
    }
  }

  return '';
}

// Pulls the logged weight out of `nameWithLoad` ("Hang Power Clean @ 40kg" → "40kg").
function extractLoadSuffix(nameWithLoad: string | undefined): string {
  if (!nameWithLoad) return '';
  const match = nameWithLoad.match(/@\s*(.+)$/);
  return match ? match[1].trim() : '';
}

function artifactRowToPosterLine(row: ArtifactRow, mineMap?: Map<string, string>): PosterLine {

  // Round-trade partner row (IGUG): whoever's up does the WHOLE round, so there's no personal
  // "share" of this movement to compute — primary/relay/team-share logic below doesn't apply.
  // Full prescription, full-width, weight inline via nameWithLoad (e.g. "Clean & Jerk @ 45kg").
  // The round ledger (rendered separately from PosterWod.rounds) carries the personal stat here.
  if (row.partnerSplit === 'rounds') {
    // Full per-round prescription in one string — "5 Clean & Jerk @ 45kg" — since there's no
    // separate value column for these rows to carry the reps/weight instead.
    const loadSuffix = row.loadNote ? ` @ ${row.loadNote}` : '';
    const rxLabel = row.primary ? `${row.primary} ${row.name}${loadSuffix}` : `${row.name}${loadSuffix}`;
    return {
      kind: 'line',
      rx: rxLabel.trim(),
      swapFrom: row.substitutedFrom,
      ...(row.scaledFrom ? { scaledFrom: row.scaledFrom } : {}),
    ...(row.did != null ? { did: row.did } : {}),
      load: '',
      mine: '',
      team: '',
      total: undefined,
      roundLabel: row.roundLabel,
      ladderTrack: row.ladderTrack,
    };
  }

  const primaryTrimmed = (row.primary ?? '').trim();
  const relayMatch = primaryTrimmed.match(/^(\d+)×$/);

  let rxLabel: string;
  let stationChip: string | undefined;
  if (relayMatch) {
    // Relay row (e.g. "5×"). Reconstruct per-round prescription from the total in subNote.
    const relayCount = parseInt(relayMatch[1], 10);
    const sub = row.subNote ?? '';

    const distMatch = sub.match(/(\d+(?:\.\d+)?)\s*(km|m)\s*total/i);
    const calMatch  = sub.match(/(\d+)\s*cal\s*total/i);

    if (distMatch && relayCount > 0) {
      const totalM = distMatch[2].toLowerCase() === 'km'
        ? parseFloat(distMatch[1]) * 1000
        : parseFloat(distMatch[1]);
      const perM = Math.round(totalM / relayCount);
      const perStr = perM >= 1000 ? `${(perM / 1000).toFixed(1)}km` : `${perM}m`;
      rxLabel = `${perStr} ${row.name}`.trim(); // "400m Run"
    } else if (calMatch && relayCount > 0) {
      const perCal = Math.round(parseInt(calMatch[1], 10) / relayCount);
      rxLabel = `${perCal}cal ${row.name}`.trim(); // "19cal Echo Bike"
    } else {
      // nameWithLoad is pre-computed as "${perRoundDist} ${name}" for relay rows (e.g. "1.3km Echo
      // Bike") — use it instead of bare name when suppressDistanceTotal prevented subNote from
      // carrying the total.
      rxLabel = row.nameWithLoad?.trim() || row.name;
    }
  } else if (row.stationRow || row.roundLabel != null) {
    // Station rows carry their complete display line in primary — never re-append the name.
    rxLabel = row.primary ?? '';
    // Shortened here rather than at the builder: "STATION 1" is the board's own wording and the
    // row keeps it, but the chip is a few characters wide and "ST. 1" is what fits.
    if (row.stationRow && row.roundLabel) {
      stationChip = formatStationBlockLabel(row.roundLabel);
    }
  } else {
    rxLabel = row.primary ? `${row.primary} ${row.name}` : row.name;
  }

  const load = row.subNote && isRxLoad(row.subNote) ? row.subNote : '';
  // Rows stamped with a mineKey (structured movement rows) resolve "mine" by EXACT key —
  // the builder already did the prescription↔breakdown join. Word matching survives only for
  // keyless rows (whiteboard-verbatim lines, legacy chipper/ladder rows), where the row text
  // is the only handle on the movement.
  const mineRaw = row.suppressMine ? ''
    : row.mineOverride ?? (row.mineKey
      ? (mineMap?.get(row.mineKey.toLowerCase().trim()) ?? '')
      : lookupMineValue(mineMap, row.name || rxLabel, rxLabel));
  const total = row.totalNote || (row.subNote && /\btotal\b/i.test(row.subNote) ? row.subNote : undefined);
  const loadSuffix = row.loadNote || extractLoadSuffix(row.nameWithLoad);

  let team = '';
  let mine = row.suppressMine ? '' : loadSuffix || mineRaw;
  const mineBeforeWipe = mine;
  // Per-partner flat share is resolved ONCE upstream (computeMovementTeamShare in helpers.ts)
  // and carried on row.teamShare — computed from movement data, so it honors (together) work and
  // per-round values that a display-string regex here never could. This layer only reads it.
  if (row.teamShare) {
    team = row.teamShare;
    mine = loadSuffix || (isWeightValue(mineRaw) ? mineRaw : '');
  } else if (total && !isWeightValue(mine)) {
    mine = '';
  }

  // ONE LOAD, ONE PLACE. A section row states the prescribed weight inline ("8 Push Presses
  // @ 50kg") and the value column states the logged one ("50kg") — when they are the same
  // number that is one fact printed at both ends of the same line. The value column keeps it:
  // it is the athlete's own number, in the slot every other row uses for loads.
  //
  // Only an IDENTICAL load is dropped. "@ 35/50kg" beside a logged "40kg" is the board's
  // prescription and what the athlete actually lifted — two facts, and the poster owes the
  // reader both.
  // Trimmed first: a row with no movement name appends an empty one, so the load is not
  // actually last until the trailing space is gone.
  rxLabel = rxLabel.trim();
  const inlineLoad = rxLabel.match(/\s+@\s+(\S+)$/);
  if (inlineLoad && mine && sameLoadText(inlineLoad[1], mine)) {
    rxLabel = rxLabel.slice(0, inlineLoad.index).trimEnd();
  }

  if (shouldLogCelebrationDebug()) {
    console.log('[CelebrationDebug:artifactRowToPosterLine]', {
      rowName: row.name,
      rowLoadNote: row.loadNote,
      rowNameWithLoad: row.nameWithLoad,
      rowTotalNote: row.totalNote,
      rowSubNote: row.subNote,
      loadSuffix,
      mineRaw,
      total,
      mineBeforeWipe,
      mineAfterWipe: mine,
      isWeightValueResult: isWeightValue(mineBeforeWipe),
    });
  }

  return {
    kind: 'line',
    rx: rxLabel.trim(),
    swapFrom: row.substitutedFrom,
    ...(row.scaledFrom ? { scaledFrom: row.scaledFrom } : {}),
    ...(row.did != null ? { did: row.did } : {}),
    ...(row.stationNumber ? { stationNumber: row.stationNumber, station: true } : {}),
    ...(row.rxLoad ? { rxLoad: row.rxLoad } : {}),
    load,
    mine,
    team,
    ...(row.teamShare ? { isPartnerShare: true } : {}),
    total,
    roundLabel: stationChip ?? row.roundLabel,
    ...(stationChip ? { station: true } : {}),
    ladderTrack: row.ladderTrack,
    ...(row.parts ? { parts: row.parts } : {}),
    ...(row.loadAsWritten ? { loadAsWritten: row.loadAsWritten } : {}),
  };
}

// ─── Per-page builder (carousel / multi-part workouts) ───────────────────

function formatAlternatingStationClock(exercise: Exercise): { title: string } | undefined {
  // The board's own cadence, read — never `workDuration / intervalCount`, which printed
  // "[4:00] × 4" on a board that said "EMOM for 16 minutes". blockCadence owns the question.
  const cadence = blockCadence(exercise);
  return cadence ? { title: formatCadenceTitle(cadence) } : undefined;
}

/**
 * Which format a carousel PAGE wears — the badge on the card, and the branch every line under
 * it follows (the clock, the format line, the hero's caption).
 *
 * This page's own piece, never the session's. A session carries one format word and a board
 * carries several pieces: Part A's EMOM must not stamp Part B's metcon, which is the whole
 * reason this exists rather than reading `data.workoutFormat`.
 *
 * Exported so the poster harness can pin it. It could not before — the harness reaches the
 * poster through `buildResultLabel`, which takes the SESSION format, so the per-page badge was
 * the one thing on the card no fixture could see. That blind spot is how a core tabata shipped
 * wearing its sibling metcon's "FOR TIME".
 */
export function posterPageFormat(exercise: Exercise, sessionFormat: WorkoutFormat | undefined): string {
  // THE part format (partFormat) — the same one the page's hero number is computed with — plus
  // the two display words a format can't carry.
  const format = partFormat(exercise, sessionFormat);
  if (format === 'strength') return format;
  // TABATA is a format no loggingMode can carry: the parser folds tabata into 'intervals' at the
  // exercise level, so the word survives only on the session. Read off the CLOCK instead, which
  // is where the protocol actually lives.
  if (isTabataBlock(exercise)) return 'tabata';
  if (exercise.loggingMode === 'free') return 'free';
  return format ?? 'for_time';
}

// ─── Every fact once (wodi-poster-content-rules.md §1) ─────────────────────
//
// The last step of every poster, so every skin gets it: each fact has one home, and a copy in a
// lower-priority slot (hero > title > block header > rows > subtitle) goes. Skins only draw.

/** What a strength part's poster needs to say its sets once. */
interface StrengthFacts {
  /** Completed sets of the part. */
  sets: number;
  /** Reps of the heaviest set, when that set was logged on its own; else null. */
  topSetReps: number | null;
}

function strengthFactsOf(exercise: Exercise): StrengthFacts {
  const done = getPosterCompletedStrengthSets(exercise);
  // A set of several movements saves their SUM as its reps (see formatPosterStrengthRepsSequence),
  // which no one lifted — only a one-movement set's reps belong next to its weight.
  const heaviest = prescribesSingleMovement(exercise)
    ? done.filter((set) => (set.weight ?? 0) > 0).sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0))[0]
    : undefined;
  return { sets: done.length, topSetReps: heaviest?.actualReps ?? heaviest?.targetReps ?? null };
}

/** A rep scheme written at the end of a strength title: "10-8-6-4-3", "3X7", "4 SETS". */
const TITLE_SCHEME = /^(.*\S)\s+(\d+(?:\s*-\s*\d+)+|\d+\s*[x×]\s*\d+|\d+\s+sets?)$/i;
/** Words that carry no fact of their own in a board's caption. */
const CAPTION_FILLER = new Set(['reps', 'rep', 'for', 'time', 'of', 'then', 'and', 'x', 'the', 'a', 'in', 'with']);

/** A caption's facts as words: lowercase, singular, an Rx pair left out (rule 4: never posted). */
function factWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/\d+(?:\.\d+)?\s*\/\s*\d+(?:\.\d+)?\s*(?:kg|lb)?/g, ' ')
    .split(/[^a-z0-9]+/)
    .filter((word) => word && !CAPTION_FILLER.has(word))
    .map((word) => word.replace(/(?:es|s)$/, ''));
}

/** "Bench Press", "BENCH PRESS" and "Bench Presses" are one movement. */
function sameMovement(a: string, b: string): boolean {
  const key = (s: string): string => s.toLowerCase().replace(/[^a-z]+/g, ' ').trim().replace(/(?:es|s)\b/g, '');
  return key(a) !== '' && key(a) === key(b);
}

/**
 * What a card is headed with. Only a real name is drawn big: a headline made of the structure
 * ("16:00" over an AMRAP) said again what the pill and the line under it say (owner, 29 Dec 2026).
 * Every skin reads its header from here.
 */
export function posterHeading(wod: Pick<PosterWod, 'title' | 'format' | 'sub'>): { headline: string | null; subtitle: string; note: string } {
  return { headline: wod.title, subtitle: wod.format || wod.sub, note: wod.format ? wod.sub : '' };
}

/** A title that only spells the structure goes to the structure line; the card then has no title. */
function structureOffTheTitle(title: string, format: string): string {
  const structure = title.replace(/[\s:]+$/, '');
  const said = new Set(factWords(structure));
  const adds = format && !isFormatHeader(format) && factWords(format).some((word) => !said.has(word));
  return adds ? `${structure} · ${format.toUpperCase()}` : structure;
}

/** "17.5kg" → "17.5 kg", with a space no line can break at. Weights and kilometres only: "800m Run" is how a board writes it. */
function spaceUnits(text: string): string {
  return text.replace(/(\d)\s*(kg|lb|km)\b/gi, '$1\u00a0$2');
}

/**
 * A piece's length is said in minutes ("12 MIN"); a bare "12:00" reads as a time someone finished
 * in. Only a clock standing alone: "2:00 ON / 2:00 OFF × 4" keeps its notation.
 */
function lengthInMinutes(text: string): string {
  return text.replace(/^(\d+):00(?=$| · )/, '$1 MIN');
}

/** The last word on every row's and the result's spelling — after everything that compares them. */
function spaceRowUnits(row: PosterRow): PosterRow {
  if (row.kind === 'block') return { ...row, label: lengthInMinutes(spaceUnits(row.label)), ...(row.cap ? { cap: spaceUnits(row.cap) } : {}) };
  return {
    ...row,
    rx: spaceUnits(row.rx), load: spaceUnits(row.load), mine: spaceUnits(row.mine), team: spaceUnits(row.team),
    ...(row.total ? { total: spaceUnits(row.total) } : {}),
    ...(row.scaledFrom ? { scaledFrom: spaceUnits(row.scaledFrom) } : {}),
  };
}

/** The rep scheme every movement of a for-time piece goes through ("21-15-9"), as the AI read it. */
function sharedRepScheme(exercise: Exercise | undefined): string | null {
  return exercise?.loggingMode === 'for_time' && isClimbingScheme(exercise.suggestedRepsPerSet)
    ? exercise.suggestedRepsPerSet.join('-') : null;
}

/**
 * `wodName` is the board's own name for the piece, which stays the title however it is spelled.
 * `repScheme` titles a piece the board gave no name: it is on the board, and said like a name
 * (owner, 30 Dec 2026). The rest of the structure ("12 MIN CAP", "3 ROUNDS") is not one.
 */
function sayEachFactOnce(wod: PosterWodInternal, strength: StrengthFacts | null, wodName: string | null, repScheme: string | null): PosterWodInternal {
  let { title, format, repsScheme, result } = wod;
  let rows = wod._rows;

  if (wod.type === 'MOBILITY') {
    // No clock was raced, so there is no format to state; and "60 minutes of Yoga" under YOGA and
    // over 60 MIN is the same session said again.
    format = '';
    const minutesAsWord = (text: string): string => text.replace(/(\d)([a-z])/gi, '$1 $2').replace(/\bmin(?:ute)?s?\b/gi, 'min');
    const said = new Set(factWords(minutesAsWord(`${title ?? ''} ${result.value}`)));
    rows = rows.filter((row) => row.kind !== 'line' || !factWords(minutesAsWord(row.rx)).every((word) => said.has(word)));
  }

  const titledByScheme = !!repScheme && !strength && !wodName && (!title || isSchemeTitle(title));
  if (titledByScheme) {
    title = repScheme;
    // One number per round is how many rounds there are.
    if (/^\d+\s+rounds?$/i.test(format)) format = '';
    rows = rows.map((row) => (row.kind === 'line' && row.rx.startsWith(`${repScheme} `)
      // The option beside it ("T2B / 21 Toes Over Hips") is in the same scheme.
      ? { ...row, rx: row.rx.slice(repScheme.length + 1).replace(new RegExp(`/ ${repScheme.split('-')[0]} `), '/ ') } : row));
  }

  if (strength && title && strength.sets > 0) {
    // §2: a lift's title is its name; the rep scheme goes under it, never in it.
    const scheme = TITLE_SCHEME.exec(title);
    if (scheme) {
      title = scheme[1].trim();
      format = scheme[2].replace(/\s*[x×]\s*/i, ' × ').replace(/\s*-\s*/g, '-').toUpperCase();
    }
    const digits = (s: string | undefined): string => (s ?? '').match(/\d+/g)?.join('-') ?? '';
    // The reps line under the row would say the subtitle again.
    if (repsScheme && digits(repsScheme) === digits(format)) repsScheme = undefined;
    // §4: the row of the lift the title names says what the title and subtitle don't.
    const schemeHasReps = /\d\s*(?:-|×)\s*\d/.test(format);
    const setsWord = strength.sets === 1 ? '1 set' : `${strength.sets} sets`;
    const AMOUNT = /^[\d\s×x\-–/.]+(?=\D)/i;
    const isTitleLift = (row: PosterRow): row is PosterLine => row.kind === 'line'
      && sameMovement(row.rx.split(/(?=\s@\s)/)[0].replace(AMOUNT, '').trim(), title as string);
    // The part's set count and reps line are about all its rows together, so neither belongs on one
    // row of several: a lift done in stretches, or beside max sets, has each row state its own sets.
    const severalRows = rows.filter((row) => row.kind === 'line').length > 1;
    const inStretches = rows.filter(isTitleLift).length > 1;
    if (severalRows) repsScheme = undefined;
    rows = rows.map((row) => {
      if (!isTitleLift(row)) return row;
      const [named, load] = row.rx.split(/(?=\s@\s)/);
      const amount = AMOUNT.exec(named)?.[0].trim();
      const statesItsSets = /\d\s*[×x\-–]\s*\d/i.test(amount ?? '') && digits(amount) !== digits(format);
      if (inStretches || (severalRows && statesItsSets)) {
        // One number with its movement's name gone could be sets, reps or kilos: it says which.
        const told = amount && /^\d+$/.test(amount) ? `${amount} ${amount === '1' ? 'rep' : 'reps'}` : amount;
        return told ? { ...row, rx: `${told}${load ?? ''}` } : row;
      }
      const reps = /^(\d+)\s+\D/.exec(named)?.[1];
      if (!schemeHasReps && reps) {
        if (normalizePosterHeaderText(format) === normalizePosterHeaderText(setsWord)) format = '';
        return { ...row, rx: `${strength.sets} × ${reps}${load ?? ''}` };
      }
      return { ...row, rx: `${setsWord}${load ?? ''}` };
    });
    // §5: the top set is its weight AND its reps ("65 kg × 3"), one value every look draws alike.
    if (result.label === 'TOP SET' && strength.topSetReps) {
      result = { ...result, value: `${result.value} × ${strength.topSetReps}` };
    }
  }

  // A caption (block header) whose every fact is already on the poster is the board read twice.
  const elsewhere = new Set(factWords([
    wod.type, title ?? '', format, wod.sub,
    ...rows.flatMap((row) => (row.kind === 'line' ? [row.rx, row.mine, row.total ?? ''] : [])),
  ].join(' ')));
  // Every block already draws its own repeat ("4×"), so a caption's "4 rounds each" says it again.
  const repeats = new Set(rows.flatMap((row) => (row.kind === 'block' && row.repeat != null ? [row.repeat] : [])));
  const sharedRepeat = repeats.size === 1 ? [...repeats][0] : null;
  rows = rows.flatMap((row): PosterRow[] => {
    if (row.kind === 'block') {
      if (sharedRepeat != null && row.repeat == null) {
        const pattern = new RegExp(`\\s*·?\\s*${sharedRepeat}\\s+rounds?\\s+each`, 'i');
        row = { ...row, label: row.label.replace(pattern, '').trim(), cap: row.cap?.replace(pattern, '').trim() };
      }
      const caption = row.labelIsCaption ? row.label : row.cap;
      if (!caption) return [row];
      const words = factWords(caption);
      if (words.length === 0 || !words.every((word) => elsewhere.has(word))) return [row];
      const kept = row.labelIsCaption ? { ...row, label: '' } : { ...row, cap: '' };
      return kept.label || kept.score || kept.repeat != null ? [kept] : [];
    }
    // A logged amount that is the line's own amount ("500m Row" · "500m") is said once.
    const lead = /^([\d.,]+\s*(?:m|km|cal|mi)?)\b/i.exec(row.rx)?.[1];
    const mineIsLoad = /(?:kg|lb)\b/i.test(row.mine);
    if (lead && row.mine && !mineIsLoad && lead.replace(/\s+/g, '').toLowerCase() === row.mine.replace(/\s+/g, '').toLowerCase()) {
      return [{ ...row, mine: '' }];
    }
    return [row];
  });

  // §2: the title never says the format the pill shows, spelled out or abbreviated ("3 RFT" under
  // FOR TIME is "3 ROUNDS"); and the line under it never says the title again.
  if (title) title = titleWithoutPill(title, wod.type);
  if (title && format && normalizePosterHeaderText(title) === normalizePosterHeaderText(format)) format = '';
  // Last, so everything above still weighs the structure as said.
  if (title && !titledByScheme && wod.title !== wodName && isSchemeTitle(title)) {
    format = structureOffTheTitle(title, format);
    title = null;
  }

  // §4: the gym's short names on every row ("40 DB Clean & Jerks"); the details screen keeps the full one.
  rows = rows.map((row) => (row.kind === 'line'
    ? { ...row, rx: [abbreviateMovementForPoster(row.rx), row.loadAsWritten].filter(Boolean).join(' · '), swapFrom: row.swapFrom && abbreviateMovementForPoster(row.swapFrom), ...(row.scaledFrom ? { scaledFrom: abbreviateMovementForPoster(row.scaledFrom, { tight: true }) } : {}) }
    : row));

  // §4: a word every total ends in is a column header, said once, on the header row above the
  // first total (a single leg before it states its own amount and has none).
  const totalled = rows.filter((row): row is PosterLine => row.kind === 'line' && !!row.total);
  const valueHeader = totalled.length > 1 && totalled.every((row) => showsTotalWord(row, wod)) ? 'TOTAL' : undefined;
  if (valueHeader) {
    rows = rows.map((row) => (row.kind === 'line' && row.total
      ? { ...row, total: row.total.replace(/\s*\btotal\b/i, '').trim() }
      : row));
    // The header of the block holding the first total; a poster with no headers gets one on top.
    const first = rows.findIndex((row) => row.kind === 'line' && !!row.total);
    const header = rows.slice(0, first).map((row) => row.kind).lastIndexOf('block');
    rows = header >= 0
      ? rows.map((row) => (row === rows[header] ? { ...row, valueHeader } : row))
      : [{ kind: 'block', label: '', cap: '', valueHeader }, ...rows];
  }

  return {
    ...wod, title: title && lengthInMinutes(title), format: lengthInMinutes(format), repsScheme, valueHeader,
    result: { ...result, value: spaceUnits(result.value), ...(result.meta ? { meta: spaceUnits(result.meta) } : {}) },
    ...(wod.highlight ? { highlight: spaceUnits(wod.highlight) } : {}),
    _rows: rows.map(spaceRowUnits),
  };
}

/** The format word each pill already says — a title spelling it again says it twice. */
const PILL_WORDS: Record<string, RegExp> = {
  'FOR TIME': /\bfor\s+time\b/gi,
  AMRAP: /\bamrap\b|\bas many rounds as possible\b/gi,
  EMOM: /\bemom\b|\bevery minute on the minute\b/gi,
};

/** "3 RFT" → "3 ROUNDS", "FOR TIME [30-24-20-16]" → "30-24-20-16" under a FOR TIME pill. */
function titleWithoutPill(title: string, type: string): string {
  const pill = PILL_WORDS[type];
  if (!pill) return title;
  const spelled = title.replace(/\bRFT\b/gi, 'ROUNDS FOR TIME').replace(/\bFT\b/gi, 'FOR TIME');
  if (!new RegExp(pill.source, 'i').test(spelled)) return title;
  const kept = spelled
    .replace(pill, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[\s:,·–—-]+|[\s:,·–—-]+$/g, '')
    .replace(/^\[(.*)\]$/, '$1')
    .trim();
  // A bare number ("AMRAP 12" → "12") names nothing; the title keeps its own words then.
  return /[a-z]/i.test(kept) || /\d\D+\d/.test(kept) ? kept : title;
}

/** The row's number column prints its total, and the total ends in the word "total". */
function showsTotalWord(row: PosterLine, wod: PosterWod): boolean {
  if (wod.type === 'STRENGTH' || wod.split === 'rounds' || row.team) return false;
  if (!row.total || !/\btotal\b/i.test(row.total)) return false;
  // A logged count takes the number column over the total; a logged weight sits under it.
  return !row.mine || /(?:kg|lb)\b/i.test(row.mine);
}

export function buildPosterWodFromPage(
  data: CelebrationData,
  pageIndex: number,
): PosterWod {
  const pages = data.carouselPageData!;
  const page = pages[pageIndex];
  const sections = data.perPageSections?.[pageIndex] ?? [];
  // Page-level flags (partner status, blueprint, ledger) are stamped uniformly across a page's
  // sections by the builders — the first section is the page's authority for them.
  const section = sections[0] ?? null;
  const heroResult = data.perPageHeroResults?.[pageIndex] ?? null;
  // Present only when this page's piece ran several independent clocks — see PosterWod.result.
  const heroScores = heroResult?.blockScores;

  const date = data.workoutDate;

  // This page's own piece decides its format, never the whole workout's — see posterPageFormat.
  const exFmt: string = posterPageFormat(page.exercise, data.workoutFormat);

  const isMaxPractice = isMaxEffortPractice(page.exercise);
  const type = posterPageBadge(page.exercise, data.workoutFormat);

  // 'amrap' and 'amrap_intervals' are both displayed as "AMRAP" everywhere else in this function
  // (the type tag above, mapFormatToType, resultLabel below) — duration extraction must treat
  // them the same way, or a single-AMRAP-block exercise classified as amrap_intervals silently
  // skips the duration entirely while the tag still reads "AMRAP".
  const isAmrap = exFmt === 'amrap' || exFmt === 'amrap_intervals';
  const hasStationBlocks = sections.some((s) => s.rows.some((row) => row.stationRow && row.roundLabel));
  const stationClock = hasStationBlocks ? formatAlternatingStationClock(page.exercise) : undefined;

  // This exercise's OWN prescribed AMRAP duration (never the workout-wide duration, which mixes
  // in the other parts of a multi-block session) — used for both the title and the format line
  // so the card states the duration instead of bare "AMRAP" duplicating the type tag.
  const amrapMinutes = isAmrap ? extractAmrapMinutes(page.exercise) : undefined;

  const exName = page.exercise.name?.trim().toUpperCase() ?? null;
  // The name this piece is KNOWN BY outranks everything: it is what the athlete calls the
  // workout, and the one thing the card must not compose over or re-spell. Its structure
  // ("3 ROUNDS FOR TIME") is not lost — it becomes the line underneath (see formatLine below).
  const wodName = page.exercise.wodName?.trim().toUpperCase() || null;
  const structureName = exName && !isGenericTitle(exName) ? exName : null;
  let title = wodName ?? stationClock?.title ?? structureName;
  // Station pages compose their own clock title; every other interval piece speaks the app's
  // one notation, so the card can't say the same scheme in two spellings.
  const underTitle = stationClock ? { schemeTitle: null, sections } : schemeTitleOver(page.exercise, title, sections);
  const { schemeTitle } = underTitle;
  if (schemeTitle) title = schemeTitle;
  if (!title && isAmrap && amrapMinutes) {
    title = `${amrapMinutes} MIN`;
  }

  // This page's OWN confirmed status, never the session-level teamSize — a sibling page being
  // partnered doesn't make this page partnered (e.g. a solo strength page sharing a session with
  // a partnered metcon page).
  const isPartnerPage = !!section?.isPartnerConfirmed;

  const format = (() => {
    // A partner page states its structure by the same steps as a solo one. It used to take the
    // block's caption instead, which on a partner AMRAP is just the part's name ("PARTNER WOD")
    // — so who you trained with decided whether the card said how long the clock ran. The pill
    // already says PARTNER; this line is the clock.
    // Station pages: the title already carries the interval clock ("[2:00/1:00] × 6") — pair
    // it with the station descriptor instead of a formatLine restating AMRAP.
    if (stationClock) return 'alt. stations';
    // A format line that just repeats the type tag ("AMRAP" under an AMRAP chip) adds
    // nothing — fall through to the more specific duration variants.
    if (heroResult?.formatLine) {
      const fl = heroResult.formatLine.toUpperCase();
      if (fl && fl !== 'WORKOUT' && fl !== type) return fl;
    }
    // FormatTag pill already reads "AMRAP" — state the clock only, not the format word again,
    // and in the card's one notation (see buildIntervalSchemeLine).
    if (isAmrap) {
      const schemeLine = buildIntervalSchemeLine(page.exercise);
      if (schemeLine) return schemeLine.toUpperCase();
      if (amrapMinutes) return `${amrapMinutes} MIN`;
    }
    // The strength scheme counts sets that logged reps — on a max practice that is the ONE tested
    // set, so it printed "1 SETS" directly above the block's own "5 SETS" blueprint.
    if (page.isStrength && !isMaxPractice) {
      const scheme = formatPosterStrengthScheme(page.exercise);
      if (scheme) return scheme;
    }
    if (isMaxPractice) return '';
    return mapFormatToType(exFmt);
  })();

  // Under a named headline, the structure is what the format line is FOR — "3 ROUNDS FOR TIME"
  // says more than "FOR TIME", which only repeats the type pill beside it. The block name is
  // used here even when it is too generic to HEADLINE a card ("3 Rounds For Time" is exactly
  // the structure this line exists to state); dedupeFormatLine still drops it if it turns out
  // to say only what the type pill already says.
  const formatUnderName = wodName ? structureUnderName(wodName, exName) ?? format : format;

  // Never let the title repeat the format/type string verbatim (e.g. a title that resolved to
  // bare "AMRAP") — matches the de-dup rule already enforced in buildPosterWod. A composed
  // scheme title is exempt: there the two lines match because the title IS the scheme, and it
  // is the format line that stands down (see dedupeFormatLine).
  if (title && title !== schemeTitle
    && (title.toUpperCase() === format.toUpperCase() || title.toUpperCase() === type.toUpperCase())) {
    title = null;
  }
  // The part reached the headline — by the coach's name for it, by its own name, or as the scheme
  // its name only spelled. Its block then has nothing left to say as a label ("KICK START AMRAP"
  // under KICK START). A name too generic to headline ("6 Rounds For Time") never got there, and
  // its block is still the only place it is said.
  const partIsHeadline = title != null && (title === wodName || title === structureName || title === schemeTitle);
  // The per-set reps sequence tells a build-up story ("6-6-5-4-3"). A max test has exactly one
  // number, so the sequence is just the hero repeated in a quieter font.
  const repsScheme = page.isStrength && !isMaxPractice
    ? formatPosterStrengthRepsSequence(page.exercise)
    : undefined;

  const sub = (() => {
    if (isPartnerPage) return '';
    // Pair-paced pieces state their swap structure ("in pairs · swap each 200m run") — the
    // format is unreadable from the movement rows alone.
    if (section?.structureNote) return section.structureNote;
    // Station pages: the "alt. stations" format line stands alone (the clock title already
    // carries the durations).
    if (stationClock) return '';
    // Never a coach cue the board didn't write (no more "build to heavy") — see buildSubLine.
    if (isMaxPractice || exFmt === 'strength') return '';
    if (isAmrap && amrapMinutes) return '';
    if (exFmt === 'for_time') return explicitTimeCapSub(page.exercise, data.rawText);
    return '';
  })();

  const mineMap = buildMineMap(data, heroResult);
  const teamSize = data.teamSize ?? 1;
  const totalsEstimated = !!data.activeBreakdown?.estimated;
  const builtRows: PosterRow[] = underTitle.sections.length > 0
    ? sectionsToRows(underTitle.sections, mineMap, { title, partName: partIsHeadline ? page.exercise.name : undefined, type, format, sub, hasScoreboard: !!heroScores?.length })
    : [];
  const rows = withoutTotalsTheHeroStates(totalsEstimated ? stripEstimatedTotals(builtRows) : builtRows, heroResult);
  const strengthTopSet = page.isStrength && !isMaxPractice
    ? getTopSetValue(page.exercise, page.movements)
    : null;

  const resultLabel = (() => {
    // The score the AI named is labelled as it named it — before any rule of the app's.
    if (heroResult?.label) return heroResult.label;
    if (strengthTopSet) return 'TOP SET';
    // "MY TIME" would read as a time the athlete raced — this is a dose, fixed before they
    // started. What they did is core work, and how much of it is the four minutes beside it.
    if (isCoreTabataBlock(page.exercise)) return 'CORE WORK';
    // A max is not a total. "TOTAL REPS" over a single tested set both misstates what the number
    // is and reads as a second, different fact beside the row that already says "Max Toes to Bar".
    if (isMaxPractice) return prescribesUnbrokenMax(page.exercise) ? 'MAX UNBROKEN' : 'MAX REPS';
    // Everything else is the one label rule a session card uses too: the number names itself.
    return buildResultLabel(exFmt, isPartnerPage, heroResult?.unit, !!heroResult?.blockScores?.length);
  })();
  const resultValue = heroResult?.label ? buildResultValue(heroResult, resultLabel) : strengthTopSet ?? buildResultValue(heroResult, resultLabel);
  // Station pages: the interval clock in the title already states the cap, so the AMRAP note is
  // suppressed — the sum/machine notes below still apply, as they always did.
  const resultMeta = buildHeroResultMeta(isAmrap && !stationClock, heroResult);

  // Page-scoped, not session-scoped: a PR in one part (e.g. the deadlift) must never badge a
  // sibling part (e.g. the metcon) just because they share a session-level isPR flag.
  const pagePr = (data.activeAchievements ?? []).find(
    (a) => a.type === 'pr' && a.movement && a.value && achievementMatchesMovementList(a, page.movements),
  );
  // A named workout's record is a clock, and it belongs to the page that ran it — matched by
  // name, never by movement, so a session's two named pieces can't badge each other.
  const pageNamedRecord = wodName
    ? (data.activeAchievements ?? []).find(
        (a) => a.type === 'benchmark' && !!a.wodName && a.wodName.trim().toUpperCase() === wodName
          && (a.title === 'First Attempt!' || a.title === 'Fastest Time!'),
      )
    : undefined;
  // "PR" is the lift word. A named workout's badge says what it actually is: the first time
  // you met it, or the best clock you have on it.
  const rx: string | null = pagePr
    ? 'PR'
    : pageNamedRecord
      ? (pageNamedRecord.title === 'First Attempt!' ? 'FIRST' : 'RECORD')
      : null;
  const totals = totalsEstimated ? [] : buildTotals(data, resultValue);

  const sectionLedger = section?.roundLedger;
  const split: PosterWod['split'] = sectionLedger ? 'rounds' : section?.partnerDisplayMode === 'sections' ? 'sections' : 'reps';
  const rounds = sectionLedger?.rounds;

  // Same rule as buildPosterWod: on a named page the format renders as the sub-line under the
  // title — drop it when it just repeats the type pill verbatim ("FOR TIME" pill + "FOR TIME").
  const dedupedFormat = dedupeFormatLine(title, !!schemeTitle && title === schemeTitle, formatUnderName, type, isAmrap, amrapMinutes);

  return sayEachFactOnce({
    athleteSex: data.athleteSex,
    athleteFace: data.athleteFace,
    athleteCharacter: data.athleteCharacter,
    athleteFinish: data.athleteFinish,
    type, title, date: formatSourceDate(data.sourceDate, date), format: dedupedFormat, sub, repsScheme,
    blocks: [],
    result: { label: resultLabel, value: resultValue, meta: resultMeta, narrative: heroResult?.amrapNarrative, scores: heroScores },
    rx,
    totals,
    ep: Math.round(data.totalEP ?? 0),
    teamSize,
    isPartnerConfirmed: isPartnerPage,
    withPartner: isPartnerPage || page.exercise.partnerWorkout === true,
    split,
    rounds,
    ...posterHighlight(sections, totalsEstimated, heroResult),
    _rows: rows,
  } as PosterWodInternal, page.isStrength && !isMaxPractice ? strengthFactsOf(page.exercise) : null, wodName, sharedRepScheme(page.exercise));
}

// ─── Main builder ──────────────────────────────────────────────────────────

/**
 * Every poster page of a session, in reading order — the single definition of
 * "what this workout looks like as posters".
 *
 * One poster per part, in the order `carouselPageData` already holds (orderPosterParts —
 * the posters never reorder themselves). Everything that shows a whole workout — the
 * celebration carousel, a feed post — reads this, so a feed card can never disagree with
 * the deck the athlete swiped through. Surfaces that show exactly one poster (the
 * thumbnails) take index 0.
 */
export function buildPosterWodPages(data: CelebrationData): PosterWod[] {
  const pages = data.carouselPageData;
  if (!data.isCarousel || !pages || pages.length <= 1) return [buildPosterWod(data)];
  return pages.map((_, i) => buildPosterWodFromPage(data, i));
}

export function buildPosterWod(
  data: CelebrationData,
): PosterWod {
  // A carousel's single poster is its lead page — the same one the deck opens on.
  if (data.isCarousel && data.carouselPageData?.length) {
    return buildPosterWodFromPage(data, 0);
  }

  const date = data.workoutDate;

  // Title — the part's own name first (the one thing the card must not re-spell), else the
  // session title when it isn't generic or a restatement of the format.
  const rawTitle = data.rewardDisplayTitle ?? '';
  const soloWodName = data.exercises[0]?.wodName?.trim().toUpperCase() || null;
  let title: string | null = soloWodName
    ?? (rawTitle && !isGenericTitle(rawTitle) ? rawTitle.toUpperCase() : null);

  // Same rule as the page builder: a practice scored by a max test is not a load story. A
  // practice logged on its own renders through THIS path, so it needs the identical treatment —
  // otherwise the wording depends on whether a metcon happened to be logged beside it.
  const soloMaxPractice = data.exercises.length === 1 && !!data.exercises[0]
    && isMaxEffortPractice(data.exercises[0]);
  // The session's one part — a session of several is a carousel and returned above.
  const mainEx = data.exercises[0];
  const type = soloMaxPractice ? 'SKILL' : isBodyCarePart(mainEx) ? 'MOBILITY' : mapFormatToType(data.workoutFormat);
  const isAmrap = data.workoutFormat === 'amrap' || data.workoutFormat === 'amrap_intervals';
  const amrapMinutes = isAmrap
    ? (extractAmrapMinutes(mainEx) ?? (data.durationMinutes > 0 ? Math.round(data.durationMinutes) : undefined))
    : undefined;
  // Same rule as the page builder: one notation for the scheme, carried by the title.
  const underTitle = schemeTitleOver(mainEx, title, data.artifactSections);
  const { schemeTitle } = underTitle;
  if (schemeTitle) title = schemeTitle;
  if (!title && isAmrap && amrapMinutes) {
    title = `${amrapMinutes} MIN`;
  }
  const format = buildFormatLine(data);
  // Pair-paced structure note outranks the generic sub-line — same rule as the page builder.
  const structureNote = data.artifactSections.find((s) => s.structureNote)?.structureNote;
  const sub = structureNote ?? (isAmrap && amrapMinutes ? '' : buildSubLine(data));
  const isStrengthWod = data.workoutFormat === 'strength' || mainEx?.type === 'strength';
  const repsScheme = isStrengthWod && mainEx && !soloMaxPractice
    ? formatPosterStrengthRepsSequence(mainEx)
    : undefined;

  // Clear title if it duplicates the format or type string — except a composed scheme title,
  // where the format line is the one that stands down (see dedupeFormatLine).
  if (title && title !== schemeTitle && (
    title.toUpperCase() === format.toUpperCase() ||
    title.toUpperCase() === type.toUpperCase()
  )) {
    title = null;
  }
  const dateStr = formatSourceDate(data.sourceDate, date);

  const isPartnerConfirmed = !!data.artifactSections[0]?.isPartnerConfirmed;
  const sectionLedger = data.artifactSections[0]?.roundLedger;
  const split: PosterWod['split'] = sectionLedger ? 'rounds' : data.artifactSections[0]?.partnerDisplayMode === 'sections' ? 'sections' : 'reps';
  const rounds = sectionLedger?.rounds;
  // No name on the board, no title: "PARTNER WOD" was the PARTNER pill said again (rules §1–2).

  // Result
  const strengthTopSet = soloMaxPractice ? null : getSingleStrengthTopSetValue(data);
  const resultLabel = data.heroResult?.label
    ? data.heroResult.label
    : strengthTopSet
    ? 'TOP SET'
    : soloMaxPractice
      ? (prescribesUnbrokenMax(data.exercises[0]) ? 'MAX UNBROKEN' : 'MAX REPS')
      : buildResultLabel(data.workoutFormat, isPartnerConfirmed, data.heroResult?.unit, !!data.heroResult?.blockScores?.length);
  const resultValue = data.heroResult?.label ? buildResultValue(data.heroResult, resultLabel) : strengthTopSet ?? buildResultValue(data.heroResult, resultLabel);
  const resultMeta = buildHeroResultMeta(isAmrap, data.heroResult);

  // RX badge. A named workout's record counts the same as a lift PR: it is the best clock the
  // athlete has on that workout (see detectNamedWodAchievements).
  const namedRecord = soloWodName
    ? (data.activeAchievements ?? []).find(
        (a) => a.type === 'benchmark' && !!a.wodName && a.wodName.trim().toUpperCase() === soloWodName
          && (a.title === 'First Attempt!' || a.title === 'Fastest Time!'),
      )
    : undefined;
  const rx: string | null = data.isPR
    ? 'PR'
    : namedRecord
      ? (namedRecord.title === 'First Attempt!' ? 'FIRST' : 'RECORD')
      : null;

  // Totals for brand strip
  const totalsEstimated = !!data.activeBreakdown?.estimated;
  const totals = totalsEstimated ? [] : buildTotals(data, resultValue);

  // Build mine map: breakdown movements + storyMovements merged
  const mineMap = buildMineMap(data, data.heroResult);
  const teamSize = data.teamSize ?? 1;

  // Flatten artifact sections into rows
  // On a named poster the format renders as the sub-line under the title — when it just
  // repeats the type pill verbatim ("EMOM" pill + "EMOM" sub-line), drop it. Unnamed posters
  // keep it: there the format IS the headline.
  const dedupedFormat = dedupeFormatLine(title, !!schemeTitle && title === schemeTitle, format, type, isAmrap, amrapMinutes);
  const builtRows = sectionsToRows(underTitle.sections, mineMap, { title, partName: schemeTitle && title === schemeTitle ? mainEx?.name : undefined, type, format: dedupedFormat, sub, hasScoreboard: !!data.heroResult?.blockScores?.length });
  const rows = withoutTotalsTheHeroStates(totalsEstimated ? stripEstimatedTotals(builtRows) : builtRows, data.heroResult);

  const wod: PosterWodInternal = {
    athleteSex: data.athleteSex,
    athleteFace: data.athleteFace,
    athleteCharacter: data.athleteCharacter,
    athleteFinish: data.athleteFinish,
    type,
    title,
    date: dateStr,
    format: dedupedFormat,
    sub,
    repsScheme,
    blocks: [],
    result: { label: resultLabel, value: resultValue, meta: resultMeta, narrative: data.heroResult?.amrapNarrative, scores: data.heroResult?.blockScores },
    rx,
    totals,
    ep: Math.round(data.totalEP ?? 0),
    teamSize,
    isPartnerConfirmed,
    withPartner: isPartnerConfirmed || data.exercises.some((exercise) => exercise.partnerWorkout === true),
    split,
    rounds,
    ...posterHighlight(data.artifactSections, totalsEstimated, data.heroResult),
    _rows: rows,
  };

  return sayEachFactOnce(wod, isStrengthWod && mainEx && !soloMaxPractice ? strengthFactsOf(mainEx) : null, soloWodName, sharedRepScheme(mainEx));
}
