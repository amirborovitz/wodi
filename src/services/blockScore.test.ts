import { describe, it, expect } from 'vitest';
import type { Exercise, MovementTotal, ParsedExercise, ParsedMovement, ParsedSection } from '../types';
import { resolveBlockScore, scoresOpenReps, sectionRoundsCompleted, statesMaxEffort, earnsRoundCount, openQuantitySlot, independentlyScoredSections } from './blockScore';
import { computeHeroResult } from '../components/celebration/helpers';
import { createBlankResult, getRowState, getMissingLabel } from '../components/logging/story/types';
import type { StoryExerciseResult } from '../components/logging/story/types';

// The board that surfaced this (26/08/26):
//
//   METCON (Intervals)
//   [02:00 min AMRAP , 02:00 min REST]
//   x 4 rounds:
//   2 rounds
//   8 Push Press @35/50kg
//   8 Box Jumps
//   Into - Max Burpees Over the Bar
//
// Every round on it is prescribed — the athlete cannot do three — so there is no rounds score to
// earn. The only number they bring is the burpees. The logging screen asked "how many rounds?"
// anyway, took 7, made it the hero, and multiplied it through every total derived from it.
const fixedWorkIntoMax = (): ParsedExercise => ({
  name: '2:00 AMRAP x 4',
  type: 'wod',
  loggingMode: 'amrap_intervals',
  prescription: '[02:00 AMRAP / 02:00 REST] x 4: 2 rounds of 8 Push Press @35/50kg + 8 Box Jumps, then Max Burpees Over the Bar',
  intervalCount: 4,
  workDuration: 480,
  restDuration: 480,
  movements: [
    { name: 'Buy-In: Push Press', reps: 8, perRound: false, countingMode: 'per_interval' },
    { name: 'Buy-In: Box Jump', reps: 8, perRound: false, countingMode: 'per_interval' },
    { name: 'Burpees Over The Bar', isMaxReps: true },
  ],
} as unknown as ParsedExercise);

// A genuine interval AMRAP: nothing is left open, so total rounds really is the score and the
// rounds stepper must stay. This is the case a blanket "hide rounds for amrap_intervals" gate
// would have broken, which is why the gate reads block content instead of the format name.
const trueIntervalAmrap = (): ParsedExercise => ({
  name: '2:30 AMRAP x 4',
  type: 'wod',
  loggingMode: 'amrap_intervals',
  prescription: '[02:30 AMRAP, 02:30 REST] x 4: 6 Chest to Bar Pull-up, 6 KB Thruster, 30 Double Under',
  intervalCount: 4,
  movements: [
    { name: 'Chest to Bar Pull-up', reps: 6 },
    { name: 'Twin Kettlebell Thruster', reps: 6 },
    { name: 'Double Under', reps: 30 },
  ],
} as unknown as ParsedExercise);

describe('resolveBlockScore — a clock is not a score', () => {
  it('scores the open movement when the board prescribes every round', () => {
    const score = resolveBlockScore(fixedWorkIntoMax());
    expect(score.type).toBe('open_reps');
    if (score.type !== 'open_reps') return;
    expect(score.movements.map((m) => m.name)).toEqual(['Burpees Over The Bar']);
    // The clock's "x 4", never the inner "2 rounds of" — getPrescriptionRepeatCount reads that
    // phrase out of the prescription and returns 2, which is how the burpees got doubled.
    expect(score.intervals).toBe(4);
  });

  it('leaves a genuine interval AMRAP scoring rounds', () => {
    expect(scoresOpenReps(trueIntervalAmrap())).toBe(false);
    expect(resolveBlockScore(trueIntervalAmrap()).type).toBe('container');
  });

  it('does not read a substituted movement as an open quantity', () => {
    // A swap stores the replacement with its prescription zeroed. "Carries no quantity" is
    // therefore true of fully-prescribed movements too, so it can never stand in for the AI's
    // isMaxReps stamp — this exact shape read a plain 9-round AMRAP as a max-effort block.
    const substituted = {
      name: '15 min AMRAP',
      loggingMode: 'amrap',
      movements: [
        { name: 'Alt American Kettlebell Swing', reps: 15 },
        { name: 'Push-up', reps: 10 },
        { name: 'Echo Bike', reps: 0, distance: 0 },
      ],
    } as unknown as ParsedExercise;
    expect(scoresOpenReps(substituted)).toBe(false);
  });

  it('treats a block with no movements as scoring by its container', () => {
    expect(scoresOpenReps({ name: 'x', movements: [] } as unknown as ParsedExercise)).toBe(false);
    expect(scoresOpenReps(undefined)).toBe(false);
  });
});

