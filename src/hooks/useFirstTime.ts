import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { hasSavedWorkout } from './useWorkouts';
import {
  examplesFor, knownPhase, NEW_HERE, openFirstTime, writeFirstTime,
  type FirstTimePhase, type FirstTimeRecord,
} from '../utils/firstTime';

export interface FirstTime {
  phase: FirstTimePhase;
  /** The sample poster and the two tiles: until the first poster, or until put away. */
  showTiles: boolean;
  hideTiles: () => void;
  /** Chips above the message box, each one filling it. */
  examples: readonly string[];
  /** A workout was just saved here. */
  markLogged: () => void;
}

/** Whether the athlete is still before their first poster, and what Today shows them because of it. */
export function useFirstTime(onToday: boolean): FirstTime {
  const { user } = useAuth();
  const uid = user?.id;
  const totalWorkouts = user?.stats.totalWorkouts ?? 0;
  // What this session learned, over what the device remembered when the app opened.
  const [learned, setLearned] = useState<{ uid: string; phase: FirstTimePhase; record: FirstTimeRecord | null } | null>(null);
  const remembered = useMemo(() => (uid ? openFirstTime(uid, totalWorkouts > 0) : null), [uid, totalWorkouts]);
  const current = learned && learned.uid === uid ? learned : null;
  const record = current ? current.record : remembered;
  const phase = current ? current.phase : knownPhase(totalWorkouts, remembered);

  const learn = useCallback((next: FirstTimePhase, nextRecord: FirstTimeRecord | null): void => {
    if (!uid) return;
    if (nextRecord) writeFirstTime(uid, nextRecord);
    setLearned({ uid, phase: next, record: nextRecord });
  }, [uid]);

  const markLogged = useCallback((): void => {
    if (!uid || phase === 'returning') return;
    learn('returning', { ...(record ?? NEW_HERE), visitsSincePoster: 1 });
  }, [uid, phase, record, learn]);

  // Read the account each time Today opens until there is a workout: it may have been saved in
  // ChatGPT or on another phone.
  useEffect(() => {
    if (!uid || !onToday || phase === 'returning') return;
    let stale = false;
    void hasSavedWorkout(uid).then((saved) => {
      if (stale || saved == null) return;
      if (!saved) { if (phase !== 'first') learn('first', NEW_HERE); }
      else if (record) markLogged();
      else learn('returning', null);
    });
    return () => { stale = true; };
  }, [uid, onToday, phase, record, learn, markLogged]);

  return {
    phase,
    showTiles: phase === 'first' && !record?.tilesHidden,
    hideTiles: () => learn('first', { ...(record ?? NEW_HERE), tilesHidden: true }),
    examples: examplesFor(phase, record),
    markLogged,
  };
}
