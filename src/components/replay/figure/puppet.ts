/**
 * The replay athlete as a cartoon: a body drawn over the skeleton, the way cut-out animation is
 * made. Each limb is one tapered, muscled shape through its three joints; the athlete wears a
 * Wodi tee, shorts, sneakers and a headband, and their face reacts to how they are moving
 * (motion.ts). The skeleton and every pose are unchanged — this only paints them.
 *
 * Who is drawn is a character (characters.ts): a man or a woman (a tank top, a lighter build),
 * their skin, hair and beard. Their own cartoon, when they chose it (face.ts), replaces the head.
 */

import { BONES, add, vec } from './skeleton';
import type { Point, Pose, Skeleton } from './skeleton';
import { faceBox } from './face';
import type { ReplayFace } from './face';
import type { Mood } from './motion';
import { CHARACTERS } from './characters';
import type { Character } from './characters';

const NS = 'http://www.w3.org/2000/svg';
const INK = 'var(--replay-ink)';
const OUTLINE = 2.6;
/** The drawn head is a little bigger than the skeleton's — a cartoon's proportions. */
export const HEAD_RADIUS = 16;

const f = (n: number): string => n.toFixed(1);
export const lerpPoint = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/**
 * One limb as a closed outline through three points: `w` is the half-width at each, `bulge` how
 * far each half swells past a straight taper (a thigh, a calf). Round at both ends, smooth at
 * the middle joint, so a bent knee or elbow stays one shape.
 */
export function limbPath(p: readonly [Point, Point, Point], w: readonly [number, number, number], bulge: readonly [number, number] = [0, 0]): string {
  const normal = (a: Point, b: Point): Point => {
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
    return [-dy / len, dx / len];
  };
  const n1 = normal(p[0], p[1]), n2 = normal(p[1], p[2]);
  const sum: Point = [n1[0] + n2[0], n1[1] + n2[1]];
  const sumLen = Math.hypot(sum[0], sum[1]);
  // Folded flat, the two halves' normals cancel: keep the upper one.
  const nk: Point = sumLen < 0.2 ? n1 : [sum[0] / sumLen, sum[1] / sumLen];
  const m1 = lerpPoint(p[0], p[1], 0.5), m2 = lerpPoint(p[1], p[2], 0.5);
  const off = (q: Point, n: Point, d: number): string => `${f(q[0] + n[0] * d)} ${f(q[1] + n[1] * d)}`;
  const mid1 = (w[0] + w[1]) / 2, mid2 = (w[1] + w[2]) / 2;
  return `M${off(p[0], n1, w[0])}`
    + `Q${off(m1, n1, mid1 + bulge[0])} ${off(p[1], nk, w[1])}`
    + `Q${off(m2, n2, mid2 + bulge[1])} ${off(p[2], n2, w[2])}`
    + `A${w[2]} ${w[2]} 0 0 0 ${off(p[2], n2, -w[2])}`
    + `Q${off(m2, n2, -(mid2 + bulge[1] * 0.6))} ${off(p[1], nk, -w[1])}`
    + `Q${off(m1, n1, -(mid1 + bulge[0] * 0.6))} ${off(p[0], n1, -w[0])}`
    + `A${w[0]} ${w[0]} 0 0 0 ${off(p[0], n1, w[0])}Z`;
}

const stroke = (w: number): string => `stroke="${INK}" stroke-width="${w}" stroke-linejoin="round"`;
/** The hair over the top of the skull, under the headband. */
const cap = (hair: string): string => `<path d="M-16 1Q-18-14-4-17Q10-19 15-8Q8-11 2-9Q-6-8-9-2Q-12 5-16 1Z" fill="${hair}" ${stroke(2.2)}/>`;
const curls = (hair: string, list: readonly (readonly [number, number, number])[]): string =>
  list.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${hair}" ${stroke(1.8)}/>`).join('');
const TIE = `<circle cx="-14" cy="-9" r="2.8" fill="var(--wodi-yellow)" ${stroke(1.4)}/>`;

/**
 * Each hairstyle as what goes behind the skull and what goes over it. Hair that hangs (a
 * ponytail, a braid) is the `data-tail` group: it turns about the tie at (-14,-9) as they move.
 */
