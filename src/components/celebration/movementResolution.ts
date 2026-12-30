import type { Exercise, ParsedMovement, MovementTotal } from '../../types';
import { sameMovementName, stripMovementRolePrefix } from '../../utils/movementNameMatch';
import { getAlternativeType } from '../../data/exerciseDefinitions';
import { movementLoadUnit } from '../../utils/loadUnits';

// ─── Prescription ↔ logged-breakdown resolution ────────────────────────────────
//
// The board's prescription (exercise.sections / movements) and the athlete's logged
// reality (workload breakdown MovementTotal[], which carries substitutions via
// name + originalMovement + wasSubstituted) are joined HERE, once — never inside a
// layout builder. Any renderer that formats prescribed movements must consume this
// module's output, so a new poster path can't silently show Rx data the athlete
// didn't do. See memory: feedback_poster_movement_data_source.

/**
 * The board line a prescribed movement IS. A saved swap renames the movement to what was done
 * ("Echo Bike") and keeps the board's own name on `substitution.originalName` ("Run") — and the
 * board's line is the identity: "300m Run" ridden as 900 m on the bike is still the run's line,
 * not a second copy of the board's "18 cal Echo Bike".
 */
export function boardLineName(movement: ParsedMovement): string {
  return movement.substitution?.originalName || movement.name;
}

/** The board line a breakdown entry was logged against — its original when it is a swap. */
export function boardLineOfTotal(total: MovementTotal): string {
  return total.originalMovement || total.name;
}

/**
 * Every movement name a part prescribes, from BOTH sections and the flat list — either may
 * carry a name the other renamed (a section's "Twin Kettlebells Clean and Jerk" against the
 * flat list's "Clean + Jerk"). Scoping has to recognise both spellings or the breakdown entry
 * matches neither and the movement silently drops off that part's poster.
 */
export function prescribedMovementNames(target: Exercise[]): Set<string> {
  const names = new Set<string>();
  for (const ex of target) {
    names.add(ex.name.toLowerCase());
    const prescribed = [
      ...(ex.sections?.flatMap((section) => section.movements ?? []) ?? []),
      ...(ex.movements ?? []),
    ];
    for (const m of prescribed) names.add(m.name.toLowerCase());
  }
  return names;
}

/**
 * The athlete took an option the BOARD itself offered ("4 Bar Muscle-up / 8 Chest to Bar Pull-up"),
 * rather than swapping in a movement of their own.
 *
 * Both sides were prescribed, at the coach's own counts, so doing one of them is simply doing the
 * workout — not scaling out of it. Read from the prescription every time rather than stamped at
 * save, so workouts logged before this distinction existed read correctly too.
 */
export function isBoardOfferedChoice(
  alternative: { name: string } | null | undefined,
  loggedName: string | undefined,
): boolean {
  // Names are compared as movement TOKENS, never raw strings: the board's "Chest to Bar Pull-up"
  // and the logged "Chest-to-Bar Pull-ups" are one movement, and an exact compare misses it —
  // which is precisely the row that was wearing a swap chip it hadn't earned.
  return sameMovementName(alternative?.name, loggedName);
}

/**
 * The movement the board wrote, when this entry is a substitute for it — read from the SAME
 * joined entry every renderer already uses, so a poster can never disagree with the workload
 * breakdown about what was performed.
 *
 * An entry flagged as substituted but carrying no original name has nothing worth showing, so
 * it reads as no swap at all rather than as an arrow pointing at a blank.
 */
export function substitutedFromName(
  total: MovementTotal | undefined,
  /** The board's offered option for this movement, when the prescription states one. */
  prescribedAlternative?: { name: string } | null,
): string | undefined {
  if (!total?.wasSubstituted) return undefined;
  // Nothing to say "from" when the board wrote both movements — the athlete picked one of the two
  // things they were told to do. The link stays stored (`originalMovement` is how the breakdown
  // joins back to the prescription); it just isn't a story worth telling on the poster. A swap the
  // athlete made on their own — an Echo Bike where the board wrote a run — still shows its origin.
  if (isBoardOfferedChoice(prescribedAlternative, total.name)) return undefined;
  const from = stripMovementRolePrefix(total.originalMovement ?? '').trim();
  // The same movement in another amount is no swap: the number on the line already says it.
  if (!from || sameMovementName(from, total.name)) return undefined;
  return from;
}

/**
 * The board's movement when the athlete did an EASIER one: the poster tags it SCALED and says the
 * board's line under it (owner's design, 30 Dec 2026). True of the board's own easier option too
 * ("50 DU / 80 singles") — but only when the movement table knows it is easier, never because the
 * board wrote it second: "Row / Bike" are equals. Everything else stays a plain swap.
 */
