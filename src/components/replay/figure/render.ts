/**
 * Paints a Frame into an SVG group, sixty times a second.
 *
 * The elements are made once and only their coordinates change, so a frame costs a few dozen
 * attribute writes and React never re-renders for it. Colours come from the app's tokens.
 */

import { BIKE, ROWER } from './moves';
import type { Frame, Hands } from './moves';
import { STAGE, add, skeleton, vec } from './skeleton';
import type { Point } from './skeleton';
import type { MovementImplement } from '../../../data/movementRegistry';
import type { ReplayFace } from './face';
import { createMotionTracker, floorContact, squashSkeleton } from './motion';
import { createAthlete } from './puppet';
import { CHARACTERS } from './characters';
import type { Character } from './characters';
import { createEffects } from './effects';

const NS = 'http://www.w3.org/2000/svg';
const KIT = 'var(--wodi-white)';
const RIG = 'var(--wodi-dim2)';
const FAR_KIT = 'var(--wodi-dim)';
const FLOOR_MARKS = 8;

type Attrs = Record<string, string | number>;

function make(parent: SVGElement, tag: string, attrs: Attrs, style: Partial<CSSStyleDeclaration> = {}): SVGElement {
  const el = document.createElementNS(NS, tag) as SVGElement;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  Object.assign(el.style, style);
  parent.appendChild(el);
  return el;
}

const set = (el: SVGElement, attrs: Attrs): void => {
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
};
const show = (el: SVGElement, on: boolean): void => { el.style.display = on ? '' : 'none'; };
const segment = (el: SVGElement, a: Point, b: Point): void => set(el, { x1: a[0], y1: a[1], x2: b[0], y2: b[1] });

/** `t` is the replay's own clock in seconds — the screen's frames, or a video's, never the wall clock. */
export interface FigurePainter { paint: (frame: Frame, implement: MovementImplement, hands: Hands, t: number) => void }

