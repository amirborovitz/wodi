import { weightRow } from '../../utils/stepGrid';
import type { LoadUnit } from '../../utils/loadUnits';
import { panelAnswer, panelFieldKey, type ChatPanel, type ChatPanelField, type ChatPanelGroup, type SlotAnswer } from './chatQuestions';
import { initialDraft, unitOf, withField, withNoLoad, withoutGroup, withUnit, type PanelDraftState } from './panelDraft';

/** One movement of the card: its number and its weight, answered together. */
export interface Move { title: string; groups: ChatPanelGroup[] }

/** What's entered so far. `typed`: what each "Other" box says, by field. */
export interface MoveDraft { state: PanelDraftState; typed: Readonly<Record<string, string>> }

export interface MoveReply {
  label: string;
  answers: SlotAnswer[];
  /** What was written in words, for Wodi to read: its questions stay open until it has. */
  words?: string;
}

/** How many weights fit one row of buttons, beside "Other". */
const WEIGHT_CHOICES = 5;
const KG_PER_LB = 0.45359237;

/** The card's movements in order — groups of one name are one movement. */
export function movesOf(panel: ChatPanel): Move[] {
  return [...new Set(panel.groups.map((g) => g.title))].map((title) => ({ title, groups: panel.groups.filter((g) => g.title === title) }));
}

/** Nothing is picked for them: last time is marked on its button, never chosen. */
export function emptyMoves(panel: ChatPanel): MoveDraft {
  return { state: { ...initialDraft(panel), values: {}, unloaded: new Set() }, typed: {} };
}

const isWeight = (field: ChatPanelField): boolean => field.field === 'weight' || field.field === 'weightEnd';
const sideOf = (group: ChatPanelGroup, state: PanelDraftState): number => (
  group.choice ? Math.max(0, group.choice.options.indexOf(state.picked[group.choice.slotId] ?? group.choice.options[0])) : 0);

/** The movement as picked: "Single Under" once they switched to it. */
export const moveTitle = (move: Move, state: PanelDraftState): string => {
  const either = move.groups.find((g) => g.choice);
  return either?.choice ? either.choice.labels[sideOf(either, state)] : move.title;
};

/** A field's one-tap numbers: the board's range, or the weights the kit comes in around the likeliest. */
export function choicesFor(group: ChatPanelGroup, field: ChatPanelField, state: PanelDraftState): number[] {
  if (!isWeight(field)) {
    const chips = group.choice?.quick?.[sideOf(group, state)] ?? group.quick;
    return chips.map((chip) => chip.answers[0]?.count).filter((n): n is number => n != null);
  }
  const unit = unitOf(state, group, field) as LoadUnit;
  const inUnit = (kg: { weights: number[]; unit: LoadUnit }): number => {
    const lightest = Math.min(...kg.weights);
    return kg.unit === unit ? lightest : unit === 'kg' ? lightest * KG_PER_LB : lightest / KG_PER_LB;
  };
  const last = unit === field.unit ? group.start[panelFieldKey(field)] : undefined;
  const floor = field.field === 'weightEnd' ? state.values[panelFieldKey(group.fields[0])] : undefined;
  if (group.sizes) {
    const near = last ?? (group.rx ? inUnit(group.rx) : group.sizes[Math.floor(group.sizes.length / 2)]);
    const anchor = group.sizes.reduce((best, size) => (Math.abs(size - near) < Math.abs(best - near) ? size : best), group.sizes[0]);
    return weightRow(anchor, group.sizes, 0, WEIGHT_CHOICES);
  }
  const kit = group.stepper?.row[unit];
  const rx = group.rx && kit ? Math.round(inUnit(group.rx) / kit.step) * kit.step : undefined;
  const anchor = last ?? floor ?? (rx || undefined) ?? kit?.home;
  // Kit the board doesn't name ("weighted if possible") has no usual weight: light ones, a button each.
  if (!kit || anchor == null) return weightRow(unit === 'lb' ? 20 : 10, unit === 'lb' ? 10 : 5, 0, WEIGHT_CHOICES);
  return weightRow(anchor, kit.step, floor ?? 0, WEIGHT_CHOICES);
}

const MEASURE_NAMES: Record<string, string> = { reps: 'Reps', cal: 'Calories', m: 'Metres' };

/** What a row asks, in words, with what the board says: "Reps · board says 16-20", "Weight, kg · Rx 24/32". */
export function rowLabel(group: ChatPanelGroup, field: ChatPanelField, state: PanelDraftState): string {
  const unit = unitOf(state, group, field);
  const which = group.fields.length > 1 ? `${field.label} · ` : '';
  if (isWeight(field)) {
    const rx = group.rx ? ` · Rx ${group.rx.weights.join('/')}${group.rx.unit === unit ? '' : ` ${group.rx.unit}`}` : '';
    return `${which}Weight, ${unit}${group.pair ? ' each' : ''}${rx}`;
  }
  const board = choicesFor(group, field, state);
  const range = board.length > 1 ? ` · board says ${Math.min(...board)}-${Math.max(...board)}` : '';
  return `${which}${MEASURE_NAMES[unit] ?? unit}${range}`;
}

const without = (typed: MoveDraft['typed'], keys: string[]): MoveDraft['typed'] => (
  Object.fromEntries(Object.entries(typed).filter(([key]) => !keys.includes(key))));

/** A number tapped; the same one again clears it. */
export function withTap(draft: MoveDraft, group: ChatPanelGroup, field: ChatPanelField, value: number): MoveDraft {
  const key = panelFieldKey(field);
  const again = draft.state.values[key] === value && !(key in draft.typed);
  return { state: withField(draft.state, group, field.field, again ? undefined : value), typed: without(draft.typed, [key]) };
}

