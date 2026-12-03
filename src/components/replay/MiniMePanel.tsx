import { useMiniMe } from '../../hooks/useMiniMe';
import { AthleteHead } from './AthleteHead';
import styles from './MiniMePanel.module.css';

interface MiniMePanelProps {
  /** Plays the Mini-me from the start — after every change, so the athlete sees what they picked. */
  onPlay: () => void;
}

/**
 * The poster's Mini-me tab: who does the workout and how it ends. Every pick plays it again.
 * Only on the athlete's own poster — the choice is theirs, and it is the same on every poster.
 */
export function MiniMePanel({ onPlay }: MiniMePanelProps): React.JSX.Element {
  const miniMe = useMiniMe();
  const drawing = miniMe.status === 'drawing';
  const thenPlay = (choice: Promise<boolean>): void => { void choice.then((changed) => { if (changed) onPlay(); }); };

  return (
    <div className={styles.panel} onClick={(e) => e.stopPropagation()}>
      <div className={styles.labelRow}>
        <span className={styles.label}>Who</span>
        <button type="button" className={styles.play} onClick={onPlay}>▶ Play</button>
      </div>
      <div className={styles.athletes} role="radiogroup" aria-label="Your Mini-me athlete">
        {miniMe.characters.map((c) => {
          const on = miniMe.face === 'drawn' && miniMe.character === c.id;
          return (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={c.label}
              className={`${styles.athlete} ${on ? styles.athleteOn : ''}`}
              onClick={() => thenPlay(miniMe.chooseCharacter(c.id))}
              disabled={drawing}
            >
              <AthleteHead character={c} />
            </button>
          );
        })}
        <button
          type="button"
          role="radio"
          aria-checked={miniMe.face === 'mine'}
          aria-label="My face"
          className={`${styles.athlete} ${miniMe.face === 'mine' ? styles.athleteOn : ''}`}
          onClick={() => thenPlay(miniMe.chooseMyFace())}
          disabled={drawing}
        >
          {drawing
            ? <span className={styles.spinner} />
            : miniMe.cartoonUrl
              ? <img src={miniMe.cartoonUrl} alt="" className={styles.cartoon} />
              : <span className={styles.myFace}>+ Me</span>}
        </button>
      </div>
      {drawing && <p className={styles.note}>Wodi is drawing you from your profile photo. About a minute.</p>}
      {!drawing && miniMe.face === 'mine' && (
        <p className={styles.note}>
          Your cartoon.{' '}
          <button type="button" className={styles.link} onClick={() => thenPlay(miniMe.redraw())}>Draw me again</button>
        </p>
      )}
      {!drawing && miniMe.face !== 'mine' && !miniMe.cartoonUrl && (
        <p className={styles.note}>“+ Me” draws you from your profile photo (sent to OpenAI).</p>
      )}

      <span className={styles.label}>How it ends</span>
      <div className={styles.finishes} role="radiogroup" aria-label="How your Mini-me ends">
        {miniMe.finishes.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={miniMe.finish === id}
            className={`${styles.finish} ${miniMe.finish === id ? styles.finishOn : ''}`}
            onClick={() => thenPlay(miniMe.chooseFinish(id))}
          >
            {label}
          </button>
        ))}
      </div>
      {miniMe.error && <p className={styles.error}>{miniMe.error}</p>}
    </div>
  );
}
