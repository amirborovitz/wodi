import { describe, expect, it } from 'vitest';
import type { PosterLine, PosterRow, PosterWod } from '../celebration/faces/HandwrittenFace/posterData';
import { MOVES, moveForMovement } from './figure/moves';
import { REPLAY_TIMING, buildReplayScript, heroCountUp, lineSizeFor, replayMomentAt } from './replayScript';

const line = (rx: string, extra: Partial<PosterLine> = {}): PosterLine =>
  ({ kind: 'line', rx, load: '', mine: '', team: '', ...extra });

/** A PosterWod as buildPosterWod leaves it: the rows ride on the hidden field rowsOf reads. */
function wod(rows: PosterRow[], result: PosterWod['result'] = { label: 'MY TIME', value: '9:42' }): PosterWod {
  const base: PosterWod = {
    type: 'FOR TIME', title: null, date: 'OCT 17 26', format: '3 ROUNDS', sub: '',
    blocks: [], result, rx: null, totals: [], ep: 148, teamSize: 1, isPartnerConfirmed: false, withPartner: false, split: 'reps',
  };
  return Object.assign(base, { _rows: rows });
}

describe('buildReplayScript', () => {
  it('performs each line of the poster, in its order and its words', () => {
    const script = buildReplayScript(wod([
      line('15 Thruster', { load: '43/30kg', mine: '43kg' }),
      line('10 Pull-up'),
      line('400m Run'),
    ]));
    expect(script.beats.map((b) => [b.text, b.detail, b.move])).toEqual([
      ['15 Thruster', '43kg', 'thruster'],
      ['10 Pull-up', '', 'pullUp'],
      ['400m Run', '', 'run'],
    ]);
    expect(script.eyebrow).toBe('FOR TIME · 3 ROUNDS');
  });

  it("shows the board's load when the athlete didn't enter one", () => {
    const [beat] = buildReplayScript(wod([line('10 Deadlift', { load: '100/70kg' })])).beats;
    expect(beat.detail).toBe('100/70kg');
  });

  it('plays a movement once even when the poster repeats it round after round', () => {
    const script = buildReplayScript(wod([
      { kind: 'block', label: 'ROUND 1' },
      line('10 Burpee', { roundLabel: 'R1' }),
      line('10 Burpee', { roundLabel: 'R2' }),
      line('10 burpee ', { roundLabel: 'R3' }),
    ]));
    expect(script.beats).toHaveLength(1);
  });

  it('plays every line at least twice through', () => {
    const script = buildReplayScript(wod([line('21 Thruster'), line('21 Pull-up'), line('10 Burpee')]));
    for (const beat of script.beats) {
      expect(beat.reps).toBeGreaterThanOrEqual(REPLAY_TIMING.repsPerBeat);
      expect(beat.duration).toBeCloseTo(beat.reps * MOVES[beat.move].cycle, 9);
    }
  });

  it('plays a long chipper’s first movements in full and stops inside the same time', () => {
    const many = Array.from({ length: 12 }, (_, i) => line(`${i + 1} Movement ${i}`));
    const script = buildReplayScript(wod(many));
    expect(script.beats.length).toBeGreaterThan(1);
    expect(script.beats.length).toBeLessThan(12);
    expect(script.beats.map((b) => b.text)).toEqual(many.slice(0, script.beats.length).map((l) => l.rx));
    const T = REPLAY_TIMING;
    expect(script.finishAt - T.intro).toBeLessThanOrEqual(T.beatsBudget + 1e-9);
    expect(script.end).toBeCloseTo(script.finishAt + T.count + T.hold, 9);
  });

  it('keeps a skipping beat on screen long enough to read as a rhythm, and the next line after it', () => {
    const many = Array.from({ length: 7 }, (_, i) => line(`${i + 1} Movement ${i}`));
    const script = buildReplayScript(wod([line('50 Single Unders'), ...many]));
    const [rope, next] = script.beats;
    expect(rope.move).toBe('singleUnder');
    expect(rope.reps).toBeGreaterThanOrEqual(MOVES.singleUnder.minReps ?? 1);
    expect(rope.duration).toBeGreaterThan(next.duration);
    expect(next.at).toBeCloseTo(rope.at + rope.duration, 9);
  });

  it('fits whole reps into every beat', () => {
    for (const beat of buildReplayScript(wod([line('15 Thruster'), line('400m Run')])).beats) {
      expect(Number.isInteger(beat.reps)).toBe(true);
      expect(beat.reps).toBeGreaterThanOrEqual(1);
    }
  });

  it('lands the hero on the poster’s own result', () => {
    const script = buildReplayScript(wod([line('21 Wall Ball')], { label: 'MY ROUNDS', value: '7+12' }));
    expect(script.hero?.value).toBe('7+12');
    expect(script.hero?.countUp(1)).toBe('7+12');
    expect(script.hero?.at).toBe(script.finishAt);
  });

  it('prints several independent scores as written, side by side, with no count', () => {
    const script = buildReplayScript(wod([line('5 Clean')], {
      label: 'SCORES', value: '', scores: [{ label: 'A', value: '6+3' }, { label: 'B', value: '5+10' }],
    }));
    expect(script.hero?.countUp(0)).toBe('6+3 · 5+10');
  });

  it('has no hero when the poster has no result', () => {
    expect(buildReplayScript(wod([line('5 Clean')], { label: '', value: '' })).hero).toBeNull();
  });
});