const PLAIN_NUMBER = /^(\d+(?:[.,]\d+)?)\s*([a-z]*)$/i;
const NO_WEIGHT = /^(none|no weight|bodyweight|0)$/i;
const UNIT_WORDS: Record<string, string> = { rep: 'reps', reps: 'reps', cal: 'cal', cals: 'cal', calories: 'cal', m: 'm', kg: 'kg', kgs: 'kg', lb: 'lb', lbs: 'lb' };

/** What "Other" says: a plain number is the answer, read here; anything else is words for Wodi. */
export function withOther(draft: MoveDraft, group: ChatPanelGroup, field: ChatPanelField, text: string): MoveDraft {
  const key = panelFieldKey(field);
  const typed = { ...draft.typed, [key]: text };
  if (isWeight(field) && NO_WEIGHT.test(text.trim())) return { state: withNoLoad(draft.state, group), typed };
  const m = text.trim().match(PLAIN_NUMBER);
  const unit = m?.[2] ? UNIT_WORDS[m[2].toLowerCase()] : undefined;
  const here = unitOf(draft.state, group, field);
  const fits = m != null && (!m[2] || unit === here || (isWeight(field) && (unit === 'kg' || unit === 'lb')));
  // Typed over a "no weight": whatever it says now replaces that.
  const cleared = withoutGroup(draft.state, { ...group, fields: [field] });
  const set = withField(cleared, group, field.field, fits ? Number(m[1].replace(',', '.')) : undefined);
  return { state: fits && unit && isWeight(field) ? withUnit(set, group, unit as LoadUnit) : set, typed };
}

/** The other movement of an either/or: a number picked for the first isn't the second's. */
export function withSide(draft: MoveDraft, group: ChatPanelGroup, side: number): MoveDraft {
  if (!group.choice || side === sideOf(group, draft.state)) return draft;
  const state = withoutGroup(draft.state, group);
  return {
    state: { ...state, picked: { ...state.picked, [group.choice.slotId]: group.choice.options[side] } },
    typed: without(draft.typed, group.fields.map(panelFieldKey)),
  };
}

export function withoutMove(draft: MoveDraft, move: Move): MoveDraft {
  return {
    state: move.groups.reduce(withoutGroup, draft.state),
    typed: without(draft.typed, move.groups.flatMap((g) => g.fields.map(panelFieldKey))),
  };
}

/** What a field's "Other" says that isn't a number. */
const wordsIn = (draft: MoveDraft, field: ChatPanelField): string => {
  const key = panelFieldKey(field);
  return draft.state.values[key] == null && !draft.state.unloaded.has(field.slotId) ? (draft.typed[key] ?? '').trim() : '';
};

/** "18 reps · 24 kg", "“16 then 12”" — null when nothing was given. */
export function moveValue(draft: MoveDraft, move: Move): string | null {
  const said = move.groups.flatMap((group) => {
    if (draft.state.unloaded.has(group.fields[0].slotId)) return ['no weight'];
    const given = group.fields.flatMap((field) => {
      const words = wordsIn(draft, field);
      const value = draft.state.values[panelFieldKey(field)];
      return words ? [`“${words}”`] : value ? [`${value} ${unitOf(draft.state, group, field)}`] : [];
    });
    return given.length > 0 ? [`${group.prefix}${[...new Set(given)].join(` ${group.joiner} `)}`] : [];
  });
  return said.length > 0 ? said.join(' · ') : null;
}

/** What a half-answered move still lacks: "no reps yet". Null when it is whole, or skipped altogether. */
export function moveMissing(draft: MoveDraft, move: Move): string | null {
  if (moveValue(draft, move) == null) return null;
  const lacking = move.groups.flatMap((group) => group.fields
    .filter((field) => draft.state.values[panelFieldKey(field)] == null && !draft.state.unloaded.has(field.slotId) && !wordsIn(draft, field))
    .map((field) => (isWeight(field) ? 'weight' : unitOf(draft.state, group, field))));
  return lacking.length > 0 ? `no ${[...new Set(lacking)].join(' or ')} yet` : null;
}

/** Everything at once: numbers and sides as answers, words with what they are about. */
export function movesReply(panel: ChatPanel, draft: MoveDraft): MoveReply {
  const moves = movesOf(panel);
  const written = moves.flatMap((move) => move.groups.flatMap((group) => group.fields
    .map((field) => ({ slotId: field.slotId, words: wordsIn(draft, field), about: `${moveTitle(move, draft.state)}, ${isWeight(field) ? 'weight' : field.unit}` }))
    .filter((w) => w.words)));
  const open = new Set(written.map((w) => w.slotId));
  const { answers } = panelAnswer(panel, draft.state.values, draft.state.unloaded, draft.state.picked, draft.state.units);
  // The side they switched to is an answer even with no number beside it.
  const switched = moves.some((move) => move.groups.some((g) => sideOf(g, draft.state) > 0));
  const gave = switched || moves.some((move) => moveValue(draft, move) != null);
  return {
    label: gave ? moves.map((move) => `${moveTitle(move, draft.state)} ${moveValue(draft, move) ?? '—'}`).join('\n') : 'Skip',
    answers: answers.filter((a) => !open.has(a.id)),
    ...(written.length > 0 ? { words: written.map((w) => `${w.about}: ${w.words}`).join('\n') } : {}),
  };
}
