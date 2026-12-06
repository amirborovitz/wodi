import { useState } from 'react';
import { motion } from 'framer-motion';
import { LadderInput } from '../logging/story/LadderInput';
import type { StoryExerciseResult } from '../logging/story/types';
import { ladderAnswer, type ChatChip, type ChatLadder } from './chatQuestions';
import styles from './TellWodiChat.module.css';

interface ChatLadderCardProps {
  ladder: ChatLadder;
  disabled: boolean;
  onAnswer: (chip: ChatChip) => void;
}

/**
 * A ladder's score in the chat, on the form's own level picker: the levels light up to the one
 * tapped, the total counts along, the moves of the next level are ticked under it — then one
 * confirm. Not a second picker: LadderInput is the one the form shows. What the athlete has tapped
 * is the only state here; the answer is ladderAnswer's.
 */
export function ChatLadderCard({ ladder, disabled, onAnswer }: ChatLadderCardProps): React.ReactElement {
  const [result, setResult] = useState<StoryExerciseResult>(() => ({
    ...ladder.result, ladderStep: 0, partialMovements: undefined, partialReps: undefined,
  }));
  const step = result.ladderStep ?? 0;
  const chip = step > 0 ? ladderAnswer(ladder, step, result.partialMovements ?? []) : null;
  return (
    <div className={styles.pick}>
      <LadderInput
        result={result}
        extraRungs={ladder.extraRungs}
        onChange={(patch) => setResult((now) => ({ ...now, ...patch }))}
      />
      <motion.button
        type="button"
        className={styles.confirm}
        whileTap={{ scale: 0.98 }}
        disabled={disabled || chip == null}
        onClick={() => { if (chip) onAnswer(chip); }}
      >
        {chip ? chip.label : 'Tap your last full level'}
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
          <path d="M3 9h12M10 4l5 5-5 5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </motion.button>
    </div>
  );
}
