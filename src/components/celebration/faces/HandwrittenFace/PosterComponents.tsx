/**
 * Shared poster components used by all handwritten skins.
 */

import React, { useContext } from 'react';
import { getLadderRungValue } from '../../../../utils/ladderRungs';
import { BRAND, VIBE, LIGHT_VIBE, fD, fB, fH, fM } from './brand';
import type { VibeKey } from './brand';
import type { PosterWod, PosterLine, PosterHeroScore, PosterBlock } from './posterData';
import type { RxLoad } from '../../types';
import { PosterDateContext } from './posterDateContext';

/**
 * The quiet voice a LOAD is printed in.
 *
 * HANDWRITING = ME: the tilted Caveat every skin uses in its value column means "this is what I
 * did" — the score, the weight I chose. A number that is only the coach's prescription, or a
 * weight sitting beside a result that outranks it, drops to dim mono so the reader's eye lands
 * on the result instead. Skins pass their own dim ink because half of them are light surfaces.
 */
export function loadVoice(color: string): React.CSSProperties {
  return { fontFamily: fM, fontSize: 10.5, fontWeight: 500, color, whiteSpace: 'nowrap' };
}

/**
 * A number the app derived, not one the athlete entered — a per-movement total.
 *
 * DM Mono, the meta voice, so it can never be mistaken for the handwriting that means "I logged
 * this". Bigger than loadVoice and in the skin's accent, because a total is still something to
 * be proud of: 48 chest-to-bars is the flex, it just isn't a signature.
 */
export function computedVoice(color: string): React.CSSProperties {
  return { fontFamily: fM, fontSize: 13, fontWeight: 500, color, whiteSpace: 'nowrap', letterSpacing: '0.01em' };
}

export function parseRxLoad(rx: string): { name: string; load: string } {
  const match = rx.match(/^(\d+(?:\.\d+)?(?:\s*->\s*\d+(?:\.\d+)?)?\s*(?:kg|lb))\s+(.+)$/i);
  if (!match) return { name: rx, load: '' };
  return { name: match[2], load: match[1] };
}

export interface MovementValueParts {
  // A NODE, not a string: a swapped movement renders its own name at full weight followed by the
  // board's, quieter, behind a swap glyph. Every skin already drops this into its own styled
  // span, so the swap inherits that skin's type and only the emphasis changes — which is why
  // this lives here once instead of in eleven skins.
  movName: React.ReactNode;
  isStrength: boolean;
  strengthValue: string | null;
  team: string | null;
  me: string | null;
  single: string | null;
  total: string | null;
  roundLabel?: string;
  // See PosterLine.station — this row is one whole station of a rotation, drawn on a single
  // baseline with a rule above it. Skins hand it to stationRowChrome rather than styling it
  // themselves, so every skin's stations space and separate the same way.
  isStation?: boolean;
  // True for a split:'rounds' partner row — skins must render this row at FULL WIDTH (no value
  // column at all), not merely with an empty value. Distinct from team===null && single===null
  // on a normal row (which can legitimately happen for a missing "—" row).
  isRoundsSplit?: boolean;
  // The inline "@ 45kg" weight tag for a split:'rounds' row, split out of movName so skins can
  // render it as a quiet/dim suffix instead of full-weight movement-name text.
  loadTag?: string | null;
  /**
   * HANDWRITING = ME. The value in this slot is a LOAD, not a result — skins render it in the
   * quiet mono voice, never the tilted handwriting they reserve for what the athlete scored.
   *
   * Kilos and rounds were coming out in the same yellow Caveat, so a card whose real result was
   * "4 rounds" read as if the weights were the headline and the score were an annotation. A
   * weight is prescription the athlete matched; the score is the only thing they earned.
   */
  meIsLoad?: boolean;
  /**
   * Which voice the value column speaks in — one field, because a row's value is exactly one
   * of three things and two booleans would let it claim to be two.
   *
   * undefined  the athlete's own entry — the skin's hero voice (a hand, where the skin has one)
   * 'load'     the board's prescribed weight — quiet mono; the coach's words, not handwriting
   * 'computed' a total the app worked out — quiet mono, highlighted. Handwriting means "I
   *            logged this", so a derived number wearing it makes arithmetic look entered,
   *            which is precisely why "48 TOTAL" beside "6 Chest to Bar" read as a wrong count
   *            rather than as 7 rounds plus a partial.
   */
  singleVoice?: 'load' | 'computed';
  /** Same rule as {@link singleVoice}, for the big slot of the value/caption pair. */
  teamVoice?: 'computed';
}

// Any unit buildResultValue appended — not just weights. Naming kg/lb explicitly left "2.4km"
// and "50cal" as one opaque string, which Stadium's numeric dot-matrix cannot render at all
// (the letters came out blank, so a distance hero read as a bare "2.4"). The split is the
// number and whatever trailing letters it carries, whichever measure it is.
//
// The "~" an estimated hero wears is part of the NUMBER, not a reason to stop splitting: without
// it here, "~11burpees" failed the match and printed whole at the 90px hero size, one unbroken
// word running off the edge of the card.
//
// A pair's "2×" is part of the number too: a dumbbell top set reads "2×35kg" (one in each hand),
// never the summed 70, and the multiplier has to stay beside the figure it multiplies.
//
// A top set's reps ("90 kg × 4") go with the unit: the big number stays the weight.
export function splitResultValue(value: string): { primary: string; unit: string } {
  const match = value.match(/^(~?-?(?:\d+×)?\d+(?:\.\d+)?)\s*([a-z]+)(\s×\s\d+)?$/i);
  if (!match) return { primary: value, unit: '' };
  return { primary: match[1], unit: `${match[2].toLowerCase()}${match[3] ?? ''}` };
}