export function scaledFromName(
  total: MovementTotal | undefined,
  prescribedAlternative?: { name: string } | null,
  substitution?: ParsedMovement['substitution'],
): string | undefined {
  if (!total?.wasSubstituted) return undefined;
  const from = stripMovementRolePrefix(total.originalMovement ?? '').trim();
  if (!from || sameMovementName(from, total.name)) return undefined;
  const known = getAlternativeType(from, total.name)
    ?? (isBoardOfferedChoice(prescribedAlternative, total.name) ? undefined : total.substitutionType ?? substitution?.substitutionType);
  return known === 'easier' ? from : undefined;
}

/** Breakdown entries whose name (or pre-substitution original) is one of `names`. */
export function movementsMatchingNames(all: MovementTotal[], names: Set<string>): MovementTotal[] {
  return all.filter((m) =>
    names.has(m.name.toLowerCase())
    || (m.originalMovement != null && names.has(m.originalMovement.toLowerCase())),
  );
}

/**
 * THE part→breakdown scope. `indices` are the parts' positions in the saved workout's
 * `exercises[]`, which is what the breakdown builders stamp as `MovementTotal.exerciseIndex`.
 *
 * The index is the only thing that can separate one lift done in two parts — "1 front squat"
 * inside the strength complex and "8 front squats" in the metcon are the same NAME, so a
 * name-scoped page pulled in its sibling's reps and printed them as its own ("48 TOTAL" on a
 * metcon that did 40). Where the index is present it is authoritative and answers alone;
 * matching the name too would only re-admit the sibling.
 *
 * Docs saved before stamping existed carry no index, so those entries still scope by name —
 * old posters keep rendering exactly as they did, merged totals and all.
 */
export function movementsForParts(
  all: MovementTotal[],
  parts: Exercise[],
  indices: readonly number[],
): MovementTotal[] {
  const scope = new Set(indices);
  const names = prescribedMovementNames(parts);
  return all.filter((m) => (
    m.exerciseIndex != null
      ? scope.has(m.exerciseIndex)
      : names.has(m.name.toLowerCase())
        || (m.originalMovement != null && names.has(m.originalMovement.toLowerCase()))
  ));
}

/**
 * THE canonical prescription→breakdown join: matches a prescribed movement name against
 * a logged entry's current name OR its pre-substitution original. Optionally scoped to
 * one exercise of a multi-part workout first, falling back to a global match for docs
 * saved before exerciseIndex stamping existed.
 */
export function findMovementTotal(
  movements: MovementTotal[],
  movName: string,
  exerciseIndex?: number,
): MovementTotal | undefined {
  const lower = movName.toLowerCase();
  const inScope = exerciseIndex !== undefined
    ? movements.filter((m) => m.exerciseIndex === exerciseIndex)
    : [];
  // The entry logged against THIS board line first: when a swap lands on a movement the board
  // already has, two entries share the done name and only the line tells them apart. The loose
  // match (done name or original) stays for the ordinary case, where they never collide.
  const ownLine = (m: MovementTotal): boolean => boardLineOfTotal(m).toLowerCase() === lower;
  const loose = (m: MovementTotal): boolean =>
    m.name.toLowerCase() === lower || m.originalMovement?.toLowerCase() === lower;
  return inScope.find(ownLine) ?? inScope.find(loose)
    ?? movements.find(ownLine) ?? movements.find(loose);
}

/**
 * What the athlete loaded on ONE movement occurrence, as the list of weights they moved through.
 *
 * The poster has always shown builds ("45→55kg") by reading `MovementTotal.weightProgression` —
 * but the breakdown is a TOTALS table keyed by movement NAME, so a piece that repeats a lift
 * ("4 sets: 2 C&J, Into: 4 sets: 1 C&J") holds one merged entry for both blocks and no
 * per-occurrence answer can be recovered from it. This resolves the occurrence instead, and is
 * the ONLY place that decides which source may speak:
 *
 *  1. `loggedWeights` — written per occurrence at save under the logging's own ::index key.
 *     Always right when present, whether the athlete held one weight or climbed.
 *  2. `twin` — the SAME occurrence as recorded on the exercise's other movement list. An exercise
 *     carries its movements twice (flat `movements[]` and inside `sections[]`), and older saves
 *     keyed the section list by bare name — giving every block of a repeated lift the first
 *     block's weight while the flat list held each block's own. Reading the twin recovers those
 *     docs. Callers pair by position and must confirm the pairing (same name, same reps) first;
 *     an unconfirmed twin is not passed.
 *  3. the breakdown entry, but ONLY when this movement occurs once in the piece — then its
 *     totals are wholly this occurrence's, so its progression IS this occurrence's build. This
 *     is the path that made single-lift and distinct-name blocks work before `loggedWeights`,
 *     and it keeps docs saved before it rendering exactly as they did.
 *  4. `rxWeights` — a single figure, and only because saves before (1) baked the logged weight
 *     into it. Never a build; a lone number is all this source can honestly carry.
 */