describe('the logging block itself is scored by the open count', () => {
  // Gating the rounds INPUT was not enough: every "is this logged?" / "what's missing?" check
  // reads the kind, so with kind still score_rounds the submit step kept demanding a rounds
  // count that the board never had and the screen never asked for.
  it('is not a rounds-scored block at all', () => {
    const result = createBlankResult(fixedWorkIntoMax(), 0, 'amrap_intervals');
    expect(result.kind).toBe('score_open_reps');
  });

  it('a genuine interval AMRAP is still rounds-scored', () => {
    const result = createBlankResult(trueIntervalAmrap(), 0, 'amrap_intervals');
    expect(result.kind).toBe('score_rounds');
  });

  it('counts as logged once the open count is entered — never asks for rounds', () => {
    const base = createBlankResult(fixedWorkIntoMax(), 0, 'amrap_intervals');
    expect(getRowState(base)).toBe('empty');
    // No rounds anywhere; the burpees alone complete the block.
    const logged = { ...base, maxRepsPerInterval: [14, 12, 11, 9], maxReps: 46 };
    expect(getRowState(logged)).toBe('filled');
    expect(logged.rounds).toBeUndefined();
  });

  it('names reps, not rounds, as the thing that is missing', () => {
    expect(getMissingLabel('score_open_reps')).toBe('reps');
  });

  it('takes the AI\'s scoreType over the clock\'s convention', () => {
    // The root of it: an AMRAP clock conventionally scores rounds, so the app ASSUMED rounds and
    // then had to be argued out of it. The AI reads the board and says what it is scored in;
    // that answer now comes first, and the format map is only the fallback.
    const withAiAnswer = { ...fixedWorkIntoMax(), scoreType: 'reps' } as ParsedExercise;
    expect(createBlankResult(withAiAnswer, 0, 'amrap_intervals').kind).toBe('score_open_reps');
  });

  it('a prescribed rep count is ordinary rep work, not an earned score', () => {
    // Same scoreType, no open movement — only the movements can tell these apart.
    const prescribedReps = {
      ...trueIntervalAmrap(), scoreType: 'reps',
    } as ParsedExercise;
    expect(createBlankResult(prescribedReps, 0, 'amrap_intervals').kind).toBe('reps');
  });

  it('still works for workouts parsed before the field existed', () => {
    // scoreType absent → fall through to the clock's convention, exactly as before.
    const legacy = { ...trueIntervalAmrap() } as ParsedExercise;
    expect(legacy.scoreType).toBeUndefined();
    expect(createBlankResult(legacy, 0, 'amrap_intervals').kind).toBe('score_rounds');
  });
});

describe('the hero of a fixed-work-into-max board', () => {
  // Saved shape: one set per window, each carrying that window's count and flagged isMax, and
  // NO rounds — see StoryLogResults' score_rounds case.
  const savedExercise = (): Exercise => ({
    id: 'exercise-0',
    ...fixedWorkIntoMax(),
    sets: [14, 12, 11, 9].map((reps, i) => ({
      id: `set-${i}`, setNumber: i + 1, actualReps: reps, isMax: true, completed: true,
    })),
  } as unknown as Exercise);

  const breakdown: MovementTotal[] = [
    { name: 'Buy-In: Push Press', exerciseIndex: 0, totalReps: 64, weight: 50, unit: 'kg', color: 'yellow' },
    { name: 'Buy-In: Box Jump', exerciseIndex: 0, totalReps: 64, color: 'magenta' },
    { name: 'Burpees Over The Bar', exerciseIndex: 0, totalReps: 46, color: 'magenta' },
  ];

  it('leads with every rep the athlete did, never with a round count (owner, 2026-11-29: "lead with the score")', () => {
    const hero = computeHeroResult(
      [savedExercise()], 'amrap_intervals', 0, 86, 26, false, breakdown,
    );
    // The prescribed work and the open count together — the burpees alone hid 128 reps. "ROUNDS"
    // over this board was both wrong and unanswerable.
    expect(hero.value).toBe('174');
    expect(hero.unit).toBe('REPS');
  });

  it('marks the estimate in the breakdown beneath, never on the hero', () => {
    const hero = computeHeroResult(
      [savedExercise()], 'amrap_intervals', 0, 86, 26, false, breakdown,
    );
    expect(hero.approximate).toBeFalsy();
    expect(hero.breakdown).toBe('64 Push Presses · 64 Box Jumps · ~46 Burpees Over The Bar');
  });

  it('does not mark a single max test approximate — one set is a tally, not a recollection', () => {
    const oneMaxSet = {
      ...savedExercise(),
      sets: [{ id: 'set-0', setNumber: 1, actualReps: 46, isMax: true, completed: true }],
    } as unknown as Exercise;
    const hero = computeHeroResult([oneMaxSet], 'amrap_intervals', 0, 86, 26, false, breakdown);
    expect(hero.approximate).toBeFalsy();
  });
});

