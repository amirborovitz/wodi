/**
 * SkinStadium — jumbotron broadcast board. Dark field, LED dot-matrix hero panel, yellow footer.
 * Faithful to design system spec (June 2026).
 */

import React from 'react';
import { BRAND, fD, fB, fM, fH } from './brand';
import type { VibeKey } from './brand';
import type { PosterWod } from './posterData';
import { rowsOf } from './posterData';
import { AchievementBadge, PosterRows, BlockRepeat, partHeaderChrome, loadVoice, BlockHeaderRule, EffortMeta, FormatTag, formatPillLabel, HeaderMeta, VibeStamp, Wordmark, getMovementValueParts, LadderTrackChart, splitResultValue, heroScoreScale, stationRowChrome , ValueColumnHeader, PosterHighlight } from './PosterComponents';
import { RoundLedger } from './RoundLedger';
import { DraggableVibeStamp } from './DraggableVibeStamp';
import { PosterDate } from './PosterDate';
import type { PosterVibeOffset } from '../../../../types';

interface SkinStadiumProps {
  wod: PosterWod;
  vibe: VibeKey | null;
  vibeOffset?: PosterVibeOffset | null;
  onVibeMove?: (offset: PosterVibeOffset) => void;
  onVibeDrop?: (offset: PosterVibeOffset) => void;
  onVibeLongPress?: () => void;
}

const GLOW_SOFT = `0 0 8px ${BRAND.yellow}40`;
/** Small text — labels, units, weights, Rx, date, breakdown (rules §7: 4.5:1 on this card). */
const LABEL = '#A8A49A';

// ─── Dot-matrix digit renderer ─────────────────────────────────────────────

const DOT = 10;
const GAP = 2;

// 5×7 dot-matrix patterns for digits 0-9, colon, plus, dash, times, space.
// Each row is a string of '1' (lit) or '0' (dim). Colon/dash are 1 col wide.
const DOT_PATTERNS: Record<string, string[]> = {
  '0': ['01110','10001','10001','10001','10001','10001','01110'],
  '1': ['00100','01100','00100','00100','00100','00100','01110'],
  '2': ['01110','10001','00001','00110','01000','10000','11111'],
  '3': ['01110','10001','00001','00110','00001','10001','01110'],
  '4': ['00010','00110','01010','10010','11111','00010','00010'],
  '5': ['11111','10000','10000','11110','00001','00001','11110'],
  '6': ['00110','01000','10000','11110','10001','10001','01110'],
  '7': ['11111','00001','00010','00100','01000','01000','01000'],
  '8': ['01110','10001','10001','01110','10001','10001','01110'],
  '9': ['01110','10001','10001','01111','00001','00010','01100'],
  ':': ['0','0','1','0','1','0','0'],
  '.': ['0','0','0','0','0','0','1'],
  '-': ['0','0','0','1','0','0','0'],
  '+': ['00000','00100','00100','11111','00100','00100','00000'],
  // A pair's top set — "2×35" — keeps its multiplier in the scoreboard's own dots.
  '×': ['00000','10001','01010','00100','01010','10001','00000'],
  ' ': ['00000','00000','00000','00000','00000','00000','00000'],
};

const ROWS = 7;
const MATRIX_HEIGHT = ROWS * DOT + (ROWS - 1) * GAP;

function DotChar({ char }: { char: string }): React.JSX.Element {
  const pattern = DOT_PATTERNS[char];
  // A glyph with no pattern (½, a stray letter) used to fall back to blank space, which silently
  // deleted part of the score. Light it as text at the matrix's own height instead.
  if (!pattern) {
    return (
      <div style={{
        height: MATRIX_HEIGHT, display: 'flex', alignItems: 'center', flexShrink: 0,
        fontFamily: fD, fontSize: MATRIX_HEIGHT * 0.72, fontWeight: 900, lineHeight: 1,
        color: BRAND.yellow,
        textShadow: `0 0 6px ${BRAND.yellow}, 0 0 18px ${BRAND.yellow}cc, 0 0 36px ${BRAND.yellow}66`,
      }}>
        {char}
      </div>
    );
  }
  const cols = pattern[0].length;
  const rows = pattern.length;

  return (
    <div style={{
      display: 'grid',
      gridTemplateColumns: `repeat(${cols}, ${DOT}px)`,
      gridTemplateRows: `repeat(${rows}, ${DOT}px)`,
      gap: GAP,
      flexShrink: 0,
    }}>
      {pattern.flatMap((row, r) =>
        Array.from(row).map((bit, c) => (
          <div key={`${r}-${c}`} style={{
            width: DOT,
            height: DOT,
            borderRadius: '50%',
            background: bit === '1' ? BRAND.yellow : 'rgba(180,110,5,0.50)',
            boxShadow: bit === '1'
              ? `0 0 6px ${BRAND.yellow}, 0 0 18px ${BRAND.yellow}cc, 0 0 36px ${BRAND.yellow}66`
              : 'none',
          }} />
        ))
      )}
    </div>
  );
}