describe('lineSizeFor', () => {
  it('keeps short lines at full size', () => {
    expect(lineSizeFor(['15 Thruster', '400m Run'])).toBe(12);
  });

  it('shrinks a long movement name to two rows instead of spilling over the athlete', () => {
    const size = lineSizeFor(['20 Single Dumbbell Hang Clean and Jerks']);
    expect(size).toBeLessThan(12);
    expect(size).toBeGreaterThanOrEqual(8);
  });

  it('sizes every line of a replay by its longest, so the type never jumps between lines', () => {
    const script = buildReplayScript(wod([line('10 Pull-up'), line('20 Single Dumbbell Hang Clean and Jerks')]));
    expect(script.lineSize).toBe(lineSizeFor(['20 Single Dumbbell Hang Clean and Jerks']));
  });
});

describe('heroCountUp', () => {
  it('counts a time through its seconds and ends exactly on it', () => {
    const count = heroCountUp('9:42');
    expect(count(0)).toBe('0:00');
    expect(count(0.5)).toBe('4:51');
    expect(count(1)).toBe('9:42');
  });

  it('counts the rounds of a rounds+reps score and adds the reps on arrival', () => {
    const count = heroCountUp('7+12');
    expect(count(0.5)).toBe('4');
    expect(count(1)).toBe('7+12');
  });

  it('counts a weight and keeps its unit', () => {
    const count = heroCountUp('102.5kg');
    expect(count(0)).toBe('0.0kg');
    expect(count(1)).toBe('102.5kg');
  });

  it('shows anything else as written from the first frame', () => {
    expect(heroCountUp('DNF')(0)).toBe('DNF');
    expect(heroCountUp('1,250 m')(0.3)).toBe('1,250 m');
  });
});

