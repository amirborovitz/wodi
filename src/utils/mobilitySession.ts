import type { Exercise } from '../types';

/**
 * Work that cares for the body rather than trains it — yoga, mobility, stretching — by the AI's own
 * word for the part. Beside training it is a warm-up or a cool-down; when it is all there is, the
 * session itself is mobility: nobody raced it, and its minutes are gentle ones.
 */
export function isBodyCarePart(exercise: Pick<Exercise, 'partKind'> | undefined): boolean {
  return exercise?.partKind === 'warmup' || exercise?.partKind === 'cooldown';
}

export function isMobilitySession(exercises: readonly Pick<Exercise, 'partKind'>[] | undefined): boolean {
  return exercises != null && exercises.length > 0 && exercises.every(isBodyCarePart);
}
