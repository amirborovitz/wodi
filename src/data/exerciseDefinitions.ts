/**
 * Exercise definitions with alternatives/scaling options.
 *
 * Architecture: This file serves as local data now, but interfaces are designed
 * for future Firebase migration. When ready, replace getExerciseAlternatives()
 * with a Firebase query + local cache.
 */

// Types for exercise definitions (Firebase-ready)
export interface ExerciseAlternative {
  name: string;
  ratio?: number;                    // 3 singles = 1 DU → ratio: 3
  distanceMultiplier?: number;       // For cardio conversions (100m run = 125m row → 1.25)
  type: 'easier' | 'equivalent' | 'harder';
}

export interface ExerciseDefinition {
  id: string;
  name: string;
  aliases: string[];
  category: 'strength' | 'cardio' | 'skill' | 'gymnastics';

  // Measurement options
  defaultUnit?: 'reps' | 'distance' | 'calories' | 'time';
  supportsUnits?: ('reps' | 'distance' | 'calories' | 'time')[];

  // Scaling alternatives
  alternatives: ExerciseAlternative[];
}

// ============================================
// CARDIO EQUIPMENT - distance conversions
// Standard: 100m run = 125m row = 300m bike
// ============================================

const CARDIO_EXERCISES: ExerciseDefinition[] = [
  {
    id: 'run',
    name: 'Run',
    aliases: ['run', 'running', 'sprint'],
    category: 'cardio',
    defaultUnit: 'distance',
    supportsUnits: ['distance', 'time', 'calories'],
    alternatives: [
      { name: 'Row', distanceMultiplier: 1.25, type: 'equivalent' },
      { name: 'Echo Bike', distanceMultiplier: 3, type: 'equivalent' },
      { name: 'Assault Bike', distanceMultiplier: 3, type: 'equivalent' },
      { name: 'Ski Erg', distanceMultiplier: 1.25, type: 'equivalent' },
      { name: 'AirRunner', distanceMultiplier: 1, type: 'equivalent' },
      { name: 'Burpees', ratio: 0.1, type: 'equivalent' }, // ~10 burpees per 100m
    ],
  },
  {
    id: 'row',
    name: 'Row',
    aliases: ['row', 'rowing', 'rower'],
    category: 'cardio',
    defaultUnit: 'distance',
    supportsUnits: ['distance', 'calories', 'time'],
    alternatives: [
      { name: 'Run', distanceMultiplier: 0.8, type: 'equivalent' },
      { name: 'Echo Bike', distanceMultiplier: 2.4, type: 'equivalent' },
      { name: 'Assault Bike', distanceMultiplier: 2.4, type: 'equivalent' },
      { name: 'Ski Erg', distanceMultiplier: 1, type: 'equivalent' },
      { name: 'Burpees', ratio: 0.08, type: 'equivalent' },
    ],
  },
  {
    id: 'bike',
    name: 'Bike',
    aliases: ['bike', 'air bike', 'airbike', 'stationary bike'],
    category: 'cardio',
    defaultUnit: 'calories',
    supportsUnits: ['calories', 'distance', 'time'],
    alternatives: [
      { name: 'Echo Bike', type: 'equivalent' },
      { name: 'Assault Bike', type: 'equivalent' },
      { name: 'Run', distanceMultiplier: 0.33, type: 'equivalent' },
      { name: 'Row', distanceMultiplier: 0.42, type: 'equivalent' },
      { name: 'Ski Erg', distanceMultiplier: 0.42, type: 'equivalent' },
      { name: 'Burpees', ratio: 0.5, type: 'equivalent' }, // ~1 burpee per 2 cal
    ],
  },
  {
    id: 'echo-bike',
    name: 'Echo Bike',
    aliases: ['echo bike', 'echo'],
    category: 'cardio',
    defaultUnit: 'calories',
    supportsUnits: ['calories', 'distance', 'time'],
    alternatives: [
      { name: 'Assault Bike', type: 'equivalent' },
      { name: 'Bike', type: 'equivalent' },
      { name: 'Run', distanceMultiplier: 0.33, type: 'equivalent' },
      { name: 'Row', distanceMultiplier: 0.42, type: 'equivalent' },
      { name: 'Ski Erg', distanceMultiplier: 0.42, type: 'equivalent' },
      { name: 'Burpees', ratio: 0.5, type: 'equivalent' },
    ],
  },
  {
    id: 'assault-bike',
    name: 'Assault Bike',
    aliases: ['assault bike', 'assault'],
    category: 'cardio',
    defaultUnit: 'calories',
    supportsUnits: ['calories', 'distance', 'time'],
    alternatives: [
      { name: 'Echo Bike', type: 'equivalent' },
      { name: 'Bike', type: 'equivalent' },
      { name: 'Run', distanceMultiplier: 0.33, type: 'equivalent' },
      { name: 'Row', distanceMultiplier: 0.42, type: 'equivalent' },
      { name: 'Ski Erg', distanceMultiplier: 0.42, type: 'equivalent' },
      { name: 'Burpees', ratio: 0.5, type: 'equivalent' },
    ],
  },
  {
    id: 'ski',
    name: 'Ski Erg',
    aliases: ['ski', 'ski erg', 'skierg'],
    category: 'cardio',
    defaultUnit: 'distance',
    supportsUnits: ['distance', 'calories', 'time'],
    alternatives: [
      { name: 'Row', distanceMultiplier: 1, type: 'equivalent' },
      { name: 'Echo Bike', distanceMultiplier: 2.4, type: 'equivalent' },
      { name: 'Assault Bike', distanceMultiplier: 2.4, type: 'equivalent' },
      { name: 'Run', distanceMultiplier: 0.8, type: 'equivalent' },
      { name: 'Burpees', ratio: 0.08, type: 'equivalent' },
    ],
  },
  {
    id: 'burpees',
    name: 'Burpees',
    aliases: ['burpee', 'burpees'],
    category: 'cardio',
    defaultUnit: 'reps',
    supportsUnits: ['reps', 'time'],
    alternatives: [
      { name: 'Run', distanceMultiplier: 10, type: 'equivalent' }, // 1 burpee ≈ 10m
      { name: 'Row', distanceMultiplier: 12.5, type: 'equivalent' },
      { name: 'Echo Bike', ratio: 2, type: 'equivalent' }, // 1 burpee ≈ 2 cal
      { name: 'Assault Bike', ratio: 2, type: 'equivalent' },
      { name: 'Box Jump', type: 'equivalent' },
    ],
  },
];