describe('moveForMovement', () => {
  it.each([
    ['15 Thrusters', 'thruster'],
    ['21 Pull-ups', 'pullUp'],
    ['400m Run', 'run'],
    ['12 Cal Echo Bike', 'bike'],
    ['15 Cal Row', 'row'],
    ['Wall Ball Shots', 'wallBall'],
    ['Double-unders', 'doubleUnder'],
    ['Single Unders', 'singleUnder'],
    ['KB Swings', 'swing'],
    ['Box jump overs', 'boxJump'],
    ['Hang Power Snatch', 'snatch'],
  ])('%s → %s', (name, move) => {
    expect(moveForMovement(name).move).toBe(move);
  });

  it('draws a barbell row as a bent-over row, not the rower', () => {
    expect(moveForMovement('Bent-over Barbell Row').move).toBe('bentOverRow');
  });

  it("draws a movement it doesn't know as the ready stance — never a different movement", () => {
    expect(moveForMovement('Tibialis Raise').move).toBe('work');
    // "Core" names no drill, so there is no one movement to show.
    expect(moveForMovement('Cash-out: Core').move).toBe('work');
  });

  // 2026-11-11: every family the registry knows is drawn — before, these all stood in the ready stance.
  it.each([
    ['Alt Weighted Box Step Up', 'stepUp'],
    ['Farmer Carry', 'farmerCarry'],
    ['Suitcase Carry', 'farmerCarry'],
    ['Twin Kettlebells Front Rack Carry', 'rackCarry'],
    ['Overhead Carry', 'overheadCarry'],
    ['Yoke Carry', 'yokeCarry'],
    ['Alt Single Dumbbell Devil Press', 'devilPress'],
    ['Man Maker', 'manMaker'],
    ['Turkish Get-up', 'turkishGetUp'],
    ['Dips', 'dip'],
    ['Ring Row', 'ringRow'],
    ['Rope Climb', 'ropeClimb'],
    ['Handstand Push-up', 'handstandPushUp'],
    ['Handstand Walk', 'handstandWalk'],
    ['Wall Walk', 'wallWalk'],
    ['Bench Press', 'benchPress'],
    ['Dumbbell Bench Press', 'benchPress'],
    ['Floor Press', 'floorPress'],
    ['DB Row', 'bentOverRow'],
    ['Renegade Row', 'renegadeRow'],
    ['Bicep Curl', 'curl'],
    ['Prone Banded Hamstring Curl', 'hamstringCurl'],
    ['Single Leg Hip Thrust', 'hipThrust'],
    ['Glute Bridge', 'gluteBridge'],
    ['Pistol', 'pistol'],
    ['Cossack Squats Transitions', 'cossackSquat'],
    ['Banded Shoulder External Rotation', 'bandPull'],
    ['Face Pull', 'bandPull'],
    ['Jefferson Curl', 'jeffersonCurl'],
    ['Plank Hold', 'plank'],
    ['Side Plank Hold', 'plank'],
    ['Hollow Hold', 'hollowHold'],
    ['Hollow Rock', 'hollowRock'],
    ['Single Leg V-Up', 'vUp'],
    ['Pike Leg Raises', 'legRaise'],
    ['Flutter Kick', 'flutterKick'],
    ['Russian Twist', 'russianTwist'],
    ['Bicycle Crunch', 'bicycleCrunch'],
    ['Swim', 'swim'],
  ])('%s → %s', (name, move) => {
    expect(moveForMovement(name).move).toBe(move);
  });

  it.each([
    ['5 Front Squat', 'frontSquat', 'barbell'],
    ['10 DB Front Squats', 'frontSquat', 'dumbbell'],
    ['KB Front Squat', 'frontSquat', 'kettlebell'],
    ['Back Squat', 'backSquat', 'barbell'],
    ['Overhead Squat', 'overheadSquat', 'barbell'],
    ['Goblet Squat', 'gobletSquat', 'kettlebell'],
    ['20 Air Squats', 'squat', 'bodyweight'],
    ['DB Thrusters', 'thruster', 'dumbbell'],
  ])('a squat or a lift is held where the board puts the load: %s', (name, move, implement) => {
    expect(moveForMovement(name)).toMatchObject({ move, implement });
  });

  it.each([
    ['KB Snatch', 'kbSnatch', 'kettlebell'],
    ['Single Arm Kettlebell Snatch', 'kbSnatch', 'kettlebell'],
    ['DB Snatch', 'dbSnatch', 'dumbbell'],
    ['Alternating Dumbbell Snatches', 'dbSnatch', 'dumbbell'],
    ['Hang Power Snatch', 'snatch', 'barbell'],
  ])('a snatch is drawn the way its implement is lifted: %s', (name, move, implement) => {
    expect(moveForMovement(name)).toMatchObject({ move, implement });
  });

  it.each([
    ['KB Snatch', '', 'one'],
    ['DB Snatch', '22.5kg', 'one'],
    ['Double KB Snatch', '', 'pair'],
    ['Twin DB Snatch', '', 'pair'],
    ['DB Snatch', '2×22.5kg', 'pair'],
    ['DB Thrusters', '', 'one'],
    ['Power Snatch', '60kg', 'shared'],
    ['KB Swings', '24kg', 'shared'],
    ['Goblet Squat', '', 'shared'],
  ])('one bell works one arm, a pair works both: %s %s → %s', (name, load, hands) => {
    expect(moveForMovement(name, load).hands).toBe(hands);
  });
});

