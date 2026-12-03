import { headMarkup } from './figure/puppet';
import type { Character } from './figure/characters';
import styles from './AthleteHead.module.css';

/** A drawn athlete's head, smiling — the same drawing the Mini-me wears. */
export function AthleteHead({ character }: { character: Character }): React.JSX.Element {
  return (
    <svg className={styles.head} viewBox="-34 -26 60 52" aria-hidden="true">
      <g transform="translate(0 2)" dangerouslySetInnerHTML={{ __html: headMarkup(character) }} />
    </svg>
  );
}
