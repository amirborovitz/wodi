import { useRef, useState } from 'react';
import { stepOnGrid, weightRow } from '../../utils/stepGrid';
import { panelFieldKey, type ChatChip, type ChatPanel, type ChatPanelField, type ChatPanelGroup } from './chatQuestions';
import {
  initialDraft, replyOf, unitOf, withChip, withField, withNoLoad, withoutGroup, withPick, withUnit,
  type PanelDraftState, type PanelReply,
} from './panelDraft';
import type { LoadUnit } from '../../utils/loadUnits';

/** One answer the dock asks for: a number, or a finish time read as one. */
interface DockStep {
  group: ChatPanelGroup;
  groupIndex: number;
  /** Null for a clock: its minutes and seconds are one reading, typed "1724" → 17:24. */
  field: ChatPanelField | null;
}

/** A line on the card above the dock: one movement or load, filling in as it's answered. */
export interface DockRow {
  key: string;
  title: string;
  /** "60 → 65 kg", "12 cal", "17:24", "No weight" — null while unanswered. */
  value: string | null;
  active: boolean;
  /** Jump back to it — the card's line is the answer and its Edit. */
  open: () => void;
}

/** A one-tap answer for the step in the dock. */
export interface DockChip {
  label: string;
  on: boolean;
  tap: () => void;
}

/** One box of a stepped answer: a single weight, or start / peak, reps / weight side by side. */
export interface DockWeight {
  /** "start", "peak", "reps", "weight". */
  label: string;
  /** This box's own unit ("kg", "reps") — boxes side by side can differ. */
  unit: string;
  /** As typed or picked; empty when there's none. */
  display: string;
  /** The one the chips and the pad fill. */
  active: boolean;
  select: () => void;
  minus: () => void;
  plus: () => void;
  /** Held −/+: two steps at once ("±2.5, hold for 5"). */
  jump: (direction: 1 | -1) => void;
}

/** A weight the kit comes in, one tap to put it in the box. */
export interface DockWeightChip {
  label: string;
  /** Last time's weight for this movement. */
  last: boolean;
  on: boolean;
  tap: () => void;
}

export interface PanelDock {
  rows: DockRow[];
  /** What the number is for, short: "Dumbbell · Snatch", "Barbell · Working sets", "Echo Bike". */
  label: string;
  /** "1 of 2" — only when this question has several answers; empty on one. */
  position: string;
  /** The number as it reads in the dock — empty when nothing is entered. */
  display: string;
  /** What an empty display shows, dim: "0", "0:00". */
  placeholder: string;
  unit: string;
  /** "Board: 35 lb ≈ 15.9 kg" — only when the athlete lifts in another unit than the board wrote. */
  boardSays: string;
  /** The board's either/or for this movement, in the dock's header. */
  choice: { labels: string[]; on: number; pick: (index: number) => void } | null;
  /** The step's other one-tap answers: "Same · 16 kg" from an earlier part, a count's usual numbers, "No weight". */
  chips: DockChip[];
  /** "Same as Snatch · 17.5 kg" on each weight after the first of a card — on by default. */
  same: DockChip | null;
  /** A stepped answer's boxes: one weight (−/+ beside it), or two side by side (the active one outlined). */
  pair: DockWeight[] | null;
  /** What reads between the side-by-side boxes: "→" (start → peak), "@" (reps @ weight). */
  pairJoiner: string;
  /** The seven weights around the likeliest one, LAST marked. Empty when there's nothing to centre on. */
  weights: DockWeightChip[];
  /** "kg ⇄ lb" on the pad — the unit lives in settings; this is the exception. Null off a weight. */
  unitFlip: { label: string; flip: () => void } | null;
  /** "." is a key: a weight can be 72.5. */
  decimal: boolean;
  press: (key: string) => void;
  backspace: () => void;
  /** "Next", or "Done" on the last step — the card above names every number it sends. */
  confirmLabel: string;
  confirm: () => void;
  skip: () => void;
}

const formatClock = (minutes: number, seconds: number): string => `${minutes}:${String(seconds).padStart(2, '0')}`;

/** "1724" → "17:24", "5" → "0:05" — a time typed the way a microwave reads it. */
function clockFromDigits(digits: string): { minutes: number; seconds: number } {
  const padded = digits.padStart(3, '0');
  return { minutes: Number(padded.slice(0, -2)), seconds: Number(padded.slice(-2)) };
}