// ============================================
// GYMNASTICS - scaling options
// ============================================

const GYMNASTICS_EXERCISES: ExerciseDefinition[] = [
  {
    id: 'pullup',
    name: 'Pull-up',
    aliases: ['pull-up', 'pullup', 'pull up', 'pullups', 'pull-ups'],
    category: 'gymnastics',
    defaultUnit: 'reps',
    alternatives: [
      { name: 'Ring Rows', type: 'easier' },
      { name: 'Banded Pull-ups', type: 'easier' },
      { name: 'Jumping Pull-ups', type: 'easier' },
      { name: 'Chest-to-Bar', type: 'harder' },
      { name: 'Ring Muscle-up', type: 'harder' },
    ],
  },
  {
    id: 'c2b',
    name: 'Chest-to-Bar',
    aliases: ['chest-to-bar', 'c2b', 'chest to bar', 'ctb'],
    category: 'gymnastics',
    defaultUnit: 'reps',
    alternatives: [
      { name: 'Pull-ups', type: 'easier' },
      { name: 'Banded C2B', type: 'easier' },
      { name: 'Jumping C2B', type: 'easier' },
    ],
  },
  {
    id: 'ring-muscleup',
    name: 'Ring Muscle-up',
    aliases: ['muscle-up', 'muscleup', 'muscle up', 'ring muscle-up', 'ring muscle up', 'rmu'],
    category: 'gymnastics',
    defaultUnit: 'reps',
    alternatives: [
      { name: 'Chest-to-Bar Pull-ups', type: 'easier' },
      { name: 'Banded Muscle-ups', type: 'easier' },
      { name: 'Jumping Muscle-ups', type: 'easier' },
      { name: 'Pull-ups', ratio: 2, type: 'easier' },
      { name: 'Bar Muscle-up', type: 'harder' },
    ],
  },
  {
    id: 'bar-muscleup',
    name: 'Bar Muscle-up',
    aliases: ['bar muscle-up', 'bar muscle up', 'bmu', 'b.m.u'],
    category: 'gymnastics',
    defaultUnit: 'reps',
    alternatives: [
      { name: 'Ring Muscle-up', type: 'easier' },
      { name: 'Chest-to-Bar Pull-ups', type: 'easier' },
      { name: 'Banded Muscle-ups', type: 'easier' },
      { name: 'Jumping Muscle-ups', type: 'easier' },
      { name: 'Pull-ups', ratio: 2, type: 'easier' },
    ],
  },
  {
    id: 'hspu',
    name: 'Handstand Push-up',
    aliases: ['hspu', 'handstand push-up', 'handstand pushup', 'hspus'],
    category: 'gymnastics',
    defaultUnit: 'reps',
    alternatives: [
      { name: 'Pike Push-ups', type: 'easier' },
      { name: 'Box HSPU', type: 'easier' },
      { name: 'DB Press', type: 'easier' },
      { name: 'Strict HSPU', type: 'harder' },
      { name: 'Deficit HSPU', type: 'harder' },
    ],
  },
  {
    id: 'toes2bar',
    name: 'Toes-to-Bar',
    aliases: ['toes-to-bar', 't2b', 'toes to bar', 'ttb'],
    category: 'gymnastics',
    defaultUnit: 'reps',
    alternatives: [
      { name: 'Knees-to-Elbows', type: 'easier' },
      { name: 'Hanging Knee Raises', type: 'easier' },
      { name: 'V-ups', type: 'easier' },
      { name: 'Sit-ups', ratio: 2, type: 'easier' },
    ],
  },
  {
    id: 'pistol',
    name: 'Pistol',
    aliases: ['pistol', 'pistol squat', 'pistols', 'single leg squat'],
    category: 'gymnastics',
    defaultUnit: 'reps',
    alternatives: [
      { name: 'Box Pistols', type: 'easier' },
      { name: 'Lunges', ratio: 2, type: 'easier' },
      { name: 'Air Squats', ratio: 3, type: 'easier' },
    ],
  },
  {
    id: 'double-under',
    name: 'Double-under',
    aliases: ['double-under', 'du', 'double under', 'dubs', 'double-unders'],
    category: 'skill',
    defaultUnit: 'reps',
    alternatives: [
      { name: 'Single-unders', ratio: 2, type: 'easier' },
      { name: 'Burpees', ratio: 0.3, type: 'easier' },
      { name: 'Penguin Jumps', ratio: 2, type: 'easier' },
      { name: 'Triple-unders', ratio: 0.5, type: 'harder' },
      // Cardio machine equivalents (calories), not native jump-rope alternates
      { name: 'Bike', ratio: 0.3, type: 'equivalent' },
      { name: 'Echo Bike', ratio: 0.3, type: 'equivalent' },
      { name: 'Assault Bike', ratio: 0.3, type: 'equivalent' },
      { name: 'Row', ratio: 0.3, type: 'equivalent' },
      { name: 'Ski Erg', ratio: 0.3, type: 'equivalent' },
    ],
  },
  {
    id: 'single-under',
    name: 'Single-under',
    aliases: ['single-under', 'su', 'single under', 'singles', 'single-unders'],
    category: 'skill',
    defaultUnit: 'reps',
    alternatives: [
      { name: 'Burpees', ratio: 0.1, type: 'easier' },
      { name: 'Penguin Jumps', ratio: 0.67, type: 'easier' },
      { name: 'Double-unders', ratio: 0.5, type: 'harder' },
      // Cardio machine equivalents (calories), not native jump-rope alternates
      { name: 'Bike', ratio: 0.15, type: 'equivalent' },
      { name: 'Echo Bike', ratio: 0.15, type: 'equivalent' },
      { name: 'Assault Bike', ratio: 0.15, type: 'equivalent' },
      { name: 'Row', ratio: 0.15, type: 'equivalent' },
      { name: 'Ski Erg', ratio: 0.15, type: 'equivalent' },
    ],
  },
  {
    id: 'rope-climb',
    name: 'Rope Climb',
    aliases: ['rope climb', 'rope climbs', 'rc'],
    category: 'gymnastics',
    defaultUnit: 'reps',
    alternatives: [
      { name: 'Rope Pulls (lying)', ratio: 3, type: 'easier' },
      { name: 'Ring Rows', ratio: 5, type: 'easier' },
      { name: 'Legless Rope Climb', type: 'harder' },
    ],
  },
  {
    id: 'ring-dip',
    name: 'Ring Dip',
    aliases: ['ring dip', 'ring dips'],
    category: 'gymnastics',
    defaultUnit: 'reps',
    alternatives: [
      { name: 'Box Dips', type: 'easier' },
      { name: 'Banded Ring Dips', type: 'easier' },
      { name: 'Push-ups', ratio: 2, type: 'easier' },
    ],
  },
];

