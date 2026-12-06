import { useCallback, useMemo } from 'react';
import { getLadderRungValue } from '../../../utils/ladderRungs';
import { motion, AnimatePresence } from 'framer-motion';
import type { StoryExerciseResult } from './types';
import { PartialRoundChecklist } from './PartialRoundChecklist';
import { ladderPartialRows } from './partialRoundRows';
import styles from './LadderInput.module.css';

interface LadderInputProps {
  result: StoryExerciseResult;
  onChange: (patch: Partial<StoryExerciseResult>) => void;
  /** Levels offered past the board's last written one — an open ladder has no last level. */
  extraRungs?: number;
}

/**
 * LadderInput — single continuous ladder. The one level picker: the form shows it, and the chat
 * shows it on a card (ChatLadderCard).
 * Athlete taps the last rung they *fully* completed. The ladder extends beyond
 * the prescribed values for athletes who go further. A partial climb into the
 * next rung is captured with the shared "which moves did you finish?" checklist
 * (each climbing movement did that rung's rep count) — never a raw rep number
 * assumed uniform across every movement.
 */
export function LadderInput({ result, onChange, extraRungs = 3 }: LadderInputProps) {
  const ladderReps = result.exercise.ladderReps!;
  const step = result.ladderStep ?? 0;

  // Only the climbing movements count toward the level's reps; fixed "after each round" work
  // (perRound: false) is offered in the checklist but adds no climbing reps.
  const movementCount = useMemo(
    () => (result.exercise.movements ?? []).filter(m => m.perRound !== false).length || 1,
    [result.exercise.movements],
  );

  // The rung the athlete is currently climbing into (next incomplete one).
  const nextRungVal = getLadderRungValue(ladderReps, step);

  // Show extra rungs beyond prescribed if athlete is fast.
  const visibleRungs = Math.max(ladderReps.length, step + 1) + extraRungs;

  const partialRows = useMemo(() => ladderPartialRows(result), [result]);

  const checkedNames = result.partialMovements ?? [];
  const checkedRows = partialRows.filter(r => checkedNames.includes(r.name));
  const checkedCount = checkedRows.length;
  // Live partial total: what each checked move adds. Restored legacy docs carry partialReps
  // without names — fall back to that.
  const partialTotal = checkedCount > 0 ? checkedRows.reduce((sum, r) => sum + r.reps, 0) : (result.partialReps ?? 0);

  // Full rungs completed, summed per movement then across the climbing movements.
  const fullPerMovement = useMemo(() => {
    let sum = 0;
    for (let j = 0; j < step; j++) sum += getLadderRungValue(ladderReps, j);
    return sum;
  }, [ladderReps, step]);
  const totalReps = fullPerMovement * movementCount + partialTotal;

  const handleStepTap = useCallback((rungIdx: number) => {
    // Tapping the current top rung deselects it. Moving the rung invalidates any
    // partial marks (they were "into" the old next rung), so clear them.
    const newStep = step === rungIdx + 1 ? rungIdx : rungIdx + 1;
    onChange({ ladderStep: newStep, partialMovements: undefined, partialReps: undefined });
  }, [step, onChange]);

  const togglePartial = useCallback((name: string) => {
    const next = new Set(result.partialMovements ?? []);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    const done = partialRows.filter(r => next.has(r.name));
    const reps = done.reduce((sum, r) => sum + r.reps, 0);
    onChange({
      partialMovements: done.length > 0 ? done.map(r => r.name) : undefined,
      partialReps: reps > 0 ? reps : undefined,
    });
  }, [result.partialMovements, partialRows, onChange]);

  const legacyReps = checkedCount === 0 ? (result.partialReps ?? 0) : 0;

  return (
    <div className={styles.container}>
      {/* Live total reps */}
      <div className={styles.totalRow}>
        <AnimatePresence mode="popLayout">
          <motion.span
            key={totalReps}
            className={styles.totalNumber}
            initial={{ y: 12, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -12, opacity: 0 }}
            transition={{ duration: 0.12 }}
          >
            {totalReps}
          </motion.span>
        </AnimatePresence>
        <span className={styles.totalLabel}>total reps</span>
      </div>

      {/* Headline: "Completed through the 10s · into the 12s" */}
      {step > 0 && (
        <motion.div
          className={styles.headline}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
        >
          Completed through the {getLadderRungValue(ladderReps, step - 1)}s
          {(checkedCount > 0 || legacyReps > 0) && ` · into the ${nextRungVal}s`}
        </motion.div>
      )}

      {/* Step track: tap the last completed rung */}
      <div className={styles.stepTrack}>
        {Array.from({ length: visibleRungs }).map((_, rungIdx) => {
          const rungVal = getLadderRungValue(ladderReps, rungIdx);
          const isCompleted = rungIdx < step;
          const isCurrent = rungIdx === step - 1;
          const isExtrapolated = rungIdx >= ladderReps.length;
          return (
            <motion.button
              key={rungIdx}
              type="button"
              className={`${styles.stepBtn} ${isCompleted ? styles.stepBtnActive : ''} ${isCurrent ? styles.stepBtnCurrent : ''} ${isExtrapolated ? styles.stepBtnExtra : ''}`}
              onClick={() => handleStepTap(rungIdx)}
              whileTap={{ scale: 0.93 }}
              layout
            >
              <span className={styles.stepValue}>{rungVal}</span>
            </motion.button>
          );
        })}
      </div>

      {/* Partial climb into the next rung — same checklist as AMRAP rounds */}
      <PartialRoundChecklist
        rows={partialRows}
        checkedNames={checkedNames}
        onToggle={togglePartial}
        legacyReps={legacyReps}
        title={`Into the ${nextRungVal}s — which moves did you finish?`}
      />
    </div>
  );
}
