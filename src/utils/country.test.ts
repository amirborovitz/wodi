import { describe, expect, it } from 'vitest';
import { countryOf } from './country';

describe('countryOf', () => {
  it('reads the country from the time zone', () => {
    expect(countryOf('America/New_York', ['en-US'])).toBe('US');
    expect(countryOf('Asia/Jerusalem', ['en-US'])).toBe('IL');
    expect(countryOf('Europe/London', ['en-US'])).toBe('GB');
    expect(countryOf('Australia/Sydney', [])).toBe('AU');
  });

  it('knows the old and new spellings', () => {
    expect(countryOf('Asia/Calcutta', [])).toBe('IN');
    expect(countryOf('Asia/Kolkata', [])).toBe('IN');
    expect(countryOf('Europe/Kyiv', [])).toBe('UA');
  });

  it('the time zone outranks the language', () => {
    expect(countryOf('Asia/Jerusalem', ['en-US'])).toBe('IL');
  });

  it('falls back to the language region when the zone names no place', () => {
    expect(countryOf('UTC', ['he-IL'])).toBe('IL');
    expect(countryOf(undefined, ['en', 'pt-BR'])).toBe('BR');
  });

  it('undefined when nothing says', () => {
    expect(countryOf('UTC', ['en'])).toBeUndefined();
  });

  it('every time zone a browser reports names a country', () => {
    const unmapped = Intl.supportedValuesOf('timeZone').filter((zone) => !zone.startsWith('Antarctica/') && countryOf(zone, []) === undefined);
    expect(unmapped).toEqual([]);
  });
});