/**
 * How far the hero number shrinks to fit N scores where one used to sit.
 *
 * Two 6-minute AMRAPs is the common shape, but the rule is "one clock, one score" and a board
 * can write five of them — so the scale is a function of the count, not a pair of hand-tuned
 * cases. The floor keeps a six-block piece legible rather than letting it dwindle to nothing;
 * past that the row wraps.
 */
export function heroScoreScale(count: number): number {
  if (count <= 1) return 1;
  return Math.max(0.4, 0.82 - 0.13 * (count - 2));
}

/** Applies {@link heroScoreScale} to whatever numeric font size the skin gave the hero. */
function scaleHeroFont(style: React.CSSProperties | undefined, count: number): React.CSSProperties {
  const size = style?.fontSize;
  if (typeof size !== 'number') return { ...style };
  return { ...style, fontSize: Math.round(size * heroScoreScale(count)) };
}

interface ResultValueProps {
  value: string;
  /**
   * One score per independent clock — see PosterWod.result. When there are two or more, they
   * ALL render, side by side, and `value` is ignored: adding independent scores together
   * produces a number that describes no part of the workout.
   */
  scores?: PosterHeroScore[];
  narrative?: string;
  primaryStyle?: React.CSSProperties;
  unitStyle?: React.CSSProperties;
  narrativeStyle?: React.CSSProperties;
  style?: React.CSSProperties;
  /** Per-clock caption ("B.1") above each number. Skins pass their own quiet meta type. */
  scoreLabelStyle?: React.CSSProperties;
  /** Rule between two clocks' numbers — the visual full stop that stops them reading as a sum. */
  scoreDividerColor?: string;
}

export function ResultValue({
  value, scores, narrative, primaryStyle, unitStyle, narrativeStyle, style,
  scoreLabelStyle, scoreDividerColor,
}: ResultValueProps): React.JSX.Element {
  if (scores && scores.length > 1) {
    return (
      <ResultScoreboard
        scores={scores}
        primaryStyle={primaryStyle}
        unitStyle={unitStyle}
        style={style}
        labelStyle={scoreLabelStyle}
        dividerColor={scoreDividerColor}
      />
    );
  }
  const parts = splitResultValue(value);
  // The wrapper carries the primary font size so the unit's 0.28em resolves against the hero
  // number instead of the inherited 16px root — without it every unit rendered at ~4px (invisible).
  const score = parts.unit ? (
    <span style={{ display: 'inline-flex', alignItems: 'flex-end', gap: 2, fontSize: primaryStyle?.fontSize }}>
      <span style={primaryStyle}>{parts.primary}</span>
      <span style={{ fontSize: '0.28em', lineHeight: 1.05, ...unitStyle }}>{parts.unit}</span>
    </span>
  ) : (
    <span style={primaryStyle}>{value}</span>
  );
  if (!narrative) return <span style={style}>{score}</span>;
  return (
    <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-start', ...style }}>
      {score}
      <span style={{ fontFamily: fH, fontSize: 24, fontWeight: 700, lineHeight: 0.9, marginTop: -5, color: BRAND.yellow, ...narrativeStyle }}>
        {narrative}
      </span>
    </span>
  );
}

/**
 * The rest of a block-header row: a hairline when the header opens its own clock, plain space
 * otherwise.
 *
 * A GAP IS NOT A BOUNDARY. Two separately-timed AMRAPs stacked with only whitespace between them
 * read as one list of four movements, and nothing on the card says where the first clock stopped
 * and the second began. The rule is what makes each block visibly its own effort — which is the
 * whole premise of showing its own score.
 */
/**
 * "TOTAL", once, above the numbers column — instead of at the end of every row (rules §4). Drawn
 * at the right end of the header row over the first totals, so it sits over the numbers; the skin
 * passes the label colour it already uses for loads.
 */
export function ValueColumnHeader({ label, color }: { label: string; color: string }): React.JSX.Element {
  return (
    <span style={{ ...loadVoice(color), fontSize: 9.5, fontWeight: 700, letterSpacing: '0.16em', marginLeft: 'auto', flexShrink: 0 }}>
      {label}
    </span>
  );
}

/**
 * The piece's standout sums under the last row ("3.6 km on the bike · 360 reps", rules §4): one
 * handwritten line on a strip of tape. The skin passes its tape and ink when yellow on yellow
 * would not read (rules §7).
 */
export function PosterHighlight({ text, tape = BRAND.yellow, ink = BRAND.onYellow }: { text: string; tape?: string; ink?: string }): React.JSX.Element {
  return (
    <div style={{ marginTop: 12 }}>
      <span style={{ display: 'inline-block', maxWidth: '100%', background: tape, color: ink, fontFamily: fH, fontSize: 21, fontWeight: 700, lineHeight: 1.1, padding: '3px 10px 4px', transform: 'rotate(-1.5deg)' }}>
        {text}
      </span>
    </div>
  );
}

