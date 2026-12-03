/**
 * THE movement registry — the one answer to "which movement is this?", for every
 * part of the app that asks: records and PRs, stats, the recap, Wodi.
 *
 * Replaces the old `MOVEMENT_FAMILIES` table, whose matching was ORDER-DEPENDENT:
 * the first family whose alias matched won, so every new alias risked silently
 * re-routing an existing movement ("Squat Clean" had to meet Clean before Squat).
 * Here a known movement is an exact keyed lookup, and the only fuzzy path —
 * longest-phrase match — is order-independent by construction.
 *
 * Three grains, all needed, deliberately kept apart:
 *   - `identity`      — THE name of the movement. "Dumbbell Push Press" ≠ "Push Press".
 *                       Records, PRs, stats and Wodi's habits key on it, and nothing
 *                       else may invent a second one. Only a confident match earns an
 *                       entry's name; a qualified name the registry can't place keeps
 *                       its own, so an unknown drill never lands in a known lift's record.
 *   - `canonicalName` — the registry entry the name landed on, fuzzy matches included.
 *                       What the recap groups machines and sub-lines by.
 *   - `familyId`      — coarse. Push Press and Push Jerk are both Shoulder to Overhead.
 *
 * FAMILIES ARE A CLOSED SET. An unrecognised movement resolves to `familyId: null`
 * and gets flagged for triage — it never invents a family, and it never headlines
 * a recap. Growing the family list is a human decision, not a parse-time one.
 *
 * Display is NOT this module's business. `MovementTotal.name` is the coach's own
 * wording and the only thing posters render; nothing here reads or rewrites it.
 */
import { MOVEMENT_REGISTRY_SEED } from './movementRegistry.seed';

// ── Families: the closed set ─────────────────────────────────────────────────

export const MOVEMENT_FAMILY_IDS = [
  // Barbell / implement-split lifts. A KB snatch and a barbell snatch are
  // different lifts, so the implement is part of the row's identity.
  'clean', 'snatch', 'clean_and_jerk', 'thruster', 'shoulder_to_overhead',
  'deadlift', 'sumo_deadlift_high_pull', 'bench_press', 'strength_row',
  'swing', 'good_morning', 'hip_thrust', 'curl', 'carry',

  // Pattern-first. The movement pattern is the story and the implement is a
  // variant, not an identity — an air squat and a goblet squat are both squats.
  'squat', 'lunge', 'step_up', 'box_jump', 'burpee', 'push_up', 'pull_up',
  'dip', 'toes_to_bar', 'muscle_up', 'sit_up', 'core', 'pistol',
  'handstand_push_up', 'handstand_walk', 'wall_walk', 'wall_ball', 'ring_row',
  'rope_climb', 'double_under', 'single_under', 'devil_press', 'man_maker',
  'turkish_get_up', 'shoulder_prehab',

  // Cardio. Measured in metres and calories, never reps — these are rolled up
  // by `buildCardioStats` and never reach the rep ledger.
  'bike', 'row_erg', 'ski', 'run', 'swim',
] as const;

export type MovementFamilyId = typeof MOVEMENT_FAMILY_IDS[number];

export type MovementImplement =
  | 'barbell' | 'kettlebell' | 'dumbbell' | 'machine' | 'bodyweight';

/**
 * What KIND of work a family is — the axis that decides which movements may be
 * compared with which.
 *
 * The recap's founding complaint: 4,250 double-unders outranking 100 cleans and
 * implying the skipping mattered more. Reps are not a universal currency, so a
 * family only ever competes inside its own category.
 *
 *  - `strength`     — loaded work. Ranked by reps, and by tonnage where weight is known.
 *  - `gymnastics`   — bodyweight skill. Ranked by reps against other gymnastics.
 *  - `conditioning` — movements whose rep counts are naturally an order of magnitude
 *                     larger (double-unders, burpees). Real work, own section, never
 *                     allowed to headline the movement board.
 *  - `core`         — midline accessory work: twists, leg raises, sit-ups. Cheap to
 *                     repeat by the hundred and nobody's month was defined by it.
 *                     Its own category rather than `gymnastics`, because filing it
 *                     next to muscle-ups is what let 605 sit-ups outrank 603 cleans.
 *  - `cardio`       — measured in metres and calories, never reps. Kept out of the
 *                     rep ledger entirely by `buildMoveStats`.
 *  - `accessory`    — prehab and odds and ends. Counted, never featured.
 */
export type MovementCategory =
  | 'strength' | 'gymnastics' | 'conditioning' | 'core' | 'cardio' | 'accessory';

/**
 * The one ladder that decides which work outranks which — lower wins.
 *
 * Reps are not a universal currency, so category comes before rep count in every
 * ranking the recap does. This is the whole answer to "why did Core get more
 * screen time than the barbell": it isn't a threshold or a weighting, it's an
 * order, and no rep count can climb it.
 *
 * Cardio sits outside the rep board entirely (it has its own hero card in its own
 * units) and is ranked last only so the map is total.
 */