// ============================================
// PLYOMETRIC / BOX - jump scaling options
//
// No 'harder' entries here on purpose: getDefaultEasierAlternative() treats any
// movement listed as 'harder' as one to auto-scale DOWN at logging entry
// (AddWorkoutScreen → getDefaultAlternativesForExercise). Box Jump Over is
// standard Rx, not an advanced skill, so it stays 'equivalent' — swapping is a
// choice the athlete makes, never a default.
//
// Order matters: 'Box Jump Over' must precede 'Box Jump' because
// findExerciseDefinition() matches aliases on word boundaries, so the alias
// "box jump" would otherwise claim "Box Jump Over" first.
// ============================================

const PLYOMETRIC_EXERCISES: ExerciseDefinition[] = [
  {
    id: 'box-jump-over',
    name: 'Box Jump Over',
    aliases: ['box jump over', 'box jump overs', 'box jump-over', 'box jump-overs', 'bjo'],
    category: 'gymnastics',
    defaultUnit: 'reps',
    supportsUnits: ['reps', 'time'],
    alternatives: [
      { name: 'Step-overs', type: 'easier' },
      { name: 'Step-ups', type: 'easier' },
      { name: 'Squat Jumps', type: 'easier' },
      { name: 'Box Jump', type: 'equivalent' },
      { name: 'Burpees', type: 'equivalent' },
    ],
  },
  {
    id: 'box-jump',
    name: 'Box Jump',
    aliases: ['box jump', 'box jumps'],
    category: 'gymnastics',
    defaultUnit: 'reps',
    supportsUnits: ['reps', 'time'],
    alternatives: [
      { name: 'Step-ups', type: 'easier' },        // 1:1 — the universal box-jump scale
      { name: 'Squat Jumps', type: 'easier' },     // 1:1 — same stimulus, no box
      { name: 'Air Squats', ratio: 2, type: 'easier' }, // zero-impact fallback
      { name: 'Box Jump Over', type: 'equivalent' },
      { name: 'Burpees', type: 'equivalent' },
    ],
  },
  {
    id: 'step-up',
    name: 'Step-up',
    aliases: ['step-up', 'step-ups', 'step up', 'step ups', 'box step-up', 'box step-ups', 'box step up', 'box step ups'],
    category: 'gymnastics',
    defaultUnit: 'reps',
    supportsUnits: ['reps', 'time'],
    alternatives: [
      { name: 'Air Squats', type: 'easier' },
      { name: 'Lunges', type: 'equivalent' },
      { name: 'Box Jump', type: 'equivalent' },
    ],
  },
];