export function BlockHeaderRule({ ruled, color }: { ruled?: boolean; color: string }): React.JSX.Element {
  return ruled
    ? <span style={{ flex: 1, height: 1, alignSelf: 'center', background: color, marginLeft: 2 }} />
    : <span style={{ flex: 1 }} />;
}

/**
 * A header row that opens a part: a heavy rule across the card above it, so each part reads as
 * its own block — not one more line of a long list. Drawn in the skin's own text colour
 * (currentColor), so one rule fits every skin. A part opens on its round count ("12×") or, when a
 * leg leads it ("400m run, into: 12 rounds"), on the bare divider above that leg — so the leg
 * and its rounds sit together under one line. Rows that aren't parts keep the skin's own header style.
 */
export function partHeaderChrome(base: React.CSSProperties, block: PosterBlock): React.CSSProperties {
  const opensPart = block.ruled === true && (block.repeat != null || (!block.label && !block.cap));
  if (!opensPart) return base;
  return { ...base, alignItems: 'center', borderTop: '2px solid currentColor', paddingTop: 8, marginTop: 14, marginBottom: 4 };
}

interface BlockRepeatProps {
  times: number;
  labelColor: string;
  /** No label beside it: the count leads the row ("12× ROUNDS") instead of sitting at the right. */
  leading?: boolean;
}

/**
 * How many times a part goes round — a big "4×" in the card's own ink with a yellow underline
 * band, "ROUNDS" beside it, at the right of the part's header. The round count IS the structure of
 * the piece, so it is drawn to be found first (owner's design, 2026-11-28); lighter than a filled
 * chip (2026-11-29), so the score stays the loudest yellow on the card. The same on every skin.
 */
export function BlockRepeat({ times, labelColor, leading }: BlockRepeatProps): React.JSX.Element {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'flex-end', gap: 5, flexShrink: 0, whiteSpace: 'nowrap', ...(leading ? { order: -1, marginRight: 'auto' } : {}) }}>
      {/* The yellow is UNDER the number, never behind it: light ink crossing a yellow band read at
          1.5:1 on the dark cards (rules §7: no text on a decorative shape). */}
      <span style={{ fontFamily: fD, fontSize: 40, fontWeight: 900, lineHeight: 0.85, letterSpacing: '-0.02em', color: 'inherit', borderBottom: `5px solid ${BRAND.yellow}`, padding: '0 3px 2px' }}>
        {times}×
      </span>
      <span style={{ fontFamily: fM, fontSize: 9, letterSpacing: '0.14em', textTransform: 'uppercase', color: labelColor }}>
        {times === 1 ? 'round' : 'rounds'}
      </span>
    </span>
  );
}

interface ResultScoreboardProps {
  scores: PosterHeroScore[];
  primaryStyle?: React.CSSProperties;
  unitStyle?: React.CSSProperties;
  style?: React.CSSProperties;
  labelStyle?: React.CSSProperties;
  dividerColor?: string;
}

/**
 * The hero slot for a piece that ran several independent clocks: every score, labelled by the
 * block it came off, with a rule between them.
 *
 * The rule is not decoration — it is the punctuation that says these are separate results. A
 * summed hero ("8") for two 6-minute AMRAPs of 4 was a number the athlete never scored and
 * nobody reports, and it sat in the loudest slot on the card. Any number of blocks works: the
 * type scales down with the count and the row wraps when it runs out of width.
 */
function ResultScoreboard({
  scores, primaryStyle, unitStyle, style, labelStyle, dividerColor,
}: ResultScoreboardProps): React.JSX.Element {
  const numberStyle = scaleHeroFont(primaryStyle, scores.length);
  const divider = dividerColor ?? `${BRAND.yellow}4d`;
  return (
    <span style={{ display: 'flex', alignItems: 'flex-end', gap: 16, flexWrap: 'wrap', ...style }}>
      {scores.map((score, i) => (
        <React.Fragment key={`${score.label}-${i}`}>
          {i > 0 && (
            <span style={{ width: 1, alignSelf: 'stretch', background: divider, margin: '6px 0 8px' }} />
          )}
          <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-start', minWidth: 0 }}>
            <span style={{ fontFamily: fM, fontSize: 9.5, fontWeight: 500, letterSpacing: '0.16em', color: BRAND.dim, whiteSpace: 'nowrap', ...labelStyle }}>
              {score.label}
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'flex-end', gap: 2, fontSize: numberStyle.fontSize }}>
              <span style={numberStyle}>{score.value}</span>
              {score.unit && <span style={{ fontSize: '0.28em', lineHeight: 1.05, ...unitStyle }}>{score.unit}</span>}
            </span>
          </span>
        </React.Fragment>
      ))}
    </span>
  );
}

function formatTotalNote(note: string | undefined): string | null {
  if (!note) return null;
  return note
    .replace(/\btotal\b/i, 'TOTAL')
    .replace(/\bkm\b/i, 'KM')
    .replace(/\bm\b/i, 'M')
    .replace(/\bcal\b/i, 'CAL')
    .replace(/\breps\b/i, 'REPS');
}

/** Its own dark ground, a step off the darkest card: white on it reads on every skin. */
const DID_GROUND = '#2E3036';