function hairOf(c: Character): { behind: string; over: string } {
  const h = c.hair;
  switch (c.hairStyle) {
    case 'ponytail': return {
      behind: `<g data-tail><path d="M-12-14Q-27-15-32 2Q-35 16-27 26Q-29 12-23 2Q-19-6-12-5Z" fill="${h}" ${stroke(2.2)}/>${TIE}</g>`,
      over: cap(h),
    };
    case 'braid': return {
      behind: `<g data-tail>${[[-18, -2], [-21, 5], [-23, 12], [-24.5, 19]].map(([x, y]) =>
        `<ellipse cx="${x}" cy="${y}" rx="3.8" ry="4.6" transform="rotate(20 ${x} ${y})" fill="${h}" ${stroke(1.8)}/>`).join('')}<path d="M-25 23L-27 29M-25 23L-23.5 29.5" stroke="${h}" stroke-width="2.6" stroke-linecap="round"/>${TIE}</g>`,
      over: cap(h),
    };
    case 'bun': return {
      behind: `<circle cx="-9" cy="-17" r="6.5" fill="${h}" ${stroke(2)}/>`,
      over: cap(h),
    };
    case 'curls': return {
      behind: curls(h, [[-17, 9, 6], [-19, 0, 7], [-15, -10, 7.5], [-6, -16, 7], [4, -17, 6.5], [11, -12, 5]]),
      over: cap(h),
    };
    case 'curlyTop': return {
      behind: '',
      over: cap(h) + curls(h, [[-13, -7, 4.6], [-8, -13, 5], [-1, -15.5, 5], [6, -14.5, 4.6], [11.5, -10, 4]]),
    };
    case 'buzz': return {
      behind: '',
      over: `<path d="M-15.5-1Q-17-14-3-16.5Q10-18 15.5-7Q9-9.5 1-9.5Q-8-9-12-2Z" fill="${h}" ${stroke(1.6)}/>`,
    };
    case 'bald': return {
      behind: '',
      over: `<path d="M-5-12.5Q0-14.5 5.5-13" fill="none" stroke="#fff" stroke-opacity="0.4" stroke-width="2.2" stroke-linecap="round"/>`,
    };
    case 'short': return { behind: '', over: cap(h) };
  }
}

// A beard round the jaw and a moustache; the mouth is drawn over it.
const BEARD = (colour: string): string =>
  `<path d="M-3 5Q-4 15 4 17.5Q13 18 16 8Q15 6 14 6.5Q11 12.5 8 12Q4 11.5 1.5 6Z" fill="${colour}" ${stroke(1.8)}/>`
  + `<path d="M6.5 7.6Q10 5.8 14 7.6" fill="none" stroke="${colour}" stroke-width="3" stroke-linecap="round"/>`;

// Lashes over the open eye.
const LASHES = `<path data-eye="open" d="M8.6-4.4l1.6-2.2M10.4-3.6l2.4-1.4" stroke="${INK}" stroke-width="1.4" stroke-linecap="round"/>`;

/** The head, facing right, centred on 0,0. Static drawing: only its mood parts are switched. */
export function headMarkup(c: Character): string {
  const hair = hairOf(c);
  return `${hair.behind}
<path d="M-15-2A15 15 0 0 1 15-3Q17 6 12 12Q6 17-2 16Q-14 14-15-2Z" fill="${c.skin}" ${stroke(OUTLINE)}/>
${hair.over}
<path d="M-14-6Q0-12 15-6M-14-6l-7 5M-14-6l-8-1" fill="none" stroke="var(--wodi-yellow)" stroke-width="4" stroke-linecap="round"/>
<ellipse cx="-2" cy="3" rx="3.4" ry="4.4" fill="${c.skin}" stroke="${INK}" stroke-width="1.8"/>
<circle cx="4" cy="7" r="2.6" fill="var(--replay-blush)"/>
${c.beard ? BEARD(c.beard) : ''}
<g data-eye="open"><ellipse cx="7" cy="-1" rx="2.8" ry="3.4" fill="var(--replay-eye)" stroke="${INK}" stroke-width="1.4"/><circle cx="8.2" cy="-0.6" r="1.6" fill="${INK}"/></g>
<path data-eye="squint" d="M5-3L9.5-0.5L5 2" fill="none" stroke="${INK}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
<path data-brow d="M4-6.5L10.5-5.5" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>
<path d="M14.5-1Q20.5 3 15 6" fill="${c.skin}" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/>
<path data-mood="smile" d="M6 9Q10 12 13 8.5" fill="none" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/>
<g data-mood="grit"><rect x="6" y="7" width="7.5" height="4.2" rx="1.5" fill="var(--replay-eye)" stroke="${INK}" stroke-width="1.4"/><path d="M6.3 9.1h7" stroke="${INK}" stroke-width="0.9"/></g>
<ellipse data-mood="oh" cx="10.5" cy="9.5" rx="2.2" ry="2.8" fill="${INK}"/>${c.build === 'woman' ? LASHES : ''}`;
}

