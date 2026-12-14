import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// wodi-poster-content-rules.md §7: every label, unit, weight, Rx, date and breakdown line passes
// 4.5:1 against what is directly behind it — in every template, on every sample workout.
//

vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>();
  return { ...react, useMemo: (build: () => unknown) => build(), useCallback: (fn: unknown) => fn };
});
vi.mock('../../../../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'athlete', sex: 'male', weight: 70 } }),
}));

const { useCelebrationData } = await import('../../../../hooks/useCelebrationData');
const { buildPosterWodPages } = await import('./posterData');
const { SKINS } = await import('./skinRegistry');
const { lowContrastText, CARD } = await import('./posterContrast');

interface Sample { key: string; workout: Record<string, unknown> }
const samples = (JSON.parse(readFileSync('fixtures/poster-rules/samples.json', 'utf8')) as { samples: Sample[] }).samples;
const wods = samples.flatMap((sample) => {
  const data = useCelebrationData('detail', undefined, { ...sample.workout, date: new Date(sample.workout.date as string) } as never);
  return buildPosterWodPages(data);
});

describe('poster contrast — every piece of text reads at 4.5:1', () => {
  it.each(SKINS.map((skin) => [skin.id, skin] as const))('%s', (id, skin) => {
    const failing = new Map<string, number>();
    for (const wod of wods) {
      for (const vibe of [null, 'solid'] as const) {
        const html = renderToStaticMarkup(createElement(skin.Comp, { wod, vibe }));
        for (const { text, ratio } of lowContrastText(html, CARD[id])) failing.set(text, Math.min(ratio, failing.get(text) ?? 99));
      }
    }
    expect([...failing].map(([text, ratio]) => `${ratio} ${text}`)).toEqual([]);
  });
});

