/**
 * Text contrast in rendered poster markup (wodi-poster-content-rules.md §7) — the measuring half of
 * posterContrast.test.ts, kept apart so one template can be measured on its own.
 *
 * The markup is walked as a tree: a piece of text takes its colour and opacity from its
 * ancestors, and the colour behind it is the nearest ancestor that paints a background (blended
 * down through any see-through ones), else the card itself. A gradient is every one of its
 * colours — the text has to read on each part of it.
 */

type RGBA = [number, number, number, number];

/**
 * The card behind the text. For a gradient card this is its LIGHTEST part (dark skins) — the
 * place a pale label has the least contrast.
 */
export const CARD: Record<string, string> = {
  slab: '#0b0c0e', chalk: '#f1e7cf', flare: '#f5c200', stadium: '#050506', press: '#f1e7cf',
  blueprint: '#192640', hazard: '#0b0c0e', ink: '#eee7d5', foil: '#1c1e26', aurum: '#201a10', sun: '#f3f1ea',
};

function parseColor(value: string): RGBA | null {
  const v = value.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3,8})$/.exec(v)?.[1];
  if (hex) {
    const full = hex.length <= 4 ? hex.split('').map((c) => c + c).join('') : hex;
    const n = (i: number): number => parseInt(full.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), full.length === 8 ? n(6) / 255 : 1];
  }
  const rgb = /^rgba?\(([^)]+)\)$/.exec(v)?.[1];
  if (rgb) {
    const [r, g, b, a] = rgb.split(',').map((p) => parseFloat(p));
    return [r, g, b, a ?? 1];
  }
  return null;
}

const over = (top: RGBA, under: RGBA): RGBA => {
  const a = top[3];
  return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)).concat(1) as RGBA;
};

function luminance([r, g, b]: RGBA): number {
  const lin = (c: number): number => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: RGBA, b: RGBA): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function styleOf(tag: string): Record<string, string> {
  const raw = /\sstyle="([^"]*)"/.exec(tag)?.[1] ?? '';
  const out: Record<string, string> = {};
  for (const decl of raw.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").split(';')) {
    const at = decl.indexOf(':');
    if (at > 0) out[decl.slice(0, at).trim()] = decl.slice(at + 1).trim();
  }
  return out;
}

interface Frame { color: RGBA | null; behind: RGBA[]; opacity: number; skip: boolean }

/** The colours a background paints: one for a fill, each stop for a gradient, none for an image. */
function paints(background: string): RGBA[] {
  const solid = parseColor(background);
  if (solid) return [solid];
  if (!/gradient\(/.test(background)) return [];
  return (background.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi) ?? []).map(parseColor).filter((stop): stop is RGBA => stop != null);
}

interface Finding { text: string; ratio: number }

const VOID = /^(?:area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i;

/** Every piece of text in the markup that fails 4.5:1 against what is behind it. */
export function lowContrastText(html: string, card: string): Finding[] {
  const stack: Frame[] = [{ color: null, behind: [parseColor(card) as RGBA], opacity: 1, skip: false }];
  const found: Finding[] = [];
  for (const token of html.match(/<[^>]+>|[^<]+/g) ?? []) {
    if (token.startsWith('</')) { if (stack.length > 1) stack.pop(); continue; }
    const top = stack[stack.length - 1];
    if (token.startsWith('<')) {
      const name = /^<([a-z0-9-]+)/i.exec(token)?.[1] ?? '';
      const style = styleOf(token);
      const background = [style['background-color'], style.background, style['background-image']].filter(Boolean).join(', ');
      const painted = paints(background);
      const frame: Frame = {
        color: style.color ? parseColor(style.color) ?? top.color : top.color,
        behind: painted.length ? painted.flatMap((paint) => top.behind.map((under) => over(paint, under))) : top.behind,
        opacity: top.opacity * (style.opacity ? parseFloat(style.opacity) : 1),
        // Text painted by a gradient (foil, gold) or hidden from the share capture is not ink.
        skip: top.skip
          || /transparent/.test(style.color ?? '')
          || /text/.test(style['background-clip'] ?? style['-webkit-background-clip'] ?? '')
          || /data-editor-only/.test(token)
          || /aria-hidden="true"/.test(token)
          || name === 'svg',
      };
      if (!VOID.test(name) && !token.endsWith('/>')) stack.push(frame);
      continue;
    }
    const text = token.replace(/&[a-z#0-9]+;/gi, ' ').trim();
    // The wordmark's dot is the logo's yellow mark (rules §8), not text to read.
    if (!text || text === '.' || top.skip || !top.color) continue;
    const ink: RGBA = [top.color[0], top.color[1], top.color[2], top.color[3] * top.opacity];
    const ratio = Math.min(...top.behind.map((under) => contrast(over(ink, under), under)));
    if (ratio < 4.5) found.push({ text, ratio: Math.round(ratio * 100) / 100 });
  }
  return found;
}