const CATEGORY_PRIORITY: Record<MovementCategory, number> = {
  strength: 0,
  gymnastics: 1,
  conditioning: 2,
  core: 3,
  accessory: 4,
  cardio: 5,
};

/** The implements you load and pick up, as opposed to moving your own body. */
const LOADED_IMPLEMENTS: readonly MovementImplement[] = ['barbell', 'dumbbell', 'kettlebell'];

/**
 * True when the work was done under an external load.
 *
 * The axis the category ladder can't see: the registry files Step-up, Wall Ball and
 * a bodyweight Squat as `strength` alongside Clean and Deadlift — correctly, they
 * ARE strength patterns — so within that rung this is what separates 96 barbell
 * cleans from 150 step-ups.
 */
export function isLoadedImplement(implement: MovementImplement): boolean {
  return LOADED_IMPLEMENTS.includes(implement);
}

/** Rank for sorting. Unplaced movements sort behind everything the registry knows. */
export function getCategoryRank(category: MovementCategory | null): number {
  return category === null ? 99 : CATEGORY_PRIORITY[category];
}

interface MovementFamilyDef {
  label: string;
  /**
   * True when the family merges across implements. False means the implement
   * prefixes the row label ("Kettlebell Swing" vs "Dumbbell Swing").
   */
  patternFirst: boolean;
  category: MovementCategory;
  /** Implement assumed when the name names none. CrossFit boards say "5 Cleans", not "5 Barbell Cleans". */
  defaultImplement: MovementImplement;
}

export const MOVEMENT_FAMILIES: Record<MovementFamilyId, MovementFamilyDef> = {
  clean:                  { label: 'Clean',                   patternFirst: false, category: 'strength', defaultImplement: 'barbell' },
  snatch:                 { label: 'Snatch',                  patternFirst: false, category: 'strength', defaultImplement: 'barbell' },
  clean_and_jerk:         { label: 'Clean & Jerk',            patternFirst: false, category: 'strength', defaultImplement: 'barbell' },
  thruster:               { label: 'Thruster',                patternFirst: false, category: 'strength', defaultImplement: 'barbell' },
  shoulder_to_overhead:   { label: 'Shoulder to Overhead',    patternFirst: false, category: 'strength', defaultImplement: 'barbell' },
  deadlift:               { label: 'Deadlift',                patternFirst: false, category: 'strength', defaultImplement: 'barbell' },
  sumo_deadlift_high_pull:{ label: 'Sumo Deadlift High Pull', patternFirst: false, category: 'strength', defaultImplement: 'barbell' },
  bench_press:            { label: 'Bench Press',             patternFirst: false, category: 'strength', defaultImplement: 'barbell' },
  strength_row:           { label: 'Row',                     patternFirst: false, category: 'strength', defaultImplement: 'barbell' },
  swing:                  { label: 'Swing',                   patternFirst: false, category: 'strength', defaultImplement: 'kettlebell' },
  good_morning:           { label: 'Good Morning',            patternFirst: false, category: 'strength', defaultImplement: 'barbell' },
  hip_thrust:             { label: 'Hip Thrust',              patternFirst: false, category: 'strength', defaultImplement: 'barbell' },
  curl:                   { label: 'Curl',                    patternFirst: false, category: 'accessory', defaultImplement: 'dumbbell' },
  carry:                  { label: 'Carry',                   patternFirst: false, category: 'strength', defaultImplement: 'dumbbell' },

  squat:                  { label: 'Squat',                   patternFirst: true,  category: 'strength', defaultImplement: 'bodyweight' },
  lunge:                  { label: 'Lunge',                   patternFirst: true,  category: 'strength', defaultImplement: 'bodyweight' },
  step_up:                { label: 'Step-up',                 patternFirst: true,  category: 'strength', defaultImplement: 'bodyweight' },
  wall_ball:              { label: 'Wall Ball',               patternFirst: true,  category: 'strength', defaultImplement: 'bodyweight' },
  devil_press:            { label: 'Devil Press',             patternFirst: true,  category: 'strength', defaultImplement: 'dumbbell' },
  man_maker:              { label: 'Man Maker',               patternFirst: true,  category: 'strength', defaultImplement: 'dumbbell' },
  turkish_get_up:         { label: 'Turkish Get-up',          patternFirst: true,  category: 'strength', defaultImplement: 'kettlebell' },

  box_jump:               { label: 'Box Jump',                patternFirst: true,  category: 'gymnastics', defaultImplement: 'bodyweight' },
  push_up:                { label: 'Push-up',                 patternFirst: true,  category: 'gymnastics', defaultImplement: 'bodyweight' },
  pull_up:                { label: 'Pull-up',                 patternFirst: true,  category: 'gymnastics', defaultImplement: 'bodyweight' },
  dip:                    { label: 'Dip',                     patternFirst: true,  category: 'gymnastics', defaultImplement: 'bodyweight' },
  toes_to_bar:            { label: 'Toes to Bar',             patternFirst: true,  category: 'gymnastics', defaultImplement: 'bodyweight' },
  muscle_up:              { label: 'Muscle-up',               patternFirst: true,  category: 'gymnastics', defaultImplement: 'bodyweight' },
  // Midline work, not gymnastics skill. See `core` in MovementCategory.
  sit_up:                 { label: 'Sit-up',                  patternFirst: true,  category: 'core',       defaultImplement: 'bodyweight' },
  core:                   { label: 'Core',                    patternFirst: true,  category: 'core',       defaultImplement: 'bodyweight' },
  pistol:                 { label: 'Pistol',                  patternFirst: true,  category: 'gymnastics', defaultImplement: 'bodyweight' },
  handstand_push_up:      { label: 'Handstand Push-up',       patternFirst: true,  category: 'gymnastics', defaultImplement: 'bodyweight' },
  handstand_walk:         { label: 'Handstand Walk',          patternFirst: true,  category: 'gymnastics', defaultImplement: 'bodyweight' },
  wall_walk:              { label: 'Wall Walk',               patternFirst: true,  category: 'gymnastics', defaultImplement: 'bodyweight' },
  ring_row:               { label: 'Ring Row',                patternFirst: true,  category: 'gymnastics', defaultImplement: 'bodyweight' },
  rope_climb:             { label: 'Rope Climb',              patternFirst: true,  category: 'gymnastics', defaultImplement: 'bodyweight' },

  // Not lesser work — just work counted in hundreds. A burpee month and a clean
  // month are both real, and putting them on one leaderboard only ever tells you
  // which movement is cheap to repeat.
  burpee:                 { label: 'Burpee',                  patternFirst: true,  category: 'conditioning', defaultImplement: 'bodyweight' },
  double_under:           { label: 'Double Under',            patternFirst: true,  category: 'conditioning', defaultImplement: 'bodyweight' },
  single_under:           { label: 'Single Under',            patternFirst: true,  category: 'conditioning', defaultImplement: 'bodyweight' },

  shoulder_prehab:        { label: 'Shoulder Prehab',         patternFirst: true,  category: 'accessory', defaultImplement: 'bodyweight' },

  bike:                   { label: 'Bike',   patternFirst: true, category: 'cardio', defaultImplement: 'machine' },
  row_erg:                { label: 'Row',    patternFirst: true, category: 'cardio', defaultImplement: 'machine' },
  ski:                    { label: 'Ski',    patternFirst: true, category: 'cardio', defaultImplement: 'machine' },
  run:                    { label: 'Run',    patternFirst: true, category: 'cardio', defaultImplement: 'bodyweight' },
  swim:                   { label: 'Swim',   patternFirst: true, category: 'cardio', defaultImplement: 'bodyweight' },
};

