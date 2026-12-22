import { Fragment } from 'react';
import { motion } from 'framer-motion';
import type { DockWeight, PanelDock } from './usePanelDock';
import { useHoldStep } from './useHoldStep';
import { LADDER_RUNG_ATTR, useLadderScroll } from './useLadderScroll';
import styles from './AnswerDock.module.css';

interface AnswerDockProps {
  dock: PanelDock;
  disabled: boolean;
  /** The card's other answers — "Didn't do it" — beside the step's chips. */
  secondaries: { label: string; onClick: () => void }[];
  /** "Type instead": the message box comes back, the dock steps aside. */
  onTypeInstead: () => void;
  /** "Hide": the dock steps aside so the whole chat shows — the keypad button brings it back. */
  onHide: () => void;
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

/** −/+ : a tap is one step, a hold is two (useHoldStep — scroll-safe). */
function StepButton({ weight, direction, disabled }: { weight: DockWeight; direction: 1 | -1; disabled: boolean }) {
  const handlers = useHoldStep(direction > 0 ? weight.plus : weight.minus, () => weight.jump(direction));
  return (
    <motion.button
      type="button"
      className={styles.stepRound}
      whileTap={{ scale: 0.9 }}
      disabled={disabled}
      aria-label={`${direction > 0 ? 'More' : 'Less'} ${weight.label}`}
      {...handlers}
    >
      {direction > 0 ? '+' : '−'}
    </motion.button>
  );
}

/**
 * The bottom of the chat while a card is open, in the keyboard's place. The card above shows the
 * workout; this says only what the number is for ("Dumbbell · Snatch"), the number, the weights
 * the kit comes in one tap each, and the pad — always there, for the number no chip holds (owner,
 * 2026-12-06: a lift of 20 had no way in with the pad behind "Other"). Renders usePanelDock.
 */
export function AnswerDock({ dock, disabled, secondaries, onTypeInstead, onHide }: AnswerDockProps) {
  const empty = dock.display === '';
  const weightRow = useLadderScroll(dock.weights);
  return (
    <motion.section
      className={styles.dock}
      aria-label="Answer"
      initial={{ y: 40, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ type: 'spring', stiffness: 420, damping: 36 }}
    >
      <div className={styles.head}>
        <p className={styles.label}>{dock.label}</p>
        {dock.choice ? (
          <div className={styles.choice} role="group" aria-label="Which one">
            {dock.choice.labels.map((label, index) => (
              <button
                key={label}
                type="button"
                className={`${styles.choiceOption} ${index === dock.choice!.on ? styles.choiceOn : ''}`}
                aria-pressed={index === dock.choice!.on}
                disabled={disabled}
                onClick={() => dock.choice!.pick(index)}
              >
                {label}
              </button>
            ))}
          </div>
        ) : (
          dock.position && <span className={styles.position}>{dock.position}</span>
        )}
        <button type="button" className={styles.link} disabled={disabled} onClick={onTypeInstead}>Type instead</button>
        <button type="button" className={styles.hide} onClick={onHide} aria-label="Hide the number pad and see the chat">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 6l5 5 5-5" />
          </svg>
        </button>
      </div>

      {dock.pair?.length === 1 ? (
        <div className={styles.single} aria-live="polite">
          <StepButton weight={dock.pair[0]} direction={-1} disabled={disabled} />
          <div className={styles.singleValue}>
            <span className={dock.pair[0].display ? styles.singleNumber : styles.singleEmpty}>{dock.pair[0].display || dock.placeholder}</span>
            <span className={styles.caret} aria-hidden="true" />
            <span className={styles.unit}>{dock.pair[0].unit}</span>
          </div>
          <StepButton weight={dock.pair[0]} direction={1} disabled={disabled} />
        </div>
      ) : dock.pair ? (
        // Two boxes of one answer (start → peak, reps @ weight): the outlined one is being filled.
        <div className={styles.pair} aria-live="polite">
          {dock.pair.map((weight, index) => (
            <Fragment key={weight.label}>
              {index > 0 && <span className={styles.pairArrow} aria-hidden="true">{dock.pairJoiner}</span>}
              <button
                type="button"
                className={`${styles.box} ${weight.active ? styles.boxOn : ''}`}
                onClick={weight.select}
                disabled={disabled}
                aria-pressed={weight.active}
              >
                <span className={styles.boxLabel}>{weight.label}</span>
                <span className={weight.display ? styles.boxNumber : styles.boxEmpty}>
                  {weight.display || dock.placeholder}
                  {weight.unit && <span className={styles.boxUnit}>{weight.unit}</span>}
                </span>
              </button>
            </Fragment>
          ))}
        </div>
      ) : (
        <div className={styles.readout} aria-live="polite">
          <motion.span
            key={dock.display}
            className={empty ? styles.numberEmpty : styles.number}
            initial={empty ? false : { scale: 1.08 }}
            animate={{ scale: 1 }}
            transition={{ type: 'spring', stiffness: 700, damping: 22 }}
          >
            {empty ? dock.placeholder : dock.display}
          </motion.span>
          {dock.unit && <span className={styles.unit}>{dock.unit}</span>}
        </div>
      )}

      {dock.boardSays && <p className={styles.boardSays}>{dock.boardSays}</p>}

      {dock.same && (
        <motion.button
          type="button"
          className={`${styles.same} ${dock.same.on ? styles.sameOn : ''}`}
          aria-pressed={dock.same.on}
          disabled={disabled}
          whileTap={{ scale: 0.98 }}
          onClick={dock.same.tap}
        >
          {dock.same.label}
        </motion.button>
      )}

      {dock.weights.length > 0 && (
        <div className={styles.weights} ref={weightRow}>
          {dock.weights.map((w, index) => (
            <motion.button
              key={w.label}
              {...{ [LADDER_RUNG_ATTR]: index }}
              type="button"
              className={`${styles.chip} ${w.on ? styles.chipOn : ''}`}
              aria-pressed={w.on}
              disabled={disabled}
              whileTap={{ scale: 0.94 }}
              onClick={w.tap}
            >
              {w.label}
              {w.last && <span className={styles.chipLast}>last</span>}
            </motion.button>
          ))}
        </div>
      )}

      {(dock.chips.length > 0 || secondaries.length > 0) && (
        <div className={styles.chips}>
          {dock.chips.map((chip) => (
            <motion.button
              key={chip.label}
              type="button"
              className={`${styles.chip} ${chip.on ? styles.chipOn : ''}`}
              aria-pressed={chip.on}
              disabled={disabled}
              whileTap={{ scale: 0.94 }}
              onClick={chip.tap}
            >
              {chip.label}
            </motion.button>
          ))}
          {secondaries.map((s) => (
            <button key={s.label} type="button" className={styles.chip} disabled={disabled} onClick={s.onClick}>{s.label}</button>
          ))}
        </div>
      )}

      {/* 1 2 3 ⌫ / 4 5 6 Next / 7 8 9 Next / . 0 kg⇄lb Skip — Next and Skip where the thumb already is. */}
      <div className={`${styles.pad} ${dock.unitFlip ? styles.padFlip : ''}`}>
        {KEYS.map((key) => (
          <motion.button key={key} type="button" className={styles.key} whileTap={{ scale: 0.92 }} disabled={disabled} onClick={() => dock.press(key)}>
            {key}
          </motion.button>
        ))}
        <motion.button
          type="button"
          className={`${styles.key} ${styles.keyDot}`}
          whileTap={{ scale: 0.92 }}
          disabled={disabled || !dock.decimal}
          onClick={() => dock.press('.')}
          aria-label="Decimal point"
        >
          {dock.decimal ? '.' : ''}
        </motion.button>
        <motion.button type="button" className={`${styles.key} ${styles.keyZero}`} whileTap={{ scale: 0.92 }} disabled={disabled} onClick={() => dock.press('0')}>
          0
        </motion.button>
        {dock.unitFlip && (
          <button type="button" className={`${styles.key} ${styles.keyQuiet} ${styles.keyFlip}`} disabled={disabled} onClick={dock.unitFlip.flip}>
            {dock.unitFlip.label}
          </button>
        )}
        <motion.button type="button" className={`${styles.key} ${styles.keyQuiet} ${styles.keyDel}`} whileTap={{ scale: 0.92 }} disabled={disabled} onClick={dock.backspace} aria-label="Delete">
          <svg width="24" height="18" viewBox="0 0 24 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
            <path d="M8 1h13a2 2 0 012 2v12a2 2 0 01-2 2H8l-7-8z" />
            <path d="M11 5.5l7 7M18 5.5l-7 7" />
          </svg>
        </motion.button>
        <motion.button type="button" className={styles.next} whileTap={{ scale: 0.95 }} disabled={disabled} onClick={dock.confirm}>
          {dock.confirmLabel}
        </motion.button>
        <motion.button type="button" className={`${styles.key} ${styles.keyQuiet} ${styles.keySkip}`} whileTap={{ scale: 0.92 }} disabled={disabled} onClick={dock.skip}>
          Skip
        </motion.button>
      </div>
    </motion.section>
  );
}