const MAX_DIGITS = 5;
const CLOCK_DIGITS = 4;
const KG_PER_LB = 0.45359237;

const isLoadUnit = (unit: string): unit is LoadUnit => unit === 'kg' || unit === 'lb';
const isWeightField = (field: ChatPanelField | null | undefined): boolean => field?.field === 'weight' || field?.field === 'weightEnd';
/** A load answered as one weight — the kind a card asks one after another, a move at a time. */
const isOneWeight = (g: ChatPanelGroup): boolean => g.fields.length === 1 && g.fields[0].field === 'weight';

/**
 * The one-weight answer before this one on the card that this one may start on ("Same as …"):
 * the one just before, when it is lifted on the same kind of kit. A barbell's weight says nothing
 * about a kettlebell's.
 */
export function weightBeforeOf(groups: ChatPanelGroup[], groupIndex: number): ChatPanelGroup | undefined {
  const here = groups[groupIndex];
  if (!here || !isOneWeight(here)) return undefined;
  const before = groups.slice(0, groupIndex).filter(isOneWeight).at(-1);
  return before && before.kit === here.kit ? before : undefined;
}

function convert(value: number, from: LoadUnit, to: LoadUnit): number {
  if (from === to) return value;
  return to === 'kg' ? value * KG_PER_LB : value / KG_PER_LB;
}
const oneDecimal = (n: number): number => Math.round(n * 10) / 10;

function stepsOf(panel: ChatPanel): DockStep[] {
  return panel.groups.flatMap((group, groupIndex): DockStep[] => (group.control === 'clock'
    ? [{ group, groupIndex, field: null }]
    : group.fields.map((field) => ({ group, groupIndex, field }))));
}

/** A group's answer in words, the way the card shows it — null while it has none. */
function groupValue(group: ChatPanelGroup, state: PanelDraftState): string | null {
  if (state.unloaded.has(group.fields[0].slotId)) return 'No weight';
  const read = (field: ChatPanelField): number | undefined => state.values[panelFieldKey(field)];
  if (group.control === 'clock') {
    const minutes = read(group.fields.find((f) => f.field === 'minutes')!) ?? 0;
    const seconds = read(group.fields.find((f) => f.field === 'seconds')!) ?? 0;
    return minutes > 0 || seconds > 0 ? formatClock(minutes + Math.floor(seconds / 60), seconds % 60) : null;
  }
  const given = group.fields.map((f) => ({ f, v: read(f) })).filter((x): x is { f: ChatPanelField; v: number } => x.v != null && x.v > 0);
  if (given.length === 0) return null;
  // A peak equal to the start is one weight, said once.
  const shown = given.length === 2 && given[0].v === given[1].v && given[1].f.field === 'weightEnd' ? [given[0]] : given;
  const unit = (f: ChatPanelField): string => unitOf(state, group, f);
  const sameUnit = shown.every((x) => unit(x.f) === unit(shown[0].f));
  const numbers = sameUnit
    ? `${shown.map((x) => x.v).join(` ${group.joiner} `)} ${unit(shown[0].f)}`
    : shown.map((x) => `${x.v} ${unit(x.f)}`).join(` ${group.joiner} `);
  return `${group.prefix}${numbers}`;
}

/** The title a group shows on the card: the side picked on its either/or, else its name. */
function groupTitle(group: ChatPanelGroup, state: PanelDraftState): string {
  if (group.choice) {
    const at = group.choice.options.indexOf(state.picked[group.choice.slotId] ?? group.choice.options[0]);
    return group.choice.labels[Math.max(0, at)];
  }
  return group.title;
}

/**
 * The dock: a chat card answered one number at a time, never the phone's keyboard — so the screen
 * never jumps and the card above stays where the athlete left it. A weight is picked from the
 * seven the kit comes in around the likeliest one (last time, else the board's Rx, else where the
 * kit usually sits), nudged with −/+, or typed on the pad — always there, for the weight no chip
 * holds. Each weight after the first of a card starts on the one before on the same kit ("Same as …"), so the
 * usual answer is one tap on Next. The card fills in live, and any line jumps back.
 */
