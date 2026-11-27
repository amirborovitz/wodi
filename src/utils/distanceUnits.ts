/**
 * The board's own words keep its unit ("1 mile run" stays a mile in the prescription), but every
 * TOTAL is metres: the workload rows, the grand totals, EP, the hero number and the stats all read
 * those rows, so converting once, where a row is built, makes every reader right.
 *
 * One owner, because summing raw numbers across units is the bug: Murph's two miles were stored
 * as distance 1 + 1 and counted as 2 metres (2026-10-10).
 */
const METRES_PER: Record<string, number> = {
  m: 1,
  km: 1000,
  mi: 1609.344,
  yd: 0.9144,
  ft: 0.3048,
};

/** A distance in metres. A missing or unknown unit is metres — what every board defaults to. */
export function toMetres(value: number, unit: string | undefined): number {
  return value * (METRES_PER[unit ?? 'm'] ?? 1);
}

/** A movement's written distance in metres — `distance` is in the movement's own `unit`. */
export function movementMetres(movement: { distance?: number; unit?: string }): number | undefined {
  return movement.distance != null ? toMetres(movement.distance, movement.unit) : undefined;
}

/**
 * A distance as the board wrote it when the board's unit isn't metres: "1 mile", "2 miles",
 * "20 km". Undefined for metres, which each poster line prints in its own style ("600m").
 * A mile is never printed "1m" — that reads as one metre (2026-11-26).
 */
export function boardDistanceLabel(value: number | undefined, unit: string | undefined): string | undefined {
  if (value == null || value <= 0 || !unit || unit === 'm' || !(unit in METRES_PER)) return undefined;
  if (unit === 'mi') return `${value} ${value === 1 ? 'mile' : 'miles'}`;
  return `${value} ${unit}`;
}
