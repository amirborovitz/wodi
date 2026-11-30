/**
 * The poster a saved workout makes, as data — shared by the poster corpus (saved docs in
 * fixtures/posters) and the board corpus (src/corpusSave.test.ts: every board read, saved and
 * postered). Everything here mirrors useCelebrationData; see each "Mirrors" note.
 */
import {
  abbreviateMovementForPoster,
  buildRewardArtifactSections,
  buildPageArtifactSections,
  computeHeroResult,
  isStrengthPagePart,
  inferTeamSizeFromText,
  inferWorkoutFormatForExercise,
  partFormat,
} from '../../src/components/celebration/helpers';
import { checkRowTotals, sameQuantity } from './rowTotals';
import {
  sectionsToRows,
  buildMineMapFromBreakdown,
  buildMineMapFromStory,
  partnerBlocksSub,
  buildResultLabel,
  buildResultValue,
  buildHeroResultMeta,
  formatPosterStrengthRepsSequence,
  schemeTitleOver,
  withoutTotalsTheHeroStates,
  isGenericTitle,
  posterPageFormat,
  mapFormatToType,
} from '../../src/components/celebration/faces/HandwrittenFace/posterData';
import { hasStructuralCorrection } from '../../src/components/celebration/corrections';
import { isMaxEffortPractice } from '../../src/components/celebration/mainPart';
import { movementsForParts } from '../../src/components/celebration/movementResolution';
import type { Exercise, MovementTotal, WorkoutFormat } from '../../src/types';
import type { ArtifactSection, HeroResult } from '../../src/components/celebration/types';
import type { PosterRow } from '../../src/components/celebration/faces/HandwrittenFace/posterData';

/** A saved workout doc, trimmed to what the poster reads. */
export interface PosterWorkout {
  title?: string;
  exercises: Exercise[];
  workloadBreakdown?: { movements: MovementTotal[] };
  rawText?: string;
  format?: WorkoutFormat;
  // Seconds. Read by the computeHeroResult call below; the interface simply never declared
  // it, which `tsc -b` could not catch because scripts/ is outside both project references.
  timeCap?: number;
  teamSize?: number;
  partnerWorkout?: boolean;
  corrections?: string[];
}

// Mirrors useCelebrationData.carouselPageData: a page's movements are the breakdown entries
// whose name (or pre-substitution original) belongs to this exercise. Scoped off the SAME
// name set the hook uses (sections + flat list) — a mirror that reads fewer names than
// production drops rows the real poster shows, and the harness stops being evidence.
function scopePageMovements(
  exercise: Exercise,
  allMovements: MovementTotal[],
  allExercises: Exercise[],
): MovementTotal[] {
  return movementsForParts(allMovements, [exercise], [allExercises.indexOf(exercise)]);
}

// ─── Invariant: no prescribed movement may silently vanish ──────────────────
//
// Snapshots only pin what a builder DOES render — they are blind to a movement the board
// wrote and the poster never printed, because the missing line is absent from the blessed
// file too. That blind spot is exactly how a bracket-notation ladder swallowed its "200m run
// in between sets": parsed, saved, counted in the breakdown, then dropped by a builder that
// returned one row for the movements it understood and nothing for the rest.
//
// So the corpus asserts totality directly: every movement prescribed on a rendered part must
// be ACCOUNTED FOR somewhere in that part's rendered text. Accounted-for is deliberately
// loose — collapses are legitimate (a complex joins with " + ", a pair alternates into one
// line, a substitution renames) and this check is not trying to pin layout. It only refuses
// to let a movement disappear without trace.
const normalizeForMatch = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]/g, '');