/**
 * What the athlete did, and what the board wrote when that was something else.
 *
 * An easier movement is tagged SCALED with the board's line under it (owner's design, 30 Dec
 * 2026). Any other swap is "Echo Bike ⇄ Run" with no wording: neither side ranks above the other.
 * A station of a rotation leads with its number. Where the board wrote a range, the athlete's own
 * number follows it on a small tag: "16-20 KB Swings ✓ 20" (owner, 1 Jan 2027).
 *
 * The board's words are dimmed with OPACITY rather than a colour, so they stay correct on chalk,
 * paper and foil alike without any skin having to hand over its palette — dimmed only as far as
 * still reads at 4.5:1 on every card (rules §7; 0.5 fell to 3.1 on cream and yellow). The tag
 * brings its own dark ground for the same reason: yellow on it reads on every card.
 */
function movementLabel(movement: string, { swapFrom, scaledFrom, stationNumber, did }: PosterLine): React.ReactNode {
  const name = did == null ? movement : (
    <>
      {movement}
      <span style={{ display: 'inline-block', marginLeft: 7, padding: '1px 5px', verticalAlign: 'middle', borderRadius: 9, background: DID_GROUND, color: '#fff', fontFamily: fM, fontSize: 10.5, fontWeight: 600, lineHeight: 1.3, whiteSpace: 'nowrap' }}>{`✓ ${did}`}</span>
    </>
  );
  const label = scaledFrom ? (
    <>
      {name}
      <span style={{ display: 'inline-block', marginLeft: 6, padding: '1px 4px', verticalAlign: 'middle', border: `1px solid ${BRAND.yellow}`, borderRadius: 3, background: BRAND.ink, color: BRAND.yellow, fontFamily: fM, fontSize: 9, fontWeight: 600, letterSpacing: '0.08em', lineHeight: 1.2, whiteSpace: 'nowrap' }}>SCALED</span>
      <span style={{ display: 'block', opacity: 0.7, fontFamily: fM, fontSize: 11, fontWeight: 500, lineHeight: 1.3 }}>{`Rx: ${scaledFrom}`}</span>
    </>
  ) : swapFrom ? (
    <>
      {name}
      <span style={{ opacity: 0.7 }}>{` ⇄ ${swapFrom}`}</span>
    </>
  ) : name;
  if (!stationNumber) return label;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 8 }}>
      <span style={{ opacity: 0.7, minWidth: 10, flexShrink: 0, fontFamily: fM, fontSize: 11, fontWeight: 500 }}>{stationNumber}</span>
      <span>{label}</span>
    </span>
  );
}

/**
 * Did the athlete's weight match one of the board's? "16kg" against "12/20kg" is no; "20kg" is
 * yes. A pair's count ("2×15kg", "2x12.5/20kg") is the implement count, not the load, so it is
 * set aside. Different units never match — the board's number is then worth showing.
 */
export function loadIsOneOf(mine: string, board: string): boolean {
  const unitOf = (s: string): string => (/(kg|lb)\b/i.exec(s)?.[1] ?? '').toLowerCase();
  if (unitOf(mine) !== unitOf(board)) return false;
  const numbers = (s: string): number[] => s
    .replace(/^\s*\d+\s*[x×]\s*/i, '')
    .split('/')
    .map((part) => parseFloat(part))
    .filter((n) => Number.isFinite(n));
  const [own] = numbers(mine);
  return own != null && numbers(board).includes(own);
}

/** One side of the board's Rx, written like the load it stands beside ("60 kg", "2x20 kg"). */
export function ownRx(rx: RxLoad | undefined, sex: 'male' | 'female' | undefined): string | undefined {
  const value = sex && rx ? rx[sex] : undefined;
  if (value == null) return undefined;
  return `${rx?.implements ? `${rx.implements}x` : ''}${value}${rx?.unit ? `\u00a0${rx.unit}` : ''}`;
}

