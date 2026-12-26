/**
 * SkinHazard - caution-tape poster. Black field, yellow bars, warm white data.
 */

import React from 'react';
import { BRAND, fD, fB, fH } from './brand';
import type { VibeKey } from './brand';
import type { PosterWod } from './posterData';
import { rowsOf } from './posterData';
import { AchievementBadge, PosterRows, BlockRepeat, partHeaderChrome, loadVoice, BlockHeaderRule, EffortMeta, FormatTag, formatPillLabel, HeaderMeta, VibeStamp, Wordmark, getMovementValueParts, LadderTrackChart, ResultValue, stationRowChrome , ValueColumnHeader, PosterHighlight } from './PosterComponents';
import { RoundLedger } from './RoundLedger';
import { DraggableVibeStamp } from './DraggableVibeStamp';
import { PosterDate } from './PosterDate';
import type { PosterVibeOffset } from '../../../../types';

interface SkinHazardProps {
  wod: PosterWod;
  vibe: VibeKey | null;
  vibeOffset?: PosterVibeOffset | null;
  onVibeMove?: (offset: PosterVibeOffset) => void;
  onVibeDrop?: (offset: PosterVibeOffset) => void;
  onVibeLongPress?: () => void;
}

const STRIPE_BG = `repeating-linear-gradient(135deg, ${BRAND.yellow} 0 12px, ${BRAND.ink} 12px 24px)`;
/** Small text — labels, units, weights, Rx, date, breakdown (rules §7: 4.5:1 on this card). */
const LABEL = '#A8A49A';

