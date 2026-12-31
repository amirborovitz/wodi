import { useCallback, useEffect, useRef, useState } from 'react';
import { createSpeechListener, speechNotice, withHeard, type SpeechListener } from '../utils/speech';

export interface VoiceInput {
  listening: boolean;
  /** Why it isn't listening, when the athlete should know. */
  notice: string | null;
  /** Start listening; what is heard is added after `before`. False when this browser can't. */
  start: (before: string) => boolean;
  /** Stop and keep the last words. */
  finish: () => void;
  /** Stop at once: the box is the athlete's again (they typed, or sent it). */
  cancel: () => void;
}

/** Speech into a text box: `onText` gets the box's whole new text as the athlete speaks. */
export function useVoiceInput(onText: (text: string) => void): VoiceInput {
  const listenerRef = useRef<SpeechListener | null>(null);
  const [listening, setListening] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const cancel = useCallback((): void => {
    const listener = listenerRef.current;
    listenerRef.current = null;
    setListening(false);
    setNotice(null);
    if (!listener) return;
    listener.onresult = listener.onend = listener.onerror = null;
    listener.abort();
  }, []);

  const start = useCallback((before: string): boolean => {
    cancel();
    const listener = createSpeechListener();
    if (!listener) { setNotice(speechNotice('unsupported')); return false; }
    listener.onresult = (event) => onText(withHeard(before, event));
    listener.onend = () => { listenerRef.current = null; setListening(false); };
    listener.onerror = ({ error }) => setNotice(speechNotice(error));
    listenerRef.current = listener;
    listener.start();
    setListening(true);
    return true;
  }, [cancel, onText]);

  const finish = useCallback((): void => { listenerRef.current?.stop(); setListening(false); }, []);

  useEffect(() => cancel, [cancel]);

  return { listening, notice, start, finish, cancel };
}