export function getMovementValueParts(wod: PosterWod, r: PosterLine): MovementValueParts {
  const { name: movName, load: embeddedLoad } = parseRxLoad(r.rx);
  // Every branch below returns the same name, so the swap is attached once, here.
  const movLabel = movementLabel(movName, r);
  const isStrength = wod.type === 'STRENGTH';
  const total = formatTotalNote(r.total);

  if (isStrength) {
    return {
      movName: movLabel,
      isStrength: true,
      strengthValue: r.mine || r.load || embeddedLoad || null,
      team: null,
      me: null,
      single: null,
      total,
      roundLabel: r.roundLabel,
      isStation: r.station,
    };
  }
  if (wod.split === 'rounds') {
    const loadMatch = movName.match(/^(.*?)\s*(@\s*.+)$/);
    return {
      movName: movementLabel(loadMatch ? loadMatch[1] : movName, r),
      isStrength: false,
      strengthValue: null,
      team: null,
      me: null,
      single: r.mine || null,
      total: null,
      roundLabel: r.roundLabel,
      isStation: r.station,
      isRoundsSplit: true,
      loadTag: loadMatch ? loadMatch[2] : null,
    };
  }

  // A partner share: the row states the team's number, and the athlete's share sits as a small
  // line under the movement's name ("120 American KB Swings" / "60 MINE") — the value column
  // keeps what is theirs alone, the weight (content rules §4). No TEAM | ME columns.
  if (r.team && r.isPartnerShare) {
    const own = getMovementValueParts(wod, { ...r, team: '', isPartnerShare: false });
    return {
      ...own,
      movName: (
        <>
          {own.movName}
          <span style={{ display: 'block', fontSize: '0.78em', fontWeight: 700, letterSpacing: '0.06em', lineHeight: 1.3 }}>{r.team} MINE</span>
        </>
      ),
    };
  }

  if (r.team) {
    return {
      movName: movLabel,
      isStrength: false,
      strengthValue: null,
      team: r.team,
      me: r.mine || null,
      single: null,
      total,
      roundLabel: r.roundLabel,
      isStation: r.station,
    };
  }

  // A loaded movement with a logged rep/distance/calorie total (e.g. "8 Power Cleans @ 40kg" →
  // 128 total reps) needs BOTH the total and the weight shown — reuse the same big-value/
  // small-caption slot every skin already renders for team/me, since there's no separate
  // "value + weight" pair. `single` only ever holds one string, so without this the weight
  // silently wins and the total is dropped.
  const mineIsWeight = !!r.mine && /(kg|lb)\b/i.test(r.mine);
  // The board's prescription written on the row ("16 KB Swings @ 12/20kg"), and the athlete's own
  // side of it when the poster knows it ("Rx 60"), else the pair.
  const boardLoad = /^(.*?)\s*@\s*(.+)$/.exec(movName);
  const boardRx = boardLoad ? ownRx(r.rxLoad, wod.athleteSex) ?? boardLoad[2] : ownRx(r.rxLoad, wod.athleteSex);
  // "Rx 60" goes under the athlete's weight only when they went off the board: "16kg / Rx 12/20kg"
  // says "scaled", "20kg / Rx 12/20kg" says nothing new.
  const offBoard = mineIsWeight && boardRx != null && !loadIsOneOf(r.mine, boardRx);
  if (mineIsWeight && total) {
    return {
      // The weight sits under the total ("60" / "40kg · Rx 60"), never on the name as well.
      movName: boardLoad ? movementLabel(boardLoad[1], r) : movLabel,
      isStrength: false,
      strengthValue: null,
      team: total,
      // The big slot here holds a TOTAL, not a partner's number — the two share this pair
      // because a loaded movement needs the same value/caption shape. It is still arithmetic,
      // so it speaks in the computed voice: handwriting means "I logged this", and a total
      // wearing it is exactly what made "58 TOTAL" read as a number the athlete wrote down.
      teamVoice: 'computed',
      me: offBoard ? `${r.mine} · Rx ${boardRx}` : r.mine,
      meIsLoad: true,
      single: null,
      total,
      roundLabel: r.roundLabel,
      isStation: r.station,
    };
  }

  // The weight sits on its movement's own line, at the right: the athlete's weight is the value,
  // and the board's prescription moves under it when they went off it. Read off the row's own
  // text, so every layout that writes "16 KB Swings @ 12/20kg" beside a logged weight gets it.
  if (mineIsWeight && boardLoad) {
    return {
      movName: movementLabel(boardLoad[1], r),
      isStrength: false,
      strengthValue: null,
      team: offBoard ? r.mine : null,
      me: offBoard ? `Rx ${boardRx}` : null,
      meIsLoad: true,
      single: offBoard ? null : r.mine,
      total,
      roundLabel: r.roundLabel,
      isStation: r.station,
    };
  }

  // An Rx load alongside a logged total is context, not the row's value — render it as the
  // quiet inline tag ("Max DB Devil Press 22.5/15kg — 18 reps") and let the total own the
  // value column.
  const inlineLoad = !!(r.load && total && !r.mine);
  const single = r.mine || (inlineLoad ? total : r.load || total);
  return {
    movName: movLabel,
    isStrength: false,
    strengthValue: null,
    team: null,
    me: null,
    single,
    // Prescription with nothing logged against it and no total to report: the board's own load
    // is all this row has, and the board's words are not the athlete's handwriting. A total is
    // not the athlete's handwriting either — the app worked it out.
    singleVoice: !r.mine && !inlineLoad && !!r.load && single === r.load ? 'load'
      : !r.mine && !!total && single === total ? 'computed'
      : undefined,
    total,
    roundLabel: r.roundLabel,
    isStation: r.station,
    loadTag: inlineLoad ? r.load : null,
  };
}

// ─── Station rows ───────────────────────────────────────────────────────────

/**
 * The rule and the breathing room that turn five stations into a scannable list.
 *
 * A station is ONE row — badge · name · tally on one baseline — and with no rule between them
 * five of those read as an undifferentiated stack. `hairline` is null for skins that already
 * draw a rule under every movement row: those are a list already, and a second line per row
 * just turns it into a grid.
 *
 * NOTE the companion rule that lives in the skins, because the grid template does: every name
 * column is `minmax(0, 1fr)`, never a plain `1fr`. A `1fr` track refuses to shrink past its
 * longest word, so an over-long value column pushed its own tail clean off the right edge of
 * the card instead of taking the space back from the name.
 */
/**
 * The movement rows and block headers of a poster, as one unit the shared 9:16 image can step
 * down (content rules §9 steps 1–2): spacing and text shrink together, the title and the result
 * stay as they are. usePosterFrame reads the rows' text size through data-poster-rows.
 */
export function PosterRows({ zoom, children }: { zoom: number | undefined; children: React.ReactNode }): React.JSX.Element {
  return <div data-poster-rows style={zoom && zoom < 1 ? { zoom } : undefined}>{children}</div>;
}