// ============================================
// ALL EXERCISES
// ============================================

const ALL_EXERCISES: ExerciseDefinition[] = [
  ...CARDIO_EXERCISES,
  ...GYMNASTICS_EXERCISES,
  ...PLYOMETRIC_EXERCISES,
];

// ============================================
// LOOKUP FUNCTIONS
// ============================================

/**
 * Escape special regex characters
 */
function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Find an exercise definition by name (checks name and aliases)
 */
export function findExerciseDefinition(name: string): ExerciseDefinition | null {
  const normalized = name.toLowerCase().trim();

  for (const exercise of ALL_EXERCISES) {
    // Exact name match
    if (exercise.name.toLowerCase() === normalized) return exercise;

    // Word-boundary alias match (not substring)
    if (exercise.aliases.some(alias => {
      const regex = new RegExp(`\\b${escapeRegex(alias)}\\b`, 'i');
      return regex.test(normalized);
    })) {
      return exercise;
    }
  }

  return null;
}

/**
 * Get alternatives for a movement
 */
export function getExerciseAlternatives(name: string): ExerciseAlternative[] {
  const definition = findExerciseDefinition(name);
  return definition?.alternatives || [];
}

/**
 * Get the relative type between a movement and an alternative, if defined.
 */
export function getAlternativeType(
  originalName: string,
  alternativeName: string
): ExerciseAlternative['type'] | null {
  // "Single Unders" and "Single Under" are one movement: the table writes some names in the plural.
  const normalize = (value: string) => value.toLowerCase().replace(/[-\s]+/g, ' ').replace(/s\b/g, '').trim();
  const altFromOriginal = getExerciseAlternatives(originalName)
    .find(a => normalize(a.name) === normalize(alternativeName));
  if (altFromOriginal) return altFromOriginal.type;

  const altFromReverse = getExerciseAlternatives(alternativeName)
    .find(a => normalize(a.name) === normalize(originalName));
  if (!altFromReverse) return null;
  if (altFromReverse.type === 'easier') return 'harder';
  if (altFromReverse.type === 'harder') return 'easier';
  return 'equivalent';
}

