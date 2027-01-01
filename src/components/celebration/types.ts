import type { BoardNest } from '../../services/recipe/boardNumbers';

export interface HeroResult {
  value: string;
  unit?: string;
  /**
   * What the poster prints over the number, as the AI named the score ("DEVIL PRESSES + SIT-UPS",
   * "LOWEST ROUND"). Present, it is the label — no rule of the app's picks another.
   */
  label?: string;
  subtitle?: string;
  formatLine?: string;
  storyLine?: string;
  storyMovements?: StoryMovementLine[];
  accentClass: string;
  // Ladder AMRAP only — the rep value of the rung the athlete climbed into ("into the 12s"),
  // shown beside the hero total. Stated as the rung's rep value (not a round number) to match
  // the ladder track's bar labels and the logging screen. No per-movement rep-total field: the
  // poster never carries a checkable total for a ladder score (a round is often several
  // movements) — that reconciliation belongs in the log/edit view, never on the shared poster.
  ladderIntoRungReps?: number;
  amrapNarrative?: string;
  /**
   * The hero is a summed recollection, not a measured tally — a max-effort count logged window
   * by window ("roughly how many burpees each window?"). Skins render it with a leading "~".
   *
   * This is the design system's ghost-rung rule applied to a number: never render precision the
   * athlete didn't log. There a partial round gets a fixed half-fill instead of a measured
   * level; here a summed estimate wears a tilde rather than passing as exact.
   */
  approximate?: boolean;
  /**
   * What a summed hero is made of, said once beneath it — "35 Deadlifts · 35 Front Squats ·
   * ~40 Box Jumps". Present, it replaces the piece's TOTAL row (the same numbers), so the totals
   * are stated in one place. An estimated part wears its own "~"; the hero never does.
   */
  breakdown?: string;
  /**
   * How many windows an open-count hero was summed over — 4 for a "[2:00 AMRAP, 2:00 REST] × 4"
   * board whose burpees were logged window by window.
   *
   * The number alone is ambiguous in the worst way: "~11 BURPEES" over a piece the athlete ran
   * four times reads as eleven burpees in one go, which is a much smaller day than the one they
   * had. Present only when the count really is a sum (more than one window), so the poster can
   * say so beside it.
   */
  openCountWindows?: number;
  /**
   * ONE CLOCK, ONE SCORE — the scoreboard for a piece made of several independently-timed
   * blocks (two 6-minute AMRAPs, four 3-minute windows, any number of them).
   *
   * Present only when the piece has MORE THAN ONE separately-scored block, and then `value` is
   * the first block's score rather than a total: there is no honest whole-piece number to put
   * there. Adding the blocks up gives a figure nobody reports and no part of the workout
   * matches, so skins render every entry here side by side instead.
   */
  blockScores?: { label: string; value: string; unit?: string }[];
}

export interface StoryMovementLine {
  perRound: string;
  name: string;
  total: string;
  color?: 'cyan' | 'magenta' | 'yellow';
  /** The breakdown's EFFECTIVE load — both implements of a pair. Printed per implement. */
  weight?: number;
  weightProgression?: number[];
  unit?: string;
  /** 2 = one in each hand; the poster prints "2×35kg", never the summed weight. */
  implementCount?: number;
  sectionHeader?: string;
  sectionColor?: 'yellow' | 'magenta' | 'cyan';
  burnout?: { reps: number; weight: number };
  strengthSetReps?: number[];
  strengthTotalReps?: number;
  partnerNote?: string;
  wasSubstituted?: boolean;
  originalMovement?: string;
  substitutionType?: 'easier' | 'harder' | 'equivalent';
  substitutedPerRound?: string;
}

export interface HighlightStampData {
  title: string;
  value: string;
  note: string;
  color: 'yellow' | 'magenta';
  rotation: number;
  variant?: 'complex';
}

/** A board's prescribed load: each side's number, its unit, and how many implements ("2x"). */
export interface RxLoad {
  female?: number;
  male?: number;
  unit: string;
  implements?: number;
}

