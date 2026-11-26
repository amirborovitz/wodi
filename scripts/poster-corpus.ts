/**
 * poster-corpus.ts — snapshot regression harness for the celebration/poster renderer.
 *
 * Mirrors the parser corpus (wod-corpus.ts) but for the OTHER end of the pipeline:
 * fixture saved-workout docs (fixtures/posters/*.json) are run through the pure artifact
 * builders and the resulting sections are diffed against blessed snapshots
 * (fixtures/posters/__snapshots__/<name>.snap.json).
 *
 *   npm run posters                 — compare all fixtures against snapshots (CI-style)
 *   npm run posters:update          — re-bless all snapshots after an intentional change
 *   npm run posters -- --fixture x  — run a single fixture by name
 *
 * What gets snapshotted per fixture:
 *   - reward: buildRewardArtifactSections(exercises, breakdown, rawText, format, teamSize)
 *   - pages:  buildPageArtifactSections(...) per exercise, movements scoped the same way
 *             useCelebrationData.carouselPageData scopes them (breakdown-name filter).
 *
 * Fixture shape (a trimmed saved workout doc):
 *   { "name": "...", "description": "...", "workout": { "exercises": [...],
 *     "workloadBreakdown": { "movements": [...] }, "rawText": "...", "format": "...",
 *     "teamSize": 2? } }
 */
import fs from 'node:fs';
import path from 'node:path';
import { buildPosterSnapshot, type PosterWorkout } from './lib/posterSnapshot';

interface PosterFixture {
  name: string;
  description?: string;
  workout: PosterWorkout;
  // Movements this fixture is KNOWN to drop, with the reason recorded in `description`. Listed
  // drops warn instead of failing, so a real open bug stays visible on every run without
  // holding the whole corpus red. An unlisted drop is always a failure, and a listed movement
  // that starts rendering is also a failure — the entry must be removed when it gets fixed.
  knownDroppedMovements?: string[];
  // Movements whose poster rows are KNOWN to print a total the saved breakdown doesn't hold, with
  // the reason in `description`. Same contract as knownDroppedMovements: listed ones warn, an
  // unlisted one fails, and a listed one that starts agreeing fails until it is removed.
  knownTotalMismatches?: string[];
}

const FIXTURE_DIR = path.resolve(process.cwd(), 'fixtures', 'posters');
const SNAPSHOT_DIR = path.join(FIXTURE_DIR, '__snapshots__');


// ─── Diffing ───────────────────────────────────────────────────────────────

function diffValues(expected: unknown, actual: unknown, trail: string, out: string[]): void {
  if (out.length >= 20) return; // enough to act on
  if (expected === actual) return;
  const bothObjects = expected !== null && actual !== null
    && typeof expected === 'object' && typeof actual === 'object'
    && Array.isArray(expected) === Array.isArray(actual);
  if (!bothObjects) {
    out.push(`  ${trail}: expected ${JSON.stringify(expected)} — got ${JSON.stringify(actual)}`);
    return;
  }
  const keys = new Set([
    ...Object.keys(expected as Record<string, unknown>),
    ...Object.keys(actual as Record<string, unknown>),
  ]);
  for (const key of keys) {
    diffValues(
      (expected as Record<string, unknown>)[key],
      (actual as Record<string, unknown>)[key],
      `${trail}.${key}`,
      out,
    );
  }
}

// JSON round-trip strips undefined-valued properties, matching what the snapshot file stores.
function normalize(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value ?? null));
}

// ─── Runner ────────────────────────────────────────────────────────────────