export function getFamilyCategory(familyId: MovementFamilyId | null): MovementCategory | null {
  return familyId === null ? null : MOVEMENT_FAMILIES[familyId].category;
}

/**
 * The ledger row label for a family done with a given implement — implement-
 * prefixed unless the family is pattern-first. The one place that spelling is
 * decided, so a resolved movement and a compound's component row can't disagree
 * about what the same row is called.
 */
export function familyLabelFor(familyId: MovementFamilyId, implement: MovementImplement): string {
  const family = MOVEMENT_FAMILIES[familyId];
  return family.patternFirst ? family.label : `${titleCase(implement)} ${family.label}`;
}

export function isCardioFamily(familyId: MovementFamilyId | null): boolean {
  return getFamilyCategory(familyId) === 'cardio';
}

// ── Registry entries ─────────────────────────────────────────────────────────

export interface MovementRegistryEntry {
  /** Fine-grained name. Variants stay apart at this grain. */
  canonicalName: string;
  family: MovementFamilyId;
  /** Omit to inherit the family's default. */
  implement?: MovementImplement;
  /** What distinguishes this movement inside its family ("American", "Power"). */
  variant?: string;
  /**
   * Extra spellings. The canonical name is always matchable and needn't be
   * repeated here. Modifiers like "alt" / "weighted" are stripped before
   * matching, so they never need listing either.
   */
  aliases?: string[];
  /**
   * Match only when the alias is the ENTIRE name. "Row" alone is the erg;
   * "Bent Over Row" is barbell work, and no word-boundary rule separates them.
   */
  exactOnly?: true;
  /**
   * The name says which pattern was trained but not which LIFT — "Squats" can be
   * back, front, goblet or air; "Press" strict or push; "Row" the erg or a barbell.
   * Reading the board is the parser's call, and a name it left this bare must not
   * open a record bucket: a front squat would be credited to whatever "Squat" holds.
   */
  unresolvedLift?: true;
}