// ─── One clock, one score ────────────────────────────────────────────────────
//
// The board that surfaced this (27/08/26):
//
//   METCON (Medium)
//   b.1.  6 minutes AMRAP:  10 Toes to Bar / 10 alt' weighted box step up
//   02:00 minutes REST
//   b.2   6 minutes AMRAP:  10 American Kettlebell Swing @16/24kg / 40 Double Under
//
// Two clocks, two scores — 4 rounds on each. The poster led with "8 ROUNDS", a number the
// athlete never scored and nobody reports, and every total derived from that sum inherited it.
describe('sectionRoundsCompleted — the score outranks the prescription', () => {
  const block = (over: Partial<ParsedSection> = {}): ParsedSection => ({
    sectionType: 'rounds',
    rounds: 1,
    label: 'B.1',
    scoreType: 'rounds',
    result: { value: 4 },
    movements: [],
    ...over,
  });

  it('reads the logged rounds, not the block\'s prescribed repeat', () => {
    expect(sectionRoundsCompleted(block())).toBe(4);
  });

  it('falls back to the prescribed repeat when the block was never scored', () => {
    expect(sectionRoundsCompleted(block({ scoreType: undefined, result: undefined, rounds: 3 })))
      .toBe(3);
  });

  it('counts once-only work once, whatever it scored', () => {
    expect(sectionRoundsCompleted(block({ sectionType: 'buy_in' }))).toBe(1);
  });

  it('answers per block, so five clocks give five answers', () => {
    const scores = [5, 4, 6, 3, 7];
    const counts = scores.map((value) => sectionRoundsCompleted(block({ result: { value } })));
    expect(counts).toEqual(scores);
  });
});

describe('computeHeroResult — several clocks are never added together', () => {
  const twoAmraps = (b1: number, b2: number): Exercise => ({
    id: 'exercise-1',
    name: '6 Min AMRAP x 2',
    type: 'wod',
    loggingMode: 'amrap_intervals',
    prescription: 'B.1 6 min AMRAP: 10 Toes to Bar; B.2 6 min AMRAP: 10 American Kettlebell Swing',
    intervalCount: 2,
    workDuration: 720,
    sets: [{ id: 'set-summary', setNumber: 1, completed: true }],
    movements: [
      { name: 'Toes to Bar', reps: 10 },
      { name: 'American Kettlebell Swing', reps: 10 },
    ],
    sections: [
      { sectionType: 'rounds', rounds: 1, label: 'B.1', scoreType: 'rounds', result: { value: b1 },
        movements: [{ name: 'Toes to Bar', reps: 10 }] },
      { sectionType: 'rounds', rounds: 1, label: 'B.2', scoreType: 'rounds', result: { value: b2 },
        movements: [{ name: 'American Kettlebell Swing', reps: 10 }] },
    ],
  } as unknown as Exercise);

  const totals: MovementTotal[] = [
    { name: 'Toes to Bar', totalReps: 40 },
    { name: 'American Kettlebell Swing', totalReps: 40 },
  ] as MovementTotal[];

  it('hands the skins one score per block, labelled by the block', () => {
    const hero = computeHeroResult([twoAmraps(4, 4)], 'amrap_intervals', 0, 78, 16, false, totals);
    expect(hero.blockScores).toEqual([
      { label: 'B.1', value: '4', unit: 'rds' },
      { label: 'B.2', value: '4', unit: 'rds' },
    ]);
    // Never the sum. An "8" here is the whole bug.
    expect(hero.value).not.toBe('8');
  });

  it('keeps the blocks distinct when they score differently', () => {
    const hero = computeHeroResult([twoAmraps(3, 7)], 'amrap_intervals', 0, 78, 16, false, totals);
    expect(hero.blockScores?.map((s) => s.value)).toEqual(['3', '7']);
  });

  it('leaves a single-clock AMRAP alone — one score, no scoreboard', () => {
    const single = twoAmraps(4, 4);
    const oneBlock = { ...single, sections: single.sections!.slice(0, 1), rounds: 4 } as Exercise;
    const hero = computeHeroResult([oneBlock], 'amrap_intervals', 0, 78, 16, false, totals);
    expect(hero.blockScores).toBeUndefined();
    expect(hero.value).toBe('4');
  });
});

