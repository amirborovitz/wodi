import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import type { StoryExerciseResult } from './types';
import { PartialRoundChecklist } from './PartialRoundChecklist';
import { buildPartialRows } from './partialRoundRows';
import { StepperInput } from './StepperInput';
import { pluralizeMovementLabel } from '../../../utils/movementPlural';
import styles from './ScoreInputs.module.css';

function selectAllInput(target: HTMLInputElement) {
  requestAnimationFrame(() => {
    target.focus();
    target.setSelectionRange(0, target.value.length);
  });
}

// ═══════════════════════════════════════════════════════════════════
// ScoreTimeInput — mm:ss completion time
// ═══════════════════════════════════════════════════════════════════

interface ScoreTimeInputProps {
  result: StoryExerciseResult;
  onChange: (patch: Partial<StoryExerciseResult>) => void;
  /**
   * Pin the clock to the top of the scrolling body.
   *
   * On a board that reads its whole prescription back in order, seven movement rows push the
   * clock off screen — and the clock IS the log on a for-time piece. Everything below it is
   * optional; the athlete could scroll past all of it to "Done for today" without once seeing
   * the number they came to enter.
   */
  docked?: boolean;
}

export function ScoreTimeInput({ result, onChange, docked = false }: ScoreTimeInputProps) {
  const totalSeconds = result.timeSeconds ?? 0;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const minRef = useRef<HTMLInputElement>(null);
  const secRef = useRef<HTMLInputElement>(null);
  const activeFieldRef = useRef<'minutes' | 'seconds' | null>(null);
  const [minuteText, setMinuteText] = useState(() => (totalSeconds > 0 ? String(minutes) : ''));
  const [secondText, setSecondText] = useState(() => (totalSeconds > 0 ? String(seconds).padStart(2, '0') : ''));

  const setTime = useCallback((m: number, s: number) => {
    const nextMinutes = Math.max(0, m);
    const nextSeconds = Math.max(0, Math.min(59, s));
    const clamped = nextMinutes * 60 + nextSeconds;
    onChange({ timeSeconds: clamped });
  }, [onChange]);

  useEffect(() => {
    if (activeFieldRef.current) return;
    setMinuteText(totalSeconds > 0 ? String(minutes) : '');
    setSecondText(totalSeconds > 0 ? String(seconds).padStart(2, '0') : '');
  }, [totalSeconds, minutes, seconds]);

  const normalizeTimeFields = useCallback((currentMins: string, currentSecs: string) => {
    const parsedMinutes = parseInt(currentMins.replace(/\D/g, '') || '0', 10) || 0;
    const parsedSeconds = Math.min(59, parseInt(currentSecs.replace(/\D/g, '') || '0', 10) || 0);
    const hasAnyTime = parsedMinutes > 0 || parsedSeconds > 0;
    setMinuteText(hasAnyTime ? String(parsedMinutes).padStart(2, '0') : '');
    setSecondText(hasAnyTime ? String(parsedSeconds).padStart(2, '0') : '');
  }, []);

  const handleMinutesChange = useCallback((value: string) => {
    const digits = value.replace(/\D/g, '');
    const nextMinuteText = digits.slice(0, 2);
    setMinuteText(nextMinuteText);
    setTime(parseInt(nextMinuteText || '0', 10) || 0, parseInt(secondText.replace(/\D/g, '') || '0', 10) || 0);
    if (nextMinuteText.length === 2) {
      secRef.current?.focus();
    }
  }, [secondText, setTime]);

  const handleSecondsChange = useCallback((value: string) => {
    const digits = value.replace(/\D/g, '');
    const nextSecondText = digits.slice(0, 2);
    setSecondText(nextSecondText);
    setTime(
      parseInt(minuteText.replace(/\D/g, '') || '0', 10) || 0,
      Math.min(59, parseInt(nextSecondText || '0', 10) || 0),
    );
  }, [minuteText, setTime]);

  return (
    <div className={`${styles.center} ${docked ? styles.scoreDock : ''}`}>
      <div className={styles.timeDisplay}>
        <div className={styles.timeDrum}>
          <input
            ref={minRef}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            className={styles.timeDrumInput}
            value={minuteText}
            placeholder="00"
            onFocus={(e) => {
              activeFieldRef.current = 'minutes';
              selectAllInput(e.currentTarget);
            }}
            onPointerUp={(e) => selectAllInput(e.currentTarget)}
            onChange={(e) => handleMinutesChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                secRef.current?.focus();
              }
            }}
            onBlur={(e) => {
              activeFieldRef.current = null;
              normalizeTimeFields(e.currentTarget.value, secondText);
            }}
          />
          <span className={styles.timeDrumLabel}>min</span>
        </div>

        <span className={styles.timeSeparator}>:</span>

        <div className={styles.timeDrum}>
          <input
            ref={secRef}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            className={styles.timeDrumInput}
            value={secondText}
            placeholder="00"
            onFocus={(e) => {
              activeFieldRef.current = 'seconds';
              selectAllInput(e.currentTarget);
            }}
            onPointerUp={(e) => selectAllInput(e.currentTarget)}
            onChange={(e) => handleSecondsChange(e.target.value)}
            onBlur={(e) => {
              activeFieldRef.current = null;
              normalizeTimeFields(minuteText, e.currentTarget.value);
            }}
          />
          <span className={styles.timeDrumLabel}>sec</span>
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════
// ScoreRoundsInput — big tap counter + partial-round checklist
// ═══════════════════════════════════════════════════════════════════

