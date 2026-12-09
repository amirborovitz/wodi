import React from 'react';
import { BodyFigure, BodyTally, type BodyRamp } from '../body/BodyFigure';
import type { WeekSoFarStrip as WeekSoFarStripData } from '../../hooks/useWeekSoFarStrip';
import styles from './WeekSoFarStrip.module.css';

interface WeekSoFarStripProps {
  week: WeekSoFarStripData;
}

/**
 * Quiet base to full yellow on the card surface. One session is most weeks' answer for
 * most parts, so its step is a clear amber — never so dark it reads as untouched.
 */
const RAMP: BodyRamp = ['rgba(243, 241, 234, 0.09)', '#A88A0C', '#D4AB06', '#F5C200'];

/**
 * "This week" on Today: the body lit by what you trained, and beside it the time moving,
 * the sessions and every part trained, with a bar per session.
 *
 * Short on purpose: it sits under the posters, and a phone shows only the top of
 * anything below them — the figure, the numbers and the parts all live in one band.
 *
 * Grow-only — it appears with the week's first workout and only ever gains. Nothing on
 * it counts what's missing: an untouched part is simply quiet, and the list names only
 * what was trained.
 */
export function WeekSoFarStrip({ week }: WeekSoFarStripProps): React.JSX.Element {
  return (
    <section className={styles.strip} aria-label="This week so far">
      {week.body && (
        <div className={styles.figure}>
          <BodyFigure sessions={week.body.sessions} height={84} ramp={RAMP} />
        </div>
      )}
      <div className={styles.main}>
        <span className={styles.eyebrow}>This week</span>
        <div className={styles.numbers}>
          <span className={styles.stat}>
            <span className={styles.hero}>{week.hero}</span>
            <span className={styles.unit}>{week.heroUnit}</span>
          </span>
          {week.sessions && (
            <span className={styles.stat}>
              <span className={styles.count}>{week.sessions.count}</span>
              <span className={styles.unit}>{week.sessions.unit}</span>
            </span>
          )}
        </div>
        {week.body && (
          <BodyTally
            rows={week.body.tally}
            nameFont="'Barlow Condensed', sans-serif"
            nameWeight={700}
            nameSize={12}
            nameColor="#f3f1ea"
            pipWidth={6}
            pipHeight={6}
            ramp={RAMP}
            gap={6}
            flow
          />
        )}
      </div>
    </section>
  );
}
