import type React from 'react';
import { MicIcon } from '../ui/MicIcon';
import styles from './TodayComposer.module.css';

interface TodayComposerProps {
  placeholder: string;
  /** Chips above the box: each opens the thread with its words in the message box, ready to change or send. */
  examples: readonly string[];
  onExample: (text: string) => void;
  /** The bar itself: open the Wodi thread. */
  onTellWodi: () => void;
  /** The mic in the bar: open the thread, listening. */
  onSpeak: () => void;
  onCamera: () => void;
  /** "+": a board from the photos. */
  onLibrary: () => void;
}

/**
 * Today's one way in, docked flush on top of the nav (one surface, not two floating pills).
 * The same row as the thread's composer, and the same "+": a board from your photos, straight
 * from the phone's picker. The bar opens the thread; typing and speaking happen there. The yellow
 * camera is the one primary action. Saving a board for later needs no button: the chat asks.
 */
export function TodayComposer({ placeholder, examples, onExample, onTellWodi, onSpeak, onCamera, onLibrary }: TodayComposerProps): React.ReactElement {
  return (
    <>
      {examples.length > 0 && (
        <div className={styles.examples}>
          {examples.map((example) => (
            <button key={example} type="button" className={styles.example} onClick={() => onExample(example)}>{example}</button>
          ))}
        </div>
      )}
      <div className={styles.row}>
        <button type="button" className={styles.plus} onClick={onLibrary} aria-label="Send Wodi a board from your photos">
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M9 2v14M2 9h14" />
          </svg>
        </button>
        <div className={styles.barWrap}>
          <button type="button" className={styles.bar} onClick={onTellWodi}>{placeholder}</button>
          <button type="button" className={styles.mic} onClick={onSpeak} aria-label="Speak to Wodi"><MicIcon /></button>
        </div>
        <button type="button" className={styles.camera} onClick={onCamera} aria-label="Send Wodi a photo of the board">
          <svg width="22" height="20" viewBox="0 0 22 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
            <path d="M2 6h4l2-3h6l2 3h4v12H2z" />
            <circle cx="11" cy="11.5" r="3.5" />
          </svg>
        </button>
      </div>
    </>
  );
}
