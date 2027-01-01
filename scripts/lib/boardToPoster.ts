import type { Exercise, MovementTotal, ParsedWorkout, WorkoutFormat } from '../../src/types';
import type { StoryExerciseResult } from '../../src/components/logging/story/types';
import type { PosterRow } from '../../src/components/celebration/faces/HandwrittenFace/posterData';
import { buildSavedWorkoutTotals, buildWorkoutDocument, sessionPartnerScope } from '../../src/services/savedWorkout';
import { ATHLETE, logAsWritten } from './asWritten';
import { buildPosterSnapshot } from './posterSnapshot';

/**
 * A board, end to end, in words a person can read: what the app SAVES for an athlete who did it as
 * written, then what its POSTER prints.
 *
 * The corpus checked totals only. On 2026-11-25 "Deadlift 5 sets [5-4-3-2-2], 3 × front raises in
 * between" was saved as five separate deadlift movements and postered as five "2 Deadlift" rows —
 * with every total right, so every check passed. A shape is only pinned when it is written down.
 */

const join = (parts: (string | number | undefined | null | false)[]): string =>
  parts.filter((p) => p !== undefined && p !== null && p !== false && p !== '').join(' · ');

const list = (values: (number | undefined)[]): string | undefined =>
  values.some((v) => v != null) ? values.map((v) => v ?? '–').join('-') : undefined;

function savedPart(exercise: Exercise, breakdown: MovementTotal[], index: number): string[] {
  const lines = [`  part ${index + 1} · ${exercise.name} · ${exercise.loggingMode ?? exercise.type}`];
  const sets = exercise.sets ?? [];
  if (sets.length > 0) {
    lines.push(`    ${join([
      `sets ${sets.length}`,
      list(sets.map((s) => s.targetReps)) && `target ${list(sets.map((s) => s.targetReps))}`,
      list(sets.map((s) => s.actualReps)) && `did ${list(sets.map((s) => s.actualReps))}`,
      list(sets.map((s) => s.weight)) && `kg ${list(sets.map((s) => s.weight))}`,
    ])}`);
  }
  const sections = exercise.sections?.length ? exercise.sections : [{ movements: exercise.movements ?? [] }];
  for (const section of sections) {
    const head = 'sectionType' in section
      ? join([section.sectionType, section.rounds != null && `×${section.rounds}`, section.label])
      : undefined;
    if (head) lines.push(`    [${head}]`);
    for (const m of section.movements ?? []) {
      lines.push(`    - ${join([
        m.repsDisplay ?? m.reps ?? (m.distance ? `${m.distance}${m.unit ?? 'm'}` : undefined) ?? (m.calories ? `${m.calories} cal` : undefined),
        m.name,
        m.loggedWeights?.length ? `lifted ${m.loggedWeights.join('→')}` : undefined,
      ])}`);
    }
  }
  for (const t of breakdown.filter((row) => row.exerciseIndex === index)) {
    lines.push(`    total: ${join([
      t.name,
      t.totalReps ? `${t.totalReps} reps` : undefined,
      t.totalDistance ? `${t.totalDistance} m` : undefined,
      t.totalCalories ? `${t.totalCalories} cal` : undefined,
      load(t),
    ])}`);
  }
  return lines;
}

/** The load as the breakdown holds it; a distance row's `unit` is its distance unit, not the load's. */
function load(t: MovementTotal): string | undefined {
  const unit = t.unit === 'kg' || t.unit === 'lb' ? ` ${t.unit}` : '';
  if (t.weightProgression?.length) return `@ ${t.weightProgression.join('→')}${unit}`;
  return t.weight ? `@ ${t.weight}${unit}` : undefined;
}

function posterLine(row: PosterRow): string {
  if (row.kind === 'block') return `    [${join([row.repeat != null && `${row.repeat}×`, row.label, row.cap])}]`;
  return `    ${join([row.did == null ? row.rx : `${row.rx} ✓ ${row.did}`, row.load, row.mine && `mine ${row.mine}`, row.team && `team ${row.team}`, row.total])}`;
}

export function describeBoardToPoster(parsed: ParsedWorkout, results: StoryExerciseResult[] = logAsWritten(parsed)): string[] {
  const scope = sessionPartnerScope(parsed);
  const totals = buildSavedWorkoutTotals(parsed, results, scope.partnerFactor, ATHLETE.sex);
  const doc = buildWorkoutDocument(parsed, totals, scope, { userId: 'corpus', date: new Date('2026-11-26') });
  const { snapshot } = buildPosterSnapshot({
    title: doc.title,
    exercises: doc.exercises,
    workloadBreakdown: doc.workloadBreakdown,
    rawText: doc.rawText ?? undefined,
    format: (doc.format ?? undefined) as WorkoutFormat | undefined,
    timeCap: doc.timeCap ?? undefined,
    teamSize: doc.teamSize,
    partnerWorkout: doc.partnerWorkout,
  });

  const lines = ['  SAVED'];
  doc.exercises.forEach((exercise, index) => lines.push(...savedPart(exercise, doc.workloadBreakdown.movements, index)));
  lines.push('  POSTER');
  const pages = snapshot.posterRows.reward ? [snapshot.posterRows.reward] : snapshot.posterRows.pages;
  pages.forEach((rows, index) => {
    const hero = snapshot.pageHeroes?.[index] ?? `${snapshot.resultValue} ${snapshot.resultLabel}`;
    lines.push(`  page ${index + 1} · ${snapshot.pageTypes[index] ?? ''} · hero ${hero}`);
    const scheme = snapshot.pageRepsSchemes[snapshot.posterRows.reward ? 0 : index];
    if (scheme) lines.push(`    (reps line: ${scheme})`);
    rows.forEach((row) => lines.push(posterLine(row)));
  });
  return lines;
}