describe('replayMomentAt', () => {
  const script = buildReplayScript(wod([line('15 Thruster'), line('10 Pull-up')]));

  it('leaves the far arm free on a one-bell line and works both arms on a pair', () => {
    const at = (rx: string, mine: string) => {
      const s = buildReplayScript(wod([line(rx, { mine })]));
      // Mid-beat, the snatch has the bell overhead.
      return replayMomentAt(s, s.beats[0].at + s.beats[0].duration * 0.6 / s.beats[0].reps);
    };
    const single = at('10 KB Snatch', '24kg');
    const pair = at('10 KB Snatch', '2×24kg');
    expect(single.hands).toBe('one');
    expect(single.frame.pose.uaB).toBeLessThan(0);
    expect(pair.hands).toBe('pair');
    expect(pair.frame.pose.uaB).toBeGreaterThan(90);
  });

  it('shows no line during the warm-up stance and after the last beat', () => {
    expect(replayMomentAt(script, 0).beat).toBe(-1);
    expect(replayMomentAt(script, script.finishAt + 0.5).beat).toBe(-1);
  });

  it('shows each line during its own beat', () => {
    expect(replayMomentAt(script, script.beats[0].at + 0.5).beat).toBe(0);
    expect(replayMomentAt(script, script.beats[1].at + 0.5).beat).toBe(1);
  });

  it('finishes at the end and not before', () => {
    expect(replayMomentAt(script, script.end - 0.01).finished).toBe(false);
    expect(replayMomentAt(script, script.end).finished).toBe(true);
  });

  it('draws a finite figure at every moment of every movement', () => {
    for (const move of Object.values(MOVES)) {
      for (let u = 0; u < 1; u += 0.05) {
        for (const value of Object.values(move.frame(u).pose)) expect(Number.isFinite(value)).toBe(true);
      }
    }
  });
});

describe('a line naming several movements', () => {
  const block = (parts: [string, string][], extra: Partial<PosterLine> = {}): PosterLine =>
    line(parts.map(([text]) => text).join(' · '), { parts: parts.map(([text, movement]) => ({ text, movement })), ...extra });

  it('plays each movement of a block line, then skips the totals line that repeats them (2026-10-20 "Endurance")', () => {
    const script = buildReplayScript(wod([
      block([['6 Pull-ups', 'Pull-up'], ['12 Alt DB Snatches', 'Alt Dumbbell Snatch'], ['16 Alt Lunges', 'Alt Lunge'], ['100 Single Unders', 'Single Under']], { roundLabel: '×6' }),
      block([['600m Echo Bike', 'Echo Bike'], ['6 Single DB Thrusters', 'Single Dumbbell Thruster'], ['8 T2B', 'Toes to Bar']], { roundLabel: '×6' }),
      block([['36 Pull-ups', 'Pull-up'], ['72 Alt DB Snatches', 'Alt Dumbbell Snatch'], ['48 T2B', 'Toes to Bar']], { roundLabel: 'TOTAL', mine: '17.5kg' }),
    ]));
    const board = [
      ['6 Pull-ups', 'pullUp'],
      ['12 Alt DB Snatches', 'dbSnatch'],
      ['16 Alt Lunges', 'lunge'],
      ['100 Single Unders', 'singleUnder'],
      ['600m Echo Bike', 'bike'],
      ['6 Single DB Thrusters', 'thruster'],
      ['8 T2B', 'toesToBar'],
    ];
    // Seven movements run past the replay's time, so it plays the board's first ones in order;
    // the totals line never plays, wherever the replay stops.
    const played = script.beats.map((b) => [b.text, b.move]);
    expect(played.length).toBeGreaterThanOrEqual(5);
    expect(played).toEqual(board.slice(0, played.length));
  });

  it('an RX weight line is not a movement', () => {
    const script = buildReplayScript(wod([
      block([['10 Push Presses', 'Push Press']], { roundLabel: '×5' }),
      line('35/50kg', { roundLabel: 'RX', parts: [] }),
    ]));
    expect(script.beats.map((b) => b.text)).toEqual(['10 Push Presses']);
  });
});

describe('jump rope names', () => {
  it('skips for every way a board writes it', () => {
    for (const name of ['Single Unders', 'Max Single Under', 'SU', 'Unbroken Single Unders']) expect(moveForMovement(name).move).toBe('singleUnder');
    for (const name of ['Double Unders', 'Max Double Unders', 'DU']) expect(moveForMovement(name).move).toBe('doubleUnder');
  });
});
