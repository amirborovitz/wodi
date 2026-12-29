import { describe, expect, it } from 'vitest';
import { createTapGuard } from './tapGuard';

/** The click comes while the press is still the last thing that happened. */
const NOW = 3100;

describe('a press opens a poster only when it was a tap', () => {
  it('a still finger on a still carousel is a tap', () => {
    const guard = createTapGuard();
    guard.scrolled(1000);
    guard.down(100, 100, 2000);
    guard.move(104, 97);
    expect(guard.isTap(NOW)).toBe(true);
  });

  it('a finger that stops a gliding carousel is not', () => {
    const guard = createTapGuard();
    guard.scrolled(1000);
    guard.down(100, 100, 1040);
    expect(guard.isTap(NOW)).toBe(false);
  });

  it('a finger that slides is not, even back where it started', () => {
    const guard = createTapGuard();
    guard.down(100, 100, 1000);
    expect(guard.move(125, 100)).toBe(false);
    guard.move(100, 100);
    expect(guard.isTap(NOW)).toBe(false);
  });

  it('a press the page scrolled under is not', () => {
    const guard = createTapGuard();
    guard.down(100, 100, 1000);
    guard.scrolled(1050);
    expect(guard.isTap(NOW)).toBe(false);
  });

  it('a long press is not, and the next tap still works', () => {
    const guard = createTapGuard();
    guard.down(100, 100, 1000);
    guard.spend();
    expect(guard.isTap(NOW)).toBe(false);
    guard.down(100, 100, 3000);
    expect(guard.isTap(NOW)).toBe(true);
  });

  it('a keyboard or a screen reader opens it, whatever the last touch did', () => {
    const guard = createTapGuard();
    guard.scrolled(900);
    expect(guard.isTap(950)).toBe(true);
    guard.down(100, 100, 1000);
    guard.move(300, 100);
    guard.up(1200);
    expect(guard.isTap(1210)).toBe(false);
    expect(guard.isTap(5000)).toBe(true);
  });
});