export function stationRowChrome(
  base: React.CSSProperties,
  isStation: boolean | undefined,
  hairline: string | null,
  // Skins that shrink their rows on a crowded card pass their own tightened value — five
  // stations at the roomy default is enough extra height to run a compact skin off the page.
  padding = '7px 0 6px',
): React.CSSProperties {
  if (!isStation) return base;
  return {
    ...base,
    padding,
    ...(hairline ? { borderTop: `1px solid ${hairline}` } : {}),
  };
}

// ─── Ladder track ───────────────────────────────────────────────────────────

export interface LadderTrackChartProps {
  track: { reps: number[]; step: number; partial?: number; partialMoves?: { done: number; total: number }; cadence?: string; complete?: boolean };
  /** Filled bar / lit rung color (the skin's accent — yellow on dark skins, ink on the
   * all-yellow Flare skin, gold on Foil, etc). Used ONLY for completed rounds. */
  barColor?: string;
  /** Peak (current completed) bar color — usually a brighter/emphasized version of barColor. */
  peakColor?: string;
  /** Outline color for not-yet-reached (empty) bars. */
  emptyColor?: string;
  /**
   * Muted-ink fill for the in-progress (partial) bar — must derive from the skin's OWN ink, not
   * a dimmed accent colour, or it reads as mud on a light/colored surface (e.g. dim yellow on
   * Flare's yellow field, or on Chalk/Press paper, looks olive). Dark skins default to a dimmed
   * barColor (their ink IS the accent); light skins MUST pass a black/charcoal-based override.
   */
  mutedFill?: string;
  /** Muted-ink accent for the partial bar's cap line / outline / "+N" label — same rule as
   * mutedFill, just more opaque/solid. Defaults to peakColor (dark-skin behavior). */
  mutedAccent?: string;
  /** Value-label text color (rung numbers under each bar). */
  textColor?: string;
  /** Cadence caption color. */
  dimColor?: string;
  /** Whether the peak bar gets a glow box-shadow (skip on light/paper skins). */
  glow?: boolean;
}

/**
 * Ascending-ladder AMRAP climb, shown as ONE bar-chart strip — pure visual, no movement
 * name/weight text. The caller renders the movement name/weight line through its OWN normal
 * row markup (so it inherits that skin's exact font/size/highlight treatment) and places this
 * chart right below it. Completed rounds are solid bars; the in-progress round is a DASHED-
 * OUTLINE ghost rung with a FIXED half-fill — a convention meaning "started, didn't finish,"
 * never a fill measured to reps_done/round_target (a round is often several movements, so
 * reps-into-round don't map to a knowable height). The +N sits inside the half-fill; the
 * dashed top signals the rung continues past the drawn height. That fill/outline/label use
 * mutedFill/mutedAccent, NEVER the completed-round barColor, so light-surface skins don't
 * render a muddy dimmed-yellow tone. Adapted from LadderStaircase (WorkoutScreen.tsx,
 * detail-mode only); colors are passed per-skin so every skin stays in its own palette.
 */
export function LadderTrackChart({
  track,
  barColor = BRAND.yellow,
  peakColor = BRAND.yellowHi,
  emptyColor = BRAND.faint,
  mutedFill,
  mutedAccent,
  textColor = BRAND.white,
  dimColor = BRAND.dim,
  glow = true,
}: LadderTrackChartProps): React.JSX.Element {
  const resolvedMutedAccent = mutedAccent ?? peakColor;
  // Dark skins (no explicit mutedFill override) get the spec's "fixed yellow half-fill" — solid
  // barColor, not a washed-out tint. Light-surface skins keep their own ink-based override (an
  // opaque yellow patch there would be the exact "yellow as fill on a light surface" the muted-
  // ink system exists to avoid) — so the +N label only switches to dark ink in the default case,
  // where it's sitting on a solid yellow fill instead of each skin's own translucent ink tint.
  const usingDefaultFill = mutedFill === undefined;
  const resolvedMutedFill = mutedFill ?? barColor;
  const ghostLabelColor = usingDefaultFill ? BRAND.ink : resolvedMutedAccent;
  const { reps, step, partial = 0, partialMoves, cadence, complete = false } = track;
  // A partial climb into the next rung shows a ghost fill. New docs label it with the
  // truthful "finished / total" movement fraction; legacy docs show the old "+N" rep count.
  const hasPartial = (partialMoves?.done ?? 0) > 0 || partial > 0;
  const partialLabel = partialMoves ? `${partialMoves.done}/${partialMoves.total}` : `+${partial}`;
  // Bars slim down as the climb grows so the whole ladder stays on the poster; the
  // sliding window (··· trimming the earliest rungs) only kicks in past MAX_BARS.
  const MAX_BARS = 11;
  const totalNeeded = complete ? step : step + 1; // completed rungs + optional in-progress ghost rung
  const startIdx = Math.max(0, totalNeeded - MAX_BARS);
  const endIdx = Math.max(startIdx, totalNeeded - 1);
  const barCount = endIdx - startIdx + 1;
  const barW = barCount <= 7 ? 18 : barCount <= 9 ? 15 : 12;
  const barGap = barCount <= 7 ? 5 : 4;
  const bars = Array.from({ length: endIdx - startIdx + 1 }, (_, i) => {
    const idx = startIdx + i;
    return { idx, value: getLadderRungValue(reps, idx), completed: idx < step, isNext: idx === step };
  });
  const maxVal = Math.max(...bars.map((b) => b.value), 1);
  const MAX_H = 32;
  const GHOST_FILL_RATIO = 0.5; // fixed symbol, not a measured reps_done/round_target level

  return (
    <div style={{ padding: '4px 0 6px' }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: barGap }}>
        {startIdx > 0 && <span style={{ fontFamily: fB, fontSize: 11, color: emptyColor, alignSelf: 'center' }}>···</span>}
        {bars.map(({ idx, value, completed, isNext }) => {
          const barH = Math.max(6, Math.round((value / maxVal) * MAX_H));
          const fillH = isNext && hasPartial ? Math.round(barH * GHOST_FILL_RATIO) : 0;
          return (
            <div key={idx} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3 }}>
              <div style={{
                position: 'relative',
                width: isNext ? barW + 4 : barW,
                height: barH,
                borderRadius: '3px 3px 1px 1px',
                background: completed ? barColor : 'transparent',
                border: completed ? 'none' : `1.5px ${isNext ? 'dashed' : 'solid'} ${isNext ? resolvedMutedAccent : emptyColor}`,
                boxShadow: glow && completed && idx === step - 1 ? `0 0 10px ${barColor}80` : 'none',
                overflow: 'hidden',
              }}>
                {isNext && fillH > 0 && (
                  <>
                    <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: fillH, background: resolvedMutedFill }} />
                    <div style={{ position: 'absolute', left: 0, right: 0, bottom: fillH, height: 2, background: resolvedMutedAccent }} />
                    <span style={{
                      position: 'absolute', left: 0, right: 0, bottom: Math.max(0, fillH - 13),
                      textAlign: 'center', fontFamily: fD, fontSize: 8.5, fontWeight: 900, color: ghostLabelColor,
                    }}>
                      {partialLabel}
                    </span>
                  </>
                )}
              </div>
              <span style={{
                fontFamily: fD, fontSize: 9, fontWeight: 900,
                color: isNext ? resolvedMutedAccent : completed ? textColor : emptyColor,
              }}>
                {value}
              </span>
            </div>
          );
        })}
      </div>
      {cadence && (
        <div style={{ marginTop: 5, fontFamily: fB, fontSize: 9.5, fontWeight: 800, color: dimColor, letterSpacing: '0.04em' }}>
          {cadence}
        </div>
      )}
    </div>
  );
}