/** Half-widths of each part at its joints (see limbPath) — the man's, and the woman's lighter build. */
const BUILDS = {
  man: { torso: [11.5, 13, 14.5], arm: [6, 4.6, 3.9], armB: [5.5, 4.3, 3.6], sleeves: true },
  woman: { torso: [11.5, 10.5, 12.5], arm: [5.2, 4, 3.5], armB: [4.8, 3.8, 3.3], sleeves: false },
} as const;

// A sneaker, ankle at 0,0 and sole 4 below it.
const SHOE = (fill: string): string => `
<path d="M-6-3Q-7 4-3 4L14 4Q17 3 16 0Q14-3 8-4L3-6Q-3-7-6-3Z" fill="${fill}" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
<path d="M-4 2.6L14 2.6" stroke="var(--wodi-yellow)" stroke-width="1.8"/>`;

export interface Athlete {
  paint: (s: Skeleton, pose: Pose, mood: Mood, airborne: boolean) => void;
  /** Drawn between the head and the near arm: a bar the hands hold runs across the chest here. */
  barSlot: SVGGElement;
}

function make<K extends keyof SVGElementTagNameMap>(parent: SVGElement, tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  parent.appendChild(el);
  return el;
}

const show = (el: Element, on: boolean): void => { (el as SVGElement).style.display = on ? '' : 'none'; };

