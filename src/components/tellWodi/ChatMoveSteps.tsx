import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import type { ChatPanel } from './chatQuestions';
import type { MoveReply } from './moveSteps';
import { useMoveSteps, type StepRow } from './useMoveSteps';
import styles from './ChatMoveSteps.module.css';

interface ChatMoveStepsProps {
  panel: ChatPanel;
  disabled: boolean;
  locked: boolean;
  onSubmit: (reply: MoveReply) => void;
  /** Where Skip and Next go — the bottom of the chat screen. */
  dockHost: HTMLElement | null;
  /** They're typing in the message box instead. */
  dockHidden: boolean;
  onTypeInstead: () => void;
}

function ButtonRow({ row, disabled, onEnter }: { row: StepRow; disabled: boolean; onEnter: () => void }): React.ReactElement {
  return (
    <div>
      <p className={styles.unit}>{row.label}</p>
      <div className={`${styles.chips} ${row.weight ? styles.small : ''}`}>
        {row.chips.map((chip) => (
          <motion.button key={chip.label} type="button" className={`${styles.chip} ${chip.on ? styles.on : ''}`} aria-pressed={chip.on} disabled={disabled} whileTap={{ scale: 0.94 }} onClick={chip.tap}>
            {chip.label}
            {chip.last && <span className={styles.last}>last</span>}
          </motion.button>
        ))}
        <button type="button" className={`${styles.chip} ${styles.other} ${row.other.on ? styles.on : ''}`} aria-expanded={row.other.open} disabled={disabled} onClick={row.other.toggle}>
          {row.other.label}
        </button>
      </div>
      {row.other.open && (
        <input
          className={styles.field}
          autoFocus
          enterKeyHint="next"
          aria-label={`Other, ${row.label}`}
          placeholder={row.weight ? 'e.g. 22, or “20 then 24”' : 'e.g. 25, or “16 then 12 at the end”'}
          value={row.other.text}
          disabled={disabled}
          onChange={(e) => row.other.type(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') onEnter(); }}
        />
      )}
    </div>
  );
}

/** One move at a time: its reps and its weight on buttons, the answered ones a line each above. Renders useMoveSteps. */
export function ChatMoveSteps({ panel, disabled, locked, onSubmit, dockHost, dockHidden, onTypeInstead }: ChatMoveStepsProps): React.ReactElement {
  const steps = useMoveSteps(panel, onSubmit);
  const { current } = steps;
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!locked) endRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [current?.key, locked]);
  return (
    <div className={`${styles.steps} ${locked ? styles.locked : ''}`} inert={locked}>
      {steps.done.length > 0 && (
        <ul className={styles.done}>
          {steps.done.map((move) => (
            <li key={move.key}>
              <button type="button" className={styles.doneRow} disabled={disabled} onClick={move.open} aria-label={`Change ${move.title}`}>
                <span className={styles.doneTitle}>{move.title}</span>
                <span className={move.value ? styles.doneValue : styles.doneEmpty}>{move.value ?? 'skipped'}{move.missing && <span className={styles.missing}> · {move.missing}</span>}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {current && !locked && (
        <div key={current.key} className={styles.card}>
          <div className={styles.head}>
            {current.choice ? (
              <div className={styles.choice} role="group" aria-label="Which one">
                {current.choice.labels.map((label, side) => (
                  <button key={label} type="button" className={`${styles.side} ${side === current.choice!.on ? styles.sideOn : ''}`} aria-pressed={side === current.choice!.on} disabled={disabled} onClick={() => current.choice!.pick(side)}>
                    {label}
                  </button>
                ))}
              </div>
            ) : <p className={styles.title}>{current.title}</p>}
            <span className={styles.position}>{steps.position}</span>
          </div>
          {current.rows.map((row) => <ButtonRow key={row.key} row={row} disabled={disabled} onEnter={() => { if (steps.canConfirm) steps.confirm(); }} />)}
        </div>
      )}
      <div ref={endRef} />
      {!locked && !dockHidden && dockHost && createPortal(
        <section className={styles.dock} aria-label="Answer">
          <div className={styles.links}>
            <button type="button" className={styles.link} disabled={disabled} onClick={onTypeInstead}>Type instead</button>
            {steps.skipRest && <button type="button" className={styles.link} disabled={disabled} onClick={steps.skipRest}>Skip the rest</button>}
          </div>
          <div className={styles.actions}>
            {current && <button type="button" className={styles.skip} disabled={disabled} onClick={steps.skip}>Skip</button>}
            <motion.button type="button" className={styles.next} whileTap={{ scale: 0.98 }} disabled={disabled || !steps.canConfirm} onClick={steps.confirm}>
              {steps.confirmLabel}
            </motion.button>
          </div>
        </section>,
        dockHost,
      )}
    </div>
  );
}