function pageHaystack(sections: ArtifactSection[]): string {
  const parts: string[] = [];
  for (const section of sections) {
    // Deliberately NOT section.title: a part named "EMOM 8 Double Under Practice" would
    // otherwise vouch for a Double Under row that was never rendered. The title names the
    // piece; only rows and the blueprint actually state the work.
    parts.push(section.blueprint ?? '', section.structureNote ?? '');
    for (const row of section.rows ?? []) {
      parts.push(
        row.name ?? '', row.nameWithLoad ?? '', row.mineKey ?? '',
        row.primary ?? '', row.subNote ?? '', row.roundLabel ?? '',
      );
    }
  }
  return normalizeForMatch(parts.join(' '));
}

function findDroppedMovements(
  exercise: Exercise,
  sections: ArtifactSection[],
  movements: MovementTotal[],
): string[] {
  const prescribed = exercise.sections?.length
    ? exercise.sections.flatMap((section) => section.movements || [])
    : (exercise.movements || []);
  if (prescribed.length === 0) return [];

  const haystack = pageHaystack(sections);
  // A whiteboard-verbatim part renders the coach's raw text rather than movement rows; the
  // board's own wording is the render, so name-matching against it proves nothing.
  if (exercise.loggingMode === 'free') return [];

  return prescribed
    .filter((movement) => {
      // The name as written, the name it was SUBSTITUTED for (the row shows the substitute),
      // and the board's stated alternative ("40 DU / 60 singles") all count as accounted for.
      const substitutes = movements
        .filter((total) => normalizeForMatch(total.originalMovement ?? '') === normalizeForMatch(movement.name))
        .map((total) => total.name);
      // The AI sometimes writes the ROLE into the name ("Cash-out: Farmer Carry"). The poster
      // carries that role on the section header (BUY-OUT) and renders the bare movement, so
      // match the stripped name too — the role is relocated, not lost.
      const roleStripped = movement.name.replace(/^\s*(buy[-\s]?in|cash[-\s]?out|buy[-\s]?out)\s*:\s*/i, '');
      // A long name renders in the poster's own short form ("Single Dumbbell Alt Devil Press" →
      // "Single DB Alt Devil Presses"), which is the movement, shortened — not a drop.
      const candidates = [movement.name, roleStripped, abbreviateMovementForPoster(movement.name), movement.alternative?.name, ...substitutes]
        .filter((name): name is string => !!name);
      return !candidates.some((name) => haystack.includes(normalizeForMatch(name)));
    })
    .map((movement) => movement.name);
}


