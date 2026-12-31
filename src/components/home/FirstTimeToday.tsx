import type React from 'react';
import { usePosterPayload } from '../../hooks/usePosterPayload';
import { PosterCard } from '../celebration/faces/HandwrittenFace/PosterCard';
import { BoardAndPhone } from '../ui/BoardAndPhone';
import { MicIcon } from '../ui/MicIcon';
import { SAMPLE_WORKOUT } from './samplePoster';
import styles from './FirstTimeToday.module.css';

export interface FirstTimeTodayProps {
  onSnap: () => void;
  onPickScreenshot: () => void;
  onSay: () => void;
  onHide: () => void;
}

/** Today before the first poster: what you get, and the two ways to start (Today spec §7). */
export function FirstTimeToday({ onSnap, onPickScreenshot, onSay, onHide }: FirstTimeTodayProps): React.ReactElement {
  const sample = usePosterPayload(SAMPLE_WORKOUT);
  return (
    <section className={styles.block} aria-label="Getting started">
      <div className={styles.hero}>
        <div className={styles.sample} role="img" aria-label="Sample poster: Fran, 21-15-9, in 4:12">
          <div className={styles.poster} aria-hidden="true">{sample && <PosterCard payload={sample} maxHeightRatio={4 / 3} />}</div>
          <span className={styles.sampleTag} aria-hidden="true">SAMPLE</span>
        </div>
        <div className={styles.pitch}>
          <h1 className={styles.headline}>Do the WOD. <em>Get the poster.</em></h1>
          <p className={styles.promise}>Your first poster takes about a minute.</p>
        </div>
        <button type="button" className={styles.hide} onClick={onHide} aria-label="Hide this">×</button>
      </div>

      <div className={styles.tiles}>
        <div className={styles.tile}>
          <button type="button" className={styles.tileMain} onClick={onSnap}>
            <span className={styles.thumb}><BoardAndPhone /></span>
            <span className={styles.tileTitle}>Snap the board</span>
            <span className={styles.tileText}>A photo of the whiteboard, or a screenshot from your gym&rsquo;s app</span>
          </button>
          <button type="button" className={styles.tileLink} onClick={onPickScreenshot}>Pick a screenshot</button>
        </div>
        <div className={styles.tile}>
          <button type="button" className={styles.tileMain} onClick={onSay}>
            <span className={styles.thumb}>
              <span className={styles.mic}><MicIcon size={20} /></span>
              <span className={styles.quote}>&ldquo;Fran, 4:12, Rx&rdquo;</span>
            </span>
            <span className={styles.tileTitle}>Say it or type it</span>
            <span className={styles.tileText}>Read the board out loud, or write what you did</span>
          </button>
        </div>
      </div>
    </section>
  );
}
