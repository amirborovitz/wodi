/**
 * Wodi poster design system constants.
 * Yellow is the only product accent; feeling states vary by label, not color.
 */

import type { PosterVibeKey } from '../../../../types';

export const BRAND = {
  yellow: '#f5c200',
  yellowHi: '#ffe14d',
  ink: '#0b0c0e',
  inkSoft: '#16181c',
  paper: '#f1e7cf',
  paperInk: '#211d15',
  white: '#f3f1ea',
  dim: 'rgba(243,241,234,0.46)',
  faint: 'rgba(243,241,234,0.26)',
  /** Small text on a yellow field or shape — 4.5:1 on yellow and on cream (rules §7). */
  onYellow: '#3D3A33',
} as const;

export const T = {
  white: '#f2f2f0',
  dim: 'rgba(242,242,240,0.5)',
  faint: 'rgba(242,242,240,0.28)',
  you: BRAND.yellow,
  ink: '#11223a',
  paper: '#f3ecd8',
} as const;

export type VibeKey = PosterVibeKey;

export interface VibeConfig {
  label: string;
  color: string;
}

export const VIBE: Record<VibeKey, VibeConfig> = {
  chill: { label: 'CHILL', color: '#37D29B' },
  solid: { label: 'SOLID', color: BRAND.yellow },
  sweaty: { label: 'SWEATY', color: '#FB923C' },
  cooked: { label: 'COOKED', color: '#FF4444' },
  smoked: { label: 'SMOKED', color: '#C566FF' },
  wrecked: { label: 'WRECKED', color: '#8590A8' },
};

/**
 * Same six hues pulled down to ~30% lightness, for stamps sitting on light or bright
 * fields (cream paper, the yellow flare). The dark-tuned VIBE colors wash out there.
 */
export const LIGHT_VIBE: Record<VibeKey, string> = {
  chill: '#08533b',
  solid: '#5f4400',
  sweaty: '#783407',
  cooked: '#8d1c1c',
  smoked: '#6a2499',
  wrecked: '#404959',
};

export const VIBE_KEYS: VibeKey[] = ['chill', 'solid', 'sweaty', 'cooked', 'smoked', 'wrecked'];

/** Barlow Condensed: hero numbers, WOD name. */
export const fD = "'Barlow Condensed', sans-serif";
/** Barlow: body text, buttons, labels. */
export const fB = "'Barlow', sans-serif";
/** DM Mono: timestamps, metadata. */
export const fM = "'DM Mono', monospace";
/** Caveat: handwritten annotations, scores. */
export const fH = "'Caveat', cursive";
/** Archivo Black: format tags, metric labels. */
export const fBL = "'Archivo Black', sans-serif";