interface BadgeStarProps {
  color: string;
  size?: number;
}

/** The star mark inside the PR/RX achievement badge — same shape everywhere, color follows the badge. */
export function BadgeStar({ color, size = 10 }: BadgeStarProps): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={color} style={{ display: 'block', flexShrink: 0 }}>
      <path d="M12 2l2.9 6.1 6.7.7-5 4.5 1.4 6.6L12 17.8 6 21.5l1.4-6.6-5-4.5 6.7-.7z" />
    </svg>
  );
}

interface AchievementBadgeProps {
  label: string;
  /** 'onPaper' for cream/paper-toned skins (Chalk, Press, Ink) — an outlined pill in the skin's
   * own ink colour, matching how FormatTag reads on the same surface. 'onDark' (default) for
   * every other skin — a filled ink pill with a yellow star, which reads on any dark, yellow, or
   * metallic field. */
  variant?: 'onPaper' | 'onDark';
  /** onPaper only: the skin's own ink colour for the border/text/star. */
  paperInkColor?: string;
}

/**
 * Brand-locked achievement badge (PR / RX'D / etc.) — flanks the hero result label, never the
 * footer. The footer is static and non-swipable; a multi-part carousel needs the badge tied to
 * whichever page actually earned it, so it lives inline next to that page's own result label.
 */
export function AchievementBadge({ label, variant = 'onDark', paperInkColor = BRAND.paperInk }: AchievementBadgeProps): React.JSX.Element {
  if (variant === 'onPaper') {
    return (
      <span
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 4,
          border: `1.5px solid ${paperInkColor}`, color: paperInkColor,
          borderRadius: 999, padding: '2px 9px 1px', transform: 'rotate(-1.5deg)',
          fontFamily: fD, fontSize: 12, fontWeight: 900, letterSpacing: '0.04em',
          whiteSpace: 'nowrap', verticalAlign: 'middle',
        }}
      >
        <BadgeStar color={paperInkColor} size={9} />{label}
      </span>
    );
  }
  return (
    <span
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 4,
        background: BRAND.ink, color: BRAND.white,
        border: `1px solid ${BRAND.yellow}55`,
        borderRadius: 999, padding: '3px 9px 2px',
        fontFamily: fB, fontSize: 10.5, fontWeight: 900, letterSpacing: '0.08em',
        whiteSpace: 'nowrap', verticalAlign: 'middle',
      }}
    >
      <BadgeStar color={BRAND.yellow} size={9} />{label}
    </span>
  );
}

interface WordmarkProps {
  color: string;
  dot?: string;
  /**
   * A px number, or any CSS length — container-query units included, so a poster
   * that sizes itself in `cqw`/`cqh` signs off at the same scale as its type.
   */
  size?: number | string;
}

/**
 * The poster's signature, written as the address — "wodi.fit". Every shared poster is the
 * way a stranger first meets Wodi, so the sign-off doubles as where to find it. The yellow
 * dot stays the brand; "fit" follows it in the same ink.
 */
export function Wordmark({ color, dot = BRAND.yellow, size = 15 }: WordmarkProps): React.JSX.Element {
  return (
    <span
      style={{
        fontFamily: fD,
        fontWeight: 900,
        fontSize: size,
        letterSpacing: '0.01em',
        color,
        lineHeight: 1,
      }}
    >
      wodi<span style={{ color: dot }}>.</span>fit
    </span>
  );
}

