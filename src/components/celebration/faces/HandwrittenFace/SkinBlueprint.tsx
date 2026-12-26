/**
 * SkinBlueprint - technical drawing grid. Navy field, blue grid, yellow highlights.
 */

import React from 'react';
import { BRAND, fD, fB, fM, fH } from './brand';
import type { VibeKey } from './brand';
import type { PosterWod } from './posterData';
import { rowsOf } from './posterData';
import { AchievementBadge, PosterRows, BlockRepeat, partHeaderChrome, loadVoice, BlockHeaderRule, EffortMeta, FormatTag, formatPillLabel, HeaderMeta, VibeStamp, Wordmark, getMovementValueParts, LadderTrackChart, ResultValue, stationRowChrome , ValueColumnHeader, PosterHighlight } from './PosterComponents';
import { RoundLedger } from './RoundLedger';
import { DraggableVibeStamp } from './DraggableVibeStamp';
import { PosterDate } from './PosterDate';
import type { PosterVibeOffset } from '../../../../types';

interface SkinBlueprintProps {
  wod: PosterWod;
  vibe: VibeKey | null;
  vibeOffset?: PosterVibeOffset | null;
  onVibeMove?: (offset: PosterVibeOffset) => void;
  onVibeDrop?: (offset: PosterVibeOffset) => void;
  onVibeLongPress?: () => void;
}

const NAVY = '#192640';
const GRID = 'rgba(140,180,255,0.10)';
const GRID_DIM = 'rgba(140,180,255,0.38)';
/** Small text — labels, units, weights, Rx, date, breakdown (rules §7: 4.5:1 on this card). */
const LABEL = '#A8A49A';

function CrossHair({ right }: { right?: boolean }): React.JSX.Element {
  return (
    <div style={{ position: 'absolute', top: 10, ...(right ? { right: 10 } : { left: 10 }), width: 10, height: 10 }}>
      <div style={{ position: 'absolute', top: 4, left: 0, width: 10, height: 1, background: GRID_DIM }} />
      <div style={{ position: 'absolute', top: 0, left: 4, width: 1, height: 10, background: GRID_DIM }} />
    </div>
  );
}

