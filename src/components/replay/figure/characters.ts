/**
 * The drawn athletes an athlete can choose between: four women, four men. One body (puppet.ts)
 * wears them all, so every movement looks right on every one of them; a character only says
 * the build, the skin, the hair and a beard.
 *
 * Colours are literal, not tokens: the replay video draws each frame from markup on its own,
 * where only the page's own tokens resolve.
 */

export type CharacterId =
  | 'ponytail' | 'bun' | 'curls' | 'braid'
  | 'classic' | 'beard' | 'curly' | 'bald';

export type HairStyle = 'ponytail' | 'bun' | 'curls' | 'braid' | 'short' | 'buzz' | 'curlyTop' | 'bald';

export interface Character {
  id: CharacterId;
  /** What the picker calls them. */
  label: string;
  build: 'man' | 'woman';
  skin: string;
  /** The skin on the far arm and leg, in shade. */
  skinFar: string;
  hair: string;
  hairStyle: HairStyle;
  beard?: string;
}

export const CHARACTERS: readonly Character[] = [
  { id: 'ponytail', label: 'Ponytail', build: 'woman', skin: '#e8b48c', skinFar: '#b8876a', hair: '#2b1d14', hairStyle: 'ponytail' },
  { id: 'bun', label: 'Bun', build: 'woman', skin: '#8d5a3b', skinFar: '#6a412a', hair: '#15100d', hairStyle: 'bun' },
  { id: 'curls', label: 'Curls', build: 'woman', skin: '#c68c5e', skinFar: '#9a6a44', hair: '#2a1a10', hairStyle: 'curls' },
  { id: 'braid', label: 'Braid', build: 'woman', skin: '#f3cdb0', skinFar: '#c99f85', hair: '#a0442a', hairStyle: 'braid' },
  { id: 'classic', label: 'Classic', build: 'man', skin: '#e8b48c', skinFar: '#b8876a', hair: '#2b1d14', hairStyle: 'short' },
  { id: 'beard', label: 'Beard', build: 'man', skin: '#7a4a2e', skinFar: '#5a3420', hair: '#15100d', hairStyle: 'buzz', beard: '#15100d' },
  { id: 'curly', label: 'Curly', build: 'man', skin: '#d39a6a', skinFar: '#a5734c', hair: '#1d140e', hairStyle: 'curlyTop' },
  { id: 'bald', label: 'Bald', build: 'man', skin: '#f0c4a0', skinFar: '#c4977a', hair: '#8a5a2b', hairStyle: 'bald', beard: '#8a5a2b' },
];

const BY_ID = new Map(CHARACTERS.map((c) => [c.id, c]));

/** The athlete's chosen character; with none chosen, the first of their own sex (the man when we don't know). */
export function characterFor(chosen: string | undefined, sex: 'male' | 'female' | undefined): Character {
  const picked = chosen ? BY_ID.get(chosen as CharacterId) : undefined;
  return picked ?? (sex === 'female' ? CHARACTERS[0] : CHARACTERS[4]);
}
