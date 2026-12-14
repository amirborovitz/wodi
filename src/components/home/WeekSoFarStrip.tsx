import type { WeekSoFarStrip as WeekSoFarStripData } from '../../hooks/useWeekSoFarStrip';
import styles from './WeekSoFarStrip.module.css';

interface WeekSoFarStripProps {
  week: WeekSoFarStripData;
  /** Opens the week so far as a recap. */
  onOpen: () => void;
}

/** Colour follows rank, not group: the biggest segment is always the yellow one, like the headline. */
const RANK_CLASS = [styles.rank1, styles.rank2, styles.rank3];

/**
 * "This week" in Today's story slot (spec §4, compact): one line of time and sessions, "Mostly
 * LOWER BODY", one bar splitting the strength work, its legend, and the top move on one line.
 */
export function WeekSoFarStrip({ week, onOpen }: WeekSoFarStripProps): React.JSX.Element {
  return (
    <button type="button" className={styles.strip} onClick={onOpen} aria-label="Open your week so far">
      <span className={styles.labelRow}>
        <span className={styles.label}>This week · {week.summary}</span>
        <span className={styles.extra}>{week.kcal}</span>
      </span>

      {week.headlineLabel && (
        <span className={styles.headline}>
          Mostly <span className={styles.group}>{week.headlineLabel}</span>
        </span>
      )}

      {(week.segments.length > 0 || week.engineMinutes != null) && (
        <span className={styles.split}>
          {week.segments.length > 0 && (
            <span className={styles.bar} aria-hidden="true">
              {week.segments.map((s, i) => (
                <span key={s.group} className={`${styles.segment} ${RANK_CLASS[i]}`} style={{ flexGrow: s.share }} />
              ))}
            </span>
          )}
          {/* Engine stays out of the bar — it is in almost every workout, so as a share it would win every week. */}
          <span className={styles.legendRow}>
            <span>{week.segments.map((s) => s.label).join(' · ')}</span>
            {week.engineMinutes != null && (
              <span className={styles.engine}>Engine <span className={styles.engineValue}>{week.engineMinutes} min</span></span>
            )}
          </span>
        </span>
      )}

      {week.topMove && (
        <span className={styles.topRow}>
          <span className={styles.topLabel}>Top move ·</span>
          {/* The name gives way with "…"; the numbers never do. */}
          <span className={styles.topName}>{week.topMove.name}</span>
          <span className={styles.topMeasure}>· {week.topMove.measure}</span>
        </span>
      )}
    </button>
  );
}
