/**
 * How the athlete is moving, read from the poses themselves — never from which movement it is.
 *
 * The cartoon's life comes from here: it squashes when it takes off or lands, stretches when it
 * moves fast, grits on the way up, gasps when it drops, kicks up dust when a foot lands, and
 * starts to sweat once the workout has gone on a while. A new movement gets all of it for free,
 * because all of it is worked out from how the hip, hands and feet travel between frames.
 */

import type { Point, Skeleton } from './skeleton';

export type Mood = 'smile' | 'grit' | 'oh';

export interface Motion {
  /** Height scale: below 1 squashed, above 1 stretched. Width moves the other way (squashSkeleton). */
  squash: number;
  mood: Mood;
  /** Feet moving fast up or down — the shoes point their toes. */
  airborne: boolean;
  /** Where a foot just hit the ground or a box, this frame only. */
  landed: Point | null;
  /** The fastest part of the body and the way it is going, when it is going fast. */
  streak: { from: Point; dir: Point } | null;
  /** Throw a drop of sweat this frame. */
  sweat: boolean;
  /** How far a bar lags behind the hands, in stage units — the plates' bounce at lockout. */
  barLag: number;
  /** Seconds since the last frame, after the cap. */
  dt: number;
}

const STILL: Omit<Motion, 'dt'> = { squash: 1, mood: 'smile', airborne: false, landed: null, streak: null, sweat: false, barLag: 0 };

/** Stage units per second. */
const RISING = -45;
const FALLING = 160;
const FOOT_FLYING = 80;
/** A foot coming down at least this fast, then stopping, has landed. */
const FOOT_HIT = 100;
const FAST = 220;
/** The replay has gone on this long before the first drop of sweat. */
const SWEAT_AFTER = 6;
const SWEAT_EVERY = 0.7;
const MOOD_HOLD = 0.15;

const clamp = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, x));
const approach = (from: number, to: number, rate: number, dt: number): number => from + (to - from) * Math.min(1, rate * dt);

export interface MotionTracker { update: (s: Skeleton, t: number) => Motion }

/** `t` is seconds on any clock; frames more than 50 ms apart count as 50 ms, like the replay's own clock. */
export function createMotionTracker(): MotionTracker {
  let last: { t: number; hip: number; foot: number; hand: Point; hipPoint: Point } | null = null;
  let vy = 0, ay = 0, footVy = 0, footFalling = false, squash = 1, elapsed = 0, nextSweat = SWEAT_AFTER, lastLanding = -1;
  let mood: Mood = 'smile', moodSince = 0;
  let bar = { y: 0, v: 0 };

  function update(s: Skeleton, t: number): Motion {
    const foot = Math.max(s.footF[1], s.footB[1]);
    if (!last) {
      last = { t, hip: s.hip[1], foot, hand: s.handF, hipPoint: s.hip };
      bar = { y: s.handF[1], v: 0 };
      return { ...STILL, dt: 0 };
    }
    const dt = clamp(t - last.t, 0, 0.05);
    if (dt === 0) return { ...STILL, squash, mood, dt: 0 };
    elapsed += dt;

    const prevVy = vy;
    vy = approach(vy, (s.hip[1] - last.hip) / dt, 20, dt);
    ay = approach(ay, (vy - prevVy) / dt, 30, dt);
    footVy = approach(footVy, (foot - last.foot) / dt, 25, dt);

    // Taking off and landing both push the body up hard (ay < 0): that is when it squashes.
    // Driving up fast stretches it along the move.
    const target = 1 + clamp(-vy / 1600, 0, 0.06) - clamp(-ay / 15000, 0, 0.1);
    squash = approach(squash, target, 18, dt);

    const wanted: Mood = vy < RISING ? 'grit' : vy > FALLING ? 'oh' : 'smile';
    if (wanted !== mood && elapsed - moodSince >= MOOD_HOLD) { mood = wanted; moodSince = elapsed; }

    if (footVy > FOOT_HIT) footFalling = true;
    const hit = footFalling && footVy < 30 && elapsed - lastLanding > 0.3;
    if (footVy < 30) footFalling = false;
    if (hit) lastLanding = elapsed;
    const lowFoot = s.footF[1] >= s.footB[1] ? s.footF : s.footB;

    const hipV: Point = [(s.hip[0] - last.hipPoint[0]) / dt, (s.hip[1] - last.hip) / dt];
    const handV: Point = [(s.handF[0] - last.hand[0]) / dt, (s.handF[1] - last.hand[1]) / dt];
    const [from, v] = Math.hypot(...handV) > Math.hypot(...hipV) ? [s.handF, handV] : [s.hip, hipV];
    const speed = Math.hypot(...v);

    const sweat = elapsed >= nextSweat;
    if (sweat) nextSweat = elapsed + SWEAT_EVERY;

    // A stiff spring on the hands' height: a bar keeps going a touch when the hands stop.
    bar.v += (900 * (s.handF[1] - bar.y) - 26 * bar.v) * dt;
    bar.y += bar.v * dt;

    last = { t, hip: s.hip[1], foot, hand: s.handF, hipPoint: s.hip };
    return {
      squash,
      mood,
      airborne: Math.abs(footVy) > FOOT_FLYING,
      landed: hit ? [lowFoot[0], lowFoot[1]] : null,
      streak: speed > FAST ? { from, dir: [v[0] / speed, v[1] / speed] } : null,
      sweat,
      barLag: clamp(bar.y - s.handF[1], -7, 7),
      dt,
    };
  }

  return { update };
}

/**
 * The whole skeleton squashed or stretched about one point — whatever of the athlete is on the
 * floor, so the feet (or the hands, upside down) stay put and whatever they hold moves with them.
 */
export function squashSkeleton(s: Skeleton, squash: number, pivot: Point): Skeleton {
  if (squash === 1) return s;
  const sx = 1 + (1 - squash) * 0.8;
  const at = (p: Point): Point => [pivot[0] + (p[0] - pivot[0]) * sx, pivot[1] + (p[1] - pivot[1]) * squash];
  const out = { ...s };
  for (const key of Object.keys(s) as (keyof Skeleton)[]) out[key] = at(s[key]);
  return out;
}

/** The lowest of the feet and hands — the part of the athlete the floor holds. */
export function floorContact(s: Skeleton): Point {
  return [s.footF, s.footB, s.handF, s.handB].reduce((low, p) => (p[1] > low[1] ? p : low));
}
