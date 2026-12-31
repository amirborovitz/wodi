import { isInWodiApp } from './wodiApp';

/** The part of the browser's speech recognition Wodi uses (TypeScript ships no types for it). */
export interface SpeechResultEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}
export interface SpeechListener {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type SpeechWindow = Window & { SpeechRecognition?: new () => SpeechListener; webkitSpeechRecognition?: new () => SpeechListener };

/** Null where the browser can't listen, and in the iPhone app, whose web view has no microphone permission. */
export function createSpeechListener(): SpeechListener | null {
  if (typeof window === 'undefined' || isInWodiApp()) return null;
  const { SpeechRecognition, webkitSpeechRecognition } = window as SpeechWindow;
  const Listener = SpeechRecognition ?? webkitSpeechRecognition;
  if (!Listener) return null;
  const listener = new Listener();
  // Chrome on Android repeats every earlier phrase in each new result when left running; there it
  // stops at a pause, and another tap adds to what is already in the box.
  listener.continuous = !/Android/i.test(navigator.userAgent);
  listener.interimResults = true;
  listener.lang = 'en-US';
  return listener;
}

/** Everything heard so far, after what was already in the box. */
export function withHeard(before: string, event: SpeechResultEvent): string {
  const heard = Array.from(event.results, (result) => result[0].transcript.trim()).filter(Boolean).join(' ');
  return [before.trim(), heard].filter(Boolean).join(' ');
}

/** What to tell the athlete when listening fails; null when there is nothing to say (silence, or they stopped). */
export function speechNotice(error: string): string | null {
  if (error === 'no-speech' || error === 'aborted') return null;
  if (error === 'not-allowed') return 'The microphone is off for Wodi. Allow it in your browser, or use the mic on your keyboard.';
  return "Wodi can't listen here. Use the mic on your keyboard instead.";
}
