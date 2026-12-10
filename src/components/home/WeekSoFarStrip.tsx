import type { WeekSoFarStrip as WeekSoFarStripData } from '../../hooks/useWeekSoFarStrip';
import styles from './WeekSoFarStrip.module.css';

interface WeekSoFarStripProps {
  week: WeekSoFarStripData;
}

/**
 * "This week" on Today, under the recaps and above the posters: what kind of work the week
 * has been — "Mostly LOWER BODY", one bar splitting the strength work, Metcon minutes beside
 * it, and the strength move that took the most time.
 */
export function WeekSoFarStrip({ week }: WeekSoFarStripProps): React.JSX.Element {
  return (
    <section className={styles.strip} aria-label="This week so far">
      <div className={styles.labelRow}>
        <span>This week</span>
        <span>{week.summary}</span>
      </div>

      {(week.headlineLabel || week.metconMinutes != null) && (
        <div className={styles.headRow}>
          {week.headlineLabel && (
            <span className={styles.mostly}>
              Mostly <span className={styles.group}>{week.headlineLabel}</span>
            </span>
          )}
          {week.metconMinutes != null && (
            <span className={styles.metcon}>
              Metcon <span className={styles.metconValue}>{week.metconMinutes} min</span>
            </span>
          )}
        </div>
      )}

      {week.segments.length > 0 && (
        <>
          <div className={styles.bar} aria-hidden="true">
            {week.segments.map((s) => (
              <span key={s.group} className={`${styles.segment} ${styles[s.group]}`} style={{ flexGrow: s.share }} />
            ))}
          </div>
          <div className={styles.legend}>
            {week.segments.map((s) => (
              <span key={s.group} className={styles.legendItem}>
                <span className={`${styles.swatch} ${styles[s.group]}`} />
                {s.label}
              </span>
            ))}
          </div>
        </>
      )}

      {week.topMove && (
        <div className={styles.topRow}>
          <span className={styles.topLabel}>Top move</span>
          <span className={styles.topValue}>{week.topMove.name} · {week.topMove.measure}</span>
        </div>
      )}
    </section>
  );
}