// The board of 2026-08-28: "EMOM (50:10) for 25 minutes (5 rounds)" over five stations, none of
// them prescribed. The block's score is still one number, but it is BUILT from five counted
// stations — and holding a single open movement here meant the code took station 1 (the bike),
// gave it the whole per-window grid, and never properly asked about the other four.
const stationEmom = (): ParsedExercise => ({
  name: 'EMOM 25',
  type: 'wod',
  loggingMode: 'emom',
  stationRotation: true,
  // The AI's own answer for this board: it is scored in reps, not in the EMOM clock's rounds.
  scoreType: 'reps',
  prescription: 'EMOM (50:10) for 25 minutes (5 rounds): Calories Echo Bike, Bar Muscle-up / Pull-up, Box Jump, Renegade Row, Burpee',
  intervalCount: 5,
  movements: [
    { name: 'Echo Bike', inputType: 'calories', isMaxReps: true, maxMetric: 'calories', countingMode: 'per_station_visit', stationLabel: 'Station 1' },
    { name: 'Bar Muscle-up', isMaxReps: true, countingMode: 'per_station_visit', stationLabel: 'Station 2' },
    { name: 'Box Jump', isMaxReps: true, countingMode: 'per_station_visit', stationLabel: 'Station 3' },
    { name: 'Renegade Row', inputType: 'weight', isMaxReps: true, countingMode: 'per_station_visit', stationLabel: 'Station 4' },
    { name: 'Burpee', isMaxReps: true, countingMode: 'per_station_visit', stationLabel: 'Station 5' },
  ],
} as unknown as ParsedExercise);

describe('resolveBlockScore — a block can leave several movements open', () => {
  it('names every open station, in board order', () => {
    const score = resolveBlockScore(stationEmom());
    expect(score.type).toBe('open_reps');
    if (score.type !== 'open_reps') return;
    // Was ['Echo Bike'] — the other four were discarded and never asked about.
    expect(score.movements.map((m) => m.name)).toEqual([
      'Echo Bike', 'Bar Muscle-up', 'Box Jump', 'Renegade Row', 'Burpee',
    ]);
  });

  it('still names exactly one when only one is open', () => {
    const score = resolveBlockScore(fixedWorkIntoMax());
    if (score.type !== 'open_reps') throw new Error('expected open_reps');
    expect(score.movements).toHaveLength(1);
  });

  it('leaves a fully-prescribed block scoring its container', () => {
    expect(resolveBlockScore(trueIntervalAmrap()).type).toBe('container');
  });
});

// A station board's score lives on the STATIONS, not in maxReps — that field is only ever
// written by the single-movement per-window grid, which a station board no longer uses. Reading
// maxReps alone reported a fully-entered five-station EMOM as empty, and the save step demanded
// a score the athlete had just given ("This AMRAP is scored by rounds" — on an EMOM, with no
// rounds to score).
describe('a station board counts as logged from its stations', () => {
  const withStations = (
    entries: Array<{ name: string; reps?: number; calories?: number }>,
  ): StoryExerciseResult => {
    const base = createBlankResult(stationEmom(), 0, 'emom');
    return {
      ...base,
      movementResults: (base.movementResults ?? []).map((mr) => {
        const entry = entries.find((e) => e.name === mr.movement.name);
        return entry ? { ...mr, reps: entry.reps, calories: entry.calories } : mr;
      }),
    };
  };

  it('is empty before any station is answered', () => {
    expect(getRowState(withStations([]))).toBe('empty');
  });

  it('is partial once some stations carry a number', () => {
    expect(getRowState(withStations([
      { name: 'Echo Bike', calories: 12 },
      { name: 'Burpee', reps: 7 },
    ]))).toBe('partial');
  });

  it('is filled once every station carries a number', () => {
    expect(getRowState(withStations([
      { name: 'Echo Bike', calories: 12 },
      { name: 'Bar Muscle-up', reps: 4 },
      { name: 'Box Jump', reps: 10 },
      { name: 'Renegade Row', reps: 8 },
      { name: 'Burpee', reps: 7 },
    ]))).toBe('filled');
  });

  it('never asks a station board for a rounds score', () => {
    // getMissingLabel is keyed on the kind, and the kind is the open count — never rounds.
    expect(getMissingLabel('score_open_reps')).toBe('reps');
  });
});