export function SkinHazard({ wod, vibe, vibeOffset, onVibeMove, onVibeDrop, onVibeLongPress }: SkinHazardProps): React.JSX.Element {
  const rows = rowsOf(wod);
  const named = !!wod.title;
  // No name and nothing but the pill's own word: no headline block at all, not an empty one
  // holding its space (content rules §1, §9).
  const headline = named ? wod.title : wod.format;
  const subtitle = named ? wod.format : wod.sub;

  return (
    <div style={{
      width: '100%',
      background: BRAND.ink,
      borderRadius: 18,
      overflow: 'hidden',
      position: 'relative',
      fontFamily: fB,
      color: BRAND.white,
      boxShadow: '0 26px 60px rgba(0,0,0,0.62)',
      border: `2px solid ${BRAND.yellow}`,
    }}>
      <div style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        opacity: 0.34,
        backgroundImage: 'linear-gradient(rgba(245,194,0,0.1) 1px, transparent 1px), linear-gradient(90deg, rgba(245,194,0,0.08) 1px, transparent 1px)',
        backgroundSize: '18px 18px',
      }} />
      <div style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        height: wod.compactDecor ? 10 : 14,
        background: STRIPE_BG,
        borderBottom: '1px solid rgba(245,194,0,0.35)',
      }} />

      {/* A crowded 9:16 image gives the decoration's room to the rows first (rules §9 0b). */}
      <div style={{ position: 'relative', padding: wod.compactDecor ? '20px 18px 12px' : '28px 18px 15px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <FormatTag label={formatPillLabel(wod)} color={BRAND.yellow} />
          <span style={{ flex: 1, height: 2, background: BRAND.yellow, opacity: 0.68 }} />
          <HeaderMeta
            effort={<EffortMeta ep={wod.ep} color={BRAND.yellow} />}
            date={<PosterDate date={wod.date} style={{ ...loadVoice(LABEL), letterSpacing: '0.04em' }} />}
          />
        </div>

        <div style={{ marginTop: wod.compactDecor ? 8 : 12 }}>
          {!wod.compactDecor && (
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            background: BRAND.yellow,
            color: BRAND.ink,
            padding: '2px 8px 3px',
            fontFamily: fB,
            fontSize: 9,
            fontWeight: 900,
            letterSpacing: '0.18em',
            textTransform: 'uppercase',
            transform: 'rotate(-1deg)',
          }}>
            Hazard cleared
          </div>
          )}
          {headline && (
          <div style={{
            marginTop: 6,
            fontFamily: fD,
            fontSize: named ? 30 : 38,
            fontWeight: 900,
            lineHeight: 0.92,
            letterSpacing: '-0.01em',
            textTransform: 'uppercase',
            whiteSpace: 'normal',
          }}>
            {headline}
          </div>
          )}
          {(subtitle || (named && wod.sub)) && (
          <div style={{
            fontFamily: fD,
            fontSize: 17,
            fontWeight: 900,
            letterSpacing: '0.06em',
            color: BRAND.yellow,
            marginTop: 5,
            textTransform: 'uppercase',
          }}>
            {subtitle}
            {named && wod.sub && (
              <span style={{ fontFamily: fB, fontSize: 11, fontWeight: 700, color: LABEL, letterSpacing: '0.04em', marginLeft: 8 }}>
                {wod.sub}
              </span>
            )}
          </div>
          )}
        </div>

        <div style={{
          marginTop: 14,
          borderTop: '1px solid rgba(245,194,0,0.34)',
          borderBottom: '1px solid rgba(245,194,0,0.34)',
          padding: '5px 0',
        }}>
          {wod.isPartnerConfirmed && (
            wod.split === 'rounds' && wod.rounds ? (
              <RoundLedger
                rounds={wod.rounds}
                meColor={BRAND.yellow}
                partnerColor="rgba(243,241,234,0.3)"
                pendingColor="rgba(243,241,234,0.16)"
                dimColor={LABEL}
              />
            ) : null
          )}
          <PosterRows zoom={wod.rowsZoom}>
          {rows.map((r, i) =>
            r.kind === 'block' ? (
              <div key={i} style={partHeaderChrome({ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: i ? 10 : 0, marginBottom: 2 }, r.repeat != null && r.ruled !== false)}>
                {r.label && (
                  <span style={{ fontFamily: fD, fontSize: 15, fontWeight: 900, letterSpacing: '0.08em', color: BRAND.ink, background: BRAND.yellow, padding: '0 6px 1px' }}>
                    {r.label}
                  </span>
                )}
                {r.cap && <span style={{ fontFamily: fB, fontSize: 10, fontWeight: 900, letterSpacing: '0.06em', color: LABEL, textTransform: 'uppercase' }}>{r.cap}</span>}
                <BlockHeaderRule ruled={r.ruled && r.repeat == null} color="rgba(245,194,0,0.24)" />

                {r.repeat != null && <BlockRepeat leading={!r.label} times={r.repeat} labelColor={LABEL} />}
                {r.valueHeader && <ValueColumnHeader label={r.valueHeader} color={LABEL} />}
                {r.score && (
                  <span style={{ fontFamily: fH, fontSize: 23, fontWeight: 700, color: BRAND.yellow, transform: 'rotate(-3deg)', display: 'inline-block' }}>
                    {r.score} <span style={{ fontSize: 13, color: LABEL }}>{r.scoreSub}</span>
                  </span>
                )}
              </div>
            ) : (() => {
              const parts = getMovementValueParts(wod, r);
              return (
                <React.Fragment key={i}>
                  <div style={stationRowChrome({
                    display: 'grid',
                    gridTemplateColumns: 'minmax(0, 1fr) max-content',
                    alignItems: 'center',
                    gap: 14,
                    padding: '5px 0',
                    borderBottom: i === rows.length - 1 ? 'none' : '1px solid rgba(243,241,234,0.11)',
                  }, parts.isStation, null)}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                      {parts.roundLabel && (
                        <span style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          background: BRAND.yellow,
                          color: BRAND.ink,
                          padding: '2px 6px',
                          fontFamily: fD,
                          fontSize: 10,
                          fontWeight: 900,
                          letterSpacing: '0.04em',
                          flexShrink: 0,
                          whiteSpace: 'nowrap',
                        }}>
                          {parts.roundLabel}
                        </span>
                      )}
                      {parts.isStrength && wod.repsScheme ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
                          <span style={{ fontFamily: fB, fontSize: 14.5, fontWeight: 800, lineHeight: 1.22 }}>{parts.movName}</span>
                          <span style={{ fontFamily: fD, fontSize: 11, color: LABEL }}>{wod.repsScheme}</span>
                        </div>
                      ) : (
                        <span style={{ fontFamily: fB, fontSize: 14.5, fontWeight: 800, lineHeight: 1.22, minWidth: 0 }}>
                          {parts.movName}
                          {parts.loadTag && (
                            <span style={{ fontFamily: fD, fontSize: 13, fontWeight: 700, color: LABEL, marginLeft: 6 }}>{parts.loadTag}</span>
                          )}
                        </span>
                      )}
                    </div>
                    {parts.isStrength ? (
                      parts.strengthValue ? (
                        <span style={{ fontFamily: fB, fontSize: 12, fontWeight: 900, color: BRAND.yellow, whiteSpace: 'nowrap', textAlign: 'right' }}>
                          {parts.strengthValue}
                        </span>
                      ) : <span />
                    ) : parts.team ? (
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', lineHeight: 1.05 }}>
                        <span style={{ fontFamily: fD, fontSize: 21, fontWeight: 900, letterSpacing: '0.02em', color: BRAND.yellow, display: 'inline-block', whiteSpace: 'nowrap' }}>
                          {parts.team}
                        </span>
                        {parts.me && (
                          <span style={parts.meIsLoad ? loadVoice(LABEL) : { fontFamily: fB, fontSize: 13, fontWeight: 800, color: 'rgba(243,241,234,0.82)', whiteSpace: 'nowrap' }}>
                            {parts.me}
                          </span>
                        )}
                      </div>
                    ) : parts.single ? (
                      <span style={parts.singleVoice === 'load' ? loadVoice(LABEL) : { fontFamily: fD, fontSize: 21, fontWeight: 900, letterSpacing: '0.02em', color: BRAND.yellow, display: 'inline-block', whiteSpace: 'nowrap', textAlign: 'right' }}>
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

        <div style={{ marginTop: 15, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 8 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <div style={{ fontFamily: fB, fontSize: 8.5, fontWeight: 900, letterSpacing: '0.2em', color: BRAND.yellow }}>
                {wod.result.label}
              </div>
              {wod.rx && <AchievementBadge label={wod.rx} />}
            </div>
            <ResultValue
              value={wod.result.value}
              narrative={wod.result.narrative}
              primaryStyle={{ fontFamily: fD, fontSize: 88, fontWeight: 900, lineHeight: 0.88, letterSpacing: '-0.03em', color: BRAND.white, whiteSpace: 'nowrap' }}
              scores={wod.result.scores}
              unitStyle={{ fontFamily: fD, fontWeight: 900, color: BRAND.yellow, paddingBottom: 8 }}
            />
            {wod.result.meta && (
              <div style={{ fontFamily: fB, fontSize: 10, fontWeight: 700, color: LABEL, marginTop: 2, letterSpacing: '0.04em' }}>
                {wod.result.meta}
              </div>
            )}
          </div>
          {vibe && (
            <DraggableVibeStamp offset={vibeOffset} onMove={onVibeMove} onDrop={onVibeDrop} onLongPress={onVibeLongPress}>
              <VibeStamp vibe={vibe} scale={0.78} />
            </DraggableVibeStamp>
          )}
        </div>
      </div>

      {/* Takes the room a fixed frame leaves (PosterCard maxHeightRatio), so the footer sits on its bottom edge. Nothing anywhere else. */}
      <div data-poster-spacer aria-hidden="true" />

      {/* Footer — wordmark only. The achievement badge lives on whichever page earned it. */}
      <div style={{ background: STRIPE_BG, padding: wod.compactDecor ? '5px 14px' : '9px 14px', display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}>
        <span style={{ background: BRAND.ink, padding: '2px 8px 3px', borderRadius: 999 }}>
          <Wordmark color={BRAND.white} dot={BRAND.yellow} size={17} />
        </span>
      </div>
    </div>
  );
}
