import { getAnalytics, isSupported, logEvent, setUserId, setUserProperties, type Analytics } from 'firebase/analytics';
import app from './firebase';
import { currentSurface } from '../utils/arrival';
import type { Screen, WorkoutFormat } from '../types';

/**
 * Google Analytics (GA4, through Firebase).
 *
 * EVERY event the app sends is listed in `AnalyticsEvents` below — that list is the whole
 * story of what we measure. Reading it should tell you what shows up in the GA dashboard
 * without opening any other file. To add an event: add a line there, then call `track()`.
 *
 * Off unless `VITE_FIREBASE_MEASUREMENT_ID` is set, and off on the local dev server, so
 * testing never pollutes the production numbers. Analytics never throws into the app.
 */

export type ShareMethod = 'share_sheet' | 'download';
export type SignInMethod = 'google' | 'apple' | 'email';
export type SignInFailureReason = 'cancelled' | 'blocked' | 'wrong_code' | 'expired_code' | 'error';

interface AnalyticsEvents {
  /** A screen came up — including the sign-in page and onboarding, before there's an account. */
  screen_view: { screen_name: Screen | 'login' | 'onboarding' | 'workout-detail' };

  /** Tapped a sign-in button — before anything can go wrong. */
  sign_in_tapped: { method: SignInMethod };
  /** Sign-in didn't finish. `reason` says whether they backed out, the popup was blocked, the email code was wrong or stale, or it broke. */
  sign_in_failed: { method: SignInMethod; reason: SignInFailureReason; error_code: string };
  account_deleted: Record<string, never>;
  /** Signed in. */
  login: { method: SignInMethod };
  /** Reached a first-run question (1 = name … 4 = gym); step 1 is the onboarding screen_view. */
  onboarding_step: { step: number };
  /** Finished the first-run questions. */
  onboarding_complete: Record<string, never>;

  /** The AI read a workout — from a board photo or typed/spoken words, in the form or the Wodi chat. */
  board_read: { source: 'photo' | 'text'; entry: 'form' | 'chat' };
  /** The AI could not read it. */
  board_read_failed: { source: 'photo' | 'text'; entry: 'form' | 'chat' };

  /**
   * A new workout was saved. `logged_on`: in the Wodi chat start to finish, on the standard
   * logging screen, or begun in the chat and finished on the standard screen.
   */
  workout_logged: {
    format: WorkoutFormat | 'unknown'; parts: number; partner: 'yes' | 'no';
    logged_on: 'chat' | 'standard' | 'chat_then_standard';
  };
  /**
   * Left the Wodi chat for the standard logging screen. `how`: typed it ("use the standard
   * screen"), the "Fill it in myself" chip, or Wodi handing over a part the chat can't log.
   * ('plus_menu' was the "+" sheet, removed 2026-10-14 — older events still carry it.)
   * `board`: whether a workout was already read (its answers go along).
   */
  standard_screen_from_chat: { how: 'typed' | 'chip'; board: 'yes' | 'no' };
  /** A saved board was cleared without a log — "Didn't do it" in its chat, or on its Today tile. */
  saved_board_dropped: { where: 'chat' | 'today' };
  /** Wodi was asked for something it can't do yet (the request itself is in agentGaps). */
  wodi_gap: Record<string, never>;
  /** A saved workout was fixed and re-saved. */
  workout_edited: { format: WorkoutFormat | 'unknown'; parts: number };
  /** A workout was deleted. */
  workout_deleted: Record<string, never>;

  /** A poster left the app — the workout poster, the weekly drop, or a Wrapped page. */
  poster_shared: { poster: 'workout' | 'replay_video' | 'week' | 'week_body' | 'wrapped'; method: ShareMethod };
  /**
   * A poster's move replay ended. `surface`: under the cheer in the chat, or on the poster screen.
   * `trigger`: played by itself after logging, or the Replay button. `outcome`: ran to the poster, or tapped away.
   */
  poster_replayed: { surface: 'chat' | 'poster'; trigger: 'auto' | 'tap'; outcome: 'watched' | 'skipped' };
}

export type AnalyticsEventName = keyof AnalyticsEvents;

// import.meta.env is undefined outside Vite (tsx scripts) — same guard as firebase.ts.
const env = (import.meta as ImportMeta & { env?: Record<string, string | boolean | undefined> }).env;

// Resolves to null wherever analytics can't or shouldn't run (no ID, dev server, Node, blocked).
const analyticsReady: Promise<Analytics | null> =
  env?.VITE_FIREBASE_MEASUREMENT_ID && !env.DEV
    ? isSupported()
        .then((ok) => {
          if (!ok) return null;
          const analytics = getAnalytics(app);
          // GA files the Wodi iPhone app as plain Safari; this user property tells them apart.
          setUserProperties(analytics, { app_surface: currentSurface() });
          return analytics;
        })
        .catch(() => null)
    : Promise.resolve(null);

/** Send one event. Fire-and-forget: never awaited, never throws. */
export function track<E extends AnalyticsEventName>(name: E, params: AnalyticsEvents[E]): void {
  void analyticsReady.then((analytics) => {
    if (analytics) logEvent(analytics, name as string, params);
  });
}

/** Tie events to the signed-in account (the Firebase uid — never an email). */
export function identify(userId: string | null): void {
  void analyticsReady.then((analytics) => {
    if (analytics) setUserId(analytics, userId);
  });
}