export function usePanelDock(panel: ChatPanel, onSubmit: (reply: PanelReply) => void): PanelDock {
  const [state, setState] = useState<PanelDraftState>(() => initialDraft(panel));
  // The card as it was when this step opened — the weight row centres on what the box held then,
  // and stays put while chips are tapped.
  const [landed, setLanded] = useState<PanelDraftState>(state);
  const [active, setActive] = useState(0);
  // What's typed on this step since it opened; null = the next key replaces what's shown.
  const [entry, setEntry] = useState<string | null>(null);
  const sentRef = useRef(false);
  // The groups the athlete set themselves on this card — "Same as" never overwrites one of them.
  const touchedRef = useRef<Set<number>>(new Set());

  const steps = stepsOf(panel);
  const step = steps[Math.min(active, steps.length - 1)];

  const valueIn = (s: PanelDraftState, g: ChatPanelGroup): number | undefined => {
    const v = s.values[panelFieldKey(g.fields[0])];
    return v != null && v > 0 ? v : undefined;
  };
  const weightBefore = (groupIndex: number): ChatPanelGroup | undefined => weightBeforeOf(panel.groups, groupIndex);
  /** `g` set to the weight of the one before it, in its unit. */
  const sameAsBefore = (s: PanelDraftState, g: ChatPanelGroup, before: ChatPanelGroup): PanelDraftState => {
    const value = valueIn(s, before);
    if (value == null) return s;
    const unit = unitOf(s, before, before.fields[0]);
    const set = withField(s, g, 'weight', value);
    return isLoadUnit(unit) ? withUnit(set, g, unit) : set;
  };

  const send = (next: PanelDraftState): void => {
    if (sentRef.current) return;
    sentRef.current = true;
    setState(next);
    onSubmit(replyOf(panel, next));
  };
  /**
   * Land on a step (fresh: the first key replaces), or send when there's none left. A weight the
   * athlete hasn't set starts on the one before it — the usual answer, one tap on Confirm.
   */
  const go = (next: PanelDraftState, target: number): void => {
    if (target < 0 || target >= steps.length) {
      send(next);
      return;
    }
    const landing = steps[target];
    const before = isOneWeight(landing.group) ? weightBefore(landing.groupIndex) : undefined;
    const arrived = before && !touchedRef.current.has(landing.groupIndex) && !next.unloaded.has(landing.group.fields[0].slotId)
      ? sameAsBefore(next, landing.group, before)
      : next;
    setState(arrived);
    setLanded(arrived);
    setActive(target);
    setEntry(null);
  };
  /** The athlete set this group's answer themselves. */
  const touch = (groupIndex: number): void => { touchedRef.current.add(groupIndex); };
  const edit = (next: PanelDraftState): void => {
    if (step) touch(step.groupIndex);
    setState(next);
  };
  const nextGroupStep = (): number => steps.findIndex((s) => s.groupIndex > step.groupIndex);

  const stepValue = (s: DockStep): number | undefined => (s.field ? state.values[panelFieldKey(s.field)] : undefined);

  const display = ((): string => {
    if (!step) return '';
    if (!step.field) {
      if (entry != null) {
        if (entry === '') return '';
        const { minutes, seconds } = clockFromDigits(entry);
        return formatClock(minutes, seconds);
      }
      return groupValue(step.group, state) ?? '';
    }
    if (entry != null) return entry;
    const value = stepValue(step);
    return value != null && value > 0 ? String(value) : '';
  })();

  const apply = (text: string): void => {
    if (!step) return;
    if (!step.field) {
      const { minutes, seconds } = clockFromDigits(text);
      const empty = text === '';
      edit(withField(withField(state, step.group, 'minutes', empty ? undefined : minutes), step.group, 'seconds', empty ? undefined : seconds));
    } else {
      const value = Number(text);
      edit(withField(state, step.group, step.field.field, Number.isFinite(value) && value > 0 ? value : undefined));
    }
    setEntry(text);
  };

  const decimal = isWeightField(step?.field);
  const weightUnit = step?.field && isWeightField(step.field) ? unitOf(state, step.group, step.field) : '';

  // The weights the kit comes in, seven around the likeliest: what the box held when this step
  // opened (last time's weight, or one picked before), else the board's Rx (in the unit being
  // entered), else where the kit usually sits. A peak's row starts at its start. A box on 25 opened
  // on 25–55 — centred on the barbell's usual 40 — and the 20 the athlete lifted was nowhere
  // (2026-12-06); landing on the box again now centres on its 25.
  const weights = ((): DockWeightChip[] => {
    const field = step?.field;
    if (!step || !field || !isWeightField(field)) return [];
    const { group } = step;
    const key = panelFieldKey(field);
    const typed = entry ? Number(entry) : undefined;
    const value = typed != null && Number.isFinite(typed) ? typed : state.values[key];
    const sameUnit = weightUnit === field.unit;
    const last = sameUnit ? group.start[key] : undefined;
    const held = landed.values[key];
    const startField = group.fields.find((f) => f.field === 'weight');
    const floor = field.field === 'weightEnd' && startField ? state.values[panelFieldKey(startField)] : undefined;
    let row: number[] = [];
    if (group.control === 'bells' && group.sizes) {
      row = group.sizes;
    } else if (group.stepper) {
      const kit = isLoadUnit(weightUnit) ? group.stepper.row[weightUnit] : { step: group.stepper.step };
      const rxLightest = group.rx && isLoadUnit(weightUnit)
        ? Math.round(convert(Math.min(...group.rx.weights), group.rx.unit, weightUnit) / kit.step) * kit.step
        : group.stepper.base;
      const anchor = (held != null && held > 0 ? held : undefined) ?? floor ?? (rxLightest && rxLightest > 0 ? rxLightest : undefined) ?? kit.home;
      if (anchor != null) row = weightRow(anchor, kit.step, floor ?? 0);
    }
    return row.map((w) => ({
      label: String(w),
      last: last != null && w === last,
      on: value === w,
      tap: () => {
        const set = withField(state, group, field.field, w);
        touch(step.groupIndex);
        // A start picked moves on to its peak, whose row starts there.
        const peakNext = field.field === 'weight' && steps[active + 1]?.group === group && steps[active + 1].field?.field === 'weightEnd';
        if (peakNext) go(set, active + 1);
        else { setState(set); setEntry(null); }
      },
    }));
  })();

  const chips = ((): DockChip[] => {
    if (!step) return [];
    const { group } = step;
    if (step.field != null && step.field !== group.fields[0]) return [];
    const fillAndMove = (next: PanelDraftState): void => { touch(step.groupIndex); go(next, nextGroupStep()); };
    const chipOf = (chip: ChatChip): DockChip => ({ label: chip.label, on: false, tap: () => fillAndMove(withChip(state, group, chip)) });
    return [
      ...group.quick.map(chipOf),
      ...(group.noLoad
        ? [{ label: 'No weight', on: state.unloaded.has(group.fields[0].slotId), tap: () => fillAndMove(withNoLoad(state, group)) }]
        : []),
    ];
  })();

  // Each weight after the first of a card: the one before, one tap — and where it starts.
  const same = ((): DockChip | null => {
    if (!step || !isOneWeight(step.group)) return null;
    const before = weightBefore(step.groupIndex);
    const value = before ? valueIn(state, before) : undefined;
    if (!before || value == null) return null;
    const unit = unitOf(state, before, before.fields[0]);
    const typed = entry ? Number(entry) : valueIn(state, step.group);
    return {
      label: `Same as ${groupTitle(before, state)} · ${value} ${unit}`,
      on: typed === value && unitOf(state, step.group, step.group.fields[0]) === unit,
      tap: () => { touch(step.groupIndex); setState(sameAsBefore(state, step.group, before)); setEntry(null); },
    };
  })();

  // A stepped answer's boxes. One weight: −/+ beside it, on the grid the kit comes in (stepOnGrid).
  // Two side by side: the chips and the pad fill the one outlined; tap the other to fill it.
  const pair = ((): DockWeight[] | null => {
    const setup = step?.group.stepper;
    if (!step || !setup) return null;
    return step.group.fields.map((field): DockWeight => {
      const index = steps.findIndex((s) => s.group === step.group && s.field === field);
      const here = steps[index] === step;
      const saved = state.values[panelFieldKey(field)];
      const isWeight = isWeightField(field);
      const unit = unitOf(state, step.group, field);
      const by = isWeight ? (unit !== field.unit ? setup.altStep : setup.step) : 1;
      const move = (direction: 1 | -1, times = 1): void => {
        const typed = here && entry ? Number(entry) : undefined;
        const current = typed != null && Number.isFinite(typed) && typed > 0 ? typed : saved;
        const next = current != null && current > 0
          ? Math.max(0, isWeight ? stepOnGrid(current, direction, by * times) : current + direction * times)
          : direction > 0 ? (isWeight ? setup.base ?? by : by) : undefined;
        edit(withField(state, step.group, field.field, next != null && next > 0 ? next : undefined));
        if (here) setEntry(null);
      };
      return {
        label: field.label,
        unit,
        display: here ? display : saved != null && saved > 0 ? String(saved) : '',
        active: here,
        select: () => { if (!here) go(state, index); },
        minus: () => move(-1),
        plus: () => move(1),
        jump: (direction) => move(direction, 2),
      };
    });
  })();

  // The unit lives in settings. Inside the pad, for the day they lifted in the other one.
  const unitFlip = ((): PanelDock['unitFlip'] => {
    if (!step || !isLoadUnit(weightUnit)) return null;
    const other: LoadUnit = weightUnit === 'kg' ? 'lb' : 'kg';
    return { label: `${weightUnit} ⇄ ${other}`, flip: () => edit(withUnit(state, step.group, other)) };
  })();

  // The board's Rx, said in the athlete's unit when it was written in the other.
  const boardSays = ((): string => {
    const rx = step?.group.rx;
    if (!rx || !isLoadUnit(weightUnit) || weightUnit === rx.unit) return '';
    const converted = rx.weights.map((w) => oneDecimal(convert(w, rx.unit, weightUnit)));
    return `Board: ${rx.weights.join('/')} ${rx.unit} ≈ ${converted.join('/')} ${weightUnit}`;
  })();

  // One count per answer the athlete sees: a start → peak build is one, however many boxes it holds.
  const shownSteps = steps.filter((s) => !(s.group.stepper && s.field !== s.group.fields[0]));
  const shownAt = shownSteps.findIndex((s) => s.groupIndex === step?.groupIndex);

  const name = step ? groupTitle(step.group, state) : '';
  const named = step?.group.measure ? `${name} · ${step.group.measure}` : name;
  // Boxes of one answer typed one after another (not side by side) say which box.
  const label = step?.field && step.group.fields.length > 1 && !pair ? `${named} · ${step.field.label}` : named;

  const confirmLabel = active >= steps.length - 1 ? 'Done' : 'Next';

  return {
    rows: panel.groups.map((group, index) => ({
      key: `${group.title}:${index}`,
      title: group.measure ? `${groupTitle(group, state)} · ${group.measure}` : groupTitle(group, state),
      value: groupValue(group, state),
      active: step?.groupIndex === index,
      open: () => go(state, steps.findIndex((s) => s.groupIndex === index)),
    })),
    label,
    position: shownSteps.length > 1 ? `${shownAt + 1} of ${shownSteps.length}` : '',
    display,
    placeholder: step && !step.field ? '0:00' : '0',
    unit: step?.field ? unitOf(state, step.group, step.field) : '',
    boardSays,
    choice: step?.group.choice ? {
      labels: step.group.choice.labels,
      on: Math.max(0, step.group.choice.options.indexOf(state.picked[step.group.choice.slotId] ?? step.group.choice.options[0])),
      pick: (index) => setState(withPick(state, step.group, step.group.choice!.options[index])),
    } : null,
    chips,
    same,
    pair,
    pairJoiner: step?.group.joiner ?? '→',
    weights,
    unitFlip,
    decimal,
    press: (key) => {
      if (!step) return;
      const typed = entry ?? '';
      if (!step.field) {
        if (!/\d/.test(key) || typed.length >= CLOCK_DIGITS) return;
        apply(typed + key);
        return;
      }
      if (key === '.' && (!decimal || typed.includes('.'))) return;
      if (typed.replace('.', '').length >= MAX_DIGITS) return;
      apply(typed === '' && key === '.' ? '0.' : typed + key);
    },
    backspace: () => apply(entry == null ? '' : entry.slice(0, -1)),
    confirmLabel,
    confirm: () => go(state, active + 1),
    skip: () => { if (step) go(withoutGroup(state, step.group), nextGroupStep()); },
  };
}