export function createFigurePainter(root: SVGGElement, face: ReplayFace | null = null, character: Character = CHARACTERS[4]): FigurePainter {
  root.replaceChildren();
  const line = (stroke: string, width: number, parent: SVGElement = root): SVGElement =>
    make(parent, 'line', { 'stroke-width': width, 'stroke-linecap': 'round' }, { stroke });
  const group = (): SVGElement => make(root, 'g', {});

  // ── behind the athlete ──
  make(root, 'line', { x1: 30, y1: STAGE.ground, x2: 270, y2: STAGE.ground, 'stroke-width': 2 }, { stroke: 'var(--wodi-line2)' });
  const floorMarks = group();
  const marks = Array.from({ length: FLOOR_MARKS }, () => line(RIG, 3, floorMarks));

  const pullBar = group();
  line(KIT, 4, pullBar); line(RIG, 4, pullBar); line(RIG, 4, pullBar);
  segment(pullBar.children[0] as SVGElement, [96, 30], [204, 30]);
  segment(pullBar.children[1] as SVGElement, [100, 30], [100, 0]);
  segment(pullBar.children[2] as SVGElement, [200, 30], [200, 0]);

  const box = make(root, 'rect', { x: 190, y: STAGE.ground - 56, width: 60, height: 56, rx: 4, 'stroke-width': 3 }, { fill: 'none', stroke: KIT });

  const rower = group();
  segment(line(RIG, 5, rower), [56, ROWER.rail], [256, ROWER.rail]);
  make(rower, 'circle', { cx: ROWER.flywheel[0], cy: ROWER.flywheel[1], r: 20, 'stroke-width': 3 }, { fill: 'none', stroke: KIT });
  const seat = make(rower, 'rect', { width: 26, height: 6, rx: 3 }, { fill: RIG });
  const chain = line(KIT, 2, rower);

  const bike = group();
  make(bike, 'circle', { cx: BIKE.fan[0], cy: BIKE.fan[1], r: 26, 'stroke-width': 3 }, { fill: 'none', stroke: KIT });
  segment(line(RIG, 5, bike), [BIKE.seat[0], BIKE.seat[1] + 8], BIKE.crank);
  segment(line(RIG, 5, bike), BIKE.crank, BIKE.fan);
  segment(line(RIG, 4, bike), [BIKE.fan[0] - 10, BIKE.fan[1] - 22], [BIKE.handle[0] - 6, BIKE.handle[1] + 6]);
  make(bike, 'rect', { x: BIKE.seat[0] - 14, y: BIKE.seat[1] + 4, width: 28, height: 6, rx: 3 }, { fill: RIG });
  const crankArm = line(KIT, 3, bike);

  const skiErg = group();
  segment(line(RIG, 6, skiErg), [210, STAGE.ground], [210, 18]);
  const cords = [line(KIT, 1.5, skiErg), line(KIT, 1.5, skiErg)];

  const bench = group();
  const benchTop = line(KIT, 6, bench);
  const benchLegs = [line(RIG, 4, bench), line(RIG, 4, bench)];

  const dipBars = group();
  const dipRail = line(KIT, 4, dipBars);
  const dipPosts = [line(RIG, 4, dipBars), line(RIG, 4, dipBars)];

  const wall = line(RIG, 6);

  const rings = group();
  const strap = line(RIG, 2, rings);
  const ring = make(rings, 'circle', { r: 6, 'stroke-width': 3 }, { fill: 'none', stroke: KIT });

  const climbRope = line(KIT, 3);

  const water = make(root, 'path', { 'stroke-width': 2, fill: 'none' }, { stroke: 'var(--wodi-dim)' });

  const ropeSwish = make(root, 'path', { 'stroke-width': 2, fill: 'none', 'stroke-linecap': 'round', opacity: 0.35 }, { stroke: KIT });
  // The far strand runs down the far side of the body, so it passes behind it; the near one (made
  // below, with the near handle) runs down this side, in front, so the rope reads all the way round.
  const ropeB = make(root, 'path', { 'stroke-width': 2.5, fill: 'none', 'stroke-linecap': 'round' }, { stroke: FAR_KIT });
  const handleB = line(FAR_KIT, 5);
  const shadow = make(root, 'ellipse', { cy: STAGE.ground + 1, rx: 26, ry: 4 }, { fill: 'var(--wodi-bg)' });

  // The far hand's bell of a pair, behind the body like the arm that holds it.
  const farDumbbell = make(root, 'circle', { r: 8, 'stroke-width': 3 }, { fill: 'var(--wodi-bg)', stroke: FAR_KIT });
  const farKettlebell = make(root, 'circle', { r: 9 }, { fill: FAR_KIT });

  // A bar seen a little from the front: its far plate behind the athlete, the bar across the chest.
  const farPlate = make(root, 'circle', { r: 17, 'stroke-width': 4 }, { fill: 'var(--wodi-bg)', stroke: FAR_KIT });

  // ── the athlete (puppet.ts), drawn over the skeleton ──
  const athlete = createAthlete(root, face, character);
  const bar = make(athlete.barSlot, 'line', { 'stroke-width': 3.5, 'stroke-linecap': 'round' }, { stroke: KIT });
  const motion = createMotionTracker();

  // ── in the hands ──
  // Seen from the side, a bar and a dumbbell both point straight at you: a plate, big or small.
  const plate = make(root, 'circle', { r: 17, 'stroke-width': 4 }, { fill: 'var(--wodi-bg)', stroke: KIT });
  const hub = make(root, 'circle', { r: 3 }, { fill: KIT });
  const dumbbell = make(root, 'circle', { r: 8, 'stroke-width': 3 }, { fill: 'var(--wodi-bg)', stroke: KIT });
  const kettlebell = make(root, 'circle', { r: 9 }, { fill: KIT });
  const ball = make(root, 'circle', { r: 12, 'stroke-width': 3 }, { fill: 'var(--wodi-bg)', stroke: KIT });
  const ropeF = make(root, 'path', { 'stroke-width': 2.5, fill: 'none', 'stroke-linecap': 'round' }, { stroke: KIT });
  const handleF = line(KIT, 5);
  const effects = createEffects(make(root, 'g', {}) as SVGGElement);

  function paint({ pose, props }: Frame, implement: MovementImplement, hands: Hands, t: number): void {
    const posed = skeleton(pose);
    const m = motion.update(posed, t);
    // Hanging, sitting or swimming, the kit holds the body: it doesn't squash against the floor.
    const heldByKit = props.pullBar || props.rings || props.climbRope !== undefined || props.dipBars !== undefined
      || props.rower || props.bike || props.bench !== undefined || props.water;
    const s = heldByKit ? posed : squashSkeleton(posed, m.squash, floorContact(posed));
    athlete.paint(s, pose, props.mood ?? m.mood, m.airborne);
    // Feet swinging under a bar or on pedals land on nothing: no dust there.
    effects.update(heldByKit ? { ...m, landed: null } : m, s.head);

    const lowFoot = Math.max(s.footF[1], s.footB[1]);
    set(shadow, { cx: (s.footF[0] + s.footB[0]) / 2 });
    shadow.style.opacity = String(Math.max(0, 0.6 - (STAGE.ground - lowFoot) / 90));

    const load = props.held ? implement : null;
    show(plate, load === 'barbell'); show(hub, load === 'barbell');
    show(farPlate, load === 'barbell'); show(bar, load === 'barbell');
    if (load === 'barbell') {
      // The plates ride a touch behind the hands, so they bounce when the bar stops.
      const near: Point = [s.handF[0] + 3, s.handF[1] + m.barLag];
      const far: Point = [s.handF[0] - 11, s.handF[1] - 9 + m.barLag];
      set(plate, { cx: near[0], cy: near[1] }); set(hub, { cx: near[0], cy: near[1] });
      set(farPlate, { cx: far[0], cy: far[1] });
      segment(bar, far, near);
    }
    const pair = hands === 'pair';
    show(dumbbell, load === 'dumbbell');
    show(farDumbbell, load === 'dumbbell' && pair);
    if (load === 'dumbbell') {
      set(dumbbell, { cx: s.handF[0], cy: s.handF[1] });
      set(farDumbbell, { cx: s.handB[0], cy: s.handB[1] });
    }
    // A kettlebell hangs off the hand, past the end of the forearm.
    show(kettlebell, load === 'kettlebell');
    show(farKettlebell, load === 'kettlebell' && pair);
    if (load === 'kettlebell') {
      const bell = add(s.handF, vec(pose.faF, 11));
      const farBell = add(s.handB, vec(pose.faB, 11));
      set(kettlebell, { cx: bell[0], cy: bell[1] });
      set(farKettlebell, { cx: farBell[0], cy: farBell[1] });
    }

    show(ball, !!props.ball);
    if (props.ball) set(ball, { cx: props.ball[0], cy: props.ball[1] });

    show(pullBar, !!props.pullBar);
    show(box, !!props.box);

    show(bench, props.bench !== undefined);
    if (props.bench !== undefined) {
      const y = props.bench + 3;
      segment(benchTop, [100, y], [224, y]);
      segment(benchLegs[0], [112, y], [112, STAGE.ground]);
      segment(benchLegs[1], [212, y], [212, STAGE.ground]);
    }

    show(dipBars, props.dipBars !== undefined);
    if (props.dipBars !== undefined) {
      const y = props.dipBars + 3;
      segment(dipRail, [110, y], [214, y]);
      segment(dipPosts[0], [118, y], [118, STAGE.ground]);
      segment(dipPosts[1], [206, y], [206, STAGE.ground]);
    }

    show(wall, props.wall !== undefined);
    if (props.wall !== undefined) segment(wall, [props.wall, STAGE.ground], [props.wall, 8]);

    show(rings, !!props.rings);
    if (props.rings) {
      const [x, y] = props.rings;
      segment(strap, [x, 0], [x, y - 6]);
      set(ring, { cx: x, cy: y });
    }

    show(climbRope, props.climbRope !== undefined);
    if (props.climbRope !== undefined) segment(climbRope, [props.climbRope, 0], [props.climbRope, STAGE.ground]);

    show(water, !!props.water);
    if (props.water) {
      const { y, phase } = props.water;
      const crest = (x: number): number => y + 2.5 * Math.sin((x / 22 + phase) * 2 * Math.PI);
      let d = `M30,${crest(30)}`;
      for (let x = 36; x <= 270; x += 6) d += ` L${x},${crest(x)}`;
      set(water, { d });
    }

    for (const el of [ropeB, handleB, ropeF, handleF, ropeSwish]) show(el, !!props.rope);
    if (props.rope) {
      const { center, radii, angle } = props.rope;
      const onLoop = (a: number): Point => [center[0] + radii[0] * Math.sin(a), Math.min(STAGE.ground, center[1] - radii[1] * Math.cos(a))];
      const tip = onLoop(angle);
      // A handle in each fist, and from each a strand out to the far end of the loop — bowed back
      // against the way it turns (over the top, then forward), the way a rope trails.
      const strand = (hand: Point, path: SVGElement, handle: SVGElement): void => {
        const v: Point = [tip[0] - hand[0], tip[1] - hand[1]];
        const bow: Point = [hand[0] + v[0] * 0.55 + v[1] * 0.3, hand[1] + v[1] * 0.55 - v[0] * 0.3];
        const len = Math.hypot(bow[0] - hand[0], bow[1] - hand[1]) || 1;
        const dir: Point = [(bow[0] - hand[0]) / len, (bow[1] - hand[1]) / len];
        const end: Point = [hand[0] + dir[0] * 7, hand[1] + dir[1] * 7];
        segment(handle, [hand[0] - dir[0] * 5, hand[1] - dir[1] * 5], end);
        set(path, { d: `M${end[0]},${end[1]} Q${bow[0]},${bow[1]} ${tip[0]},${tip[1]}` });
      };
      strand(s.handB, ropeB, handleB);
      strand(s.handF, ropeF, handleF);
      // The blur it leaves: a fading sweep along the loop just behind it.
      let swish = '';
      for (let i = 0; i <= 8; i++) {
        const [x, y] = onLoop(angle - 1.1 * i / 8);
        swish += `${i ? 'L' : 'M'}${x},${y}`;
      }
      set(ropeSwish, { d: swish });
    }

    show(rower, !!props.rower);
    if (props.rower) {
      set(seat, { x: s.hip[0] - 13, y: ROWER.seat + 6 });
      segment(chain, props.rower.handle, ROWER.flywheel);
    }

    show(bike, !!props.bike);
    if (props.bike) {
      const q = props.bike.crank;
      const r = BIKE.crankRadius;
      segment(crankArm, [BIKE.crank[0] - r * Math.cos(q), BIKE.crank[1] - r * Math.sin(q)], [BIKE.crank[0] + r * Math.cos(q), BIKE.crank[1] + r * Math.sin(q)]);
    }

    show(skiErg, !!props.skiErg);
    if (props.skiErg) { segment(cords[0], [210, 22], s.handF); segment(cords[1], [210, 22], s.handB); }

    show(floorMarks, props.floorScroll !== undefined);
    if (props.floorScroll !== undefined) {
      const offset = props.floorScroll % 34;
      marks.forEach((m, i) => {
        const x = 30 + i * 34 - offset;
        segment(m, [x, STAGE.ground + 10], [x + 10, STAGE.ground + 10]);
      });
    }
  }

  return { paint };
}