/**
 * If the movement is a known harder option, return the easier default.
 */
export function getDefaultEasierAlternative(name: string): string | null {
  const normalize = (value: string) => value.toLowerCase().replace(/[-\s]+/g, ' ').trim();
  const normalized = normalize(name);
  for (const exercise of ALL_EXERCISES) {
    const match = exercise.alternatives.find(
      alt => alt.type === 'harder' && normalize(alt.name) === normalized
    );
    if (match) return exercise.name;
  }
  return null;
}

/**
 * Check if an exercise supports a specific unit
 */
export function exerciseSupportsUnit(name: string, unit: 'reps' | 'distance' | 'calories' | 'time'): boolean {
  const definition = findExerciseDefinition(name);
  if (!definition) return unit === 'reps'; // Default: assume reps
  return definition.supportsUnits?.includes(unit) || definition.defaultUnit === unit;
}

/**
 * Check if a movement is a cardio exercise
 */
export function isCardioExercise(name: string): boolean {
  const definition = findExerciseDefinition(name);
  return definition?.category === 'cardio';
}

/**
 * Check if a movement has scaling alternatives
 */
export function hasAlternatives(name: string): boolean {
  return getExerciseAlternatives(name).length > 0;
}

/**
 * Get distance multiplier when substituting one exercise for another
 */
export function getDistanceMultiplier(originalName: string, alternativeName: string): number {
  const alternatives = getExerciseAlternatives(originalName);
  const alt = alternatives.find(a => a.name.toLowerCase() === alternativeName.toLowerCase());
  return alt?.distanceMultiplier || 1;
}

/**
 * Get rep ratio when substituting (e.g., 3 singles = 1 DU)
 */
export function getRepRatio(originalName: string, alternativeName: string): number {
  const alternatives = getExerciseAlternatives(originalName);
  const alt = alternatives.find(a => a.name.toLowerCase() === alternativeName.toLowerCase());
  return alt?.ratio || 1;
}

// ============================================
// MOVEMENT CATEGORY CLASSIFICATION (for PR screen)
// ============================================

export type MovementCategory = 'weightlifting' | 'gymnastics' | 'monostructural' | 'benchmark';

const WEIGHTLIFTING_PATTERNS = [
  'deadlift', 'clean', 'jerk', 'snatch', 'squat', 'press', 'thruster',
  'swing', 'lunge', 'curl', 'extension', 'pullover',
  'kettlebell', 'kb', 'dumbbell', 'db', 'barbell', 'bb',
  'goblet', 'sumo', 'rdl', 'romanian', 'front rack', 'overhead',
  'wall ball', 'ball slam', 'med ball', 'sandbag', 'bench',
];