export function resolveOccurrenceLoad(
  movement: ParsedMovement,
  breakdown: MovementTotal[],
  occurrencesInPiece: number,
  twin?: ParsedMovement,
): { weights: number[]; unit: 'kg' | 'lb'; implementCount: number } | undefined {
  const logged = findMovementTotal(breakdown, movement.name);
  const unit: 'kg' | 'lb' = logged?.unit === 'lb' || movementLoadUnit(movement) === 'lb' ? 'lb' : 'kg';
  const implementCount = movement.implementCount && movement.implementCount > 1 ? movement.implementCount : 1;

  if (movement.loggedWeights?.length) {
    return { weights: movement.loggedWeights, unit, implementCount };
  }

  if (twin?.loggedWeights?.length) {
    return { weights: twin.loggedWeights, unit, implementCount };
  }

  if (occurrencesInPiece > 1) {
    // A repeated lift: the breakdown holds one merged entry for every block of it, so only a
    // per-occurrence record may answer. The twin's Rx slot is one such record on older docs.
    const twinRx = twin?.rxWeights?.male || twin?.rxWeights?.female;
    if (twinRx) return { weights: [twinRx], unit, implementCount };
  }

  if (occurrencesInPiece === 1 && logged) {
    // Breakdown weight is the effective load (per-implement × implementCount, for volume) while
    // progressions are stored per-implement already — so only the single-weight branch divides.
    if (logged.weightProgression?.length) return { weights: logged.weightProgression, unit, implementCount };
    if ((logged.weight ?? 0) > 0) {
      const perImplement = implementCount > 1
        ? Math.round((logged.weight! / implementCount) * 10) / 10
        : logged.weight!;
      return { weights: [perImplement], unit, implementCount };
    }
  }

  const rx = movement.rxWeights?.male || movement.rxWeights?.female;
  return rx ? { weights: [rx], unit, implementCount } : undefined;
}

/**
 * The weights ONE implement carried across a breakdown entry's sets. The entry's `weight` is the
 * effective load (both dumbbells, for volume) while its progression is already per implement —
 * so only the single-weight branch divides. Empty when the entry carries no load.
 */
export function breakdownPerImplementWeights(total: MovementTotal): number[] {
  if (total.weightProgression?.length) return total.weightProgression;
  const pair = Math.max(1, total.implementCount ?? 1);
  return (total.weight ?? 0) > 0 ? [Math.round(((total.weight ?? 0) / pair) * 10) / 10] : [];
}

/**
 * THE top set: the heaviest load an exercise put on the bar, and which lift it belonged to.
 * One definition, so the hero number and the rows beneath it cannot disagree.
 *
 * Reads all three places a load can be recorded — the breakdown entries, the athlete's
 * per-occurrence `loggedWeights`, and the completed sets. The occurrence pass is what makes a
 * repeated lift honest: a piece whose blocks share a name ("4 sets: 2 C&J, Into: 4 sets: 1 C&J")
 * has ONE merged breakdown entry holding just one block's build, and its completed sets stop
 * there too — so a peak taken without the occurrences reports 50 under a row that reads
 * "50-65kg". Ties keep the earliest source's lift name, so a piece whose blocks are distinct
 * still names the lift the peak actually belongs to.
 */
export interface PeakLoad {
  /** ONE implement's weight — what the athlete typed and what the poster prints. */
  weight: number;
  /** 2 = a pair, one in each hand: the load actually moved is weight × 2. */
  implementCount: number;
  movementName?: string;
}

