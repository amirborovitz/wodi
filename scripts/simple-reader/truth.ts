/** TRIAL: totals worked out by hand from the photos before any AI read them. A 4th value is a second fair reading. */
export interface Total { name: string; unit: string; value: number }
export type Truth = [string, RegExp, number, number?];
// Board 5's row is not scored: the note saying how often it is done is cut off in the photo.
export const TRUTH: Record<number, Truth[]> = {
  1: [['Deadlift', /^(?!.*(single|leg)).*deadlift/i, 20], ['Ring Push-up', /push.?up/i, 24], ['Front Raise', /front raise/i, 10], ['Lateral Raise', /lat/i, 10], ['Fly', /fly/i, 10], ['Burpee to Plate', /^(?!.*up.?down).*burpee/i, 54], ['Thruster', /thruster/i, 54], ['Bike cal', /bike/i, 54], ['Manmaker', /man.?maker/i, 16], ['Up-down', /up.?down/i, 24], ['DB Snatch', /snatch/i, 32]],
  2: [['V-up', /v.?up/i, 60], ['Wall Ball', /wall/i, 60], ['Devil Press', /devil/i, 60], ['Front Squat', /front squat/i, 33], ['Shoulder to Overhead', /shoulder|stoh|s2oh/i, 33], ['Overhead Squat', /overhead squat/i, 33]],
  3: [['Power Clean', /power clean/i, 15], ['Hang Power Clean', /hang power clean/i, 15], ['Jerk', /jerk/i, 15], ['OH Walking Lunge', /lunge/i, 100], ['Sit-up', /sit/i, 125], ['Burpee', /burpee/i, 50]],
  4: [['Run m', /run/i, 1500], ['Deadlift', /deadlift/i, 45], ['Burpee', /burpee/i, 45], ['Wall Ball', /wall/i, 36], ['Push-up', /push.?up/i, 36], ['Thruster', /thruster/i, 27], ['Pull-up', /pull/i, 27], ['Power Clean', /clean/i, 18], ['Push Press', /push.?press/i, 18]],
  5: [['Ball Slam', /slam/i, 90], ['V-up', /v.?up/i, 90], ['Box Jump', /box/i, 90], ['R, L, Kick', /^(?!.*freestyle).*kick/i, 40]],
  6: [['Front Squat', /front squat/i, 35, 25], ['Run m', /run|sprint/i, 800, 1200], ['Wall Ball', /wall/i, 80], ['Toes to Bar', /toes|ttb/i, 40]],
  7: [['Row m', /row/i, 800], ['Burpee', /burpee/i, 50], ['Push-up (pu)', /push|pull|^pu/i, 100], ['Lunge', /lunge/i, 150], ['Sit-up', /sit/i, 200], ['Air Squat', /squat/i, 150]],
  8: [['Jump Squat', /jump.*squat|squat jump/i, 60], ['Push-up', /push.?up/i, 30], ['Goblet Lunge', /lunge/i, 60], ['Supine Row', /row/i, 30], ['Step-up', /step/i, 60], ['DB Push Press', /push.?press/i, 30]],
  9: [['Run m', /run/i, 1600], ['Front Squat', /front squat/i, 40], ['Burpee Box Jump', /burpee/i, 40], ['Double Under', /double/i, 100]],
  10: [['Back Squat', /back squat/i, 50], ['Burpee Box Jump', /burpee/i, 50], ['KB Swing', /swing|kbs/i, 50], ['Lunge', /lunge/i, 50], ['Row cal', /row/i, 50]],
  11: [['Power Snatch', /power snatch/i, 31], ['Squat Snatch (S.S.)', /^(?!.*(hang|^h\.)).*(squat snatch|s\.?s\b|snatch skill)/i, 5], ['Hang Squat Snatch', /(hang|^h\.).*squat snatch/i, 12], ['HR Push-up', /push/i, 31], ['Ball Slam', /slam/i, 26]],
  // ── THE EXAM: worked out 2027-01-01 before any AI read them. Never change the instructions to suit these. AMRAP = 5 rounds.
  12: [['Bench Press', /bench/i, 36], ['Single Arm DB Row', /row/i, 36, 72], ['Incline DB Fly', /fly/i, 24], ['Vampire Press', /vampire/i, 24], ['Jump Rope', /rope|single.?under/i, 200], ['Box Jump', /box/i, 60], ['Wall Ball', /wall/i, 60], ['KB Swing', /swing/i, 60]],
  13: [['Row m', /row/i, 1500], ['Air Squat', /squat/i, 50], ['Sit-up', /sit/i, 40], ['Push-up', /push/i, 30], ['Walking Lunge', /lunge/i, 40], ['Burpee', /burpee/i, 10]],
  14: [['Tire Flip', /tire/i, 20], ['Thruster', /thruster/i, 20], ['Pull-up', /^(?!.*push).*pull/i, 20], ['KB Swing', /swing/i, 30], ['Push-up', /push/i, 30], ['Jump Rope', /rope|single.?under/i, 100], ['Sit-up', /sit/i, 50], ['Box Jump', /box/i, 20], ['Wall Ball', /wall/i, 20]],
  15: [['Push-up', /push.?up/i, 120], ['Front Squat', /front squat/i, 80], ['Push Press', /push.?press/i, 80], ['V-up', /v.?up/i, 120]],
  16: [['Devil Press', /devil/i, 20], ['Machine cal', /machine/i, 40], ['SA OH DB Lunge', /lunge/i, 60], ['Alt V-up', /v.?up/i, 80], ['DB Step-up', /step/i, 50]],
  17: [['Sprint m', /sprint|run/i, 400]],
  18: [['Power Clean', /power clean/i, 5], ['Push Jerk', /jerk/i, 5], ['Squat Clean', /squat clean/i, 10], ['Hang Power Clean', /hang power clean/i, 5], ['Hang Squat Clean', /hang squat clean/i, 5], ['Run m', /run/i, 800], ['Shoulder to Overhead', /shoulder|s2oh/i, 40], ['Wall Ball', /wall/i, 40], ['Sit-up', /sit/i, 75], ['Ab Roller', /roll/i, 15]],
  19: [['Run m', /run/i, 1600], ['Squat', /squat/i, 100], ['Push-up', /push/i, 80], ['Sit-up', /sit/i, 60], ['Ring Row', /ring row/i, 40]],
  20: [['Jack', /jack/i, 30], ['Broad Jump', /broad/i, 30], ['Mountain Climber', /climber/i, 30], ['Squat Jump', /squat jump|jump.*squat/i, 30], ['Arnold Press', /arnold/i, 30], ['Goblet Squat', /goblet/i, 30], ['Curtsy Lunge', /curt/i, 30], ['Dead Bug', /dead ?bug/i, 30], ['Leg Lift', /leg/i, 30], ['Plank Walkout', /walk/i, 30]],
  21: [['Cals', /cal|machine|cardio|row|bike/i, 150], ['Squat', /squat/i, 150], ['Push-up', /push/i, 150], ['KB Swing', /swing/i, 150], ['Reverse Lunge', /lunge/i, 150], ['Sit-up', /sit/i, 150]],
};

export const amountOf = (t: Truth, totals: Total[], all: Truth[]): number | null => {
  const hits = totals.filter((x) => x.unit !== 'sec' && t[1].test(x.name) && !all.some((o) => o !== t && o[1].test(x.name) && o[0].length > t[0].length));
  return hits.length ? hits.reduce((s, x) => s + x.value, 0) : null;
};
