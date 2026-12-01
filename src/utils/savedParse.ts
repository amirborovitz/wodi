import type { PlannedWorkout } from '../types';

/**
 * The saved parse can't be asked from, so the board is read again from its text:
 * - the crash-path fallback frozen at save time — a 'free' part with no movements (AI-chosen
 *   'free' parts always list their movements);
 * - a reading from before the AI decided the questions — a part with no `asks`. The chat asks only
 *   what the AI asks, so such a part would be saved without a single question.
 */
export function savedParseNeedsReading(planned: PlannedWorkout): boolean {
  return planned.parsedWorkout?.exercises.some((e) => (e.loggingMode === 'free' && !e.movements?.length) || e.asks == null) ?? false;
}
