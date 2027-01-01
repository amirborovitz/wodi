import { useRef, useState } from 'react';
import { panelFieldKey, type ChatPanel } from './chatQuestions';
import { unitOf, withNoLoad } from './panelDraft';
import {
  choicesFor, emptyMoves, movesOf, movesReply, moveTitle, moveValue, withOther, withoutMove, withSide, withTap,
  type MoveDraft, type MoveReply,
} from './moveSteps';

export interface StepChip { label: string; on: boolean; last: boolean; tap: () => void }

/** One row of buttons: the reps, or the weight. */
export interface StepRow {
  key: string;
  /** "reps", "kg · Rx 24/32". */
  unit: string;
  weight: boolean;
  chips: StepChip[];
  other: { label: string; on: boolean; open: boolean; text: string; toggle: () => void; type: (text: string) => void };
}

export interface MoveSteps {
  done: { key: string; title: string; value: string | null; open: () => void }[];
  /** The movement being asked; null once every one has been, before sending. */
  current: { key: string; title: string; choice: { labels: string[]; on: number; pick: (side: number) => void } | null; rows: StepRow[] } | null;
  /** The ones after it, by position only: "2 of 5". */
  position: string;
  confirmLabel: string;
  canConfirm: boolean;
  confirm: () => void;
  skip: () => void;
  skipRest: (() => void) | null;
}

/**
 * A part asked a move at a time: reps and weight together, one tap each. A move with one row goes
 * on by itself. Nothing is sent before Done, and any answered move opens again on a tap.
 */
export function useMoveSteps(panel: ChatPanel, onSubmit: (reply: MoveReply) => void): MoveSteps {
  const moves = movesOf(panel);
  const [draft, setDraft] = useState<MoveDraft>(() => emptyMoves(panel));
  const [at, setAt] = useState(0);
  // How far they've come: a move opened again to change goes back to here.
  const [reached, setReached] = useState(0);
  const [typing, setTyping] = useState<string | null>(null);
  const sentRef = useRef(false);

  const onward = (next: MoveDraft): void => {
    const target = Math.max(reached, at + 1);
    setDraft(next);
    setReached(target);
    setAt(target);
    setTyping(null);
  };
  const send = (): void => {
    if (sentRef.current) return;
    sentRef.current = true;
    onSubmit(movesReply(panel, draft));
  };

  const move = moves[at];
  const oneRow = move != null && move.groups.length === 1 && move.groups[0].fields.length === 1;
  const either = move?.groups.find((g) => g.choice);

  const rows = (move?.groups ?? []).flatMap((group) => group.fields.map((field): StepRow => {
    const key = panelFieldKey(field);
    const weight = field.field === 'weight' || field.field === 'weightEnd';
    const unit = unitOf(draft.state, group, field);
    const value = draft.state.values[key];
    const text = draft.typed[key];
    const unloaded = draft.state.unloaded.has(field.slotId);
    const take = (next: MoveDraft, cleared: boolean): void => {
      setTyping(null);
      if (oneRow && !cleared) onward(next);
      else setDraft(next);
    };
    const choices = choicesFor(group, field, draft.state);
    const rx = weight && group.rx ? ` · Rx ${group.rx.weights.join('/')}${group.rx.unit === unit ? '' : ` ${group.rx.unit}`}` : '';
    const which = group.fields.length > 1 ? `${field.label} ` : '';
    return {
      key,
      unit: `${which}${weight && group.pair ? `${unit} each` : unit}${rx}`,
      weight,
      chips: [
        ...(group.noLoad && field === group.fields[0] ? [{
          label: 'None', on: unloaded, last: group.noLoad.start,
          tap: () => take({ ...draft, state: withNoLoad(draft.state, group) }, false),
        }] : []),
        ...choices.slice(0, group.noLoad ? choices.length - 1 : choices.length).map((n): StepChip => {
          const next = withTap(draft, group, field, n);
          return { label: String(n), on: value === n && text == null, last: group.start[key] === n && unit === field.unit, tap: () => take(next, next.state.values[key] == null) };
        }),
      ],
      other: {
        // A number shows on the button; words are read in their box below it.
        label: text?.trim() && (value != null || unloaded) ? text.trim() : 'Other',
        on: Boolean(text?.trim()),
        open: typing === key,
        text: text ?? '',
        toggle: () => setTyping(typing === key ? null : key),
        type: (words) => setDraft(withOther(draft, group, field, words)),
      },
    };
  }));

  return {
    done: moves.slice(0, reached).map((m, index) => ({
      key: m.title, title: moveTitle(m, draft.state), value: moveValue(draft, m), index,
      open: () => { setAt(index); setTyping(null); },
    })).filter((m) => m.index !== at),
    current: move ? {
      key: move.title,
      title: move.title,
      choice: either?.choice ? {
        labels: either.choice.labels,
        on: Math.max(0, either.choice.options.indexOf(draft.state.picked[either.choice.slotId] ?? either.choice.options[0])),
        pick: (side) => { setDraft(withSide(draft, either, side)); setTyping(null); },
      } : null,
      rows,
    } : null,
    position: move ? `${at + 1} of ${moves.length}` : '',
    confirmLabel: move ? 'Next' : 'Done',
    canConfirm: !move || moveValue(draft, move) != null,
    confirm: () => (move ? onward(draft) : send()),
    skip: () => { if (move) onward(withoutMove(draft, move)); },
    skipRest: move && reached < moves.length - 1
      ? () => { setReached(moves.length); setAt(moves.length); setTyping(null); }
      : null,
  };
}