export function SkinBlueprint({ wod, vibe, vibeOffset, onVibeMove, onVibeDrop, onVibeLongPress }: SkinBlueprintProps): React.JSX.Element {
  const rows = rowsOf(wod);
  const named = !!wod.title;
  // No name and nothing but the pill's own word: no headline block at all, not an empty one
  // holding its space (content rules §1, §9).
  const headline = named ? wod.title : wod.format;
  const subtitle = named ? wod.format : wod.sub;
  let lineNum = 0;

  return (
    <div style={{
      width: '100%',
      background: NAVY,
      borderRadius: 22,
      overflow: 'hidden',
      position: 'relative',
      fontFamily: fB,
      color: BRAND.white,
      boxShadow: '0 26px 60px rgba(0,0,0,0.62), inset 0 0 0 1.5px rgba(140,180,255,0.20)',
    }}>
      {/* Blue grid */}
      <div style={{
        position: 'absolute', inset: 0, pointerEvents: 'none',
        backgroundImage: [
          `linear-gradient(${GRID} 1px, transparent 1px)`,
          `linear-gradient(90deg, ${GRID} 1px, transparent 1px)`,
        ].join(', '),
        backgroundSize: '34px 34px',
      }} />
      {/* Inner border */}
      <div style={{ position: 'absolute', inset: 14, border: '1px solid rgba(140,180,255,0.18)', borderRadius: 18, pointerEvents: 'none' }} />
      {/* Corner crosshairs */}
      <CrossHair />
      <CrossHair right />

      <div style={{ position: 'relative', padding: '20px 20px 16px' }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <FormatTag label={formatPillLabel(wod)} color={BRAND.yellow} />
          <span style={{ flex: 1 }} />
          <HeaderMeta
            effort={<EffortMeta ep={wod.ep} color={BRAND.yellow} />}
            date={(
              <span style={{ fontFamily: fM, fontSize: 10, color: LABEL, letterSpacing: '0.06em' }}>
                DWG · <PosterDate date={wod.date} />
              </span>
            )}
          />
        </div>

        {/* Identity */}
        <div style={{ marginTop: 12 }}>
          {headline && (
          <div style={{
            fontFamily: fD,
            fontSize: named ? 26 : 34,
            fontWeight: 900,
            lineHeight: 1,
            letterSpacing: '-0.01em',
            whiteSpace: 'normal',
          }}>
            {headline}
          </div>
          )}
          {(subtitle || (named && wod.sub)) && (
          <div style={{ fontFamily: fD, fontSize: 17, fontWeight: 800, letterSpacing: '0.08em', color: BRAND.yellow, marginTop: 3 }}>
            {subtitle}
            {named && wod.sub && (
              <span style={{ fontFamily: fB, fontSize: 11, fontWeight: 700, color: LABEL, letterSpacing: '0.04em', marginLeft: 8 }}>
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
                partnerColor={GRID_DIM}
                pendingColor="rgba(140,180,255,0.18)"
                dimColor={LABEL}
              />
            ) : null
          )}
          <PosterRows zoom={wod.rowsZoom}>
          {rows.map((r, i) =>
            r.kind === 'block' ? (
              <div key={i} style={partHeaderChrome({ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: i ? 12 : 0, marginBottom: 2 }, r.repeat != null && r.ruled !== false)}>
                {r.label && <span style={{ fontFamily: fD, fontSize: 15, fontWeight: 900, letterSpacing: '0.08em', color: BRAND.yellow }}>{r.label}</span>}
                {r.cap && <span style={{ fontFamily: fB, fontSize: 10, fontWeight: 800, letterSpacing: '0.06em', color: 'rgba(255,255,255,0.72)', textTransform: 'uppercase' }}>{r.cap}</span>}
                <BlockHeaderRule ruled={r.ruled && r.repeat == null} color="rgba(245,194,0,0.2)" />

                {r.repeat != null && <BlockRepeat leading={!r.label} times={r.repeat} labelColor={LABEL} />}
                {r.valueHeader && <ValueColumnHeader label={r.valueHeader} color={LABEL} />}
                {r.score && (
                  <span style={{ fontFamily: fH, fontSize: 23, fontWeight: 700, color: BRAND.yellow, transform: 'rotate(-3deg)', display: 'inline-block' }}>
                    {r.score} <span style={{ fontSize: 13, color: LABEL }}>{r.scoreSub}</span>
                  </span>
                )}
              </div>
            ) : (() => {
              const num = lineNum++;
              const parts = getMovementValueParts(wod, r);
              return (
                <React.Fragment key={i}>
                  <div style={stationRowChrome({
                    display: 'grid',
                    gridTemplateColumns: 'max-content minmax(0, 1fr) max-content',
                    alignItems: 'center',
                    gap: 8,
                    padding: '5px 0',
                    borderBottom: `1px solid rgba(140,180,255,0.13)`,
                  }, parts.isStation, null)}>
                    {parts.roundLabel ? (
                      <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: BRAND.yellow, color: BRAND.ink, borderRadius: 3, padding: '1px 5px', fontFamily: fD, fontSize: 9, fontWeight: 900, letterSpacing: '0.04em', whiteSpace: 'nowrap' }}>
                        {parts.roundLabel}
                      </span>
                    ) : (
                      <span style={{ fontFamily: fM, fontSize: 9, color: LABEL, minWidth: 16, letterSpacing: '0.02em' }}>
                        {String(num + 1).padStart(2, '0')}
                      </span>
                    )}
                    {parts.isStrength && wod.repsScheme ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                        <span style={{ fontFamily: fB, fontSize: 14.5, fontWeight: 800, lineHeight: 1.25 }}>{parts.movName}</span>
                        <span style={{ fontFamily: fM, fontSize: 11, color: LABEL }}>{wod.repsScheme}</span>
                      </div>
                    ) : (
                      <span style={{ fontFamily: fB, fontSize: 14.5, fontWeight: 800, lineHeight: 1.25 }}>
                        {parts.movName}
                        {parts.loadTag && (
                          <span style={{ fontFamily: fM, fontSize: 13, fontWeight: 700, color: LABEL, marginLeft: 6 }}>{parts.loadTag}</span>
                        )}
                      </span>
                    )}
                    {parts.isStrength ? (
                      parts.strengthValue ? (
                        <span style={{ fontFamily: fB, fontSize: 12, fontWeight: 900, color: BRAND.yellow, whiteSpace: 'nowrap', textAlign: 'right' }}>
                          {parts.strengthValue}
                        </span>
                      ) : <span />
                    ) : parts.team ? (
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', lineHeight: 1.05 }}>
                        <span style={{ fontFamily: fD, fontSize: 19, fontWeight: 900, color: BRAND.yellow, display: 'inline-block', whiteSpace: 'nowrap' }}>{parts.team}</span>
                        {parts.me && (
                          <span style={parts.meIsLoad ? loadVoice(LABEL) : { fontFamily: fB, fontSize: 13, fontWeight: 800, color: 'rgba(255,255,255,0.82)', whiteSpace: 'nowrap' }}>
                            {parts.me}
                          </span>
                        )}
                      </div>
                    ) : parts.single ? (
                      <span style={parts.singleVoice === 'load' ? loadVoice(LABEL) : { fontFamily: fD, fontSize: 19, fontWeight: 900, color: BRAND.yellow, display: 'inline-block', whiteSpace: 'nowrap', textAlign: 'right' }}>
                        {parts.single}
                      </span>
                    ) : <span />}
                  </div>
                  {r.ladderTrack && (
                    <LadderTrackChart
                      track={r.ladderTrack}
                      barColor={BRAND.yellow}
                      peakColor={BRAND.yellowHi}
                      emptyColor={GRID_DIM}
                      mutedFill="rgba(140,180,255,0.18)"
                      mutedAccent="rgba(140,180,255,0.75)"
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

        {/* MY TIME arrow annotation */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '16px 0 6px' }}>
          <span style={{ color: LABEL, fontSize: 10, lineHeight: 1 }}>◄</span>
          <div style={{ flex: 1, height: 1, background: 'rgba(140,180,255,0.22)' }} />
          <span style={{ fontFamily: fM, fontSize: 9, fontWeight: 700, letterSpacing: '0.18em', color: LABEL, textTransform: 'uppercase' }}>
            {wod.result.label}
          </span>
          {wod.rx && <AchievementBadge label={wod.rx} />}
          <div style={{ flex: 1, height: 1, background: 'rgba(140,180,255,0.22)' }} />
          <span style={{ color: LABEL, fontSize: 10, lineHeight: 1 }}>►</span>
        </div>

        {/* Hero result */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 8 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, flexWrap: 'nowrap' }}>
              <ResultValue
                value={wod.result.value}
                narrative={wod.result.narrative}
                primaryStyle={{ fontFamily: fD, fontSize: 90, fontWeight: 900, lineHeight: 0.88, letterSpacing: '-0.03em', color: BRAND.yellow, whiteSpace: 'nowrap' }}
                scores={wod.result.scores}
                unitStyle={{ fontFamily: fD, fontWeight: 700, color: LABEL, paddingBottom: 8 }}
              />
            </div>
            {wod.result.meta && (
              <div style={{ fontFamily: fM, fontSize: 10, fontWeight: 700, color: LABEL, marginTop: 2, letterSpacing: '0.04em' }}>
                {wod.result.meta}
              </div>
            )}
          </div>
          {vibe && (
            <DraggableVibeStamp offset={vibeOffset} onMove={onVibeMove} onDrop={onVibeDrop} onLongPress={onVibeLongPress}>
              <VibeStamp vibe={vibe} scale={0.78} color={BRAND.yellow} />
            </DraggableVibeStamp>
          )}
        </div>
      </div>

      {/* Takes the room a fixed frame leaves (PosterCard maxHeightRatio), so the footer sits on its bottom edge. Nothing anywhere else. */}
      <div data-poster-spacer aria-hidden="true" />

      {/* Footer — wordmark only. The achievement badge lives on whichever page earned it. */}
      <div style={{ background: BRAND.yellow, color: BRAND.ink, padding: '8px 16px', display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}>
        <Wordmark color={BRAND.ink} dot={BRAND.ink} size={17} />
      </div>
    </div>
  );
}
