import type React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { BoardPickerState } from '../../hooks/useBoardPicker';
import { BoardAndPhone } from './BoardAndPhone';
import styles from './BoardPicker.module.css';

/** The phone's camera and photo pickers, and the one tip shown before someone's first camera tap. */
export function BoardPicker({ cameraRef, libraryRef, onPicked, tipOpen, closeTip }: BoardPickerState): React.ReactElement {
  return (
    <>
      <input ref={libraryRef} type="file" accept="image/*" className={styles.hiddenInput} onChange={onPicked} />
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" className={styles.hiddenInput} onChange={onPicked} />
      <AnimatePresence>
        {tipOpen && (
          <motion.div
            className={styles.tip}
            role="dialog"
            aria-modal="true"
            aria-labelledby="board-tip-title"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
          >
            <button type="button" className={styles.close} onClick={closeTip} aria-label="Close">×</button>
            <div className={styles.tipBody}>
              <BoardAndPhone large />
              <h2 id="board-tip-title" className={styles.tipTitle}>Get the whole board in the frame, or pick a screenshot.</h2>
            </div>
            <div className={styles.tipActions}>
              <button type="button" className={styles.primary} onClick={() => { cameraRef.current?.click(); closeTip(); }}>Open camera</button>
              <button type="button" className={styles.secondary} onClick={() => { libraryRef.current?.click(); closeTip(); }}>Pick a screenshot</button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