// ── Name normalization ───────────────────────────────────────────────────────

/**
 * Section prefixes the parser sometimes welds onto a movement name
 * ("Buy-in: Dumbbell Hip Thrust"). Stripped before anything else so the
 * movement matches its own registry entry.
 */
const SECTION_PREFIX = /^(buy[\s-]?in|cash[\s-]?out|warm[\s-]?up|cool[\s-]?down|finisher|accessory|part\s*[a-e]|[a-e])\s*[:.]\s*/i;

/**
 * Modifiers that describe HOW a movement was done, not WHICH movement it was.
 * Stripped before lookup so "Alt DB Snatch" finds the "DB Snatch" entry without
 * the registry having to enumerate every prefix combination.
 */
const MODIFIER_WORDS = new Set([
  'alt', 'alternating', 'alternate', 'alternated',
  'weighted', 'loaded', 'single', 'double', 'dual', 'twin', 'pair', 'paired',
  'strict', 'kipping', 'butterfly', 'tempo', 'paused', 'pause',
  // "T&G" flattens to "t g".
  'touch', 'and', 'go', 'tng', 't', 'g', 'unbroken', 'ub', 'max', 'heavy', 'light',
  'seated', 'standing', 'banded', 'assisted', 'partner',
  'right', 'left', 'each', 'side', 'per', 'total', 'together',
]);

/**
 * Words at either END of a name that say how the lift was trained that session,
 * not which lift it is: "Deadlift Strength", "Tall Clean Practice", "Squat For Time".
 * Only stripped from the ends — inside a name they can be part of it.
 */
const EDGE_NOISE: readonly (readonly string[])[] = [
  ['for', 'time'], ['warm', 'up'], ['build', 'up'], ['max', 'effort'],
  ['strength'], ['work'], ['wod'], ['workout'], ['session'], ['practice'], ['skill'],
  ['technique'], ['build'], ['building'], ['ladder'], ['complex'], ['emom'], ['set'],
  ['slow'],
];

const UNIT_WORDS = new Set(['kg', 'lb', 'm', 'km', 'cal', 'sec', 'min', 'rep', 'round']);

/**
 * Drop what a board prints next to a movement but isn't the movement: quantities and
 * loads ("200m", "10", "@24kg") and training-context words at the ends. Never strips
 * a name down to nothing, or to a bare implement ("Barbell Complex" stays itself).
 */
function stripNonMovementWords(words: readonly string[]): string[] {
  const out: string[] = [];
  let afterNumber = false;
  for (const w of words) {
    const isNumber = /^[@~x]?\d/.test(w);
    const skip = isNumber || w === '@' || (afterNumber && (UNIT_WORDS.has(w) || w === 'x'));
    afterNumber = isNumber || (afterNumber && w === '@');
    if (!skip) out.push(w);
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const noise of EDGE_NOISE) {
      if (out.length > noise.length && noise.every((w, i) => out[i] === w)) {
        out.splice(0, noise.length);
        changed = true;
      }
      if (out.length > noise.length && noise.every((w, i) => out[out.length - noise.length + i] === w)) {
        out.splice(out.length - noise.length, noise.length);
        changed = true;
      }
    }
  }
  if (out.length === 0 || out.every(isImplementToken)) return [...words];
  return out;
}

/** Tokens that name the implement outright, whatever else the movement is. */
const IMPLEMENT_TOKENS: ReadonlyArray<readonly [MovementImplement, ReadonlySet<string>]> = [
  ['kettlebell', new Set(['kettlebell', 'kettlebells', 'kb', 'kbs', 'goblet'])],
  ['dumbbell',   new Set(['dumbbell', 'dumbbells', 'db', 'dbs'])],
  // Deliberately NOT 'bar' — that matches "toes to BAR" and "burpees over the BAR".
  ['barbell',    new Set(['barbell', 'bb'])],
];

/**
 * Singularize one word. Boards pluralize freely ("21 Thrusters", "Pike Leg
 * Raises", "Push Presses") and those must collapse onto one row — the live data
 * had `Russian Twist` 360 sitting next to `Russian Twists` 100.
 */
function singularize(word: string): string {
  if (word.length <= 2) return word;
  if (word.endsWith('ies') && word.length > 4) return word.slice(0, -3) + 'y';
  // "presses" → "press". Checked before the bare -s rule, which would give "presse".
  if (word.endsWith('sses') || word.endsWith('ches') || word.endsWith('shes')
    || word.endsWith('xes') || word.endsWith('zes')) {
    return word.slice(0, -2);
  }
  // "raises" → "raise", "burpees" → "burpee". The -ss/-us/-is guards keep
  // singular words that merely end in s intact: "press", "bus", and the
  // anatomical names that show up in accessory work ("tibialis" → "tibiali").
  if (word.endsWith('s') && !word.endsWith('ss') && !word.endsWith('us') && !word.endsWith('is')) {
    return word.slice(0, -1);
  }
  return word;
}