export function buildPosterSnapshot(workout: PosterWorkout): { snapshot: PosterSnapshot; dropped: string[]; totalMismatches: string[] } {
  const { title, rawText, format } = workout;
  // Mirrors useCelebrationData's correction fallback: a structural "AI got it wrong?" flag
  // downgrades every part carrying its own board text to 'free' (whiteboard-verbatim rendering).
  const exercises = hasStructuralCorrection(workout.corrections ?? [])
    ? workout.exercises.map((ex) => (ex.rawText?.trim() ? { ...ex, loggingMode: 'free' as const } : ex))
    : workout.exercises;
  // Mirrors useCelebrationData.sessionTeamSize: AI-set field, else title+rawText inference —
  // suppressed when the doc explicitly says partnerWorkout: false (pair-paced pieces).
  const teamSize = workout.teamSize
    ?? (workout.partnerWorkout === false
      ? undefined
      : inferTeamSizeFromText([title, rawText].filter(Boolean).join('\n')));
  // Mirrors useCelebrationData.activeBreakdown: the stored breakdown, exactly as saved.
  const movements = workout.workloadBreakdown?.movements ?? [];
  const scopedRawText = exercises.length === 1 ? rawText : undefined;
  // Mirrors useCelebrationData: every part gets a poster, accessory blocks included. A one-part
  // session is the whole-workout artifact, and its own format (loggingMode-first) outranks the
  // persisted session format.
  const displayFormat = exercises.length === 1
    ? inferWorkoutFormatForExercise(exercises[0], format)
    : format;
  const reward = exercises.length === 1
    ? buildRewardArtifactSections(exercises, movements, rawText, teamSize, title)
    : null;
  // Mirrors useCelebrationData.carouselPageData: one page per part. Pages stay in board order
  // here: each is a standalone poster, so deck order (orderPosterParts, pinned by its own test)
  // never changes what a page prints.
  const pages = exercises.map((exercise) =>
    buildPageArtifactSections(
      exercise,
      scopePageMovements(exercise, movements, exercises),
      isStrengthPagePart(exercise),
      scopedRawText,
      teamSize,
    ),
  );

  // Poster-row layer: exercises the sectionsToRows/artifactRowToPosterLine/mine-map pipeline the
  // skins actually render. The mine map mirrors posterData.buildMineMap (breakdown base, story
  // overrides); the header context mirrors the poster title/type dedup inputs.
  const durationMinutes = Math.max(
    0,
    ...exercises.flatMap((ex) => ex.sets ?? []).map((s) => ((s.time ?? 0) as number) / 60),
  );
  // Mirrors useCelebrationData.heroResult: every part, with the display format.
  const hero = computeHeroResult(
    exercises,
    displayFormat, 0, 0, durationMinutes, false, movements,
    workout.timeCap, undefined, undefined, teamSize, rawText,
    exercises.map((_, index) => index),
  );
  const mineMapFor = (storyHero: typeof hero): Map<string, string> => new Map([
    ...buildMineMapFromBreakdown(movements),
    ...(storyHero.storyMovements ? buildMineMapFromStory(storyHero.storyMovements) : new Map<string, string>()),
  ]);
  // Mirrors useCelebrationData.perPageHeroResults: a carousel page's mine column reads ITS OWN
  // page hero (posterData.buildPosterWodFromPage), never the session hero spanning every part.
  const pageHeroResults = exercises.length > 1
    ? exercises.map((exercise, index) => {
        const pageMovements = scopePageMovements(exercise, movements, exercises);
        const pageDurationMinutes = Math.max(
          0,
          ...(exercise.sets ?? []).map((s) => (s.time ?? 0) as number).filter((t) => t > 0).map((t) => t / 60),
        );
        const pageVolume = pageMovements.reduce((sum, m) => sum + ((m.weight ?? 0) * (m.totalReps ?? 0)), 0);
        const pageTeamSize = pages[index]?.[0]?.isPartnerConfirmed ? teamSize : undefined;
        return computeHeroResult(
          [exercise], partFormat(exercise, format), pageVolume, 0, pageDurationMinutes, false,
          pageMovements, undefined, undefined, undefined, pageTeamSize,
          `${exercise.name ?? ''}\n${exercise.prescription ?? ''}`,
        );
      })
    : null;
  const pageMineMaps = pageHeroResults?.map(mineMapFor) ?? null;
  // Each page's OWN big number, as value + unit. Only the session hero was pinned before, so a
  // part's poster could read "4 rounds" (its board's set count, heroed under a sibling AMRAP's
  // format) and no fixture saw it.
  const pageHeroes = pageHeroResults?.map((h) => `${h.value} ${h.unit}`) ?? null;
  const mineMap = mineMapFor(hero);
  const rawSectionName = exercises[0]?.name?.toUpperCase() ?? null;
  const headerContext = {
    // The SAME composer the poster builders use: an interval piece titles itself with the app's
    // one scheme notation, not the coach's spelling of it, and the block-header dedup below runs
    // against THAT. Passing the raw name here left the harness deduping a header against a title
    // production never shows.
    title: schemeTitleOver(exercises[0], rawSectionName, reward ?? pages[0] ?? []).schemeTitle ?? rawSectionName,
    type: (displayFormat ?? 'wod').replace('_', ' ').toUpperCase(),
    // Mirror the poster's format badge (buildFormatLine's dominant path is heroResult.formatLine)
    // so the format-badge dedup — e.g. suppressing a redundant "8 ROUNDS FOR TIME" block header
    // under an "8 ROUNDS" badge — is actually exercised here instead of stubbed away.
    format: hero.formatLine ? hero.formatLine.toUpperCase() : '',
    sub: '',
    // Mirror the poster builders: when the hero prints every block's score, the block headers
    // drop their own copy. Stubbing this false left the snapshot showing a number twice that
    // production shows once.
    hasScoreboard: !!hero.blockScores?.length,
  };
  // A carousel page is headed by ITS OWN part, titled the way buildPosterWodFromPage titles it:
  // the coach's name, else the part's own name unless it is generic, with the scheme composed over
  // a name that only spelled the clock. The part's name counts as already said (`partName`) only
  // when it reached that headline. Deduping every page against part A's title — what this did
  // before — judged part B's rows against a header no page in production shows.
  const pageNamed = (index: number): string | null => {
    const exercise = exercises[index];
    const name = exercise?.name?.trim().toUpperCase() || null;
    return exercise?.wodName?.trim().toUpperCase() || (name && !isGenericTitle(name) ? name : null);
  };
  // Each page's title, as the poster prints it — the scheme notation over a name that only spelled the clock.
  const pageTitles = exercises.map((exercise, index) => schemeTitleOver(exercise, pageNamed(index), pages[index] ?? []).schemeTitle ?? pageNamed(index));
  const pageHeaderContext = (index: number): NonNullable<Parameters<typeof sectionsToRows>[2]> => {
    const exercise = exercises[index];
    const name = exercise?.name?.trim().toUpperCase() || null;
    const structureName = name && !isGenericTitle(name) ? name : null;
    const wodName = exercise?.wodName?.trim().toUpperCase() || null;
    const named = pageNamed(index);
    const { schemeTitle } = schemeTitleOver(exercise, named, pages[index] ?? []);
    const title = schemeTitle ?? named;
    const partIsHeadline = title != null && (title === wodName || title === structureName || title === schemeTitle);
    return { ...headerContext, title, ...(partIsHeadline && exercise?.name ? { partName: exercise.name } : {}) };
  };
  const rewardUnderTitle = schemeTitleOver(exercises[0], rawSectionName, reward ?? []);
  const rewardSchemeTitle = rewardUnderTitle.schemeTitle;
  const posterRows = {
    reward: reward
      ? withoutTotalsTheHeroStates(sectionsToRows(rewardUnderTitle.sections, mineMap, { ...headerContext, ...(rewardSchemeTitle && exercises[0]?.name ? { partName: exercises[0].name } : {}) }), hero)
      : null,
    pages: pages.map((sections, index) => withoutTotalsTheHeroStates(
      sectionsToRows(schemeTitleOver(exercises[index], pageNamed(index), sections).sections, pageMineMaps?.[index] ?? mineMap, pageHeaderContext(index)),
      pageHeroResults?.[index] ?? hero,
    )),
  };

  // Poster header sub-line for sectioned partner artifacts ("you & your partner - N blocks") —
  // the block count must skip the rows-less Blueprint header section.
  const partnerSubs = {
    reward: reward?.[0]?.partnerDisplayMode === 'sections' ? partnerBlocksSub(reward, teamSize) : null,
    pages: pages.map((sections) =>
      sections[0]?.partnerDisplayMode === 'sections' ? partnerBlocksSub(sections, teamSize) : null,
    ),
  };

  // The hero's LABEL, not just its number. Snapshotting the value alone left a blind spot the
  // harness could never catch: a cardio EMOM heroed "10.0" (km) while the label was picked from
  // the workout FORMAT and read "ROUNDS" — a number and a caption that contradicted each other,
  // and contradicted the poster's own "10.00 KM TOTAL" row. Both halves must be pinned.
  const resultLabel = buildResultLabel(
    displayFormat,
    reward?.[0]?.isPartnerConfirmed === true,
    hero.unit,
    !!hero.blockScores?.length,
  );

  // The hero exactly as the skin prints it: the number WITH its unit, plus the machine an
  // aerobic score was set on. Snapshotting hero.value alone left a poster reading
  // "DISTANCE / 1.0" — a number with no unit anywhere on the card, and no clue which machine.
  const resultValue = buildResultValue(hero, resultLabel);
  const resultMeta = buildHeroResultMeta(displayFormat === 'amrap' || displayFormat === 'amrap_intervals', hero);

  // The quiet per-set reps sub-line under a strength page's movement row ("6-6-5-4-3 reps").
  // Same gate buildPosterWodFromPage applies — it must never print a SUM across a complex's or
  // a circuit's movements, and it must never stop printing on a real single-lift build-up.
  const pageRepsSchemes = exercises.map((exercise) => (
    isStrengthPagePart(exercise) && !isMaxEffortPractice(exercise)
      ? formatPosterStrengthRepsSequence(exercise)
      : undefined
  ));

  // Which pages the poster treats as a max-effort PRACTICE. One boolean, but it swings four
  // things at once on the real card — the type pill ("SKILL"), the blueprint and sub lines
  // (both blanked), and the hero's caption ("MAX REPS") — and none of them were pinned here.
  // That is how a 4-window interval metcon shipped tagged SKILL with a hero reading
  // "MAX REPS · ~11burpees".
  const pageMaxPractices = exercises.map((exercise) => isMaxEffortPractice(exercise));

  // The badge each page actually wears — "FOR TIME", "EMOM", "TABATA". Pinned here because
  // nothing else in this harness reaches it: `resultLabel` above goes through buildResultLabel,
  // which takes the SESSION format, so a page inheriting a sibling's format looked identical to
  // a page reading its own. A tabata cash-out shipped tagged FOR TIME straight through that gap.
  const pageTypes = exercises.map((exercise) => {
    // The page builder's own two exceptions, mirrored so this records the badge the athlete
    // sees. A max practice reads SKILL (already pinned by pageMaxPractices above) and a flat
    // 'free' part reads WOD — mapFormatToType covers neither.
    if (isMaxEffortPractice(exercise)) return 'SKILL';
    const format = posterPageFormat(exercise, displayFormat);
    if (format === 'free') return 'WOD';
    return mapFormatToType(format as Parameters<typeof mapFormatToType>[0]);
  });

  // Checked against the PAGE sections (the per-part artifact), which is where a part's full
  // movement list is meant to land. Each page maps 1:1 to exercises by index.
  const dropped = exercises.flatMap((exercise, index) =>
    findDroppedMovements(exercise, pages[index] ?? [], movements)
      .map((name) => `${exercise.name}: ${name}`),
  );

  // ─── Invariant: the poster prints the saved totals, never its own ───────────
  // Rows may split a movement ("4 × 2" and "4 × 1" of one stored 12) but must add up to what the
  // breakdown holds — the figure the recap, stats and EP read. See scripts/lib/rowTotals.ts.
  const totalMismatches = checkRowTotals({ ...workout, exercises }).checked
    .filter((c) => !sameQuantity(c.stored, c.rows))
    .map((c) => `${c.entry.name}: saved ${c.stored ? `${c.stored.value} ${c.stored.unit}` : 'nothing'}, rows print ${c.rows.value} ${c.rows.unit}`);

  return {
    snapshot: { reward, pages, hero, resultLabel, resultValue, resultMeta, posterRows, partnerSubs, pageRepsSchemes, pageMaxPractices, pageTypes, pageHeroes, pageTitles },
    dropped,
    totalMismatches,
  };
}

export interface PosterSnapshot {
  reward: ArtifactSection[] | null;
  pages: ArtifactSection[][];
  hero: HeroResult;
  resultLabel: string;
  resultValue: string;
  resultMeta: string | undefined;
  posterRows: { reward: PosterRow[] | null; pages: PosterRow[][] };
  partnerSubs: { reward: string | null; pages: (string | null)[] };
  pageRepsSchemes: (string | undefined)[];
  pageMaxPractices: boolean[];
  pageTypes: string[];
  pageHeroes: string[] | null;
  pageTitles: (string | null)[];
}
