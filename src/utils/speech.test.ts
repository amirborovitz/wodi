import { describe, expect, it } from 'vitest';
import { speechNotice, withHeard } from './speech';

const heard = (...phrases: string[]) => ({ results: phrases.map((transcript) => [{ transcript }]) });

describe('speaking to Wodi', () => {
  it('what is said fills the box, phrase after phrase', () => {
    expect(withHeard('', heard('Fran', ' four twelve ', 'Rx'))).toBe('Fran four twelve Rx');
  });

  it('is added after what was already written, never over it', () => {
    expect(withHeard('Back squat 5x5 ', heard('at 100 kilos'))).toBe('Back squat 5x5 at 100 kilos');
    expect(withHeard('Back squat', heard())).toBe('Back squat');
  });

  it('silence says nothing; a blocked or missing microphone points to the keyboard', () => {
    expect(speechNotice('no-speech')).toBeNull();
    expect(speechNotice('aborted')).toBeNull();
    for (const error of ['not-allowed', 'service-not-allowed', 'network']) expect(speechNotice(error)).toContain('keyboard');
  });
});