/**
 * The board that surfaced this (29/08/26):
 *
 *   In pairs - 14 minutes AMRAP:
 *   P1: 200m Run
 *   P2: AMRAP: 6 Hang Power Clean / 6 Front Squat / 6 Push Press
 *       ➔ Max Sit-up
 *
 * The AI read it correctly — isMaxReps on the Sit-up — and then two screens disagreed about what
 * that meant. The logging tile said "SIT-UP" and gave a rep box identical to every other rep box
 * on the page, so nothing told the athlete the max effort was what was being asked for. The
 * poster, on a board with no stations, built its rows from the workload breakdown; the sit-ups
 * carried no logged count, so they were in no breakdown, so the movement the coach wrote left the
 * poster entirely and a reader saw a three-movement couplet.
 *
 * This predicate is the shared answer both screens now ask for, so they cannot drift again.
 */
describe('statesMaxEffort', () => {
  it('is true when the board stamped max and wrote no count', () => {
    expect(statesMaxEffort({ name: 'Sit-up', isMaxReps: true })).toBe(true);
  });

  it('is false for an ordinary prescribed movement', () => {
    expect(statesMaxEffort({ name: 'Front Squat', reps: 6 })).toBe(false);
  });

  it('keeps a prescribed count that also carries the max stamp', () => {
    // "Max" in the quantity slot would throw away a number the coach actually wrote. A stamped
    // movement WITH a count has something to show, so it shows it.
    expect(statesMaxEffort({ name: 'Burpee', isMaxReps: true, reps: 10 })).toBe(false);
    expect(statesMaxEffort({ name: 'Echo Bike', isMaxReps: true, calories: 20 })).toBe(false);
    expect(statesMaxEffort({ name: 'Run', isMaxReps: true, distance: 400 })).toBe(false);
  });

  it('does not fire on a name that merely mentions max', () => {
    // The stamp is the parser's judgement; a name is not. "Max Effort Day" is a title.
    expect(statesMaxEffort({ name: 'Max Effort Deadlift', reps: 3 })).toBe(false);
  });
});

/**
 * "The score is whatever the board leaves open" was written against boards that all shared one
 * unstated property: their round count was PRESCRIBED. A plain AMRAP breaks that — it leaves a
 * movement open AND earns its rounds — and reading the open movement as the score there heroed
 * the texture: a 14-minute AMRAP of 6/6/6 + max sit-ups came out reading "20 SIT-UP".
 */
describe('earnsRoundCount', () => {
  const amrap = (over: Partial<ParsedExercise> = {}): ParsedExercise => ({
    name: 'Pairs AMRAP 14',
    type: 'wod',
    prescription: '14 minutes AMRAP',
    suggestedSets: 1,
    loggingMode: 'amrap',
    movements: [
      { name: 'Twin Kettlebell Front Squat', reps: 6 },
      { name: 'Sit-up', isMaxReps: true },
    ],
    ...over,
  });

  it('is true for one open clock with prescribed work in it', () => {
    // The rounds are the athlete's output; the sit-ups are what fills each round.
    expect(earnsRoundCount(amrap())).toBe(true);
  });

  it('is false when the windows are fixed', () => {
    // "[2:00 AMRAP] x 4" — the container is a fixed set of windows, so nothing about it is
    // earned and the open movement is the only number anyone brings.
    expect(earnsRoundCount(amrap({ loggingMode: 'amrap_intervals', intervalCount: 4 }))).toBe(false);
    expect(earnsRoundCount(amrap({ intervalCount: 4 }))).toBe(false);
  });

  it('is false when EVERY movement is open', () => {
    // "10 min AMRAP: max burpees" — counting its rounds would just be counting the burpees
    // again, so the max stays the score.
    expect(earnsRoundCount(amrap({
      movements: [{ name: 'Burpee', isMaxReps: true }],
    }))).toBe(false);
  });

  it('is false for anything that is not an open AMRAP clock', () => {
    expect(earnsRoundCount(amrap({ loggingMode: 'for_time' }))).toBe(false);
    expect(earnsRoundCount(amrap({ loggingMode: 'emom' }))).toBe(false);
  });
});