/** Builds the athlete into `root`, far side first, and returns how to pose it. */
export function createAthlete(root: SVGGElement, face: ReplayFace | null, character: Character = CHARACTERS[4]): Athlete {
  const body = BUILDS[character.build];
  const skin = character.skin, skinFar = character.skinFar;
  const part = (fill: string, width = OUTLINE): SVGPathElement =>
    make(root, 'path', { fill, stroke: INK, 'stroke-width': width, 'stroke-linejoin': 'round' });
  const shoe = (fill: string): SVGGElement => { const g = make(root, 'g'); g.innerHTML = SHOE(fill); return g; };
  const fist = (fill: string): SVGCircleElement => make(root, 'circle', { r: 4.8, fill, stroke: INK, 'stroke-width': 2.2 });

  // far side, in shade
  const legB = part(skinFar), shoeB = shoe('var(--replay-shoe-far)'), shortsB = part('var(--replay-shorts-far)');
  const armB = part(skinFar), sleeveB = part('var(--replay-tee-far)'), fistB = fist(skinFar);
  // body
  const neck = part(skin), torso = part('var(--wodi-yellow)'), waist = part('var(--replay-shorts)');
  // near leg
  const legF = part(skin), shoeF = shoe('var(--replay-shoe)'), shortsF = part('var(--replay-shorts)');
  const stripe = make(root, 'path', { fill: 'none', stroke: 'var(--wodi-yellow)', 'stroke-width': 2, 'stroke-linecap': 'round' });

  const head = make(root, 'g');
  head.innerHTML = headMarkup(character);
  const moods = [...head.querySelectorAll('[data-mood]')];
  const eyeOpen = [...head.querySelectorAll('[data-eye="open"]')];
  const tail = head.querySelector('[data-tail]');
  const eyeSquint = head.querySelector('[data-eye="squint"]');
  const brow = head.querySelector('[data-brow]');
  const wearFace = face ? putOnFace(root, face, head) : null;

  const barSlot = make(root, 'g');
  const armF = part(skin), sleeveF = part('var(--wodi-yellow)'), fistF = fist(skin);

  let shownMood: Mood | null = null;
  // Hanging hair lags: it flies up off the floor and settles back on landing.
  let tailAngle = 0;

  function paint(s: Skeleton, pose: Pose, mood: Mood, airborne: boolean): void {
    const d = (el: SVGPathElement, path: string): void => el.setAttribute('d', path);
    const shorts = (knee: Point, w: number): string => limbPath([s.hip, lerpPoint(s.hip, knee, 0.3), lerpPoint(s.hip, knee, 0.55)], [w, w - 0.7, w - 1.4]);
    const sleeve = (elbow: Point, w: number): string => limbPath([s.shoulder, lerpPoint(s.shoulder, elbow, 0.25), lerpPoint(s.shoulder, elbow, 0.45)], [w, w - 0.4, w - 0.8]);
    const toes = airborne ? 24 : 0;
    const shoeAt = (g: SVGGElement, at: Point): void => g.setAttribute('transform', `translate(${f(at[0])} ${f(at[1] - 4)}) rotate(${toes})`);

    d(legB, limbPath([s.hip, s.kneeB, s.footB], [8.5, 6.5, 4.8], [3.5, 2.5]));
    shoeAt(shoeB, s.footB);
    d(shortsB, shorts(s.kneeB, 10.5));
    d(armB, limbPath([s.shoulder, s.elbowB, s.handB], body.armB, [2.4, 1.4]));
    show(sleeveB, body.sleeves);
    if (body.sleeves) d(sleeveB, sleeve(s.elbowB, 7.2));
    fistB.setAttribute('cx', f(s.handB[0])); fistB.setAttribute('cy', f(s.handB[1]));

    d(neck, limbPath([s.shoulder, add(s.shoulder, vec(pose.torso, 5)), add(s.shoulder, vec(pose.torso, 11))], [4.6, 4.4, 4.2]));
    d(torso, limbPath([s.hip, lerpPoint(s.hip, s.shoulder, 0.5), s.shoulder], body.torso, [1.5, 1]));
    d(waist, limbPath([add(s.hip, vec(pose.torso, -3)), s.hip, add(s.hip, vec(pose.torso, 7))], [12, 12.2, 12]));

    d(legF, limbPath([s.hip, s.kneeF, s.footF], [9, 7, 5], [3.8, 2.8]));
    shoeAt(shoeF, s.footF);
    d(shortsF, shorts(s.kneeF, 11));
    const a = lerpPoint(s.hip, s.kneeF, 0.05), b = lerpPoint(s.hip, s.kneeF, 0.52);
    d(stripe, `M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}`);

    const centre = add(s.shoulder, vec(pose.torso, BONES.neck + HEAD_RADIUS));
    head.setAttribute('transform', `translate(${f(centre[0])} ${f(centre[1])}) rotate(${f((180 - pose.torso) * 0.6)})`);
    wearFace?.(centre);
    if (tail) {
      tailAngle += ((airborne ? 24 : -4) + (180 - pose.torso) * 0.4 - tailAngle) * 0.25;
      tail.setAttribute('transform', `rotate(${f(tailAngle)} -14 -9)`);
    }
    if (mood !== shownMood) {
      shownMood = mood;
      for (const m of moods) show(m, m.getAttribute('data-mood') === mood);
      for (const e of eyeOpen) show(e, mood !== 'grit');
      if (eyeSquint) show(eyeSquint, mood === 'grit');
      brow?.setAttribute('transform', mood === 'grit' ? 'rotate(16 7 -6)' : '');
    }

    d(armF, limbPath([s.shoulder, s.elbowF, s.handF], body.arm, [2.6, 1.6]));
    show(sleeveF, body.sleeves);
    if (body.sleeves) d(sleeveF, sleeve(s.elbowF, 7.6));
    fistF.setAttribute('cx', f(s.handF[0])); fistF.setAttribute('cy', f(s.handF[1]));
  }

  return { paint, barSlot };
}

/**
 * The athlete's own cartoon over the drawn head. The drawn head stays until the picture has
 * loaded — the replay never waits for it — and comes back if the picture can't load.
 */
function putOnFace(root: SVGGElement, face: ReplayFace, head: SVGGElement): (at: Point) => void {
  const box = faceBox(HEAD_RADIUS);
  const image = make(root, 'image', { width: box.width, height: box.width, preserveAspectRatio: 'xMidYMid meet' });
  if (face.loaded) show(head, false);
  else show(image, false);
  image.addEventListener('load', () => { show(image, true); show(head, false); }, { once: true });
  image.addEventListener('error', () => { show(image, false); show(head, true); }, { once: true });
  image.setAttribute('href', face.url);
  return (at) => { image.setAttribute('x', f(at[0] + box.dx)); image.setAttribute('y', f(at[1] + box.dy)); };
}
