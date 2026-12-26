/**
 * SkinChalk — cream training-log paper, handwritten. Warm + human.
 * Yellow as tape + highlighter, never as text on the light surface.
 * Faithful to wodi-poster-styles.jsx SkinChalk + design system spec (June 2026).
 */

import React from 'react';
import { BRAND, fD, fB, fH } from './brand';
import type { VibeKey } from './brand';
import type { PosterWod } from './posterData';
import { rowsOf } from './posterData';
import { AchievementBadge, PosterRows, BlockRepeat, partHeaderChrome, loadVoice, BlockHeaderRule, EffortMeta, FormatTag, formatPillLabel, HeaderMeta, VibeStamp, Wordmark, getMovementValueParts, LadderTrackChart, splitResultValue, heroScoreScale, stationRowChrome , ValueColumnHeader, PosterHighlight } from './PosterComponents';
import { RoundLedger } from './RoundLedger';
import { DraggableVibeStamp } from './DraggableVibeStamp';
import { PosterDate } from './PosterDate';
import type { PosterVibeOffset } from '../../../../types';

/** Small text — labels, units, weights, Rx, date, breakdown (rules §7: 4.5:1 on this card). */
const LABEL = '#5C574C';

interface SkinChalkProps {
  wod: PosterWod;
  vibe: VibeKey | null;
  vibeOffset?: PosterVibeOffset | null;
  onVibeMove?: (offset: PosterVibeOffset) => void;
  onVibeDrop?: (offset: PosterVibeOffset) => void;
  onVibeLongPress?: () => void;
}

function hl(color = BRAND.yellow) {
  return {
    background: `linear-gradient(${color} 0 0) no-repeat`,
    backgroundSize: '100% 62%', backgroundPosition: '0 78%',
    padding: '0 3px', boxDecorationBreak: 'clone' as const, WebkitBoxDecorationBreak: 'clone' as const,
  };
}

