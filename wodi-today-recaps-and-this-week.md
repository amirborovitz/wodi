# Wodi — Today Screen: Recaps, "This Week" Strip, Posters

Design spec, 2026-12-09. Mockups: the "This week" and "Week + month recaps together" rows of the wodi design canvas
(https://claude.ai/artifact/DC9z1paubqRsRNqoKb7cgZ), boards **Today — recaps + 'This week' strip + posters**, **Same strip, two different weeks**, **Today — week + month, one tap each** and **Recap viewer — month/week switch**.

**Design images** (in `design/` next to this file; they match the rules below):
- `design/today-screen.png`: the three Today states side by side
  1. **Recap waiting**: the recap banner takes the slot, no strip
  2. **No recap**: the compact "This week" strip takes the slot
  3. **Logged today**: posters first, strip below them
- `design/today-recap-waiting.png`, `design/today-no-recap.png`, `design/today-logged-today.png`: the same three states, one per file
- `design/this-week-two-examples.png`: the compact strip for a bench-heavy week vs a squat-heavy week
- `design/recap-tiles.png`: two recaps waiting at once (month + week tiles side by side, no strip)

Sample data in the images: only "23 MIN · 1 SESSION", "Engine 6 min" (the images predate the calories test; see section 4 for where Engine and kcal go now), "DB Hang Clean & Jerk · 48 × 17.5 kg", 145 EP and the workout titles come from the real app; the other numbers are made up. Fonts may differ slightly; use the app's fonts. In every state the first poster card, including its result, is fully visible on a 390 × 844 screen.

![Today, three states](design/today-screen.png)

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

**The rule that decides everything: the newest poster must be at least two-thirds visible on the first screen, including its result (time / total / rounds).** The title alone isn't enough. The poster is the reward; this is a poster studio first.

Default order:
1. **Header**: "AMIR" + avatar (unchanged).
2. **One "story" slot**, holding exactly one of:
   - the **recap tile(s)** when a recap is waiting (section 3), **or**
   - the **"This week" strip** (section 4).
   A waiting recap **replaces** the strip; the strip comes back once the recap is viewed or dismissed. Early in the week "this week" is nearly empty anyway, and last week's recap is the better story.
3. **"Your posters"** heading + carousel.
4. Composer ("Message Wodi…", camera) + tab bar (unchanged).

**On a day the user logged a workout**, the posters come **first**, right under the header, and the story slot moves below them. Right after a workout, the new poster is the moment.

**Poster card size in the carousel:** fixed **236 × 315** (3:4), the size from the poster-carousel work, so about one and a half cards show across and the first card is whole. Do not let the cards grow with screen width.

**Check:** on an iPhone-sized viewport (390 × 844) *inside Safari with its bars visible*, the first poster's result must be visible without scrolling. If it isn't, shrink the strip first, then the cards, never by dropping the poster.

**Home-screen prompt:** after the user's first logged workout, offer "Add wodi to your Home Screen". As a home-screen web app it opens full-screen and gains about 150pt, roughly half a poster card.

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

---

## 4. "This week" strip

### What it shows (compact, about 110px tall)
```
THIS WEEK · 1H02 · 2 SESSIONS               ~1,200 kcal
Mostly UPPER BODY
[██████████████▓▓▓▓▓▒▒▒▒]
UPPER · LOWER · CORE                     ENGINE 40 MIN
Top move · Push Press · 120 × 35 kg
```
- **Line 1:** "THIS WEEK · 1H02 · 2 SESSIONS" on the left, "~1,200 kcal" on the right. One line, small mono caps. **The session count must never be cut off**: use the short time format ("1H02", "45 MIN") and tighten the letter spacing on this line if needed. The "~" stays: the calories are an estimate.
- **Calories (test, Dec 2026):** calories are being tested in this one spot only. See the exception note in `wodi-home-and-records.md`, Part 2. If the test is dropped, this slot goes back to "Engine 40 min" and the legend line below loses its Engine label.
- **Headline:** "Mostly" + the biggest strength group (LOWER BODY / UPPER BODY / CORE), display type ~20px, yellow.
- **Bar:** one stacked bar (~8px) splitting only the strength work into Lower / Upper / Core, **biggest segment first and always yellow** (matches the headline), then light `#E8E4DA`, then mid grey `#7D796F`.
- **Legend line:** group names in bar order on the left, small, directly under the bar; **"ENGINE 40 MIN"** on the right of the same line. Percentages only if real splits were logged.
- **Top move:** **one line**, format `Name · reps × weight` (e.g. "DB Hang Clean & Jerk · 48 × 17.5 kg", "Echo Bike · 48 cal", "Back Squat · 5×5 @ 100 kg"). Use the short movement name (DB, KB). If it still doesn't fit, cut the **name** with "…", never the numbers.
- Engine is kept out of the bar on purpose: it's in almost every CrossFit workout, so as a share it would win nearly every week.
- Tapping the strip opens the weekly recap. The body map lives there, **shaded by how much each part worked** (not on/off).

### Colors
Biggest segment yellow `#F5C518`, second light `#E8E4DA`, third mid grey `#7D796F`. Colors follow rank, not group, so the headline and the biggest segment always match. Small text on the dark card is at least `#A8A49A`.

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
- **Engine only, no strength work** → show line 1, "ENGINE <min>" and the Top move; hide the headline and bar.
- **No Engine work** → hide the "ENGINE" label.
- **Only one strength group** → the bar is one solid segment, legend shows one item.
- Never compare with last week ("down from…"), never show a goal.

---

## 5. Remove

- The current "This week" card with the body map and body-part tags on Today.

---

## 6. Related fixes spotted on the same screen

- **EMOM poster repeats its structure:** "1:00 ON / 0:10 OFF × 20" is followed by "20 × EVERY 1:00". Delete the second line. Rule for every template: the format appears once. The pill says the type, the title says the name or structure, rounds go on the block.
- **One poster per workout in the carousel.** Style variants of the same workout belong inside the poster viewer, not as extra cards.
