import type React from 'react';
import styles from './BoardAndPhone.module.css';

/** A gym whiteboard with a phone screenshot over its corner: both are boards Wodi can read. */
export function BoardAndPhone({ large = false }: { large?: boolean }): React.ReactElement {
  return (
    <span className={large ? `${styles.pair} ${styles.large}` : styles.pair} aria-hidden="true">
      <span className={styles.board}>
        <span>FRAN</span><span>21-15-9</span><span>Thrusters 42.5</span><span>Pull-ups</span>
      </span>
      <span className={styles.phone}><span /><span /><span /><span /></span>
    </span>
  );
}