interface ScoreRoundsInputProps {
  result: StoryExerciseResult;
  onChange: (patch: Partial<StoryExerciseResult>) => void;
}

function formatRoundsDisplay(rounds: number): string {
  const intPart = Math.floor(rounds);
  // Legacy results may carry fractional rounds from the old ½-round toggle.
  if (rounds % 1 !== 0) return intPart === 0 ? '½' : `${intPart}½`;
  return `${intPart}`;
}

// ─── Partial-round checklist ─────────────────────────────────────
// Instead of a raw "extra reps" number, the athlete checks off which
// movements they finished in the incomplete round — in any order.
// partialMovements (names, in round order) is what the save pipeline
// consumes (+1 effective round per checked movement); partialReps is
// the derived rep count shown on pills and stored on the set. The pill +
// checklist UI is the shared PartialRoundChecklist; this file just builds
// the rows from the AMRAP's per-round movements (buildPartialRows, shared
// with the chat's "how far into the next round?").

function PartialRoundControl({ result, onChange }: ScoreRoundsInputProps) {
  const rows = useMemo(() => buildPartialRows(result.movementResults), [result.movementResults]);
  const checkedNames = result.partialMovements ?? [];

  const toggleMovement = useCallback((name: string) => {
    const next = new Set(result.partialMovements ?? []);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    const nextRows = rows.filter(row => next.has(row.name));
    onChange({
      partialMovements: nextRows.length > 0 ? nextRows.map(row => row.name) : undefined,
      partialReps: nextRows.length > 0 ? nextRows.reduce((sum, row) => sum + row.reps, 0) : undefined,
    });
  }, [result.partialMovements, rows, onChange]);

  // Restored legacy results carry partialReps without movement names — still show as set.
  const legacyReps = checkedNames.length === 0 ? (result.partialReps ?? 0) : 0;

  return (
    <PartialRoundChecklist
      rows={rows}
      checkedNames={checkedNames}
      onToggle={toggleMovement}
      legacyReps={legacyReps}
    />
  );
}

interface RoundsTapCounterProps {
  value: number;
  label: string;
  onTap: () => void;
  onAdjust: (delta: number) => void;
}

// Shared tap-to-increment counter UI — used by ScoreRoundsInput (total rounds) and
// RoundsPerIntervalInput (rounds per interval, for round-alternating partner AMRAP-intervals).
function RoundsTapCounter({ value, label, onTap, onAdjust }: RoundsTapCounterProps) {
  return (
    <div className={styles.tapRow}>
      <button
        type="button"
        className={styles.undoBtn}
        onClick={() => onAdjust(-1)}
        aria-label={`Remove one ${label}`}
      >
        −
      </button>

      <motion.div
        className={styles.roundsTapZone}
        onTap={onTap}
        whileTap={{ scale: 0.95 }}
      >
        <AnimatePresence mode="popLayout">
          <motion.span
            key={value}
            className={styles.roundsNumber}
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -20, opacity: 0 }}
            transition={{ duration: 0.12 }}
          >
            {formatRoundsDisplay(value)}
          </motion.span>
        </AnimatePresence>
        <span className={styles.roundsLabel}>{label}</span>

        <AnimatePresence>
          {value > 0 && (
            <motion.div
              key={value}
              className={styles.pulseRing}
              initial={{ scale: 0.8, opacity: 0.6 }}
              animate={{ scale: 1.2, opacity: 0 }}
              transition={{ duration: 0.4 }}
            />
          )}
        </AnimatePresence>
      </motion.div>

      <button
        type="button"
        className={styles.undoBtn}
        onClick={() => onAdjust(1)}
        aria-label={`Add one ${label}`}
      >
        +
      </button>
    </div>
  );
}