export interface ArtifactRow {
  primary: string;
  name: string;
  /**
   * The board's Rx for this movement, as numbers — so a poster that knows whose workout it is
   * can state that athlete's own side ("Rx 60") instead of the pair ("Rx 40/60kg").
   */
  rxLoad?: RxLoad;
  /**
   * Done ONCE — before the rounds or after them (the parse's role) — so the row never carries a
   * round multiplier, and the page puts it in its own BUY-IN / CASH-OUT block. Absent: every round.
   */
  onceOnly?: 'buy_in' | 'cash_out';
  nameWithLoad?: string;
  loadNote?: string;
  subNote?: string;
  totalNote?: string;
  // Canonical breakdown movement name this row is about, stamped at row-build time (where the
  // builder holds the joined MovementTotal). The poster layer resolves the athlete's "mine"
  // value with an EXACT map lookup on this key — never fuzzy word matching. Rows without it
  // (whiteboard-verbatim lines) fall back to word matching by design.
  mineKey?: string;
  /**
   * The board's own movement, when this row is the athlete's substitute for it — the name ALONE,
   * with no wording and no scale direction attached.
   *
   * The swap has always been SAVED (MovementTotal.wasSubstituted / originalMovement); the old
   * recap printed it as "Substituted from Bar Muscle-up" and that display died with the legacy
   * layout, so for a long time every swapped workout read as though the coach had written the
   * substitute. It comes back as a swap GLYPH rather than a sentence: "scaled" / "modified" /
   * "instead of" all measure the athlete against the prescription, and this app does not rank
   * anyone. Two movements and an arrow between them state the fact and stop talking.
   *
   * Carried as data, never pre-formatted into `name` — that string is also a lookup handle.
   */
  substitutedFrom?: string;
  /** The board's line ("40-60 Double Unders") when this row is an EASIER movement: tagged SCALED. */
  scaledFrom?: string;
  /** What the athlete did each round where `primary` is the board's range: "16-20 … ✓ 20". */
  did?: number;
  /** This row is the Nth station of a rotation with one movement each interval (stationRotation). */
  stationNumber?: number;
  // This row's athlete value, resolved at row-build time and used INSTEAD of the mineKey lookup.
  // Only for rows the name-keyed mine map cannot answer: sequential strength blocks that repeat
  // one lift ("4×2 Clean & Jerk, then 4×1") share a single merged breakdown entry, so the map
  // holds one value for the whole piece while each block has its own load.
  mineOverride?: string;
  accent: 'yellow' | 'magenta' | 'cyan';
  missing?: boolean;
  /** How the board says the load of work whose weight nobody told ("empty barbell", "40%"). */
  loadAsWritten?: string;
  /** Done before or after the part's clock runs: the row stands outside the clock's heading. */
  offClock?: boolean;
  stationRow?: boolean;
  roundLabel?: string; // left-aligned label for progressive round rows (R1, R2, BUY-IN, etc.)
  // Rounds this row's `primary` repeats over (e.g. 12 for "12 RFT"). When set and >1, `primary`
  // is a per-round/per-turn value (e.g. "5 reps every round"), never a one-shot team total — the
  // poster layer must not run it through partner team-share math a second time.
  repeatCount?: number;
  // Set when this row belongs to a teamSize>1 workout. 'rounds' means partners trade whole
  // rounds (IGUG) — the poster must show no per-row personal number at all (see
  // ArtifactSection.roundLedger instead). 'reps' means a flat shared total, where a per-row
  // personal share number is still meaningful.
  partnerSplit?: 'reps' | 'rounds';
  // This athlete's own number for the row ("50", "150m", "40 cal"), computed from the movement
  // data at row-build time. Preferred over regex-parsing the display line, which fails when the
  // row's primary carries a full sentence (sectioned partner prescriptions). Never set for
  // (together) movements — work done side by side is not split. On a flat-share board it is the
  // prescription divided; on a rounds-traded section it is the per-round work times the rounds
  // this athlete owned.
  teamShare?: string;
  // Poster rows that already carry their load inline (e.g. sectioned partner prescriptions)
  // should not render a second handwritten/logged load value on the right.
  suppressMine?: boolean;
  // Ascending-ladder AMRAP bar-chart track, rendered as a SEPARATE visual element right below
  // this row (the row itself renders normally through the skin's own markup, so the movement
  // name/weight inherit that skin's exact font/size treatment — the chart never duplicates
  // them). `reps` is the prescribed rung sequence, `step` is rungs completed, `partial` is reps
  // into the next rung, `cadence` states the per-round increment explicitly ("+2 REPS EVERY
  // ROUND") so the climb rule is read, not guessed.
  // `partialMoves` (new docs) is the truthful ghost-rung label: how many of the next
  // rung's movements were finished, out of the total. `partial` is the legacy per-movement
  // rep count kept only for old docs saved before the checklist.
  ladderTrack?: { reps: number[]; step: number; partial?: number; partialMoves?: { done: number; total: number }; cadence?: string; complete?: boolean };
  /**
   * The movements a line naming several of them states — "6 Pull-ups · 12 DB Snatches" is two.
   * Absent: the line is one movement. Empty: it names none (an RX weight line). Carried as data
   * because the joined text is display: anything that needs each movement reads this, never a
   * split of `primary`.
   */
  parts?: LinePart[];
  /**
   * This row sits inside a repeat nested in the round (recipe/boardNumbers.boardNest). `primary`
   * states the board's own number (5, not the multiplied 10), and rows sharing a `group` print
   * under one "2 ROUNDS" header.
   */
  nest?: BoardNest;
}