/** Lowercase, flatten separators, drop section prefixes, singularize every word. */
export function normalizeMovementKey(name: string): string {
  return name
    .replace(SECTION_PREFIX, '')
    .toLowerCase()
    .replace(/[-_/+&.,():·"“”]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .map(singularize)
    .join(' ')
    .trim();
}

function detectImplement(words: readonly string[]): MovementImplement | null {
  for (const [implement, tokens] of IMPLEMENT_TOKENS) {
    if (words.some(w => tokens.has(w))) return implement;
  }
  return null;
}

function titleCase(text: string): string {
  return text.replace(/\b\w/g, c => c.toUpperCase());
}

// ── The registry singleton ───────────────────────────────────────────────────

interface CompiledEntry {
  entry: MovementRegistryEntry;
  /** Normalized alias phrases, longest first — including the canonical name. */
  phrases: string[];
}

interface CompiledRegistry {
  /** Normalized name (canonical + every alias) → entry. */
  exact: Map<string, MovementRegistryEntry>;
  /** Only entries eligible for phrase matching, longest phrase first. */
  phraseMatched: { phrase: string; words: string[]; entry: MovementRegistryEntry }[];
}

function compile(entries: readonly MovementRegistryEntry[]): CompiledRegistry {
  const exact = new Map<string, MovementRegistryEntry>();
  const compiled: CompiledEntry[] = [];

  for (const entry of entries) {
    const phrases = [entry.canonicalName, ...(entry.aliases ?? [])]
      .map(normalizeMovementKey)
      .filter(Boolean);
    for (const phrase of phrases) {
      // First writer wins so a later entry can't silently steal an earlier
      // entry's exact key — a duplicate alias is a seed bug, not a behaviour.
      if (!exact.has(phrase)) exact.set(phrase, entry);
    }
    compiled.push({ entry, phrases });
  }

  // Fuzzy matching is about the MOVEMENT, so implement tokens are stripped from
  // the index. Otherwise "Kettlebell Clean" (2 words) outranks "Clean & Jerk"
  // (2 words, fewer characters) and a KB clean & jerk files as a plain clean.
  // The implement is recovered separately by `detectImplement`, which reads the
  // caller's name rather than the matched entry's.
  const byPhrase = new Map<string, { phrase: string; words: string[]; entry: MovementRegistryEntry }>();
  for (const { entry, phrases } of compiled) {
    if (entry.exactOnly) continue;
    for (const phrase of phrases) {
      const stripped = phrase.split(' ').filter(w => !isImplementToken(w));
      // Some abbreviations ARE entirely implement tokens once normalized: "KBS"
      // singularizes to "kb", which is also the kettlebell token. Stripping would
      // drop the entry from the index altogether, so it stays under its own
      // spelling — that is how "American KBS" still finds the swing.
      const words = stripped.length > 0 ? stripped : phrase.split(' ');
      if (words.length === 0) continue;
      const key = words.join(' ');
      const existing = byPhrase.get(key);
      // Several entries collapse to the same stripped phrase ("Clean",
      // "Dumbbell Clean", "Kettlebell Clean" → "clean"). Keep the entry that
      // named no implement, so the winner doesn't depend on declaration order.
      if (existing && (!isGeneric(entry) || isGeneric(existing.entry))) continue;
      byPhrase.set(key, { phrase: key, words, entry });
    }
  }

  const phraseMatched = [...byPhrase.values()]
    // Longest phrase wins, so "clean jerk" beats "clean" regardless of the order
    // entries were declared in. Alphabetical tiebreak keeps it deterministic.
    .sort((a, b) => b.words.length - a.words.length || a.phrase.localeCompare(b.phrase));

  return { exact, phraseMatched };
}

/**
 * A name with everything that never changes the movement taken out — quantities, how-it-was-done
 * words (unless the word is part of a movement's own name: Single Under, Strict Pull-up, Side
 * Plank), word order, plurals, the spelling of the implement. Two names with the same key are one
 * movement and must resolve to one identity; the name tests hold every known name to that.
 */
export function spellingKey(rawName: string): string {
  const naming = new Set(compiled.phraseMatched.flatMap(c => c.words));
  for (const word of compiled.exact.keys()) for (const w of word.split(' ')) naming.add(w);
  return stripNonMovementWords(normalizeMovementKey(rawName).split(' '))
    .filter(w => !MODIFIER_WORDS.has(w) || naming.has(w))
    .map(w => (w === 'goblet' ? w : IMPLEMENT_TOKENS.find(([, tokens]) => tokens.has(w))?.[0] ?? w))
    .sort()
    .join(' ');
}

function isImplementToken(word: string): boolean {
  return IMPLEMENT_TOKENS.some(([, tokens]) => tokens.has(word));
}

/** True when the entry's own name names no implement — the family's plain form. */
function isGeneric(entry: MovementRegistryEntry): boolean {
  return !normalizeMovementKey(entry.canonicalName).split(' ').some(isImplementToken);
}

// Defaults to the bundled seed, so the resolver is fully usable with no Firebase
// and no startup call — tests and scripts import it and it just works. The seed
// imports only a TYPE from this module, so there is no runtime import cycle.
let activeEntries: readonly MovementRegistryEntry[] = MOVEMENT_REGISTRY_SEED;
let compiled: CompiledRegistry = compile(MOVEMENT_REGISTRY_SEED);

/**
 * Swap in a registry. Called once at startup with the bundled seed, then again
 * if Firestore returns a newer snapshot. Tests call it directly.
 */
export function setMovementRegistry(entries: readonly MovementRegistryEntry[]): void {
  activeEntries = entries;
  compiled = compile(entries);
}

/**
 * The bundled seed plus whatever triage has added in Firestore. Firestore EXTENDS the
 * seed, never replaces it: identity keys records, so the answer for a movement must
 * not depend on whether a network read finished. A Firestore row with a seed entry's
 * canonical name overrides that entry; any other row is appended.
 */
export function mergeRegistryEntries(
  seed: readonly MovementRegistryEntry[],
  extra: readonly MovementRegistryEntry[],
): MovementRegistryEntry[] {
  const byName = new Map(extra.map(e => [e.canonicalName.toLowerCase(), e]));
  const merged = seed.map(e => byName.get(e.canonicalName.toLowerCase()) ?? e);
  const seedNames = new Set(seed.map(e => e.canonicalName.toLowerCase()));
  return [...merged, ...extra.filter(e => !seedNames.has(e.canonicalName.toLowerCase()))];
}

export function getMovementRegistry(): readonly MovementRegistryEntry[] {
  return activeEntries;
}

// ── Resolution ───────────────────────────────────────────────────────────────

export interface ResolvedMovement {
  /**
   * THE name of this movement — the one key records, PRs, stats and habits use.
   * A registry entry's name (implement-qualified when the board's implement isn't the
   * entry's: "Dumbbell Thruster"), or, when the match wasn't confident, the board's
   * own name cleaned of quantities and training context.
   */
  identity: string;
  /** The registry entry the name landed on, fuzzy matches included; the cleaned input when unknown. */
  canonicalName: string;
  /** null for movements the registry doesn't know — these never headline. */
  familyId: MovementFamilyId | null;
  /** Row label for the ledger: implement-prefixed unless the family is pattern-first. */
  familyLabel: string;
  implement: MovementImplement;
  /** Sub-line label inside the family ("American", "Power"), when there is one. */
  variant: string | null;
  /** How confident the match was — drives what lands in the flag queue. */
  match: 'exact' | 'phrase' | 'unknown';
  /** The name says only the pattern, not the lift. See `MovementRegistryEntry.unresolvedLift`. */
  unresolvedLift: boolean;
}

/**
 * Resolve a raw movement name to its identity, family and implement.
 *
 * A slash in a movement name means two different things and they need opposite
 * handling:
 *   - "Rings / Parallettes Dips"     — one movement, a choice of equipment.
 *   - "Push Press / Thruster"        — TWO movements the board alternates between,
 *                                      collapsed into one row upstream.
 *
 * The tell is whether both sides resolve to different families. When they do, the
 * name describes work we can't attribute, so it resolves to no family and lands in
 * the flag queue rather than silently inflating whichever side matched longest.
 */
export function resolveMovement(rawName: string): ResolvedMovement {
  if (rawName.includes('/')) {
    const sides = rawName.split('/').map(s => s.trim()).filter(Boolean);
    if (sides.length >= 2) {
      const resolved = sides.map(resolveSingle);
      const known = resolved.filter(r => r.familyId !== null);
      const families = new Set(known.map(r => r.familyId));

      if (families.size > 1) return unknownMovement(titleCase(normalizeMovementKey(rawName)), null);
      // One family between them (or none): the slash was an equipment choice.
      if (known.length > 0) return known[0];
    }
  }
  return resolveSingle(rawName);
}

/** Shorthand for the one key every record, stat and habit buckets a movement by. */
export function movementIdentity(rawName: string): string {
  return resolveMovement(rawName).identity;
}

function unknownMovement(cleaned: string, implement: MovementImplement | null): ResolvedMovement {
  return {
    identity: cleaned,
    canonicalName: cleaned,
    familyId: null,
    familyLabel: cleaned,
    implement: implement ?? 'bodyweight',
    variant: null,
    match: 'unknown',
    unresolvedLift: false,
  };
}

function resolveSingle(rawName: string): ResolvedMovement {
  const normalized = normalizeMovementKey(rawName);
  if (!normalized) return unknownMovement(rawName.trim(), null);


  const direct = compiled.exact.get(normalized);
  if (direct) {
    const directWords = normalized.split(' ');
    return describe(direct, directWords, detectImplement(directWords), 'exact');
  }

  const words = stripNonMovementWords(normalized.split(' '));
  const statedImplement = detectImplement(words);

  const cleanedExact = compiled.exact.get(words.join(' '));
  if (cleanedExact) return describe(cleanedExact, words, statedImplement, 'exact');

  // Modifiers first, so "Alt DB Snatch" still lands on the specific "DB Snatch"
  // entry rather than the generic one.
  const stripped = words.filter(w => !MODIFIER_WORDS.has(w));
  if (stripped.length > 0 && stripped.length !== words.length) {
    const viaStrip = compiled.exact.get(stripped.join(' '));
    if (viaStrip) return describe(viaStrip, words, statedImplement, 'exact');
  }

  // Then implements too. Naming the implement is not ambiguity — "Barbell Good
  // Morning" is exactly a Good Morning — and treating it as a fuzzy match would
  // fill the triage queue with names that need no triage. The implement is not
  // lost: `statedImplement` was read off the raw name and still wins below.
  const bare = stripped.filter(w => !isImplementToken(w));
  if (bare.length > 0 && bare.length !== stripped.length) {
    const viaBare = compiled.exact.get(bare.join(' '));
    if (viaBare) return describe(viaBare, words, statedImplement, 'exact');
  }

  // A whole movement name with only how-it-was-done words around it is that movement: "Max
  // Single Under", "Front Rack Alternating Lunge". Matched with the modifiers kept, because some
  // of them are also part of names ("single" and "double" say how many arms or bells, and they
  // name the jump rope too) — stripping them first left "Max Single Under" as just "under".
  const kept = words.filter(w => !isImplementToken(w));
  // A name that is only a how-word ("Singles" is single-unders) names the movement on its own,
  // never inside a longer name: "Heavy Single" is a lift, not a jump rope.
  const naming = compiled.phraseMatched.filter(c => !c.words.every(w => MODIFIER_WORDS.has(w)));
  for (const candidate of naming) {
    const at = indexOfPhrase(kept, candidate.words);
    if (at < 0) continue;
    const around = [...kept.slice(0, at), ...kept.slice(at + candidate.words.length)];
    if (around.length > 0 && around.every(w => MODIFIER_WORDS.has(w))) {
      return describe(candidate.entry, words, statedImplement, 'exact');
    }
  }

  // Implement tokens are dropped here too, to match how the phrase index was
  // built — the implement was already read off the raw name above.
  const base = stripped.length > 0 ? stripped : words;
  const withoutImplement = base.filter(w => !isImplementToken(w));
  const haystack = withoutImplement.length > 0 ? withoutImplement : base;
  for (const candidate of compiled.phraseMatched) {
    if (containsPhrase(haystack, candidate.words)) {
      return describe(candidate.entry, words, statedImplement, 'phrase');
    }
  }

  // Last resort, implement tokens retained. Only reached when the implement-free
  // pass found nothing at all, so it can't outrank a real movement match — it
  // exists for names whose only movement word IS an implement abbreviation
  // ("American KBS"), which the pass above has no way to see.
  if (withoutImplement.length !== base.length) {
    for (const candidate of compiled.phraseMatched) {
      if (containsPhrase(base, candidate.words)) {
        return describe(candidate.entry, words, statedImplement, 'phrase');
      }
    }
  }

  // A modifier word that is part of the name ("Double Under Focus") was stripped above. Only
  // when nothing else matched, look again with them kept.
  if (stripped.length !== words.length) {
    for (const candidate of naming) {
      if (containsPhrase(kept, candidate.words)) {
        return describe(candidate.entry, words, statedImplement, 'phrase');
      }
    }
  }

  return unknownMovement(titleCase(words.join(' ')), statedImplement);
}

// ── Compound movements ───────────────────────────────────────────────────────

/**
 * Movements that ARE two other movements, and the families they count toward.
 *
 * A thruster is a front squat welded to a push press: a month of thrusters is a
 * month of squatting AND a month of overhead work, and filing it under a third
 * family of its own hides it from both of the questions it answers. So a compound
 * doesn't get its own ledger row — it lands as a named variant under each of its
 * components ("Squat 807 · Thruster 104"), which is what makes the row's total
 * legible instead of mysterious.
 *
 * The reps ARE counted under both families on purpose. That's not double-counting
 * a total, because the recap has no total: every row answers "how much of THIS
 * pattern did I do", and a thruster is an honest yes to two of them.
 *
 * Only movements whose components are each a full rep of that pattern belong here.
 * A burpee contains something push-up-shaped, but it is not a push-up.
 */
export const COMPOUND_FAMILIES: Partial<Record<MovementFamilyId, readonly MovementFamilyId[]>> = {
  thruster: ['squat', 'shoulder_to_overhead'],
};

/** One family a movement's reps land under, and the sub-line they land on. */
export interface FamilyContribution {
  familyId: MovementFamilyId | null;
  /** Ledger row label. */
  label: string;
  /** Sub-line inside that row, when there is one. */
  variant: string | null;
}

/**
 * Every family a resolved movement counts toward — itself, or its components when
 * it's a compound. One entry for ordinary movements, so callers have one path.
 */
export function contributionsOf(resolved: ResolvedMovement): FamilyContribution[] {
  const components = resolved.familyId === null ? undefined : COMPOUND_FAMILIES[resolved.familyId];
  if (!components || resolved.familyId === null) {
    return [{ familyId: resolved.familyId, label: resolved.familyLabel, variant: resolved.variant }];
  }
  const own = MOVEMENT_FAMILIES[resolved.familyId].label;
  return components.map(familyId => ({
    familyId,
    label: familyLabelFor(familyId, resolved.implement),
    // Named after the compound, so each component row says WHY it went up.
    variant: own,
  }));
}

/** True when `phrase` appears as a consecutive run of whole words in `words`. */
function containsPhrase(words: readonly string[], phrase: readonly string[]): boolean {
  return indexOfPhrase(words, phrase) >= 0;
}

/** Where `phrase` starts inside `words`, word for word; -1 when it isn't there. */
function indexOfPhrase(words: readonly string[], phrase: readonly string[]): number {
  if (phrase.length === 0 || phrase.length > words.length) return -1;
  outer: for (let i = 0; i <= words.length - phrase.length; i++) {
    for (let j = 0; j < phrase.length; j++) {
      if (words[i + j] !== phrase[j]) continue outer;
    }
    return i;
  }
  return -1;
}

function describe(
  entry: MovementRegistryEntry,
  words: readonly string[],
  statedImplement: MovementImplement | null,
  match: 'exact' | 'phrase',
): ResolvedMovement {
  // What the board actually said beats what the entry assumes, which beats the
  // family default — "DB Push Press" is a dumbbell movement even though the
  // shoulder-to-overhead family defaults to barbell.
  const entryImplement = entry.implement ?? MOVEMENT_FAMILIES[entry.family].defaultImplement;
  const implement = statedImplement ?? entryImplement;
  const familyLabel = familyLabelFor(entry.family, implement);
  // Only a whole-name match earns the entry's identity. A phrase inside a longer name
  // is good enough for the recap's family row, but the words around it may be the
  // whole point — "Tall Clean" is a drill, "Back Rack Reverse Lunge" a barbell lift,
  // "Power Clean + Push Jerk" a complex. A lift split across two records is
  // recoverable; one lift's load merged into another's record is not.
  const confident = match === 'exact';

  return {
    identity: confident ? identityOf(entry, implement, entryImplement) : titleCase(words.join(' ')),
    canonicalName: entry.canonicalName,
    familyId: entry.family,
    familyLabel,
    implement,
    variant: entry.variant ?? deriveVariant(words, entry),
    match,
    unresolvedLift: confident && entry.unresolvedLift === true,
  };
}

/**
 * An entry's name, qualified by the implement when the board used a different one:
 * a dumbbell thruster is not a barbell thruster, and its load must never stand in
 * the barbell record. An entry whose own name already names an implement keeps it.
 */
function identityOf(
  entry: MovementRegistryEntry,
  implement: MovementImplement,
  entryImplement: MovementImplement,
): string {
  if (implement === entryImplement) return entry.canonicalName;
  if (normalizeMovementKey(entry.canonicalName).split(' ').some(isImplementToken)) return entry.canonicalName;
  return `${titleCase(implement)} ${entry.canonicalName}`;
}

/**
 * The adjective that survives once the family's own words, the implement and
 * every how-you-did-it modifier are removed. "Russian Kettlebell Swing" under
 * the Swing family leaves "Russian"; "Power Clean" leaves "Power".
 *
 * Returns null rather than guessing when nothing meaningful is left — a blank
 * sub-line is better than a fabricated one.
 */
function deriveVariant(words: readonly string[], entry: MovementRegistryEntry): string | null {
  const familyWords = new Set(
    normalizeMovementKey(MOVEMENT_FAMILIES[entry.family].label).split(' '),
  );
  const canonicalWords = new Set(normalizeMovementKey(entry.canonicalName).split(' '));

  const leftover = words.filter(w =>
    !familyWords.has(w)
    && !MODIFIER_WORDS.has(w)
    && !IMPLEMENT_TOKENS.some(([, tokens]) => tokens.has(w))
    // Words the canonical name shares with the family are structural, not variant.
    && !(familyWords.has(w) && canonicalWords.has(w)),
  );

  return leftover.length > 0 ? titleCase(leftover.join(' ')) : null;
}