export function getExercisePeakLoad(
  exercise: Pick<Exercise, 'sets' | 'sections' | 'movements' | 'name'>,
  breakdown: MovementTotal[],
): PeakLoad | null {
  const occurrenceMovements = exercise.sections?.length
    ? exercise.sections.flatMap((section) => section.movements ?? [])
    : (exercise.movements ?? []);
  const occurrences = new Map<string, number>();
  for (const mov of occurrenceMovements) {
    const key = mov.name.toLowerCase();
    occurrences.set(key, (occurrences.get(key) ?? 0) + 1);
  }

  // Every candidate in ONE unit: per implement, with its implement count beside it. The sources
  // disagree on their own — the breakdown's `weight` is both dumbbells, its progression and the
  // logged weights are one — and comparing them raw made a 2×35kg bench's top set "70kg".
  const candidates: PeakLoad[] = [
    ...breakdown.flatMap((movement) => {
      const pair = Math.max(1, movement.implementCount ?? 1);
      return breakdownPerImplementWeights(movement)
        .map((weight) => ({ weight, implementCount: pair, movementName: movement.name }));
    }),
    ...occurrenceMovements.flatMap((mov) => {
      const load = resolveOccurrenceLoad(mov, breakdown, occurrences.get(mov.name.toLowerCase()) ?? 1);
      return (load?.weights ?? []).map((weight) => ({
        weight, implementCount: load?.implementCount ?? 1, movementName: mov.name,
      }));
    }),
    ...(exercise.sets ?? [])
      .filter((set) => set.completed && (set.weight ?? 0) > 0)
      .map((set) => ({ weight: set.weight ?? 0, implementCount: 1, movementName: undefined })),
  ];

  // The heaviest LOAD MOVED wins — a pair of 35s outranks a 60kg bar, as it did before — and it
  // is reported per implement, the way every other line on the poster states it.
  let best: PeakLoad | null = null;
  for (const candidate of candidates) {
    const moved = candidate.weight * candidate.implementCount;
    if (candidate.weight > 0 && moved > (best ? best.weight * best.implementCount : 0)) best = candidate;
  }
  return best;
}

/** A top set as the hero prints it: "2×35" for a pair, "80" for a bar. */
export function formatPeakLoadValue(peak: PeakLoad): string {
  return peak.implementCount > 1 ? `${peak.implementCount}×${peak.weight}` : `${peak.weight}`;
}

export interface ResolvedPrescribedMovement {
  /** The movement as the athlete performed it — substituted name and, when they can be
   * attributed truthfully, per-round quantities derived from the logged totals. */
  movement: ParsedMovement;
  /** Logged breakdown entry backing a substitution, ONLY when its totals belong wholly to
   * the section being rendered (safe to display as this row's exact total). */
  logged?: MovementTotal;
  /** Whether a swap was applied — read this, never a before/after name comparison. The saved
   * prescription may ALREADY carry the substituted name (the logging sheet writes the swap
   * back into `sections[]`), so comparing names reports "no swap" on exactly the docs that
   * were substituted, and the quantity the resolver returned then goes unscaled. */
  substituted: boolean;
}

/**
 * Read the saved substitution, never apply a conversion in the poster.
 * Each current saved occurrence carries its final quantities. Older documents without
 * that record can still name the substitute, but aggregate totals cannot reconstruct it.
 */
export function createSubstitutionResolver(
  exercise: Exercise,
  breakdown: MovementTotal[],
): (prescribed: ParsedMovement, sectionRounds: number) => ResolvedPrescribedMovement {
  const repeatsByName = new Map<string, number>();
  const distancesByName = new Map<string, Set<number>>();
  for (const section of exercise.sections ?? []) {
    const repeats = section.sectionType === 'rounds' ? (section.rounds ?? 1) : 1;
    for (const mov of section.movements ?? []) {
      const key = mov.name.toLowerCase();
      repeatsByName.set(key, (repeatsByName.get(key) ?? 0) + repeats);
      if (mov.distance != null) {
        const distances = distancesByName.get(key) ?? new Set<number>();
        distances.add(mov.distance);
        distancesByName.set(key, distances);
      }
    }
  }

  return (prescribed: ParsedMovement, sectionRounds: number): ResolvedPrescribedMovement => {
    const actual = findMovementTotal(breakdown, prescribed.name);
    if (!actual?.wasSubstituted) return { movement: prescribed, substituted: false };

    const rounds = Math.max(sectionRounds, 1);
    const ownsAllRounds = (repeatsByName.get(prescribed.name.toLowerCase()) ?? rounds) === rounds;
    // Current saves keep the athlete's final quantity on each occurrence. For older
    // substitutions with no occurrence record, retain the name but do not invent quantities.
    const saved = prescribed.substitution != null;
    // A legacy per-trip value is already logged, not a conversion. It may be shared only
    // when the source occurrences all had the same distance; a ladder cannot reuse it.
    const uniformDistance = distancesByName.get(prescribed.name.toLowerCase())?.size === 1;

    return {
      substituted: true,
      logged: ownsAllRounds ? actual : undefined,
      movement: {
        ...prescribed,
        name: actual.name,
        alternative: undefined, // the OR choice was made — don't re-render the option
        reps: saved ? prescribed.reps || undefined : undefined,
        distance: saved ? prescribed.distance : uniformDistance ? actual.distancePerRep : undefined,
        // A logged per-trip figure is metres; the board's own number keeps the board's unit.
        ...(!saved && uniformDistance && actual.distancePerRep != null ? { unit: 'm' as const } : {}),
        calories: saved ? prescribed.calories || undefined : undefined,
        rxWeights: undefined,
      },
    };
  };
}