function DotMatrixScore({ value }: { value: string }): React.JSX.Element {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'nowrap' }}>
      {Array.from(value).map((ch, i) => <DotChar key={i} char={ch} />)}
    </div>
  );
}

// ─── Skin ──────────────────────────────────────────────────────────────────

export function SkinStadium({ wod, vibe, vibeOffset, onVibeMove, onVibeDrop, onVibeLongPress }: SkinStadiumProps): React.JSX.Element {
  const rows = rowsOf(wod);
  const named = !!wod.title;
  // No name and nothing but the pill's own word: no headline block at all, not an empty one
  // holding its space (content rules §1, §9).
  const headline = named ? wod.title : wod.format;
  const subtitle = named ? wod.format : wod.sub;
  const scoreParts = splitResultValue(wod.result.value);
  const scorePrimary = scoreParts.primary;
  const scoreUnit = scoreParts.unit || null;
  // Several independent clocks — see PosterWod.result. Only ever set when there are 2+.
  const heroScores = (wod.result.scores?.length ?? 0) > 1 ? wod.result.scores : undefined;

  return (
    <div style={{
      width: '100%', background: BRAND.ink, borderRadius: 22, overflow: 'hidden',
      boxShadow: '0 0 0 1.5px rgba(242,240,235,0.14), 0 26px 60px rgba(0,0,0,0.65)',
      position: 'relative', fontFamily: fB, color: BRAND.white,
    }}>
      {/* Faint dot-matrix field over the whole card */}
      <div style={{
        position: 'absolute', inset: 0, pointerEvents: 'none',
        backgroundImage: 'radial-gradient(rgba(242,240,235,0.06) 1px, transparent 1.4px)',
        backgroundSize: '6px 6px',
      }} />

      <div style={{ position: 'relative', padding: '20px 20px 16px' }}>
        {/* Header: FormatTag · ● FINAL · line · date */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <FormatTag label={formatPillLabel(wod)} color={BRAND.yellow} />
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <span style={{
              display: 'inline-block', width: 7, height: 7, borderRadius: '50%',
              background: BRAND.yellow, boxShadow: `0 0 8px ${BRAND.yellow}80`,
            }} />
            <span style={{ fontFamily: fB, fontSize: 10, fontWeight: 800, letterSpacing: '0.12em', color: BRAND.yellow }}>
              FINAL
            </span>
          </span>
          <span style={{ flex: 1 }} />
          <HeaderMeta
            effort={<EffortMeta ep={wod.ep} color={BRAND.yellow} />}
            date={<PosterDate date={wod.date} style={{ ...loadVoice(LABEL), letterSpacing: '0.04em' }} />}
          />
        </div>

        {/* Identity */}
        <div style={{ marginTop: 12 }}>
          {headline && (
          <div style={{
            fontFamily: fD, fontSize: named ? 26 : 34, fontWeight: 900,
            lineHeight: 1, letterSpacing: '-0.01em',
            whiteSpace: 'normal',
          }}>
            {headline}
          </div>
          )}
          {(subtitle || (named && wod.sub)) && (
          <div style={{ fontFamily: fD, fontSize: 17, fontWeight: 800, letterSpacing: '0.04em', color: BRAND.yellow, marginTop: 3 }}>
            {subtitle}
            {named && wod.sub && (
              <span style={{ fontFamily: fB, fontSize: 11, fontWeight: 600, color: LABEL, letterSpacing: '0.01em', marginLeft: 8 }}>
                {wod.sub}
              </span>
            )}
          </div>
          )}
        </div>

        {/* Movement rows */}
        <div style={{ marginTop: 14 }}>
          {wod.isPartnerConfirmed && (
            wod.split === 'rounds' && wod.rounds ? (
              <RoundLedger
                rounds={wod.rounds}
                meColor={BRAND.yellow}
                partnerColor="rgba(255,255,255,0.3)"
                pendingColor="rgba(255,255,255,0.16)"
                dimColor={LABEL}
                glow
              />
            ) : null
          )}
          <PosterRows zoom={wod.rowsZoom}>
          {rows.map((r, i) =>
            r.kind === 'block' ? (
              <div key={i} style={partHeaderChrome({ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: i ? 12 : 0, marginBottom: 2 }, r.repeat != null && r.ruled !== false)}>
                {r.label && <span style={{ fontFamily: fD, fontSize: 15, fontWeight: 900, letterSpacing: '0.05em', color: BRAND.yellow, textShadow: GLOW_SOFT }}>{r.label}</span>}
                {r.cap && <span style={{ fontFamily: fB, fontSize: 10, fontWeight: 700, letterSpacing: '0.05em', color: 'rgba(255,255,255,0.7)', textTransform: 'uppercase' }}>{r.cap}</span>}
                <BlockHeaderRule ruled={r.ruled && r.repeat == null} color="rgba(245,194,0,0.22)" />

                {r.repeat != null && <BlockRepeat leading={!r.label} times={r.repeat} labelColor={'rgba(255,255,255,0.6)'} />}
                {r.valueHeader && <ValueColumnHeader label={r.valueHeader} color={LABEL} />}
                {r.score && (
                  <span style={{ fontFamily: fH, fontSize: 23, fontWeight: 700, color: BRAND.yellow, textShadow: GLOW_SOFT, transform: 'rotate(-3deg)', display: 'inline-block' }}>
                    {r.score} <span style={{ fontSize: 13, color: LABEL, textShadow: 'none' }}>{r.scoreSub}</span>
                  </span>
                )}
              </div>
            ) : (() => {
              const parts = getMovementValueParts(wod, r);
              return (
                <React.Fragment key={i}>
                  <div style={stationRowChrome({
                    display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) max-content', alignItems: 'center',
                    gap: 16, padding: '5px 0',
                    borderBottom: '1px solid rgba(242,240,235,0.10)',
                  }, parts.isStation, null)}>
                    {parts.roundLabel ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', background: BRAND.yellow, color: BRAND.ink, borderRadius: 3, padding: '2px 5px', fontFamily: fD, fontSize: 9, fontWeight: 900, letterSpacing: '0.04em', flexShrink: 0, whiteSpace: 'nowrap' }}>
                          {parts.roundLabel}
                        </span>
                        <span style={{ fontFamily: fB, fontSize: 14.5, fontWeight: 700, lineHeight: 1.25 }}>{parts.movName}</span>
                      </div>
                    ) : parts.isStrength && wod.repsScheme ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                        <span style={{ fontFamily: fB, fontSize: 14.5, fontWeight: 700, lineHeight: 1.25 }}>{parts.movName}</span>
                        <span style={{ fontFamily: fM, fontSize: 11, color: LABEL }}>{wod.repsScheme}</span>
                      </div>
                    ) : (
                      <span style={{ fontFamily: fB, fontSize: 14.5, fontWeight: 700, lineHeight: 1.25 }}>
                        {parts.movName}
                        {parts.loadTag && (
                          <span style={{ fontFamily: fD, fontSize: 13, fontWeight: 700, color: LABEL, marginLeft: 6 }}>{parts.loadTag}</span>
                        )}
                      </span>
                    )}
                    {parts.isStrength ? (
                      parts.strengthValue ? (
                        <span style={{ fontFamily: fB, fontSize: 12, fontWeight: 700, color: BRAND.yellow, textShadow: GLOW_SOFT, whiteSpace: 'nowrap', textAlign: 'right' }}>
                          {parts.strengthValue}
                        </span>
                      ) : <span />
                    ) : parts.team ? (
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', lineHeight: 1.05 }}>
                        <span style={{ fontFamily: fD, fontSize: 21, fontWeight: 900, letterSpacing: '0.02em', color: BRAND.yellow, textShadow: GLOW_SOFT, display: 'inline-block', whiteSpace: 'nowrap' }}>
                          {parts.team}
                        </span>
                        {parts.me && (
                          <span style={parts.meIsLoad ? loadVoice(LABEL) : { fontFamily: fB, fontSize: 13, fontWeight: 800, color: 'rgba(255,255,255,0.82)', whiteSpace: 'nowrap' }}>
                            {parts.me}
                          </span>
                        )}
                      </div>
                    ) : parts.single ? (
                      <span style={parts.singleVoice === 'load' ? loadVoice(LABEL) : { fontFamily: fD, fontSize: 21, fontWeight: 900, letterSpacing: '0.02em', color: BRAND.yellow, textShadow: GLOW_SOFT, display: 'inline-block', whiteSpace: 'nowrap' }}>
                        {parts.single}
                      </span>
                    ) : <span />}
                  </div>
                  {r.ladderTrack && (
                    <LadderTrackChart
                      track={r.ladderTrack}
                      barColor={BRAND.yellow}
                      peakColor={BRAND.yellowHi}
                      textColor={BRAND.white}
                      dimColor={LABEL}
                    />
                  )}
                </React.Fragment>
              );
            })()
          )}
          {wod.highlight && <PosterHighlight text={wod.highlight} />}
          </PosterRows>
        </div>

        {/* LED hero panel */}
        <div style={{
          position: 'relative',
          background: '#120900',
          borderRadius: 12,
          padding: '10px 10px 12px',
          overflow: 'hidden',
          marginTop: 14,
        }}>
          {/* Broad amber glow radiating from where the digits sit */}
          <div style={{
            position: 'absolute', inset: 0, pointerEvents: 'none',
            background: `radial-gradient(ellipse 90% 90% at 28% 62%, rgba(200,120,0,0.55) 0%, rgba(140,70,0,0.25) 40%, transparent 68%)`,
          }} />

          <div style={{ position: 'relative' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 8 }}>
              <div style={{ fontFamily: fM, fontSize: 9, fontWeight: 700, letterSpacing: '0.22em', color: LABEL }}>
                {wod.result.label}
              </div>
              {wod.rx && <AchievementBadge label={wod.rx} />}
            </div>
            {/* One clock, one score. The dot matrix is a fixed-size grid, so several blocks are
                fitted by scaling each board down rather than by re-laying-out the glyphs. */}
            {heroScores ? (
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 14, flexWrap: 'wrap' }}>
                {heroScores.map((score, i) => (
                  <React.Fragment key={`${score.label}-${i}`}>
                    {i > 0 && <span style={{ width: 1, alignSelf: 'stretch', background: `${BRAND.yellow}3d`, margin: '10px 0 6px' }} />}
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 6 }}>
                      <div style={{ fontFamily: fM, fontSize: 9, fontWeight: 700, letterSpacing: '0.2em', color: LABEL }}>
                        {score.label}
                      </div>
                      <div style={{ transform: `scale(${heroScoreScale(heroScores.length)})`, transformOrigin: 'left bottom' }}>
                        <DotMatrixScore value={score.value} />
                      </div>
                    </div>
                  </React.Fragment>
                ))}
              </div>
            ) : (
              <DotMatrixScore value={scorePrimary} />
            )}
            {!heroScores && scoreUnit && (
              <div style={{ fontFamily: fD, fontSize: 18, fontWeight: 700, color: LABEL, marginTop: 4 }}>
                {scoreUnit}
              </div>
            )}
            {wod.result.narrative && (
              <div style={{ fontFamily: fH, fontSize: 26, fontWeight: 700, color: BRAND.yellow, marginTop: 2, lineHeight: 0.9 }}>
                {wod.result.narrative}
              </div>
            )}
            {wod.result.meta && (
              <div style={{ fontFamily: fM, fontSize: 9, fontWeight: 700, color: LABEL, marginTop: 4, letterSpacing: '0.04em' }}>
                {wod.result.meta}
              </div>
            )}
          </div>
          {/* Stamp overlaps the digit area — does not compress digit width */}
          {vibe && (
            <DraggableVibeStamp offset={vibeOffset} onMove={onVibeMove} onDrop={onVibeDrop} onLongPress={onVibeLongPress}
              style={{ position: 'absolute', bottom: 10, right: 10, zIndex: 1 }}>
              <VibeStamp vibe={vibe} scale={0.78} />
            </DraggableVibeStamp>
          )}
        </div>
      </div>

      {/* Takes the room a fixed frame leaves (PosterCard maxHeightRatio), so the footer sits on its bottom edge. Nothing anywhere else. */}
      <div data-poster-spacer aria-hidden="true" />

      {/* Yellow footer — wordmark only. The achievement badge lives on whichever page earned it. */}
      <div style={{ background: BRAND.yellow, padding: '8px 16px', display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}>
        <Wordmark color={BRAND.ink} dot={BRAND.ink} size={17} />
      </div>
    </div>
  );
}
