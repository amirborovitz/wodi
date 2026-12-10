# Wodi — Today Screen: Recaps, "This Week" Strip, Posters

Design spec, 2026-12-09. Mockups: the "This week" and "Week + month recaps together" rows of the wodi design canvas
(https://claude.ai/artifact/DC9z1paubqRsRNqoKb7cgZ), boards **Today — recaps + 'This week' strip + posters**, **Same strip, two different weeks**, **Today — week + month, one tap each** and **Recap viewer — month/week switch**.

**Design images** (in `design/` next to this file):
- `design/today-screen.png` — the full Today screen: recap tiles, "This week" strip, posters
- `design/this-week-two-examples.png` — the strip for a bench-heavy week vs a squat-heavy week
- `design/recap-tiles.png` — the two recap tiles at the top (shown alone, before the strip was added)

The numbers in the images are sample data, except 23 min, 1 session and Echo Bike · 48 cal. Fonts may differ slightly from the app; use the app's fonts.

![Today screen](design/today-screen.png)

![This week, two example weeks](design/this-week-two-examples.png)

This updates the Home layout in `wodi-home-and-records.md` (Part 1). Everything else in that file still holds, including the no-guilt rules. The "no stats on Home" rule is relaxed for one element only: the "This week" strip below, which stays celebratory and never shows goals, rings or comparisons.

---

## 1. Why

The current "This week" widget shows a body map and on/off body-part tags (SHOULDERS, CHEST, ARMS…). Two problems:

1. **It sits below the fold**, under the posters.
2. **It can't tell weeks apart.** One CrossFit session touches almost every body part, so every week shows the same 8 tags. A bench-heavy week and a back-squat-heavy week look identical.

Fix: show **what kind of work** the week was, and how much of each, in a compact strip above the posters.

---

## 2. Layout, top to bottom

1. **Header**: "AMIR" + avatar (unchanged).
2. **Recap tiles**: only when a recap is waiting (section 3).
3. **"This week" strip** (section 4).
4. **"Your posters"** heading + carousel (unchanged, fixed-size cards).
5. Composer ("Message Wodi…", camera) + tab bar (unchanged).

With all of them present, the first poster row must still start on the first screen on an iPhone-sized viewport (390×844). If it doesn't fit, shrink the poster cards slightly before dropping anything.

---

## 3. Recap tiles (weekly and monthly)

- **One recap waiting** → one full-width banner, as today ("LAST WEEK · Your week, wrapped").
- **Both a weekly and a monthly recap waiting** → **two tiles side by side**, each about 64px tall:
  - Left: mini cover (cream "NOV 21"), label "LAST MONTH", title "November".
  - Right: mini cover (dark "WK 49"), label "LAST WEEK", title "Week 49".
  - Each tile has its own small ✕ that dismisses only that recap.
- **One tap on a tile opens that recap directly.** There's no chooser or intermediate screen.
- When one tile is viewed or dismissed, the other goes back to the normal full-width banner.
- Lifetime: weekly recap shows for about 3 days, monthly for about 7, or until viewed/dismissed.

**Recap viewer:**
- Opens on the recap that was tapped.
- Top: a small switch **[ NOVEMBER | WEEK 49 ]** to jump to the other recap. It's a shortcut, not the only way in.
- The share button follows the selection: "SHARE MY NOVEMBER" / "SHARE MY WEEK".
- The monthly recap uses the same 9:16 template as the weekly one. Pill = "NOVEMBER", pages counted "01 / 03". It adds a page the week doesn't have: **THE MONTH**, a calendar with trained days filled in plus the session count.
- Weekly and monthly stay separate recaps, even when the week falls inside the month. Never merge them.

**Option, not yet decided:** in the first days of a month, the top can hold two tiles plus a nearly empty "This week". Alternative: while a weekly recap is waiting, it takes the strip's slot, and the strip comes back once the recap is viewed or dismissed. Build the plain stacked version first; this can be a later tweak.

---

## 4. "This week" strip

### What it shows
```
THIS WEEK                     2 H 10 · 4 SESSIONS
Engine 48 min
Mostly LOWER BODY
[██████████████▓▓▓▓▓▓▒▒▒]          ← one stacked bar
■ LOWER  ■ UPPER  ■ CORE
─────────────────────────────────────────────
Top move              Back Squat · 5×5 @ 100 kg
```
- **Label row:** "THIS WEEK" left; total time + session count right.
- **Engine line:** cardio time as a plain number ("Engine 48 min"). Engine is kept out of the bar on purpose: it's in almost every CrossFit workout, so as a share it would win nearly every week and the strip would look the same again.
- **Headline:** "Mostly" + the biggest strength group in big yellow display type (Anton, ~24px): LOWER BODY, UPPER BODY or CORE.
- **One stacked bar** (~10px tall) splitting only the strength work into Lower / Upper / Core.
- **Legend:** the group names in bar order. Show percentages only if logged splits exist; otherwise names only, since the shares are estimates.
- **Top move:** the single movement with the most time this week, in its natural measure ("Back Squat · 5×5 @ 100 kg", "Echo Bike · 48 cal"). This gives the specifics that the broad groups don't.
- Height about 140px.
- Tapping the strip opens the weekly recap. The body map moves there, **shaded by how much each part worked** (not on/off).

### Colors
Lower yellow `#F5C518`, Upper light `#E8E4DA`, Core mid grey `#7D796F`. They must differ in lightness, not just hue. Small text on the dark card is at least `#A8A49A`.

### The four groups
Tag every movement in the movement library:

| Group | Examples |
| --- | --- |
| ENGINE | Echo/assault bike, rower, ski erg, run, double-unders, burpees, box jumps, jump rope |
| LOWER BODY | back/front squat, lunges, box step-ups, pistols, deadlift, kettlebell swing, good morning |
| UPPER BODY | bench press, strict/push press, jerk, push-up, handstand push-up, dips, pull-up, chest-to-bar, muscle-up, rows, rope climb |
| CORE | sit-ups, toes-to-bar, knees-to-elbows, GHD, planks, L-sits |
| ½ LOWER + ½ UPPER | clean, snatch, thruster, wall ball, devil press, overhead squat, cluster |

Full-body lifts count half to Lower and half to Upper, so no lift gets an arbitrary single label. Keep the table in one file so it's easy to adjust.

### How it's calculated
- Engine minutes = time spent on Engine movements this week.
- Bar shares = strength time per group ÷ total strength time. Use time, not reps: reps would let 50 air squats outweigh 5 heavy squats.
- Time per movement: use logged splits when they exist. Otherwise, split the workout's duration across its movements in proportion to reps × a per-movement seconds-per-rep constant, with cardio by distance or calories at a standard pace. Strength blocks (sets of a lift) count their working time, including rest between sets.

### Before building: check with real data
Run the calculation over the last 8 weeks of real logs (Amir's and a few test users') and print what each week's strip would say. If most weeks show the same headline, the groups or the weighting need adjusting before any UI work.

### Edge cases (no-guilt rules)
- **0 sessions this week** → hide the strip entirely. Never show "0 min" or an empty bar.
- **Engine only, no strength work** → show the Engine line and Top move, and hide the headline and bar.
- **No Engine work** → hide the Engine line.
- **Only one strength group** → the bar is one solid segment, legend shows one item.
- Never compare with last week ("down from…"), never show a goal.

---

## 5. Remove

- The current "This week" card with the body map and body-part tags on Today.

---

## 6. Related fixes spotted on the same screen

- **EMOM poster repeats its structure:** "1:00 ON / 0:10 OFF × 20" is followed by "20 × EVERY 1:00". Delete the second line. Rule for every template: the format appears once. The pill says the type, the title says the name or structure, rounds go on the block.
- **One poster per workout in the carousel.** Style variants of the same workout belong inside the poster viewer, not as extra cards.