export function SkinChalk({ wod, vibe, vibeOffset, onVibeMove, onVibeDrop, onVibeLongPress }: SkinChalkProps): React.JSX.Element {
  const rows = rowsOf(wod);
  const named = !!wod.title;
  // No name and nothing but the pill's own word: no headline block at all, not an empty one
  // holding its space (content rules §1, §9).
  const headline = named ? wod.title : wod.format;
  const subtitle = named ? wod.format : wod.sub;
  const lineRows = rows.filter((r) => r.kind === 'line');
  const longLineCount = lineRows.filter((r) => r.rx.length > 44).length;
  const compact = rows.length >= 6 || longLineCount >= 2;
  const movementLineHeight = compact ? 1.02 : 1.1;
  const resultParts = splitResultValue(wod.result.value);
  const resultPrimary = resultParts.primary;
  const resultUnit = resultParts.unit;
  // Several independent clocks — see PosterWod.result. Only ever set when there are 2+.
  const heroScores = (wod.result.scores?.length ?? 0) > 1 ? wod.result.scores : undefined;

  return (
    <div style={{ width: '100%', position: 'relative', transform: 'rotate(-1.3deg)' }}>
      {/* Yellow tape — physical object, not text */}
      <div style={{
        position: 'absolute', top: -9, left: '50%', marginLeft: -36, width: 72, height: 21,
        background: BRAND.yellow, backgroundImage: 'linear-gradient(180deg, rgba(255,255,255,0.3), transparent)',
        boxShadow: '0 3px 6px rgba(0,0,0,0.3)', transform: 'rotate(-2.5deg)', zIndex: 2,
      }} />

      <div data-poster-sheet style={{
        width: '100%', background: BRAND.paper, color: BRAND.paperInk, borderRadius: 5,
        padding: compact ? '18px 20px 13px' : '20px 22px 16px',
        boxShadow: '0 24px 55px rgba(0,0,0,0.5), inset 0 0 0 1px rgba(0,0,0,0.05)',
        backgroundImage: `radial-gradient(ellipse at 22% 12%, rgba(170,130,60,0.07), transparent 55%), repeating-linear-gradient(0deg, transparent 0 ${compact ? 26 : 29}px, rgba(60,40,20,0.06) ${compact ? 26 : 29}px ${compact ? 27 : 30}px)`,
        position: 'relative', overflow: 'hidden',
      }}>
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <FormatTag label={formatPillLabel(wod)} color={BRAND.paperInk} />
          {/* Chalk writes its header by hand — the effort reads as a margin note, not a readout,
              so it keeps Caveat's 700 ceiling and earns its rank from ink weight instead. */}
          <HeaderMeta
            effort={<EffortMeta ep={wod.ep} color="#5a4628" font={fH} size={compact ? 16 : 18} weight={700} />}
            date={<PosterDate date={wod.date} surface="light" style={{ fontFamily: fH, fontSize: compact ? 20 : 22, fontWeight: 700, color: LABEL }} />}
          />
        </div>

        {/* Title — yellow highlighter swipe if named */}
        {headline && (
        <div style={{ fontFamily: fD, fontSize: named ? (compact ? 25 : 28) : (compact ? 29 : 32), fontWeight: 900, lineHeight: 1, marginTop: compact ? 6 : 8, color: BRAND.paperInk, whiteSpace: 'normal' }}>
          <span style={named ? hl() : undefined}>{headline}</span>
        </div>
        )}
        {subtitle && (
          <div style={{ fontFamily: fH, fontSize: compact ? 19 : 22, color: LABEL, marginTop: compact ? 1 : 3 }}>
            {subtitle.toLowerCase()}
          </div>
        )}

        {/* Dashed divider */}
        <div style={{ height: 2, background: 'repeating-linear-gradient(90deg, #211d15 0 6px, transparent 6px 10px)', opacity: 0.35, margin: compact ? '8px 0 5px' : '12px 0 8px' }} />

        {/* Movement rows — handwritten */}
        <div>
          {wod.isPartnerConfirmed && (
            wod.split === 'rounds' && wod.rounds ? (
              <RoundLedger
                rounds={wod.rounds}
                meColor={BRAND.yellow}
                partnerColor="rgba(33,29,21,0.35)"
                pendingColor="rgba(33,29,21,0.18)"
                dimColor={LABEL}
                glow={false}
              />
            ) : null
          )}
          <PosterRows zoom={wod.rowsZoom}>
          {rows.map((r, i) =>
            r.kind === 'block' ? (
              <div key={i} style={partHeaderChrome({ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: i ? (compact ? 6 : 10) : 0 }, r.repeat != null && r.ruled !== false)}>
                {r.label && <span style={{ fontFamily: fD, fontSize: compact ? 14 : 16, fontWeight: 900, letterSpacing: '0.03em' }}>{r.label}</span>}
                {r.cap && <span style={{ fontFamily: fD, fontSize: compact ? 9 : 10, fontWeight: 700, letterSpacing: '0.05em', color: LABEL, textTransform: 'uppercase' }}>{r.cap}</span>}
                <BlockHeaderRule ruled={r.ruled && r.repeat == null} color="rgba(33,29,21,0.18)" />

                {r.repeat != null && <BlockRepeat leading={!r.label} times={r.repeat} labelColor={LABEL} />}
                {r.valueHeader && <ValueColumnHeader label={r.valueHeader} color={LABEL} />}
                {r.score && (
                  <span style={{ fontFamily: fH, fontSize: 25, fontWeight: 700, color: BRAND.paperInk, transform: 'rotate(-2deg)', display: 'inline-block' }}>
                    <span style={hl()}>{r.score} {r.scoreSub}</span>
                  </span>
                )}
              </div>
            ) : (() => {
              const parts = getMovementValueParts(wod, r);
              return (
                <React.Fragment key={i}>
                  <div style={stationRowChrome({ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) max-content', alignItems: 'center', gap: compact ? 10 : 16, padding: compact ? '0.5px 0' : '1.5px 0' }, parts.isStation, 'rgba(33,29,21,0.14)', compact ? '3.5px 0 3px' : '7px 0 6px')}>
                    {parts.roundLabel ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', background: BRAND.yellow, color: BRAND.paperInk, borderRadius: 3, padding: compact ? '1px 5px' : '2px 6px', fontFamily: fD, fontSize: compact ? 9 : 10, fontWeight: 900, letterSpacing: '0.04em', flexShrink: 0, whiteSpace: 'nowrap' }}>
                          {parts.roundLabel}
                        </span>
                        <span style={{ fontFamily: fB, fontSize: parts.isStrength ? 16 : 15.5, fontWeight: 900, lineHeight: movementLineHeight }}>{parts.movName}</span>
                      </div>
                    ) : parts.isStrength && wod.repsScheme ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                        <span style={{ fontFamily: fB, fontSize: 16, fontWeight: 900, lineHeight: movementLineHeight }}>{parts.movName}</span>
                        <span style={{ fontFamily: fD, fontSize: 13, fontWeight: 700, color: LABEL }}>{wod.repsScheme}</span>
                      </div>
                    ) : (
                      <span style={{ fontFamily: fB, fontSize: parts.isStrength ? 16 : 15.5, fontWeight: 900, lineHeight: movementLineHeight }}>
                        {parts.movName}
                        {parts.loadTag && (
                          <span style={{ fontFamily: fD, fontSize: 13, fontWeight: 700, color: LABEL, marginLeft: 6 }}>{parts.loadTag}</span>
                        )}
                      </span>
                    )}
                    {parts.isStrength ? (
                      parts.strengthValue ? (
                        <span style={{ fontFamily: fD, fontSize: 12, fontWeight: 700, color: LABEL, whiteSpace: 'nowrap', textAlign: 'right' }}>{parts.strengthValue}</span>
                      ) : <span />
                    ) : parts.team ? (
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', lineHeight: 1.1 }}>
                        <span style={{ fontFamily: fH, fontSize: compact ? 20 : 23, fontWeight: 700, color: BRAND.paperInk, transform: 'rotate(-2deg)', display: 'inline-block', whiteSpace: 'nowrap' }}>
                          <span style={hl()}>{parts.team}</span>
                        </span>
                        {parts.me && (
                          <span style={parts.meIsLoad ? loadVoice(LABEL) : { fontFamily: fD, fontSize: 15, fontWeight: 800, color: 'rgba(33,29,21,0.8)', whiteSpace: 'nowrap' }}>
                            {parts.me}
                          </span>
                        )}
                      </div>
                    ) : parts.single ? (
                      parts.singleVoice === 'load' ? (
                        <span style={loadVoice(LABEL)}>{parts.single}</span>
                      ) : (
                      <span style={{ fontFamily: fH, fontSize: compact ? 20 : 23, fontWeight: 700, color: BRAND.paperInk, transform: 'rotate(-2deg)', display: 'inline-block', whiteSpace: 'nowrap' }}>
                        <span style={hl()}>{parts.single}</span>
                      </span>
                      )
                    ) : <span />}
                  </div>
                  {r.ladderTrack && (
                    <LadderTrackChart
                      track={r.ladderTrack}
                      barColor={BRAND.yellow}
                      peakColor={BRAND.yellow}
                      emptyColor="rgba(33,29,21,0.25)"
                      mutedFill="rgba(33,29,21,0.16)"
                      mutedAccent="rgba(33,29,21,0.55)"
                      textColor={BRAND.paperInk}
                      dimColor={LABEL}
                      glow={false}
                    />
                  )}
                </React.Fragment>
              );
            })()
          )}
          {wod.highlight && <PosterHighlight text={wod.highlight} />}
          </PosterRows>
        </div>

        {/* Dashed divider */}
        <div style={{ height: 2, background: 'repeating-linear-gradient(90deg, #211d15 0 6px, transparent 6px 10px)', opacity: 0.35, margin: compact ? '7px 0 5px' : '10px 0 8px' }} />

        {/* Result — hero number, flanked by the vibe stamp */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: compact ? 6 : 10, flexWrap: 'wrap' }}>
          <div style={{ minWidth: 0, flex: '1 1 0' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <div style={{ fontFamily: fH, fontSize: compact ? 16 : 18, color: LABEL, lineHeight: 1 }}>{wod.result.label.toLowerCase()}</div>
              {wod.rx && <AchievementBadge label={wod.rx} variant="onPaper" paperInkColor={BRAND.paperInk} />}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', height: 'auto', width: 'auto', marginTop: 8 }}>
              {/* One clock, one score — every block's number gets the highlighter, none of them
                  gets added to another. Chalk keeps its own marker treatment rather than the
                  shared scoreboard's plain type. */}
              {heroScores ? (
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: 14, flexWrap: 'wrap' }}>
                  {heroScores.map((score, i) => (
                    <React.Fragment key={`${score.label}-${i}`}>
                      {i > 0 && <span style={{ width: 2, alignSelf: 'stretch', background: 'rgba(33,29,21,0.22)', margin: '6px 0 10px' }} />}
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
                        <span style={{ fontFamily: fH, fontSize: compact ? 14 : 16, color: LABEL, lineHeight: 1 }}>{score.label.toLowerCase()}</span>
                        <span style={{ fontFamily: fD, fontSize: Math.round((compact ? 60 : 74) * heroScoreScale(heroScores.length)), fontWeight: 900, lineHeight: 0.88, color: BRAND.paperInk, whiteSpace: 'nowrap' }}>
                          <span style={hl()}>{score.value}</span>
                        </span>
                      </div>
                    </React.Fragment>
                  ))}
                </div>
              ) : (
              <span style={{ fontFamily: fD, fontSize: compact ? 60 : 74, fontWeight: 900, lineHeight: 0.88, color: BRAND.paperInk, whiteSpace: 'nowrap' }}>
                <span style={hl()}>{resultPrimary}</span>
              </span>
              )}
              {!heroScores && resultUnit && (
                <span style={{ fontFamily: fD, fontSize: compact ? 16 : 20, fontWeight: 700, color: LABEL, whiteSpace: 'nowrap', paddingBottom: compact ? 4 : 6 }}>
                  {resultUnit}
                </span>
              )}
              {wod.result.narrative && (
                <span style={{ fontFamily: fH, fontSize: compact ? 21 : 26, fontWeight: 700, lineHeight: 0.9, color: BRAND.paperInk, marginTop: -3 }}>
                  {wod.result.narrative}
                </span>
              )}
            </div>
            {wod.result.meta && (
              <div style={{ fontFamily: fD, fontSize: 13, color: LABEL, marginTop: 1 }}>
                {wod.result.meta.toLowerCase()}
              </div>
            )}
          </div>
          {vibe && (
            <DraggableVibeStamp offset={vibeOffset} onMove={onVibeMove} onDrop={onVibeDrop} onLongPress={onVibeLongPress}
              style={{ flex: '0 0 auto', marginLeft: 'auto', paddingBottom: compact ? 1 : 3 }}>
              <VibeStamp vibe={vibe} surface="light" scale={compact ? 0.56 : 0.62} />
            </DraggableVibeStamp>
          )}
        </div>

        {/* Takes the room a fixed frame leaves (PosterCard maxHeightRatio), so the footer sits on its bottom edge. Nothing anywhere else. */}
        <div data-poster-spacer aria-hidden="true" />

        {/* Footer: wordmark only — the achievement badge lives on whichever page earned it. */}
        <div style={{ display: 'flex', marginTop: compact ? 8 : 12, alignItems: 'center', justifyContent: 'flex-end' }}>
          <Wordmark color={BRAND.paperInk} dot={BRAND.yellow} size={17} />
        </div>
      </div>
    </div>
  );
}
