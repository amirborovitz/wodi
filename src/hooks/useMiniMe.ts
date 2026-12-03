import { useState } from 'react';
import { FirebaseError } from 'firebase/app';
import { useAuth } from '../context/AuthContext';
import type { ReplayFaceChoice } from '../components/replay/figure/face';
import { CHARACTERS, characterFor } from '../components/replay/figure/characters';
import type { Character, CharacterId } from '../components/replay/figure/characters';
import { FINISHES, readFinish } from '../components/replay/figure/moves';
import type { FinishId } from '../components/replay/figure/moves';

/** The look and model the owner picked (docs/plans/2026-11-30-cartoon-you.md, 2026-12-01). */
const CARTOON_REQUEST = { model: 'gpt-image-2.6-sunburst', style: 'cartoon' } as const;

export type CartoonStatus = 'idle' | 'drawing';

export interface MiniMeView {
  /** Every drawn athlete, and the one that is theirs (shown under their face when it is 'mine'). */
  characters: readonly Character[];
  character: CharacterId;
  /** The drawn athlete's head, or their own cartoon. */
  face: ReplayFaceChoice;
  finishes: typeof FINISHES;
  finish: FinishId;
  /** Their cartoon, if they have one — shown beside the choice. */
  cartoonUrl: string | undefined;
  status: CartoonStatus;
  error: string | null;
  /** Each choice resolves once it is saved and on the athlete's posters: true when it changed. */
  chooseCharacter: (id: CharacterId) => Promise<boolean>;
  /** Their own cartoon — drawn from their profile photo the first time. */
  chooseMyFace: () => Promise<boolean>;
  chooseFinish: (id: FinishId) => Promise<boolean>;
  /** Draw a new cartoon from the current profile photo. */
  redraw: () => Promise<boolean>;
}

function cartoonError(error: unknown): string {
  if (error instanceof FirebaseError) {
    if (error.code === 'functions/resource-exhausted') return 'That’s enough cartoons for today. Try again tomorrow.';
    if (error.code === 'functions/failed-precondition') return 'Wodi couldn’t read your profile photo. Try a different one.';
  }
  return 'Wodi couldn’t draw you just now. Try again in a minute.';
}

/**
 * The poster's Mini-me panel: which drawn athlete does their workouts (the first of their sex until
 * they pick), or their own cartoon on it; and how it ends.
 */
export function useMiniMe(): MiniMeView {
  const { user, updateUserProfile } = useAuth();
  const [status, setStatus] = useState<CartoonStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const choice: ReplayFaceChoice = user?.replayFace ?? 'drawn';
  const sex = user?.sex === 'male' || user?.sex === 'female' ? user.sex : undefined;
  const character = characterFor(user?.replayCharacter, sex).id;
  const finish = readFinish(user?.replayFinish);
  const cartoonUrl = user?.cartoon?.url;

  async function draw(): Promise<boolean> {
    if (!user?.photoUrl) { setError('Add a profile photo first. Wodi draws you from it.'); return false; }
    setError(null);
    setStatus('drawing');
    try {
      const [{ httpsCallable }, { functions }] = await Promise.all([import('firebase/functions'), import('../services/firebase')]);
      const call = httpsCallable<typeof CARTOON_REQUEST, { url: string; model: string }>(functions, 'wodiCartoon', { timeout: 300_000 });
      const { data } = await call(CARTOON_REQUEST);
      await updateUserProfile({ cartoon: { url: data.url, model: data.model, createdAt: new Date().toISOString() }, replayFace: 'mine' });
      return true;
    } catch (e) {
      console.error('Drawing the cartoon failed:', e);
      setError(cartoonError(e));
      return false;
    } finally {
      setStatus('idle');
    }
  }

  const save = (update: Parameters<typeof updateUserProfile>[0]): Promise<boolean> => {
    setError(null);
    return updateUserProfile(update).then(() => true, () => { setError('Couldn’t save that. Try again.'); return false; });
  };

  function chooseCharacter(id: CharacterId): Promise<boolean> {
    if (status === 'drawing' || (choice === 'drawn' && id === character)) return Promise.resolve(false);
    return save({ replayCharacter: id, replayFace: 'drawn' });
  }

  function chooseMyFace(): Promise<boolean> {
    if (status === 'drawing' || choice === 'mine') return Promise.resolve(false);
    setError(null);
    return cartoonUrl ? save({ replayFace: 'mine' }) : draw();
  }

  return {
    characters: CHARACTERS,
    character,
    face: choice,
    finishes: FINISHES,
    finish,
    cartoonUrl,
    status,
    error,
    chooseCharacter,
    chooseMyFace,
    chooseFinish: (id) => (id === finish ? Promise.resolve(false) : save({ replayFinish: id })),
    redraw: () => (status === 'drawing' ? Promise.resolve(false) : draw()),
  };
}
