/**
 * The cartoon's extras: dust where a foot lands, speed lines behind whatever moves fast, and
 * sweat flying off once the workout has gone on a while. Driven only by Motion (motion.ts), so
 * every movement gets them the same way. Fixed pools of elements — nothing is created per frame.
 */

import type { Point } from './skeleton';
import type { Motion } from './motion';

const NS = 'http://www.w3.org/2000/svg';

interface Particle { el: SVGElement; life: number; x: number; y: number; vx: number; vy: number }

export interface Effects { update: (motion: Motion, head: Point) => void }

export function createEffects(root: SVGGElement): Effects {
  const make = (tag: string, attrs: Record<string, string | number>): SVGElement => {
    const el = document.createElementNS(NS, tag) as SVGElement;
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    el.style.display = 'none';
    root.appendChild(el);
    return el;
  };
  const pool = (n: number, tag: string, attrs: Record<string, string | number>): Particle[] =>
    Array.from({ length: n }, () => ({ el: make(tag, attrs), life: 0, x: 0, y: 0, vx: 0, vy: 0 }));

  const lines = Array.from({ length: 3 }, () => make('line', { 'stroke-width': 2, 'stroke-linecap': 'round', stroke: 'var(--wodi-white)', opacity: 0.5 }));
  const dust = pool(12, 'circle', { fill: 'var(--replay-dust)' });
  const sweat = pool(6, 'path', { d: 'M0-4Q3 0 0 2Q-3 0 0-4Z', fill: 'var(--replay-sweat)' });

  const spawn = (list: Particle[], p: Omit<Particle, 'el' | 'life'>): void => {
    const free = list.find((d) => d.life <= 0);
    if (free) Object.assign(free, p, { life: 1 });
  };

  function update(m: Motion, head: Point): void {
    if (m.landed) {
      for (let i = 0; i < 6; i++) {
        const side = i < 3 ? -1 : 1;
        spawn(dust, { x: m.landed[0] + side * 4, y: m.landed[1] - 2, vx: side * (30 + i * 12), vy: -8 - (i % 3) * 6 });
      }
    }
    if (m.sweat) spawn(sweat, { x: head[0] - 6, y: head[1] - 10, vx: -30, vy: -60 });

    lines.forEach((ln, i) => {
      ln.style.display = m.streak ? '' : 'none';
      if (!m.streak) return;
      // Three short lines trailing behind the fastest point, side by side across its path.
      const { from, dir } = m.streak;
      const side = (i - 1) * 10;
      const back = 22 + (i % 2) * 6;
      const x = from[0] - dir[0] * back - dir[1] * side, y = from[1] - dir[1] * back + dir[0] * side;
      ln.setAttribute('x1', x.toFixed(1)); ln.setAttribute('y1', y.toFixed(1));
      ln.setAttribute('x2', (x - dir[0] * 16).toFixed(1)); ln.setAttribute('y2', (y - dir[1] * 16).toFixed(1));
    });

    for (const p of dust) {
      if (p.life > 0) {
        p.life -= m.dt / 0.5; p.x += p.vx * m.dt; p.y += p.vy * m.dt; p.vx *= 0.9;
        p.el.setAttribute('cx', p.x.toFixed(1)); p.el.setAttribute('cy', p.y.toFixed(1));
        p.el.setAttribute('r', (2 + (1 - p.life) * 7).toFixed(1));
        p.el.style.opacity = String(Math.max(0, p.life * 0.8));
      }
      p.el.style.display = p.life > 0 ? '' : 'none';
    }
    for (const p of sweat) {
      if (p.life > 0) {
        p.life -= m.dt / 0.7; p.vy += 320 * m.dt; p.x += p.vx * m.dt; p.y += p.vy * m.dt;
        p.el.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`);
        p.el.style.opacity = String(Math.max(0, p.life));
      }
      p.el.style.display = p.life > 0 ? '' : 'none';
    }
  }

  return { update };
}
