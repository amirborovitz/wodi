/**
 * Dev-only poster lab (wodi-poster-content-rules.md §10): every template with every sample
 * workout, drawn as the shared 9:16 image, and checked in the browser for what only a real
 * layout can show — text past the card edge, text under 4.5:1, and which fitting step the
 * poster needed. Reached only from a dev server (`?posterLab`); main.tsx never imports it in a
 * build.
 *
 *   ?posterLab                       every sample × every template
 *   ?posterLab&sample=11&skin=slab   one sample (key prefix), one template
 *
 * The report lands on window.__posterLabReport once every card has settled.
 */
import { useEffect, useMemo, useState } from 'react';
import samplesRaw from '../../fixtures/poster-rules/samples.json?raw';
import { useCelebrationData } from '../hooks/useCelebrationData';
import { buildPosterWodPages, posterLineCount, type PosterWod } from '../components/celebration/faces/HandwrittenFace/posterData';
import { PosterCard } from '../components/celebration/faces/HandwrittenFace/PosterCard';
import { SKINS } from '../components/celebration/faces/HandwrittenFace/skinRegistry';
import type { WorkoutWithStats } from '../types';

interface Sample { key: string; workout: Record<string, unknown> }

/** The shared image's shape: 9 wide, 16 tall. */
const STORY_RATIO = 16 / 9;

const params = new URLSearchParams(window.location.search);
const onlySample = params.get('sample');
const onlySkin = params.get('skin');

export interface LabCardReport {
  card: string;
  /** Rows the poster has, and rows the 9:16 image kept (fewer = it folded into "+N more"). */
  lines: number;
  shownLines: number;
  /** Text strings shown more than once on the card (rule 1). */
  repeated: string[];
  /** Text whose box reaches past the card's edge (rule 4). */
  pastEdge: string[];
  /** Text under 4.5:1 against what it sits on (rule 7). */
  lowContrast: string[];
}

function luminance(rgb: number[]): number {
  const [r, g, b] = rgb.map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function rgba(css: string): number[] | null {
  const m = /rgba?\(([^)]+)\)/.exec(css);
  if (!m) return null;
  const parts = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
  return [parts[0], parts[1], parts[2], parts[3] ?? 1];
}

/** The colour behind an element: the nearest ancestor that paints one, alpha-composited. */
function backdrop(el: Element, card: Element): number[] {
  const stack: number[][] = [];
  for (let node: Element | null = el; node; node = node.parentElement) {
    // A gradient paints over the colour: average its stops.
    const stops = [...getComputedStyle(node).backgroundImage.matchAll(/rgba?\([^)]+\)/g)].map((m) => rgba(m[0])).filter((c): c is number[] => !!c);
    if (stops.length) {
      const avg = [0, 1, 2, 3].map((i) => stops.reduce((sum, c) => sum + c[i], 0) / stops.length);
      stack.push(avg);
      if (avg[3] >= 0.99) break;
    }
    const bg = rgba(getComputedStyle(node).backgroundColor);
    if (bg && bg[3] > 0) {
      stack.push(bg);
      if (bg[3] >= 1) break;
    }
    if (node === card) break;
  }
  let color = [255, 255, 255];
  for (const layer of stack.reverse()) color = color.map((c, i) => c * (1 - layer[3]) + layer[i] * layer[3]);
  return color;
}

function contrast(a: number[], b: number[]): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const norm = (text: string): string => text.toLowerCase().replace(/×/g, 'x').replace(/\b0(\d:)/g, '$1')
  .replace(/\b(?:rounds?|sets?)\b/g, 'rounds').replace(/[^a-z0-9:.x/-]+/g, '');

