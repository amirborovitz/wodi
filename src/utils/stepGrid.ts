/**
 * `steps` presses of a `step`-sized −/+ from `value`, landing on the step's grid.
 *
 * Implements come in sizes — kettlebells in 2 kg, plates in 2.5 — and a stepper starts wherever
 * the athlete's last load or a typed number put it. Adding a step to an off-grid start walks along
 * weights that don't exist: last time's 17.5 on a kettlebell stepped to 15.5 and 19.5, and the
 * 16 kg bell the athlete actually swung was unreachable (2026-10-15). Off the grid, the first press
 * lands ON it (17.5 → 16 or 18); on the grid, every press moves one step. One rule for every
 * stepper, so the chat's weight card and the logging screen can't step differently.
 */
export function stepOnGrid(value: number, steps: number, step: number): number {
  if (steps === 0 || step <= 0) return value;
  const position = value / step;
  const onGrid = Math.abs(position - Math.round(position)) < 1e-9;
  const direction = Math.sign(steps);
  // Off the grid, the first press is the snap onto it; the rest are whole steps.
  const first = onGrid ? Math.round(position) + direction : (direction > 0 ? Math.ceil(position) : Math.floor(position));
  const landed = (first + (steps - direction)) * step;
  return Math.round(landed * 100) / 100;
}

/** How many weights a weight answer offers, one tap each. */
export const WEIGHT_ROW = 7;

/**
 * The weights offered for one answer: seven, centred on the likeliest one (`anchor` — last time,
 * else the board's Rx, else where the kit usually sits), on the weights the kit comes in: a step
 * (dumbbells every 2.5 kg, plates every 5) or a list of sizes (kettlebells). The anchor is always
 * one of them, on the grid or not, so last time's 17.5 is never missing. Nothing below `floor` (a
 * peak is never under its start; the row starts at the start) and nothing at or below zero — near
 * either edge the row runs heavier instead of getting shorter.
 */
export function weightRow(anchor: number, steps: number | readonly number[], floor = 0, count = WEIGHT_ROW): number[] {
  const round = (n: number): number => Math.round(n * 100) / 100;
  const centre = round(Math.max(anchor, floor));
  const grid = typeof steps === 'number'
    ? Array.from({ length: WEIGHT_ROW * 2 + 1 }, (_, i) => round((Math.round(centre / steps) + i - WEIGHT_ROW) * steps))
    : [...steps];
  const all = [...new Set([...grid, centre, ...(floor > 0 ? [round(floor)] : [])])]
    .filter((w) => w > 0 && w >= floor)
    .sort((a, b) => a - b);
  const at = all.indexOf(centre);
  const from = Math.max(0, Math.min(at - Math.floor(count / 2), all.length - count));
  return all.slice(from, from + count);
}