const GYMNASTICS_CATEGORY_PATTERNS = [
  'handstand', 'hspu', 'muscle-up', 'muscle up', 'pistol', 'l-sit',
  'ring', 'rope climb', 'peg board', 'pegboard', 'planche', 'lever',
  'strict', 'kipping', 'butterfly', 'toes to bar', 't2b',
  'knees to elbow', 'k2e', 'chest to bar', 'c2b',
  'pull-up', 'pullup', 'push-up', 'pushup', 'dip',
  'sit-up', 'situp', 'burpee',
];

const MONOSTRUCTURAL_PATTERNS = [
  'run', 'row', 'bike', 'ski', 'swim', 'jump rope',
  'double under', 'single under', 'du', 'su',
  'air runner', 'assault bike', 'echo bike',
];

const BENCHMARK_NAMES = [
  'fran', 'murph', 'grace', 'diane', 'helen', 'elizabeth',
  'isabel', 'jackie', 'karen', 'linda', 'nancy', 'annie',
  'dt', 'cindy', 'mary', 'amanda', 'barbara', 'chelsea',
  'eva', 'filthy fifty', 'fight gone bad', 'kelly', 'lynne',
  'king kong', 'the chief', 'nate', 'randy',
];

// The benchmarks whose RECORD is a clock — a faster time beats a slower one. The rest are
// scored in rounds (Cindy, Mary, Nate, The Chief) or reps (Fight Gone Bad, Lynne), so a
// duration on those docs is elapsed session time, not a result, and must never rank them.
const FOR_TIME_BENCHMARKS = new Set([
  'fran', 'grace', 'diane', 'helen', 'elizabeth', 'isabel', 'jackie', 'karen',
  'linda', 'nancy', 'annie', 'dt', 'amanda', 'barbara', 'eva', 'kelly',
  'filthy fifty', 'murph', 'randy', 'king kong',
]);

// Names whose title case isn't just capitalised words.
const BENCHMARK_DISPLAY_OVERRIDES: Record<string, string> = { dt: 'DT' };

// Longest first, so a multi-word name ("fight gone bad") is tested before any single
// word inside it could claim the title.
const SORTED_BENCHMARK_NAMES = [...BENCHMARK_NAMES].sort((a, b) => b.length - a.length);

/**
 * The benchmark WOD a workout title names, or null. Matched on word boundaries so
 * "Fran (scaled)" and "Benchmark: DT" both resolve while "Wednesday" never yields "DT".
 * Returns the display-cased name ("Fran", "DT", "Fight Gone Bad").
 */
export function matchBenchmarkName(title: string): string | null {
  const lower = title.toLowerCase().trim();
  for (const name of SORTED_BENCHMARK_NAMES) {
    if (new RegExp(`\\b${escapeRegex(name)}\\b`, 'i').test(lower)) {
      return BENCHMARK_DISPLAY_OVERRIDES[name] ?? toTitleCase(name);
    }
  }
  return null;
}

/** True when this benchmark is scored by total time (a faster clock is the better record). */
export function isForTimeBenchmark(name: string): boolean {
  return FOR_TIME_BENCHMARKS.has(name.toLowerCase().trim());
}

export function getMovementCategory(name: string): MovementCategory {
  const lower = name.toLowerCase().trim();

  if (BENCHMARK_NAMES.some(b => lower === b)) return 'benchmark';
  if (MONOSTRUCTURAL_PATTERNS.some(p => lower.includes(p))) return 'monostructural';
  if (GYMNASTICS_CATEGORY_PATTERNS.some(p => lower.includes(p))) return 'gymnastics';
  if (WEIGHTLIFTING_PATTERNS.some(p => lower.includes(p))) return 'weightlifting';

  return 'weightlifting';
}

function toTitleCase(name: string): string {
  return name.replace(/\b\w/g, c => c.toUpperCase());
}