function inspect(name: string, wod: PosterWod, frame: HTMLElement): LabCardReport & { zoom: number } {
  const card = frame.firstElementChild as HTMLElement;
  const edge = frame.getBoundingClientRect();
  const texts: { el: Element; text: string }[] = [];
  const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent?.trim() ?? '';
    if (text && node.parentElement) texts.push({ el: node.parentElement, text });
  }
  // Rule 1 is one fact in two SLOTS: rows repeating each other are separate pieces of work
  // (three bike legs), so a string counts once inside the rows and once per slot outside them.
  const seen = new Map<string, number>();
  const inRows = new Set<string>();
  for (const { el, text } of texts) {
    const key = norm(text);
    if (key.length <= 2) continue;
    if (el.closest('[data-poster-rows]')) {
      if (inRows.has(key)) continue;
      inRows.add(key);
    }
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  const pastEdge = texts.filter(({ el }) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && (r.right > edge.right + 1 || r.left < edge.left - 1 || r.bottom > edge.bottom + 1);
  }).map(({ text }) => text);
  const lowContrast = texts.flatMap(({ el, text }) => {
    // A lone mark (the wordmark's dot) is decoration, not text to read.
    if (/^[.·•]$/.test(text)) return [];
    const style = getComputedStyle(el);
    // Gold-foil type paints its gradient through the letters: that gradient is the ink, and what
    // it sits on is the parent's backdrop.
    const clipped = style.backgroundClip === 'text' || style.getPropertyValue('-webkit-background-clip') === 'text';
    const foil = clipped ? [...style.backgroundImage.matchAll(/rgba?\([^)]+\)/g)].map((m) => rgba(m[0])).filter((c): c is number[] => !!c) : [];
    const fg = foil.length ? [0, 1, 2, 3].map((i) => foil.reduce((sum, c) => sum + c[i], 0) / foil.length) : rgba(style.color);
    if (!fg || Number(style.opacity) === 0) return [];
    const bg = backdrop(clipped && el.parentElement ? el.parentElement : el, card);
    const solid = fg.slice(0, 3).map((c, i) => c * fg[3] + bg[i] * (1 - fg[3]));
    const ratio = contrast(solid, bg);
    return ratio < 4.5 ? [`${text} (${ratio.toFixed(2)})`] : [];
  });
  // The 9:16 image folds rows into "+N more" when even that can't fit (usePosterFrame).
  const folds = texts.map(({ text }) => /^\+(\d+) more$/i.exec(text)).filter((m): m is RegExpExecArray => !!m);
  const lines = posterLineCount(wod);
  return {
    card: name,
    lines,
    shownLines: lines - folds.reduce((sum, m) => sum + Number(m[1]) - 1, 0),
    zoom: Number(card.querySelector<HTMLElement>('[data-poster-rows]')?.style.zoom || 1),
    repeated: [...seen].filter(([, n]) => n > 1).map(([text]) => text),
    pastEdge,
    lowContrast,
  };
}

function SampleCards({ sample, onReport }: { sample: Sample; onReport: (r: LabCardReport) => void }): React.ReactElement {
  const workout = useMemo(
    () => ({ ...sample.workout, date: new Date(sample.workout.date as string) }) as unknown as WorkoutWithStats,
    [sample],
  );
  const data = useCelebrationData('detail', undefined, workout);
  const pages = useMemo(() => buildPosterWodPages(data), [data]);
  const skins = SKINS.filter((skin) => !onlySkin || skin.id === onlySkin);
  return (
    <>
      {skins.flatMap((skin) => pages.map((wod, page) => {
        const name = `${sample.key} · p${page + 1} · ${skin.id}`;
        return (
          <figure key={name} style={{ margin: 0, width: 360 }}>
            <figcaption style={{ font: '11px monospace', color: '#999', marginBottom: 4 }}>{name}</figcaption>
            <LabCard name={name} wod={wod} skin={skin.id} onReport={onReport} />
          </figure>
        );
      }))}
    </>
  );
}

function LabCard({ name, wod, skin, onReport }: { name: string; wod: PosterWod; skin: string; onReport: (r: LabCardReport) => void }): React.ReactElement {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!host) return;
    // Let the fold settle (it drops one row per measure), then read the card as drawn.
    const timer = window.setTimeout(() => {
      const frame = host.firstElementChild as HTMLElement | null;
      if (!frame) return;
      onReport(inspect(name, wod, frame));
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [host, name, wod, onReport]);
  return (
    <div ref={setHost} data-lab-card={name}>
      <PosterCard payload={{ wods: [wod], skin: skin as never, vibe: null }} maxHeightRatio={STORY_RATIO} />
    </div>
  );
}

export function PosterLab(): React.ReactElement {
  const samples = useMemo(
    () => (JSON.parse(samplesRaw) as { samples: Sample[] }).samples.filter((s) => !onlySample || s.key.startsWith(onlySample)),
    [],
  );
  const [reports] = useState<LabCardReport[]>([]);
  const onReport = useMemo(() => (r: LabCardReport) => {
    reports.push(r);
    (window as unknown as { __posterLabReport?: LabCardReport[] }).__posterLabReport = reports;
  }, [reports]);
  return (
    <div style={{ background: '#222', minHeight: '100vh', padding: 16, display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-start' }}>
      {samples.map((sample) => <SampleCards key={sample.key} sample={sample} onReport={onReport} />)}
    </div>
  );
}