/**
 * The save path bakes logged values onto movements so consumers read the athlete's entry rather
 * than the coach's Rx. For a movement the board left OPEN that bake is destructive: emptiness IS
 * the prescription there, and overwriting it makes the athlete's own number indistinguishable
 * from the coach's. "➔ Max Sit-up" reached Firestore as `reps: 20` and the poster then printed
 * "20 Sit-ups" — stating as the board's a number nobody had written.
 *
 * maxMetric is what lets that be undone after the fact: the parser sets it only when the model
 * wrote the literal "max" into that slot, so a number in the named slot is provably ours.
 */
describe('openQuantitySlot', () => {
  it('names the slot the board left open', () => {
    expect(openQuantitySlot({ name: 'Sit-up', isMaxReps: true, maxMetric: 'reps' })).toBe('reps');
    expect(openQuantitySlot({ name: 'Echo Bike', isMaxReps: true, maxMetric: 'calories' })).toBe('calories');
  });

  it('sees through the save-time bake', () => {
    // The real saved shape from 29/08/26. reps holds the athlete's 20; maxMetric says the slot
    // was open, so the 20 cannot be a prescription.
    const baked = { name: 'Sit-up', isMaxReps: true, maxMetric: 'reps' as const, reps: 20 };
    expect(openQuantitySlot(baked)).toBe('reps');
    expect(statesMaxEffort(baked)).toBe(true);
  });

  it('leaves a stamped movement that really does prescribe a count alone', () => {
    // "4 Strict Chin Up" is stamped max AND written as 4, with no maxMetric to say which slot
    // was open. Printing "Max" there would throw away a number the coach did write.
    const chinUp = { name: 'Strict Chin Up', isMaxReps: true, reps: 4 };
    expect(openQuantitySlot(chinUp)).toBeUndefined();
    expect(statesMaxEffort(chinUp)).toBe(false);
  });

  it('falls back to reps for docs parsed before maxMetric existed', () => {
    expect(openQuantitySlot({ name: 'Sit-up', isMaxReps: true })).toBe('reps');
  });

  it('is undefined for an ordinary movement', () => {
    expect(openQuantitySlot({ name: 'Front Squat', reps: 6 })).toBeUndefined();
  });
});

