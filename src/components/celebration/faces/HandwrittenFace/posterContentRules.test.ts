import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// wodi-poster-content-rules.md §9: every template, rendered with the ten sample workouts
// (fixtures/poster-rules/samples.json), must print every fact once.
//
// The poster data is built through the real hook. Outside a component its memos simply compute,
// and the signed-in athlete is the samples' owner (so the poster knows whose Rx to show).
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>();
  return { ...react, useMemo: (build: () => unknown) => build(), useCallback: (fn: unknown) => fn };
});
vi.mock('../../../../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'athlete', sex: 'male', weight: 70 } }),
}));

const { useCelebrationData } = await import('../../../../hooks/useCelebrationData');
const { buildPosterWodPages, posterHeading, rowsOf } = await import('./posterData');
const { SKINS } = await import('./skinRegistry');
const PosterComponents = await import('./PosterComponents');
type PosterLine = import('./posterData').PosterLine;
type PosterBlock = import('./posterData').PosterBlock;

interface Sample { key: string; workout: Record<string, unknown> }
const samples = (JSON.parse(readFileSync('fixtures/poster-rules/samples.json', 'utf8')) as { samples: Sample[] }).samples;

/** Rule 1's normalisation: case, spaces, "×"/"x", leading zeros, and the count words are one fact. */
const norm = (text: string): string => text
  .toLowerCase()
  // An abbreviation is the same fact as its words ("3 RFT" = "3 rounds for time").
  .replace(/\brft\b/g, 'rounds for time')
  .replace(/\bft\b/g, 'for time')
  .replace(/×/g, 'x')
  .replace(/\b0(\d:)/g, '$1')
  .replace(/\b(?:rounds?|sets?|times)\b/g, 'rounds')
  .replace(/[^a-z0-9:.x/-]+/g, '');

const pages = samples.flatMap((sample) => {
  const data = useCelebrationData('detail', undefined, { ...sample.workout, date: new Date(sample.workout.date as string) } as never);
  return buildPosterWodPages(data).map((wod, page) => ({ name: `${sample.key} · page ${page + 1}`, wod }));
});