function main(): void {
  const args = process.argv.slice(2);
  const update = args.includes('--update');
  const fixtureArg = args.includes('--fixture') ? args[args.indexOf('--fixture') + 1] : undefined;

  if (!fs.existsSync(FIXTURE_DIR)) {
    console.error(`No fixture directory at ${FIXTURE_DIR}`);
    process.exit(1);
  }
  fs.mkdirSync(SNAPSHOT_DIR, { recursive: true });

  const files = fs.readdirSync(FIXTURE_DIR)
    .filter((file) => file.endsWith('.json'))
    .filter((file) => !fixtureArg || file.replace(/\.json$/, '') === fixtureArg);

  if (files.length === 0) {
    console.error(fixtureArg ? `No fixture named "${fixtureArg}"` : 'No poster fixtures found');
    process.exit(1);
  }

  let failures = 0;
  for (const file of files) {
    // BOM-strip: fixtures written by Windows tooling arrive with a UTF-8 BOM.
    const fixture = JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, file), 'utf8').replace(/^﻿/, '')) as PosterFixture;
    const snapshotPath = path.join(SNAPSHOT_DIR, file.replace(/\.json$/, '.snap.json'));

    let actual: unknown;
    let dropped: string[];
    let totalMismatches: string[];
    try {
      const built = buildPosterSnapshot(fixture.workout);
      actual = normalize(built.snapshot);
      dropped = built.dropped;
      totalMismatches = built.totalMismatches;
    } catch (error) {
      failures += 1;
      console.error(`✗ ${fixture.name} — builder threw: ${(error as Error).message}`);
      continue;
    }

    // A dropped movement fails the fixture even when the snapshot matches — re-blessing must
    // never be able to launder a movement out of the poster.
    const known = new Set(fixture.knownDroppedMovements ?? []);
    const unexpectedDrops = dropped.filter((line) => !known.has(line));
    const fixedDrops = [...known].filter((line) => !dropped.includes(line));
    if (unexpectedDrops.length > 0) {
      failures += 1;
      console.error(`✗ ${fixture.name} — prescribed movement(s) missing from the rendered poster:`);
      unexpectedDrops.forEach((line) => console.error(`    ${line}`));
    }
    if (fixedDrops.length > 0) {
      failures += 1;
      console.error(`✗ ${fixture.name} — knownDroppedMovements lists movement(s) that now render:`);
      fixedDrops.forEach((line) => console.error(`    ${line} — remove it from the fixture`));
    }
    if (unexpectedDrops.length === 0 && dropped.length > 0) {
      console.warn(`! ${fixture.name} — known open drop: ${dropped.join(', ')}`);
    }

    // A total the poster prints but the saved breakdown doesn't hold fails like a dropped movement:
    // re-blessing a snapshot must never be able to launder a second truth back onto the poster.
    const knownMismatch = new Set(fixture.knownTotalMismatches ?? []);
    const mismatchName = (line: string): string => line.slice(0, line.indexOf(':'));
    const unexpectedMismatches = totalMismatches.filter((line) => !knownMismatch.has(mismatchName(line)));
    const fixedMismatches = [...knownMismatch].filter((name) => !totalMismatches.some((line) => mismatchName(line) === name));
    if (unexpectedMismatches.length > 0) {
      failures += 1;
      console.error(`✗ ${fixture.name} — poster prints total(s) the saved breakdown doesn't hold:`);
      unexpectedMismatches.forEach((line) => console.error(`    ${line}`));
    }
    if (fixedMismatches.length > 0) {
      failures += 1;
      console.error(`✗ ${fixture.name} — knownTotalMismatches lists movement(s) that now agree:`);
      fixedMismatches.forEach((name) => console.error(`    ${name} — remove it from the fixture`));
    }
    if (unexpectedMismatches.length === 0 && totalMismatches.length > 0) {
      console.warn(`! ${fixture.name} — known total mismatch: ${totalMismatches.join('; ')}`);
    }

    if (update || !fs.existsSync(snapshotPath)) {
      fs.writeFileSync(snapshotPath, `${JSON.stringify(actual, null, 2)}\n`);
      console.log(`✓ ${fixture.name} — snapshot ${update ? 'updated' : 'created'}`);
      continue;
    }

    const expected = JSON.parse(fs.readFileSync(snapshotPath, 'utf8')) as unknown;
    const mismatches: string[] = [];
    diffValues(expected, actual, 'snapshot', mismatches);
    if (mismatches.length === 0) {
      if (unexpectedDrops.length === 0 && fixedDrops.length === 0 && dropped.length === 0) {
        console.log(`✓ ${fixture.name}`);
      }
    } else {
      failures += 1;
      console.error(`✗ ${fixture.name}`);
      mismatches.forEach((line) => console.error(line));
      console.error('  (run "npm run posters:update" if this change is intentional)');
    }
  }

  if (failures > 0) {
    console.error(`\n${failures} fixture(s) failed`);
    process.exit(1);
  }
  console.log(`\nAll ${files.length} poster fixture(s) match`);
}

main();
