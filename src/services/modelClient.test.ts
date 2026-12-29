import { describe, expect, it } from 'vitest';
import { toModelError } from './modelClient';
import { aiFailureMessage, isDailyLimitError, isQuotaExhaustedError, isRateLimitError, ParseRateLimitError } from './openai';

/** What a failed `wodiModel` call looks like in the app: a Functions error carrying OpenAI's status/code. */
function functionFailure(message: string, details: unknown): Error {
  return Object.assign(new Error(message), { code: 'functions/resource-exhausted', details });
}

describe('toModelError — the app still tells a wait from a dead key from a full day', () => {
  it('an OpenAI rate limit through the function is a rate limit', () => {
    const error = toModelError(functionFailure('Rate limit reached for gpt-5.5', { status: 429, code: 'rate_limit_exceeded' }));
    expect(isRateLimitError(error)).toBe(true);
    expect(isQuotaExhaustedError(error)).toBe(false);
    expect(isDailyLimitError(error)).toBe(false);
  });

  it('an out-of-credit key through the function is quota exhausted', () => {
    const error = toModelError(functionFailure('You exceeded your current quota', { status: 429, code: 'insufficient_quota' }));
    expect(isQuotaExhaustedError(error)).toBe(true);
  });

  it("today's limit is its own thing — not 'wait 2 minutes'", () => {
    const error = toModelError(functionFailure("Wodi hit today's AI limit.", { status: 429, code: 'wodi_daily_limit' }));
    expect(isDailyLimitError(error)).toBe(true);
    expect(isRateLimitError(error)).toBe(false);
  });

  it('a failure without details passes through unchanged', () => {
    const error = new Error('network down');
    expect(toModelError(error)).toBe(error);
  });
});

// 2026-12-19: the AI account ran out of credit and the chat said "My connection dropped for a sec".
describe('aiFailureMessage — the athlete hears why, never a made-up network blip', () => {
  it('out of credit says so, and says it will not come back by waiting', () => {
    const said = aiFailureMessage(toModelError(functionFailure('You exceeded your current quota', { status: 429, code: 'insufficient_quota' })));
    expect(said).toMatch(/credit has run out/);
    expect(said).not.toMatch(/connection|wait/i);
  });

  it('an empty credit balance is out of credit too, not a busy minute', () => {
    // 2026-12-29: OpenAI refused with this code and the owner was told to wait 2–3 minutes.
    const said = aiFailureMessage(toModelError(functionFailure('OpenAI returned 429', { status: 429, code: 'credit_balance_exhausted' })));
    expect(said).toMatch(/credit has run out/);
  });

  it('a board read that failed for lack of credit says so, though the read wraps the error', () => {
    const refused = toModelError(functionFailure('OpenAI returned 429', { status: 429, code: 'credit_balance_exhausted' }));
    expect(aiFailureMessage(new ParseRateLimitError(refused))).toMatch(/credit has run out/);
  });

  it("today's limit and a busy minute each get their own line", () => {
    expect(aiFailureMessage(toModelError(functionFailure("Wodi hit today's AI limit.", { status: 429, code: 'wodi_daily_limit' })))).toMatch(/resets tomorrow/);
    expect(aiFailureMessage(toModelError(functionFailure('Rate limit reached', { status: 429, code: 'rate_limit_exceeded' })))).toMatch(/wait 2–3 minutes/);
  });

  it('anything else is left to the caller', () => {
    expect(aiFailureMessage(new Error('network down'))).toBeNull();
  });
});
