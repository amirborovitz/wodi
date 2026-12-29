import { describe, expect, it } from 'vitest';
import { recipeToExercise, recipeToParsedWorkout } from './toParsedWorkout';
import type { PartLogging, PartRecipe, RecipeBlock, RecipeItem, RecipeMovement } from './types';

const mv = (name: string, value: number, extra: Partial<RecipeMovement> = {}): RecipeItem => ({
  movement: { name, kind: 'reps', amount: { value }, equipment: 'none', ...extra },
});
const block = (repeat: number | undefined, items: RecipeItem[], extra: Partial<RecipeBlock> = {}): RecipeItem => ({
  block: { repeat, repeatBy: repeat == null ? 'athlete' : 'board', items, ...extra },
});
const part = (items: RecipeItem[], logging: PartLogging, extra: Partial<PartRecipe> = {}): PartRecipe => ({
  title: 'Part', kind: 'metcon', prescription: 'as written', logging,
  recipe: { repeat: 1, repeatBy: 'board', items }, totals: [], asks: [], ...extra,
});

describe('a recipe on the logging screens', () => {
  it('shows a nested round as one round of the outer block (DEAD HEAT)', () => {
    const deadHeat = part([
      block(4, [
        { movement: { name: 'Run', kind: 'distance', amount: { value: 200 }, distanceUnit: 'm', equipment: 'none' } },
        block(2, [
          mv('Touch-and-Go Power Clean', 5, { equipment: 'barbell', load: { women: 40, men: 60, unit: 'kg' } }),
          mv('Burpee', 5),
        ]),
      ], { clock: 'every 3:00' }),
    ], { mode: 'emom', intervalSeconds: 180, intervalCount: 4 });
    const ex = recipeToExercise(deadHeat, 'text');
    expect(ex.suggestedSets).toBe(4);
    expect(ex.sections).toBeUndefined();
    expect(ex.movements?.map((m) => [m.name, m.reps ?? m.distance, m.recipePath])).toEqual([
      ['Run', 200, '0.0'],
      ['Touch-and-Go Power Clean', 10, '0.1.0'],
      ['Burpee', 10, '0.1.1'],
    ]);
    expect(ex.movements?.[1]).toMatchObject({ equipment: 'barbell', inputType: 'weight', rxWeights: { male: 60, female: 40, unit: 'kg' } });
    expect(ex.movements?.[0]).toMatchObject({ unit: 'm', inputType: 'distance', isBodyweight: true });
    expect(ex.loggingMode).toBe('emom');
    expect(ex.intervalSeconds).toBe(180);
    expect(ex.recipe).toBe(deadHeat);
  });

  it('reads a 21-15-9 the same whether or not its steps sit in one more block', () => {
    // 29 Dec 2026: the same board read twice — once as three steps, once as the three steps inside
    // one block done once. The second was saved as six movements in one round, and the poster
    // printed 21-15-9 as six lines.
    const run = (role: 'buy_in' | 'cash_out'): RecipeItem => block(1, [{ movement: { name: 'Run', kind: 'distance', amount: { value: 400 }, distanceUnit: 'm', equipment: 'none' } }], { role });
    const steps = [21, 15, 9].map((reps) => block(1, [mv('Hang Clean and Jerk', reps, { equipment: 'dumbbell' }), mv('Toes to Bar', reps)]));
    const logging: PartLogging = { mode: 'for_time', timeCapSeconds: 720 };
    const flat = recipeToExercise(part([run('buy_in'), ...steps, run('cash_out')], logging), 'text');
    const wrapped = recipeToExercise(part([run('buy_in'), block(1, steps), run('cash_out')], logging), 'text');
    const shape = (ex: typeof flat) => ex.sections?.map((s) => [s.sectionType, s.rounds, s.repsPerSet, s.movements.map((m) => m.name)]);
    expect(shape(flat)).toEqual([
      ['buy_in', undefined, undefined, ['Run']],
      ['rounds', 3, [21, 15, 9], ['Hang Clean and Jerk', 'Toes to Bar']],
      ['cash_out', undefined, undefined, ['Run']],
    ]);
    expect(shape(wrapped)).toEqual(shape(flat));
  });

  describe('a lift done in stretches', () => {
    const squat = (reps: number, note: string): RecipeItem => mv('Back Squat', reps, { equipment: 'barbell', load: { unit: 'kg', note } });
    const ask = (blocks: string[]): PartRecipe['asks'] => [{ type: 'weight', covers: ['Back Squat'], blocks, question: 'What weight?' }] as PartRecipe['asks'];

    it('knows which sets are off the clock that paces the others, and never lends one set\'s load to all', () => {
      const ex = recipeToExercise(part([
        block(1, [squat(10, 'empty Barbell')]),
        block(1, [block(1, [squat(8, '@ 50%')]), block(1, [squat(6, '@ 70%')])], { id: 'sets', clock: 'E3M x 2' }),
      ], { mode: 'emom', intervalSeconds: 180, intervalCount: 2 }, { kind: 'strength', asks: ask(['sets']) }), 'text');
      expect(ex.sections?.map((s) => [s.offClock, s.repsPerSet, s.movements[0].loadAsWritten])).toEqual([
        [true, undefined, 'empty Barbell'], [undefined, [8, 6], undefined],
      ]);
    });

    it('a time limit on some of the sets paces none of them, so every set is the part\'s', () => {
      const ex = recipeToExercise(part([
        block(1, [squat(1, 'heavy single')], { id: 'top', clock: '15 min' }),
        block(2, [squat(3, '85%')]),
      ], { mode: 'strength' }, { kind: 'strength', asks: ask(['top']) }), 'text');
      expect(ex.sections?.map((s) => s.offClock)).toEqual([undefined, undefined]);
    });
  });

  it('lists a changing set scheme as sets with their own reps', () => {
    const bench = part(
      [5, 5, 4, 4, 3].map((reps) => block(1, [mv('Bench Press', reps, { equipment: 'barbell' })])),
      { mode: 'strength' }, { kind: 'strength' },
    );
    const ex = recipeToExercise(bench, 'text');
    expect(ex.suggestedSets).toBe(5);
    expect(ex.suggestedRepsPerSet).toEqual([5, 5, 4, 4, 3]);
    expect(ex.movements?.map((m) => m.name)).toEqual(['Bench Press']);
    expect(ex.type).toBe('strength');
    expect(ex.isSecondary).toBeUndefined();
  });

  it('keeps a set scheme one lift in sets when other work sits between its sets', () => {
    // 25 Nov 2026: "Deadlift 5 sets [5-4-3-2-2], in between 3 sets of 10 front raises" was saved
    // as five separate deadlifts — the fold ran only when EVERY block was the lift.
    const deadlift = part([
      ...[5, 4, 3, 2, 2].map((reps) => block(1, [mv('Deadlift', reps, { equipment: 'barbell' })])),
      block(3, [mv('Shoulder Front Raise', 10, { equipment: 'dumbbell', implements: 2 })], { label: 'In between' }),
    ], { mode: 'strength' }, { kind: 'strength' });
    const ex = recipeToExercise(deadlift, 'text');
    expect(ex.suggestedSets).toBe(5);
    expect(ex.suggestedRepsPerSet).toEqual([5, 4, 3, 2, 2]);
    expect(ex.movements?.map((m) => m.name)).toEqual(['Deadlift', 'Shoulder Front Raise']);
    expect(ex.sections?.map((s) => [s.rounds, s.repsPerSet, s.label, s.movements.map((m) => m.name)])).toEqual([
      [5, [5, 4, 3, 2, 2], undefined, ['Deadlift']],
      [3, undefined, 'In between', ['Shoulder Front Raise']],
    ]);
  });

  it('keeps the same sets as a set count', () => {
    const squat = part([block(5, [mv('Back Squat', 5, { equipment: 'barbell' })])], { mode: 'strength' }, { kind: 'strength' });
    const ex = recipeToExercise(squat, 'text');
    expect(ex.suggestedSets).toBe(5);
    expect(ex.suggestedReps).toBe(5);
    expect(ex.suggestedRepsPerSet).toBeUndefined();
  });

  // Work outside the repeated blocks is done once, where the board put it. The recipe never says
  // "buy-in" or "cash-out", so the translation never calls it that: naming work by its position
  // turned a run between two blocks into a "1 round" block and invented a buy-in and a cash-out
  // on a board that wrote neither (Gorillot, 2026-12-26).
  it('keeps work done once where the board wrote it, named nothing the board did not name', () => {
    const run = { movement: { name: 'Run', kind: 'distance' as const, amount: { value: 400 }, equipment: 'none' as const } };
    const rft = part([
      run,
      block(12, [mv('Shoulder to Overhead', 5, { equipment: 'barbell' }), mv('Box Jump', 5)]),
      run,
      block(12, [mv('Power Clean', 5, { equipment: 'barbell' }), mv('Burpee over the Bar', 5)]),
      run,
      mv('Kettlebell Swing', 120, { equipment: 'kettlebell' }),
    ], { mode: 'for_time' });
    const ex = recipeToExercise(rft, 'text');
    expect(ex.sections?.map((s) => [s.sectionType, s.rounds, s.movements.map((m) => m.name)])).toEqual([
      ['once', undefined, ['Run']],
      ['rounds', 12, ['Shoulder to Overhead', 'Box Jump']],
      ['once', undefined, ['Run']],
      ['rounds', 12, ['Power Clean', 'Burpee over the Bar']],
      ['once', undefined, ['Run', 'Kettlebell Swing']],
    ]);
    expect(ex.movements?.map((m) => m.recipePath)).toEqual(['0', '1.0', '1.1', '2', '3.0', '3.1', '4', '5']);
  });

  // What a stretch of work IS — a buy-in, a cash-out, one of the parts the board sets apart — is
  // the AI's answer (block.role), whether or not the board writes the word. The app translates.
  it('a buy-in and a cash-out are the AI\'s, with the board\'s own name when it wrote one', () => {
    const rft = part([
      block(1, [mv('Run', 1609)], { role: 'buy_in', label: 'Buy-in' }),
      block(3, [mv('Deadlift', 15, { equipment: 'barbell' }), mv('Handstand Push-up', 15)]),
      block(1, [mv('Run', 1609)], { role: 'cash_out' }),
    ], { mode: 'for_time' });
    const ex = recipeToExercise(rft, 'text');
    expect(ex.sections?.map((s) => [s.sectionType, s.rounds, s.label, s.movements.map((m) => m.name)])).toEqual([
      ['buy_in', undefined, 'Buy-in', ['Run']],
      ['rounds', 3, undefined, ['Deadlift', 'Handstand Push-up']],
      ['cash_out', undefined, undefined, ['Run']],
    ]);
    expect(ex.movements?.map((m) => m.recipePath)).toEqual(['0.0', '1.0', '1.1', '2.0']);
  });

  // GORILLOT, 2026-12-26: three groups set apart by bullets, none of them named — the AI makes each
  // a part. Inside a part, the run is done once and the rounds are rounds, in the board's order.
  it('parts the board sets apart stay apart, each holding its own work in order', () => {
    const run = mv('Run', 400);
    const rft = part([
      block(1, [run, block(12, [mv('Shoulder to Overhead', 5, { equipment: 'barbell' }), mv('Box Jump', 5)])], { role: 'part' }),
      block(1, [run, block(12, [mv('Power Clean', 5, { equipment: 'barbell' }), mv('Burpee over the Bar', 5)])], { role: 'part' }),
      block(1, [run, mv('Kettlebell Swing', 120, { equipment: 'kettlebell' })], { role: 'cash_out' }),
    ], { mode: 'for_time' });
    const ex = recipeToExercise(rft, 'text');
    expect(ex.sections?.map((s) => [s.sectionType, s.rounds, s.part, s.movements.map((m) => m.name)])).toEqual([
      ['once', undefined, 0, ['Run']],
      ['rounds', 12, 0, ['Shoulder to Overhead', 'Box Jump']],
      ['once', undefined, 1, ['Run']],
      ['rounds', 12, 1, ['Power Clean', 'Burpee over the Bar']],
      ['cash_out', undefined, undefined, ['Run', 'Kettlebell Swing']],
    ]);
    expect(ex.movements?.map((m) => m.recipePath)).toEqual(['0.0', '0.1.0', '0.1.1', '1.0', '1.1.0', '1.1.1', '2.0', '2.1']);
  });

  it('a part the board names keeps its name, and a part that repeats is its rounds', () => {
    const ex = recipeToExercise(part([
      block(3, [mv('Thruster', 10, { equipment: 'barbell' })], { role: 'part', label: 'A' }),
      block(2, [mv('Pull-up', 8)], { role: 'part', label: 'B' }),
    ], { mode: 'for_time' }), 'text');
    expect(ex.sections?.map((s) => [s.sectionType, s.rounds, s.part, s.label])).toEqual([
      ['rounds', 3, 0, 'A'],
      ['rounds', 2, 1, 'B'],
    ]);
  });

  it('keeps the rounds of an AMRAP the athlete\'s', () => {
    const amrap = part([block(undefined, [mv('Thruster', 10, { equipment: 'barbell' }), mv('Pull-up', 15)])], { mode: 'amrap', workSeconds: 720 });
    const ex = recipeToExercise(amrap, 'text');
    expect(ex.suggestedSets).toBe(1);
    expect(ex.movements?.map((m) => m.reps)).toEqual([10, 15]);
    expect(ex.workDuration).toBe(720);
  });

  it('names each minute of a rotating EMOM by the board\'s own label', () => {
    const emom = part([
      block(5, [
        block(1, [mv('Deadlift', 8, { equipment: 'barbell' })], { label: 'Min 1' }),
        block(1, [mv('Push-up', 12)], { label: 'Min 2' }),
        block(1, [mv('Box Jump', 15)], { label: 'Min 3' }),
      ]),
    ], { mode: 'emom', intervalSeconds: 60, intervalCount: 15 });
    const ex = recipeToExercise(emom, 'text');
    expect(ex.suggestedSets).toBe(5);
    expect(ex.movements?.map((m) => m.stationLabel)).toEqual(['Min 1', 'Min 2', 'Min 3']);
  });

  it('gives each separately scored block its own score', () => {
    const abc = part([
      block(undefined, [mv('Burpee', 10)], { label: 'A', score: 'rounds' }),
      block(undefined, [mv('Air Squat', 20)], { label: 'B', score: 'rounds' }),
    ], { mode: 'amrap_intervals' });
    const ex = recipeToExercise(abc, 'text');
    expect(ex.sections?.map((s) => [s.label, s.scoreType, s.rounds])).toEqual([['A', 'rounds', undefined], ['B', 'rounds', undefined]]);
  });

  it('carries a women/men pair as both columns plus the board\'s own text', () => {
    const bike = part([block(6, [{ movement: { name: 'Echo Bike', kind: 'calories', amount: { women: 8, men: 10 }, equipment: 'none' } }])], { mode: 'emom' });
    const [m] = recipeToExercise(bike, 'text').movements ?? [];
    expect(m).toMatchObject({ rxCalories: { male: 10, female: 8 }, repsDisplay: '8/10', unit: 'cal', inputType: 'calories' });
    expect(m.calories).toBeUndefined();
  });

  it('says what a range and a max are', () => {
    const p = part([block(3, [
      { movement: { name: 'Pull-up', kind: 'reps', amount: { low: 10, high: 12 }, equipment: 'none' } },
      { movement: { name: 'Echo Bike', kind: 'calories', amount: { max: true }, equipment: 'none' } },
    ])], { mode: 'emom' });
    const [range, max] = recipeToExercise(p, 'text').movements ?? [];
    expect(range).toMatchObject({ repsDisplay: '10-12' });
    expect(range.reps).toBeUndefined();
    expect(max).toMatchObject({ isMaxReps: true, maxMetric: 'calories' });
    expect(max.calories).toBeUndefined();
  });

  it('marks a partner part and the work done together', () => {
    const pairs = part([block(10, [
      { movement: { name: 'Run', kind: 'distance', amount: { value: 200 }, equipment: 'none', shared: 'together' } },
      mv('Wall Ball', 20, { equipment: 'other', shared: 'split' }),
    ])], { mode: 'for_time', activeShare: 0.6 }, { teamSize: 2, share: 0.5 });
    const ex = recipeToExercise(pairs, 'text');
    expect(ex).toMatchObject({ partnerWorkout: true, partnerSplit: 'rounds', personalRounds: 5, activeShare: 0.6 });
    expect(ex.movements?.[0]).toMatchObject({ together: true });
    expect(recipeToParsedWorkout(pairs, 'text')).toMatchObject({ partnerWorkout: true, teamSize: 2, format: 'for_time', scoreType: 'time' });
  });

  it('keeps an accessory part secondary and a strength part on the strength format', () => {
    const accessory = part([block(3, [mv('Plank', 45)])], { mode: 'bodyweight' }, { kind: 'accessory' });
    expect(recipeToExercise(accessory, 'text').isSecondary).toBe(true);
    const strength = part([block(5, [mv('Back Squat', 5, { equipment: 'barbell' })])], { mode: 'strength', score: 'load' }, { kind: 'strength' });
    expect(recipeToParsedWorkout(strength, 'text')).toMatchObject({ format: 'strength', scoreType: 'load', type: 'strength' });
  });
});
