import { useState } from 'react';
import { FirebaseError } from 'firebase/app';
import { useAuth } from '../context/AuthContext';
import type { ReplayFaceChoice } from '../components/replay/figure/face';

/** The look and model the owner picked (docs/plans/2026-11-30-cartoon-you.md, 2026-12-01). */
const CARTOON_REQUEST = { model: 'gpt-image-2.6-sunburst', style: 'cartoon' } as const;

export type ReplayFaceStatus = 'idle' | 'drawing';

export interface ReplayFaceView {
  choice: ReplayFaceChoice;
  /** Their cartoon, if they have one — shown beside the choice. */
  cartoonUrl: string | undefined;
  status: ReplayFaceStatus;
  error: string | null;
  choose: (choice: ReplayFaceChoice) => void;
  /** Draw a new cartoon from the current profile photo. */
  redraw: () => void;
}

function cartoonError(error: unknown): string {
  if (error instanceof FirebaseError) {
    if (error.code === 'functions/resource-exhausted') return 'That’s enough cartoons for today. Try again tomorrow.';
    if (error.code === 'functions/failed-precondition') return 'Wodi couldn’t read your profile photo. Try a different one.';
  }
  return 'Wodi couldn’t draw you just now. Try again in a minute.';
}

/**
 * Profile → Replay athlete. The drawn head is the default; "My face" puts the athlete's own
 * cartoon on the replay, drawing it from their profile photo the first time.
 */
export function useReplayFace(): ReplayFaceView {
  const { user, updateUserProfile } = useAuth();
  const [status, setStatus] = useState<ReplayFaceStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const choice: ReplayFaceChoice = user?.replayFace ?? 'drawn';
  const cartoonUrl = user?.cartoon?.url;

  async function draw(): Promise<void> {
    if (!user?.photoUrl) { setError('Add a profile photo first. Wodi draws you from it.'); return; }
    setError(null);
    setStatus('drawing');
    try {
      const [{ httpsCallable }, { functions }] = await Promise.all([import('firebase/functions'), import('../services/firebase')]);
      const call = httpsCallable<typeof CARTOON_REQUEST, { url: string; model: string }>(functions, 'wodiCartoon', { timeout: 300_000 });
      const { data } = await call(CARTOON_REQUEST);
      await updateUserProfile({ cartoon: { url: data.url, model: data.model, createdAt: new Date().toISOString() }, replayFace: 'mine' });
    } catch (e) {
      console.error('Drawing the cartoon failed:', e);
      setError(cartoonError(e));
    } finally {
      setStatus('idle');
    }
  }

  function choose(next: ReplayFaceChoice): void {
    if (status === 'drawing' || next === choice) return;
    setError(null);
    if (next === 'mine' && !cartoonUrl) { void draw(); return; }
    updateUserProfile({ replayFace: next }).catch(() => setError('Couldn’t save that. Try again.'));
  }

  return {
    choice,
    cartoonUrl,
    status,
    error,
    choose,
    redraw: () => { if (status !== 'drawing') void draw(); },
  };
}