/** One movement of a line that names several: its words as printed, and the movement's own name. */
export interface LinePart {
  text: string;
  movement: string;
}

export interface ArtifactSection {
  title: string;
  /**
   * This section follows other work in a sequence (a leg after rounds, rounds after a leg), so
   * the poster draws a divider above it (content rules §4).
   */
  startsPart?: boolean;
  eyebrow?: string;
  blueprint?: string;
  /**
   * This section only states the rest between the piece's windows ("1:00 rest between"). A
   * title in the interval notation already says it ("1:00 ON / 1:00 OFF"), and then it goes —
   * see schemeTitleOver.
   */
  restBetween?: boolean;
  // Set only on a separately-scored block of a piece (an A/B/C interval AMRAP) — the athlete's
  // result for THIS block, rendered on the block's own header row ("BLOCK A … 5 ROUNDS").
  // This is what keeps such a piece on ONE poster: each block shows its own score in place,
  // instead of the piece being split into a page (and a wordmark) per block.
  blockScore?: { value: string; unit?: string };
  // How many times this part goes round, as the board states it ("A. 4 rounds:" → 4). The
  // structure of the piece, so the poster draws it big beside the part's name — never folded
  // into the title, where it read as one more word of a caption.
  repeat?: number;
  // Pair-paced structure sub-line ("in pairs · swap each 200m run") — rendered as the poster
  // page's sub so an outside viewer understands the swap format. Built from the relay-flagged
  // pacer movement, never from AI prose.
  structureNote?: string;
  /**
   * The piece's standout sums on one line, under its last row ("3.6 km on the bike · 360 reps")
   * — set on the last section, only when the rows already carry each movement's total.
   */
  highlight?: string;
  rows: ArtifactRow[];
  hiddenCount?: number;
  watermark?: string;
  rxStamp?: boolean;
  descLadderScheme?: number[];
  descLadderCompleted?: number;
  // True only when THIS section's own text confirmed partner/round-trade language (see
  // partnerSplit.ts) — never derived from the workout-level teamSize alone. A multi-part
  // workout's teamSize is stamped once for the whole session (so EP/volume math scales
  // correctly everywhere); it does not mean every part is the partnered one. Poster-level
  // partner UI (round ledger, TEAM|ME header, "OUR ___" hero label) must gate on this, not on
  // raw teamSize, or an unconfirmed solo part inherits partner treatment from a sibling part.
  isPartnerConfirmed?: boolean;
  // Partner poster display mode. 'shares' is the flat TEAM/ME share layout for one-shot shared
  // totals. 'sections' is for sectioned for-time partner WODs where each section stays readable
  // as a full prescription row, with no round ledger or TEAM/ME split.
  partnerDisplayMode?: 'shares' | 'sections';
  // Set only for a teamSize>1 section whose rows are partnerSplit==='rounds' — the round-trade
  // ledger data ("who took which round"), one per section since every row in an IGUG round
  // shares the same round structure.
  roundLedger?: {
    totalRounds: number;
    personalRounds: number;
    rounds: ('me' | 'partner' | 'pending')[];
  };
}

export type PosterLayout = 'chipper' | 'complex' | 'ladder' | 'multi-part' | 'standard';
