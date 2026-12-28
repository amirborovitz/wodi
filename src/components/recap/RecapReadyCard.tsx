import React from 'react';
import { fD, fB, fH } from '../celebration/faces/HandwrittenFace/brand';
import type { RecapData } from '../../hooks/useRecapData';
import styles from './RecapReadyCard.module.css';

interface RecapReadyCardProps {
  data: RecapData;
  /**
   * Not opened yet. Only then does the banner announce itself as a drop — once read, it stays
   * its days out as a quiet way back in, and stops claiming to be new.
   */
  fresh: boolean;
  onOpen: () => void;
  /** Half-width card, stacked: used when two drops sit side by side. */
  compact?: boolean;
}

/** Per-scope pill. A week says "week", not "WEEK 33" — that's a filing reference. */
const DROP_PILL: Record<RecapData['scope'], string> = {
  week: 'WEEK DROP',
  month: 'NEW DROP',
  season: 'SEASON DROP',
};

/** The same pill once it's been opened: what it is, without the "new". */
const SEEN_PILL: Record<RecapData['scope'], string> = {
  week: 'LAST WEEK',
  month: 'LAST MONTH',
  season: 'LAST SEASON',
};

/**
 * A recap on Today (useRecapDrops): a slim banner above "This week". A small tilted "wrapped."
 * keepsake, the pill and one line; the whole banner opens the recap. No ✕ — it leaves on its own
 * when its days are up (owner, 2026-12-28).
 */
export function RecapReadyCard({ data, fresh, onOpen, compact = false }: RecapReadyCardProps): React.JSX.Element {
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
  const period = data.scope === 'week' ? 'week' : cap(data.period);
  const headline = fresh ? `Your ${period} is ready` : `Your ${period}, wrapped`;
  // Half width has no room for "Your …": the period's own name, then what it is.
  const name = data.scope === 'week' ? cap(data.period) : period;
  const status = fresh ? 'is ready' : 'wrapped';

  return (
    <div className={compact ? styles.cardCompact : styles.card} onClick={onOpen} role="button" aria-label={`Open ${data.period} recap`}>
      <div className={styles.tile} aria-hidden="true">
        <span className={styles.tilePeriod} style={{ fontFamily: fD }}>{data.period}</span>
        <span className={styles.tileWrapped} style={{ fontFamily: fH }}>wrapped.</span>
        <span className={styles.tileCount} style={{ fontFamily: fD }}>{data.workouts}</span>
      </div>
      <div className={styles.copy}>
        <span className={fresh ? styles.pill : styles.pillSeen} style={{ fontFamily: fB }}>
          {fresh && <span className={styles.dot} />}
          {fresh ? DROP_PILL[data.scope] : SEEN_PILL[data.scope]}
        </span>
        {compact ? (
          <span className={styles.headlineCompact} style={{ fontFamily: fD }}>
            {name}
            <span className={styles.status}>{status}</span>
          </span>
        ) : (
          <span className={styles.headline} style={{ fontFamily: fD }}>{headline}</span>
        )}
      </div>
    </div>
  );
}