// ─── Which blocks are independently scored ───────────────────────────────────
//
// THE REGRESSION THESE PIN. Three call sites asked "is this section separately scored?" by
// testing `section.scoreType != null`. That was written as "did the model single this block out",
// and v0.1.30's strict schema made it always-true: every section now carries an answer. A plain
// minute-slot EMOM came back with `scoreType: 'reps'` on all four minutes, and the app believed
// it — four separate logging pages ("MIN 3", "All 1 sets completed"), four poster block headers
// each stamped with an invented clock, rep ranges and per-line totals gone.
//
// The same board parsed minutes later WITHOUT sections rendered correctly. One board, two apps.
//
// THE RULE, and it is the one `createBlankResult` already applies one layer up: an EMOM's windows
// are prescribed work on a fixed clock. Its time and its rounds belong to the clock, and its loads
// are collected per movement — so no answer `scoreType` can give describes a number the athlete
// brings. The one exception is a count the board leaves OPEN (a max-effort station), which is a
// real earned score.
//
// This must hold for EVERY EMOM shape, because they are one shape: N windows over K stations.
// K = 1 is "the same movements every minute"; K > 1 is a rotation. The station count is not
// allowed to select a different logging screen, save shape or poster.
describe('independentlyScoredSections', () => {
  const minuteSlot = (label: string, movements: ParsedMovement[]): ParsedSection => ({
    sectionType: 'rounds',
    rounds: 1,
    label,
    scoreType: 'reps',
    movements,
  });

  // "EMOM for 16 minutes (4 rounds): min 1: 8-10 Deadlift, min 2: 12-15 Push-up, ..."
  const rotatingEmom = {
    name: 'EMOM 16',
    loggingMode: 'emom' as const,
    sections: [
      minuteSlot('Min 1', [{ name: 'Deadlift', reps: 8 }]),
      minuteSlot('Min 2', [{ name: 'Push-up', reps: 12 }]),
      minuteSlot('Min 3', [{ name: 'Box Jump', reps: 15 }]),
      minuteSlot('Min 4', [{ name: 'Hollow Hold', time: 40 }]),
    ],
  };

  it('a rotating minute-slot EMOM has no separately scored block', () => {
    expect(independentlyScoredSections(rotatingEmom)).toHaveLength(0);
  });

  it('an EMOM repeating ONE set of movements behaves identically', () => {
    // K = 1. The same piece of training as above with one station instead of four; the station
    // count must not change the answer.
    const sameEveryMinute = {
      name: 'EMOM 12',
      loggingMode: 'emom' as const,
      sections: [minuteSlot('Min 1', [{ name: 'Thruster', reps: 5 }, { name: 'Burpee', reps: 5 }])],
    };
    expect(independentlyScoredSections(sameEveryMinute)).toHaveLength(0);
  });

  it('holds whatever noun the model picks, because none of them fit a cadence', () => {
    for (const scoreType of ['time', 'rounds', 'reps', 'load'] as const) {
      const answered = {
        ...rotatingEmom,
        sections: rotatingEmom.sections.map((s) => ({ ...s, scoreType })),
      };
      expect(independentlyScoredSections(answered)).toHaveLength(0);
    }
  });

  it('yields to a station the board left OPEN — that count IS earned', () => {
    // "EMOM (50:10) for 25 minutes, 5 stations, max reps at each." The athlete brings a number
    // per station and the interval screen has no way to take one.
    const maxStations = {
      name: 'EMOM 25',
      loggingMode: 'emom' as const,
      sections: [
        minuteSlot('A', [{ name: 'Echo Bike', isMaxReps: true }]),
        minuteSlot('B', [{ name: 'Bar Muscle-up', isMaxReps: true }]),
      ],
    };
    expect(independentlyScoredSections(maxStations)).toHaveLength(2);
  });

  it('leaves a block-scored interval AMRAP alone — its rounds are genuinely earned', () => {
    // "[10:00 AMRAP, 2:00 REST] x 3" over blocks A/B/C. The clock is fixed; how many times you
    // get through each block is not. This is the shape section scoreType exists for.
    const blockAmraps = {
      name: '10:00 AMRAP x 3',
      loggingMode: 'amrap_intervals' as const,
      sections: [
        { sectionType: 'rounds' as const, rounds: 1, label: 'A', scoreType: 'rounds' as const, movements: [{ name: 'Row', calories: 15 }] },
        { sectionType: 'rounds' as const, rounds: 1, label: 'B', scoreType: 'rounds' as const, movements: [{ name: 'Wall Ball', reps: 10 }] },
      ],
    };
    expect(independentlyScoredSections(blockAmraps)).toHaveLength(2);
  });

  // The board of 2026-09-11, and the reason this rule needed a second half:
  //
  //   With a running clock:
  //   00:00-03:00: 19 DB/KB Thruster, 19 Burpee, Max V-up / Sit-up
  //   03:00-06:00: 16 … 06:00-09:00: 13 … 09:00-12:00: 10 …
  //   Score is total V-ups / sit-ups completed
  //
  // Every window leaves the SAME movement open, and the board says outright that the score is
  // their TOTAL. That is one number collected four times — the per-window grid — not four
  // separately scored blocks. Split into blocks, each window became its own logging page whose
  // score had nowhere to go, and the workout saved with no V-ups at all.
  it('four windows all leaving the SAME movement open are ONE score, not four', () => {
    const runningClock = {
      name: 'Running Clock Intervals',
      loggingMode: 'amrap_intervals' as const,
      sections: [19, 16, 13, 10].map((reps, i) => minuteSlot(`0${i * 3}:00-${i * 3 + 3}:00`, [
        { name: 'Dumbbell / Kettlebell Thruster', reps },
        { name: 'Burpee', reps },
        { name: 'V-up / Sit-up', isMaxReps: true },
      ])),
    };
    expect(independentlyScoredSections(runningClock)).toHaveLength(0);
  });

  it('still splits when each window opens a DIFFERENT movement', () => {
    // The station case above, restated on an AMRAP clock: five stations, max reps at each, and
    // five genuinely separate numbers. Only sameness of the open movement collapses the pages.
    const differentOpens = {
      name: 'Intervals',
      loggingMode: 'amrap_intervals' as const,
      sections: [
        minuteSlot('A', [{ name: 'Thruster', reps: 10 }, { name: 'Echo Bike', isMaxReps: true }]),
        minuteSlot('B', [{ name: 'Thruster', reps: 10 }, { name: 'Bar Muscle-up', isMaxReps: true }]),
      ],
    };
    expect(independentlyScoredSections(differentOpens)).toHaveLength(2);
  });

  // The real board of 2026-09-11:
  //
  //   Strict Press
  //   4 sets x 5 reps @80-85%
  //   1 set x max reps @~60%
  //
  // ONE lift with a set scheme — four working sets and a back-off set — not two pieces of
  // training. The app has always logged it on one screen: a progressive weight row for the
  // working sets, with the max set's reps AND its weight underneath, prefilled at 60% of the
  // top set. Splitting it into two block pages sent the max set to a screen with no weight
  // field at all, so the load it was performed at could not be logged.
  it('a lift and its own back-off set are one piece, not two blocks', () => {
    const strictPress = {
      name: 'Strict Press',
      loggingMode: 'strength' as const,
      sections: [
        { sectionType: 'rounds' as const, rounds: 4, scoreType: 'load' as const, movements: [{ name: 'Strict Press', reps: 5 }] },
        { sectionType: 'rounds' as const, rounds: 1, scoreType: 'reps' as const, movements: [{ name: 'Strict Press', isMaxReps: true }] },
      ],
    };
    expect(independentlyScoredSections(strictPress)).toHaveLength(0);
  });

  it('still splits blocks that train different movements', () => {
    // "[10:00 AMRAP, 2:00 REST] x 2 — A: Row, B: Wall Ball". Two blocks, two scores.
    const differentWork = {
      name: '10:00 AMRAP x 2',
      loggingMode: 'amrap_intervals' as const,
      sections: [
        { sectionType: 'rounds' as const, rounds: 1, label: 'A', scoreType: 'rounds' as const, movements: [{ name: 'Row', calories: 15 }] },
        { sectionType: 'rounds' as const, rounds: 1, label: 'B', scoreType: 'rounds' as const, movements: [{ name: 'Wall Ball', reps: 10 }] },
      ],
    };
    expect(independentlyScoredSections(differentWork)).toHaveLength(2);
  });

  it('ignores a section the model left unscored', () => {
    const buyIn = {
      name: 'For time',
      loggingMode: 'for_time' as const,
      sections: [
        { sectionType: 'buy_in' as const, rounds: 1, movements: [{ name: 'Run', distance: 400 }] },
        { sectionType: 'rounds' as const, rounds: 3, scoreType: 'time' as const, movements: [{ name: 'Thruster', reps: 10 }] },
      ],
    };
    expect(independentlyScoredSections(buyIn)).toHaveLength(1);
  });
});

describe('an open count the AI asks for per set', () => {
  const dips = { name: 'Tempo Dip', isMaxReps: true, maxMetric: 'reps' as const };
  const circuit = (per: 'set' | 'total'): ParsedExercise => ({
    name: 'Strength', type: 'strength', prescription: '4 sets: 5 C2B, max dips', suggestedSets: 4, loggingMode: 'sets',
    movements: [{ name: 'Strict Chest to Bar Pull-up', reps: 5 }, dips],
    asks: [{ type: 'count', covers: ['Tempo Dip'], per, optional: false, question: 'How many dips?' }],
  } as ParsedExercise);

  it('is earned in every set the part has, so 10 a set over 4 sets is 40', () => {
    expect(resolveBlockScore(circuit('set'))).toMatchObject({ type: 'open_reps', intervals: 4 });
  });

  it('is one number when the AI asks for the total', () => {
    expect(resolveBlockScore(circuit('total'))).toMatchObject({ type: 'open_reps', intervals: 1 });
  });
});