interface EffortMetaProps {
  ep: number;
  color: string;
  /** The skin's own meta font — Chalk writes its header by hand, the rest set it in mono. */
  font?: string;
  size?: number;
  /** Handwritten skins cap out below the default 800. */
  weight?: number;
}

/**
 * Session effort, rendered as the lead token of the header's meta cluster.
 *
 * EP is the ONE session-level number a poster carries, so every carousel page of the same
 * session shows the same value on purpose — a shared metcon page reports the whole practice,
 * not just the block in view. It sits in the header meta row and NEVER in the footer strip:
 * that row belongs to the achievement badge ("the footer only ever shows a win", design
 * system §04), and a raw score is not a win.
 *
 * It carries the skin's accent at heavy weight so it reads as a scored value; the date beside
 * it stays dim. Same font, same baseline, different rank — see {@link HeaderMeta}.
 */
export function EffortMeta({ ep, color, font = fM, size = 10.5, weight = 800 }: EffortMetaProps): React.JSX.Element | null {
  if (!Number.isFinite(ep) || ep <= 0) return null;
  return (
    <span style={{ fontFamily: font, fontSize: size, fontWeight: weight, color, letterSpacing: '0.04em', whiteSpace: 'nowrap' }}>
      {Math.round(ep).toLocaleString()} EP
    </span>
  );
}

/**
 * The right-hand end of every skin's header row: EP then date, locked to a shared baseline and
 * kept on one line. Grouping them is what lets EP outrank the date instead of reading as another
 * dim item in an evenly-spaced row.
 *
 * Baseline, not center: EP and the date run at different sizes, and only a shared baseline keeps
 * the smaller date sitting on the line instead of floating inside it.
 *
 * lineHeight 1 is load-bearing. Both strings are caps and digits with no descenders, so the
 * default leading pads dead space under the glyphs; the row centers that padded box and the text
 * ends up riding ~1px above the FormatTag label beside it. Hugging the glyphs makes the box's
 * geometric center land on the text's optical center.
 *
 * While the athlete is stepping the date (poster editor only), the EP steps aside: the ‹ date ›
 * stepper is ~140px, and beside a long FormatTag plus EP it would run off the card on a phone.
 * The stepper takes the whole group's slot and the EP returns the moment it closes.
 */
interface HeaderMetaProps {
  effort: React.ReactNode;
  date: React.ReactNode;
}

export function HeaderMeta({ effort, date }: HeaderMetaProps): React.JSX.Element {
  const editingDate = useContext(PosterDateContext)?.editing ?? false;
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, lineHeight: 1, whiteSpace: 'nowrap', flexShrink: 0 }}>
      {!editingDate && effort}
      {date}
    </div>
  );
}

interface FormatTagProps {
  label: string;
  color: string;
  fill?: string;
}

/**
 * The format pill's words. A workout done with a partner says so here (rule 1: the pill holds
 * the format and partner) — the one place every template shows it, so no skin decides on its own.
 */
export function formatPillLabel(wod: Pick<PosterWod, 'type' | 'withPartner'>): string {
  return wod.withPartner ? `${wod.type} · PARTNER` : wod.type;
}

export function FormatTag({ label, color, fill = 'transparent' }: FormatTagProps): React.JSX.Element {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        border: `1.5px solid ${color}`,
        color,
        background: fill,
        borderRadius: 999,
        padding: '4px 11px 3px',
        fontFamily: fB,
        fontSize: 9.5,
        fontWeight: 800,
        letterSpacing: '0.2em',
        textTransform: 'uppercase',
        whiteSpace: 'nowrap',
      }}
    >
      {label}
    </span>
  );
}

interface VibeStampProps {
  vibe: VibeKey;
  scale?: number;
  color?: string;
  /** Lightness of the field behind the stamp. Light/bright skins use the deepened palette. */
  surface?: 'dark' | 'light';
}

export function VibeStamp({ vibe, scale = 1, color, surface = 'dark' }: VibeStampProps): React.JSX.Element {
  const v = VIBE[vibe];
  const c = color ?? (surface === 'light' ? LIGHT_VIBE[vibe] : v.color);

  return (
    <div
      style={{
        minWidth: 112,
        height: 52,
        transform: `rotate(-5deg) scale(${scale})`,
        transformOrigin: 'center',
        display: 'inline-flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 1,
        flexShrink: 0,
        padding: '5px 13px 4px',
        border: `3px solid ${c}`,
        borderRadius: 5,
        color: c,
        background: 'rgba(11,12,14,0.08)',
        boxShadow: '0 8px 18px rgba(0,0,0,0.28)',
        lineHeight: 1,
      }}
    >
      <span
        style={{
          fontFamily: fB,
          fontSize: 6.5,
          fontWeight: 900,
          letterSpacing: '0.32em',
          textTransform: 'uppercase',
          color: c,
          whiteSpace: 'nowrap',
        }}
      >
        · FELT ·
      </span>
      <span
        style={{
          fontFamily: fD,
          fontSize: 24,
          fontWeight: 900,
          letterSpacing: '0.03em',
          color: c,
          lineHeight: 1,
          whiteSpace: 'nowrap',
        }}
      >
        {v.label}
      </span>
    </div>
  );
}