describe('poster content rules — every fact once', () => {
  it.each(pages)('$name: the headline lines say different things', ({ wod }) => {
    const heads = [wod.title ?? '', wod.format, wod.sub, wod.repsScheme ?? '']
      .concat(rowsOf(wod).flatMap((row) => (row.kind === 'block' ? [row.label, row.cap ?? ''] : [])))
      .map(norm)
      // "THEN" joins work done once to the rounds after it, in each part that has both — a
      // connecting word, not a fact (rule 1 counts meaningful strings).
      .filter((text) => text.length > 1 && text !== 'then');
    expect(heads.filter((text, i) => heads.indexOf(text) !== i)).toEqual([]);
    // A count the title already holds is not said again under it.
    if (wod.title && wod.format) expect(norm(wod.title).includes(norm(wod.format))).toBe(false);
  });

  it.each(pages)('$name: a row never repeats the title or its own amount', ({ wod }) => {
    for (const row of rowsOf(wod)) {
      if (row.kind !== 'line') continue;
      if (wod.title) expect(norm(row.rx.replace(/^[\d\s×x\-–/.]+(?=\D)/i, ''))).not.toBe(norm(wod.title));
      const lead = /^([\d.,]+\s*(?:m|km|cal)?)\b/i.exec(row.rx)?.[1];
      if (lead && row.mine) expect(norm(row.mine)).not.toBe(norm(lead));
    }
  });

  it.each(pages)('$name: every template prints the title and subtitle once', ({ wod }) => {
    for (const skin of SKINS) {
      const text = renderToStaticMarkup(createElement(skin.Comp, { wod, vibe: null }))
        .split(/<[^>]+>/).map((chunk) => norm(chunk.replace(/&[a-z#0-9]+;/gi, ' '))).filter(Boolean);
      for (const line of [wod.title, wod.format].filter((s): s is string => !!s && norm(s).length > 1)) {
        expect(text.filter((chunk) => chunk === norm(line)).length, `${skin.id}: "${line}"`).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('poster content rules — what the pill and headers say', () => {
  it('a partner workout says PARTNER in the format pill of every template', () => {
    const partner = pages.filter(({ wod }) => wod.withPartner);
    expect(partner.length).toBeGreaterThan(0);
    for (const { wod } of partner) {
      for (const skin of SKINS) {
        expect(renderToStaticMarkup(createElement(skin.Comp, { wod, vibe: null })), skin.id).toContain('PARTNER');
      }
    }
  });

  it('a header never repeats the rounds every block already draws', () => {
    for (const { wod } of pages) {
      const repeats = rowsOf(wod).flatMap((row) => (row.kind === 'block' && row.repeat != null ? [row.repeat] : []));
      for (const row of rowsOf(wod)) {
        if (row.kind !== 'block' || repeats.length === 0) continue;
        expect(`${row.label} ${row.cap ?? ''}`).not.toMatch(new RegExp(`\\b${repeats[0]}\\s+rounds?\\s+each`, 'i'));
      }
    }
  });
});

describe('poster content rules — titles, rows and the numbers column', () => {
  const PILL_WORDS: Record<string, string> = { 'FOR TIME': 'fortime', AMRAP: 'amrap', EMOM: 'emom' };

  it.each(pages)('$name: the title never says the format the pill shows, spelled out or abbreviated', ({ wod }) => {
    const pill = PILL_WORDS[wod.type];
    if (wod.title && pill) expect(norm(wod.title)).not.toContain(pill);
  });

  it.each(pages)('$name: rows use the gym\'s short names', ({ wod }) => {
    for (const row of rowsOf(wod)) {
      if (row.kind === 'line') expect(row.rx).not.toMatch(/dumbbell|kettlebell|toes[- ]to[- ]bar|chest[- ]to[- ]bar|clean and jerk|handstand push/i);
    }
  });

  it.each(pages)('$name: "total" is never on every row — it is the column header, once, in every template', ({ wod }) => {
    // A strength row prints its weight, never its total, so there is no word there to move.
    const lines = wod.type === 'STRENGTH' ? [] : rowsOf(wod).filter((row) => row.kind === 'line');
    const saying = lines.filter((row) => row.kind === 'line' && /\btotal\b/i.test(row.total ?? ''));
    expect(lines.length > 1 && saying.length === lines.length).toBe(false);
    if (!wod.valueHeader) return;
    for (const skin of SKINS) {
      const html = renderToStaticMarkup(createElement(skin.Comp, { wod, vibe: null }));
      expect(html.split(`>${wod.valueHeader}<`).length - 1, skin.id).toBe(1);
    }
  });

  it.each(pages)('$name: a movement name may wrap — it never pushes the numbers off the card', ({ wod }) => {
    for (const skin of SKINS) {
      const html = renderToStaticMarkup(createElement(skin.Comp, { wod, vibe: null })).replace(/&amp;/g, '&');
      for (const row of rowsOf(wod)) {
        if (row.kind !== 'line' || /^\+\d+ more$/.test(row.rx)) continue;
        const name = row.rx.replace(/^[\d\s×x\-–/.]+(?=\D)/i, '').split(' @ ')[0].trim();
        if (name.length < 12) continue;
        const nowrap = [...html.matchAll(/<(?:span|div) style="([^"]*)">([^<]*)/g)]
          .filter(([, style, text]) => text.includes(name) && /white-space:nowrap/.test(style));
        expect(nowrap.map(([, , text]) => text), `${skin.id}: "${name}"`).toEqual([]);
      }
    }
  });
});

describe('the header every skin draws', () => {
  it('prints the structure small when there is no name, and never as the headline', () => {
    expect(posterHeading({ title: null, format: '16:00', sub: '' })).toEqual({ headline: null, subtitle: '16:00', note: '' });
    expect(posterHeading({ title: null, format: '3 ROUNDS', sub: '15 MIN CAP' })).toEqual({ headline: null, subtitle: '3 ROUNDS', note: '15 MIN CAP' });
  });

  it('never loses a cap that stands alone', () => {
    expect(posterHeading({ title: 'PYRAMID', format: '', sub: '35 MIN CAP' })).toEqual({ headline: 'PYRAMID', subtitle: '35 MIN CAP', note: '' });
    expect(posterHeading({ title: null, format: '', sub: '20 MIN CAP' })).toEqual({ headline: null, subtitle: '20 MIN CAP', note: '' });
  });
});

describe('poster content rules — "3 RFT" (sample 10)', () => {
  it('says 3 ROUNDS once, short names, TOTAL as a column header', () => {
    const page = pages.find(({ name }) => name.startsWith('10-'));
    expect(page).toBeDefined();
    const wod = page!.wod;
    expect(wod.type).toBe('FOR TIME');
    expect(wod.title).toBeNull();
    expect(wod.format).toBe('3 ROUNDS');
    expect(wod.valueHeader).toBe('TOTAL');
    const lines = rowsOf(wod).filter((row) => row.kind === 'line');
    expect(lines.map((row) => row.kind === 'line' && row.rx)).toContain('40 DB Clean & Jerks');
    expect(lines.map((row) => row.kind === 'line' && row.total)).toEqual(['5.40\u00a0km', '300', '120', '90', '60', '30 cal']);
  });
});

describe('poster content rules — partner 2 × 12 rounds (sample 11, design/poster-partner-9x16.png)', () => {
  const page = pages.find(({ name }) => name.startsWith('11-'));
  const wod = page!.wod;
  const lines = rowsOf(wod).filter((row): row is PosterLine => row.kind === 'line');
  const { getMovementValueParts } = PosterComponents;

  it('makes up no title of its own — titles come only from the board', () => {
    expect(wod.title ?? null).not.toBe('2 × 12 ROUNDS');
    expect(wod.format).toBe('');
  });

  it('round rows total their movement over the rounds; single legs state their own amount', () => {
    expect(lines.map((row) => [row.rx.split(' @ ')[0], row.total ?? null])).toEqual([
      ['1200m Echo Bike', null],
      ['5 Shoulder to Overhead', '60'],
      ['5 Box Jumps', '60'],
      ['1200m Echo Bike', null],
      ['5 Power Cleans', '60'],
      ['5 Burpee over the Bar', '60'],
      ['1200m Echo Bike', null],
      ['120 American KB Swings', null],
    ]);
  });

  it('draws a line only between the board\'s three parts — each "run, into" stays with what it leads into', () => {
    // Board: three times "400m run (together), into:" the next work. The AI reads three parts;
    // the poster rules a line above parts 2 and 3, never between a leg and its own rounds.
    const shape = rowsOf(wod).map((row) => (row.kind === 'line'
      ? row.rx.split(' @ ')[0]
      : row.ruled ? '----' : row.repeat ? `${row.repeat}×` : null)).filter(Boolean);
    expect(shape).toEqual([
      '1200m Echo Bike', '12×', '5 Shoulder to Overhead', '5 Box Jumps',
      '----', '1200m Echo Bike', '12×', '5 Power Cleans', '5 Burpee over the Bar',
      '----', '1200m Echo Bike', '120 American KB Swings',
    ]);
  });

  it('every template draws exactly the two part lines — above the 2nd and 3rd bike, never above a 12×', () => {
    for (const skin of SKINS) {
      const html = renderToStaticMarkup(createElement(skin.Comp, { wod, vibe: null }));
      expect(html.split('border-top:2px solid currentColor').length - 1, skin.id).toBe(2);
      const ruledRows = html.split('<div').filter((chunk) => chunk.includes('border-top:2px solid currentColor'));
      expect(ruledRows.filter((chunk) => chunk.includes('12×')), skin.id).toEqual([]);
    }
  });

  it('says TOTAL once, on the header of the first round block', () => {
    const headers = rowsOf(wod).filter((row): row is PosterBlock => row.kind === 'block' && !!row.valueHeader);
    expect(headers).toHaveLength(1);
    expect(headers[0]).toMatchObject({ valueHeader: 'TOTAL', repeat: 12 });
  });

  it('puts the weight under the total, and the athlete\'s own Rx only when they scaled', () => {
    const s2oh = getMovementValueParts(wod, lines[1]);
    expect([s2oh.team, s2oh.me]).toEqual(['60', '40\u00a0kg · Rx 60\u00a0kg']);
    const swings = getMovementValueParts(wod, lines[7]);
    expect([swings.team, swings.me]).toEqual(['20\u00a0kg', 'Rx 24\u00a0kg']);
    expect(renderToStaticMarkup(createElement('div', null, swings.movName))).toContain('60 MINE');
  });

  it('closes with one highlight line of the team\'s sums, in every template', () => {
    expect(wod.highlight).toBe('3.6\u00a0km on the bike · 360 reps');
    for (const skin of SKINS) {
      const html = renderToStaticMarkup(createElement(skin.Comp, { wod, vibe: null }));
      expect(html.split(wod.highlight!).length - 1, skin.id).toBe(1);
      expect(html.split('>TOTAL<').length - 1, skin.id).toBe(1);
    }
  });
});

describe('poster content rules — a length in minutes, a space before the unit (designer, 30 Dec 2026)', () => {
  const amrap = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: 'w', userId: 'athlete', date: '2026-12-30', title: 'Metcon', type: 'amrap', format: 'amrap', duration: 12, status: 'completed',
    exercises: [{
      id: 'e', name: 'Metcon', type: 'wod', loggingMode: 'amrap', partKind: 'metcon', rounds: 5, workDuration: 720,
      prescription: '12 min AMRAP: 6 Pull-ups, 8 DB Push Press, 16 Air Squats',
      rawText: '12 min AMRAP\n6 Pull-ups\n8 DB Push Press\n16 Air Squats',
      sets: [{ id: 's', setNumber: 1, completed: true }],
      movements: [
        { name: 'Pull-up', reps: 6, inputType: 'none' },
        { name: 'DB Push Press', reps: 8, inputType: 'weight' },
        { name: 'Air Squat', reps: 16, inputType: 'none' },
      ],
      ...over,
    }],
    workloadBreakdown: { movements: [
      { name: 'Pull-up', totalReps: 30 }, { name: 'DB Push Press', totalReps: 40, weight: 17.5, unit: 'kg' }, { name: 'Air Squat', totalReps: 80 },
    ], grandTotalReps: 150, grandTotalVolume: 700 },
  });
  const wod = buildPosterWodPages(useCelebrationData('detail', undefined, { ...amrap(), date: new Date('2026-12-30') } as never))[0];

  it('says 12 MIN, never 12:00, and 17.5 kg in every template', () => {
    expect([wod.title, wod.format]).toEqual([null, '12 MIN']);
    for (const skin of SKINS) {
      const text = renderToStaticMarkup(createElement(skin.Comp, { wod, vibe: null })).replace(/<[^>]+>/g, '|').toUpperCase();
      expect(text, skin.id).toContain('12 MIN');
      expect(text, skin.id).not.toContain('12:00');
      expect(text, skin.id).toContain('17.5\u00a0KG');
      expect(text, skin.id).not.toMatch(/\d(?:KG|LB)\b/);
    }
  });
});
