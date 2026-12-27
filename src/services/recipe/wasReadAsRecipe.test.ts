import { describe, it, expect } from 'vitest';
import type { Exercise, ParsedExercise } from '../../types';
import type { PartRecipe } from './types';
import { wasReadAsRecipe } from './wasReadAsRecipe';
import { withPrescribedSets, toLoggedJson } from '../loggedRecord';
import { getPrescribedRoundCount, getPrescriptionRepeatCount } from '../../components/celebration/helpers';

// A part the AI read as a recipe has answered its structure; the board's words may not overrule it.

const savedPart = (over: Partial<Exercise> = {}): Exercise => ({
  id: 'exercise-0', name: 'Metcon', type: 'wod', prescription: '', sets: [],
  movements: [{ name: 'Burpee', equipment: 'none', recipePath: '0' }],
  ...over,
} as Exercise);

describe('was this part read by the AI?', () => {
  it('a fresh part carries its recipe; a saved one, its places in it', () => {
    expect(wasReadAsRecipe({ recipe: {} as PartRecipe })).toBe(true);
    expect(wasReadAsRecipe(savedPart())).toBe(true);
    expect(wasReadAsRecipe({ sections: [{ movements: [{ recipePath: '0.1' }] }] })).toBe(true);
  });

  it('a part saved before the recipe reader was not', () => {
    expect(wasReadAsRecipe(savedPart({ movements: [{ name: 'Burpee', equipment: 'none' }] as Exercise['movements'] }))).toBe(false);
    expect(wasReadAsRecipe(null)).toBe(false);
  });
});

describe('the poster\'s round count on a part the AI read', () => {
  it('is the AI\'s set count — never a number from another part\'s words', () => {
    const part = savedPart({ suggestedSets: 5, prescription: '5 rounds for time' });
    const sessionText = 'Skill: :30 work/:15 rest x 6 sets\n\nMetcon: 5 rounds for time';
    expect(getPrescribedRoundCount([part], sessionText)).toBe(5);
    expect(getPrescriptionRepeatCount(part)).toBe(5);
  });

  it('with no set count answered, it is what the athlete logged — not what the words say', () => {
    const amrap = savedPart({ rounds: 7, prescription: '20 min AMRAP', loggingMode: 'amrap' });
    expect(getPrescribedRoundCount([amrap], 'Warm-up: 3 rounds for time\n\n20 min AMRAP')).toBe(7);
  });

  it('a part saved before the recipe reader still reads its words', () => {
    const legacy = savedPart({ movements: [{ name: 'Burpee', equipment: 'none' }] as Exercise['movements'], prescription: '4 rounds for time' });
    expect(getPrescribedRoundCount([legacy], '4 rounds for time')).toBe(4);
  });
});

describe('older saves keep the AI\'s set count in their record', () => {
  const read = { name: 'Metcon', type: 'wod', prescription: '', suggestedSets: 4, recipe: {} as PartRecipe, movements: [] } as unknown as ParsedExercise;
  const record = toLoggedJson({ title: 'x', exercises: [read] } as never, [{ exercise: read } as never]);

  it('reads it back onto the saved part', () => {
    expect(withPrescribedSets([savedPart()], record)[0].suggestedSets).toBe(4);
  });

  it('never overwrites what the part kept, nor fills a part that does not match', () => {
    expect(withPrescribedSets([savedPart({ suggestedSets: 3 })], record)[0].suggestedSets).toBe(3);
    expect(withPrescribedSets([savedPart({ name: 'Strength' })], record)[0].suggestedSets).toBeUndefined();
    expect(withPrescribedSets([savedPart()], undefined)[0].suggestedSets).toBeUndefined();
  });
});