export function ScoreRoundsInput({ result, onChange }: ScoreRoundsInputProps) {
  const rounds = result.rounds ?? 0;
  const intPart = Math.floor(rounds);

  const handleTap = useCallback(() => {
    onChange({ rounds: intPart + 1 });
  }, [intPart, onChange]);

  const adjustRounds = useCallback((delta: number) => {
    onChange({ rounds: Math.max(0, intPart + delta) });
  }, [intPart, onChange]);

  // On a piece two people build together, "15" means nothing on its own — and once it is saved,
  // nothing downstream can recover whether it was the pair's or this athlete's. The app logs what
  // YOU did, always; this is where it says so, while the answer still costs a sentence.
  const isShared = result.exercise.partnerWorkout === true;

  return (
    <div className={styles.center}>
      <RoundsTapCounter value={rounds} label="rounds" onTap={handleTap} onAdjust={adjustRounds} />
      {isShared && <p className={styles.scopeNote}>Your rounds — not the team&apos;s</p>}

      {result.kind === 'score_rounds' && (
        <PartialRoundControl result={result} onChange={onChange} />
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════
// RoundsPerIntervalInput — round-alternating partner AMRAP-intervals
// ═══════════════════════════════════════════════════════════════════
// Whoever's "up" for an interval does the FULL prescribed round — there's no meaningful
// per-movement personal share to log (see partnerSplit.ts). The athlete just estimates how many
// full rounds they got through per interval; we convert to the team total rounds (the same
// `result.rounds` field a plain AMRAP writes) so the existing hero/EP/breakdown/poster pipeline
// picks it up unmodified.

interface RoundsPerIntervalInputProps {
  result: StoryExerciseResult;
  intervalCount: number;
  onChange: (patch: Partial<StoryExerciseResult>) => void;
}

// ═══════════════════════════════════════════════════════════════════
// OpenRepsPerIntervalInput — the block's open count, one rough number a round
// ═══════════════════════════════════════════════════════════════════
// For a board that prescribes its rounds and leaves one movement open: "[1:00 AMRAP / 1:00 REST]
// x5 — 7 Deadlift, 7 Front Squat, max Box Jump". The jumps are the only number the athlete
// brings, and nobody counts them precisely while racing a clock. So it is ONE number — roughly
// how many each round — never a box per round: asking for every round tells the athlete we
// want accuracy we don't need (owner, 2026-11-29). The app multiplies; the "~" on the total says
// it's an estimate.

/** One round's count as the athlete would say it: the rounded average of what's stored. */
export function roughCountPerRound(stored: readonly number[] | undefined): number | undefined {
  if (!stored || !stored.some((v) => v > 0)) return undefined;
  return Math.round(stored.reduce((sum, v) => sum + Math.max(0, v), 0) / stored.length);
}

/** One round's count, written to every round — the fields the save, poster and EP read. */
export function fillRounds(perRound: number, windows: number): Pick<StoryExerciseResult, 'maxRepsPerInterval' | 'maxReps'> {
  const value = Math.max(0, Math.min(999, Math.round(perRound)));
  const count = windows > 0 ? windows : 1;
  return {
    maxRepsPerInterval: Array.from({ length: count }, () => value),
    maxReps: value > 0 ? value * count : undefined,
  };
}

interface OpenRepsPerIntervalInputProps {
  result: StoryExerciseResult;
  /** The open movement's name, for the prompt — "burpees over the bar", not "reps". */
  movementName: string;
  intervals: number;
  /** This athlete's last count on the movement, shown as the placeholder. */
  seed?: number;
  onChange: (patch: Partial<StoryExerciseResult>) => void;
}

export function OpenRepsPerIntervalInput({
  result,
  movementName,
  intervals,
  seed,
  onChange,
}: OpenRepsPerIntervalInputProps) {
  const windowCount = intervals > 0 ? intervals : 1;
  const perRound = roughCountPerRound(result.maxRepsPerInterval);
  const what = pluralizeMovementLabel(movementName).toLowerCase();

  return (
    <div className={styles.center}>
      <div className={styles.prompt}>
        {windowCount > 1 ? `Roughly how many ${what} each round?` : `How many ${what} did you get?`}
      </div>
      <StepperInput
        value={perRound}
        onChange={(v: number | undefined) => onChange(fillRounds(v ?? 0, windowCount))}
        step={1}
        min={0}
        max={999}
        placeholder={seed ? String(seed) : '0'}
        unit={windowCount > 1 ? 'per round' : undefined}
        size="arcade"
        emphasis="hero"
      />
      {windowCount > 1 && perRound != null && perRound > 0 && (
        <div className={styles.windowTotal}>
          ~{perRound * windowCount} total
        </div>
      )}
    </div>
  );
}

export function RoundsPerIntervalInput({ result, intervalCount, onChange }: RoundsPerIntervalInputProps) {
  const safeIntervalCount = intervalCount > 0 ? intervalCount : 1;
  const perInterval = Math.round((result.rounds ?? 0) / safeIntervalCount);

  const setPerInterval = useCallback((next: number) => {
    onChange({ rounds: Math.max(0, next) * safeIntervalCount });
  }, [onChange, safeIntervalCount]);

  const handleTap = useCallback(() => setPerInterval(perInterval + 1), [perInterval, setPerInterval]);
  const adjustPerInterval = useCallback((delta: number) => setPerInterval(perInterval + delta), [perInterval, setPerInterval]);

  return (
    <div className={styles.center}>
      <div className={styles.prompt}>
        Approximately how many rounds did you complete per interval?
      </div>
      <RoundsTapCounter
        value={perInterval}
        label="per interval"
        onTap={handleTap}
        onAdjust={adjustPerInterval}
      />
    </div>
  );
}
