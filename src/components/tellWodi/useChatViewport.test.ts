import { describe, expect, it } from 'vitest';
import { revealPast } from './useChatViewport';

describe('revealPast — the row you are waiting on ends on screen', () => {
  const room = 600;

  it('stays at the turn top when nothing is waiting', () => {
    expect(revealPast(1000, null, room)).toBe(0);
  });

  it('stays at the turn top when the question already fits under it', () => {
    expect(revealPast(1000, { top: 1100, bottom: 1400 }, room)).toBe(0);
  });

  it('scrolls just far enough to show a question below the fold', () => {
    // Tall board photo at the top of the turn, the question under it.
    expect(revealPast(1000, { top: 1500, bottom: 1800 }, room)).toBe(200);
  });

  it('shows the END of a question taller than the screen — its buttons, not its start', () => {
    // A reopened two-part board: the card is 900px, the Done / Not yet buttons at its bottom.
    expect(revealPast(1000, { top: 1200, bottom: 2100 }, room)).toBe(500);
  });

  it('never scrolls for a row above the turn', () => {
    expect(revealPast(1000, { top: 400, bottom: 700 }, room)).toBe(0);
  });
});
