import { describe, expect, it } from 'vitest';
import { readingSchema } from './tellWodiReader';

const kinds = (canFixBoard: boolean): unknown =>
  (readingSchema(canFixBoard).schema.properties.messageIs as { enum: readonly string[] }).enum;

describe('Tell Wodi reader — what a message can be', () => {
  it('once Wodi has read the board, they can tell it the reading is wrong', () => {
    expect(kinds(true)).toContain('board-wrong');
  });

  // 2026-12-19: the athlete typed the workout itself and was asked "Which part did I get wrong?".
  // The message that GIVES the board can't say Wodi misread it — nothing had been read yet.
  it('the message that gives the board can never be a correction of it', () => {
    expect(kinds(false)).not.toContain('board-wrong');
    expect(kinds(false)).toContain('answer');
  });
});
