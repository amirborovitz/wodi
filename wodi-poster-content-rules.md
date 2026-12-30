# Wodi — Poster Content Rules (all workout types, all templates)

Design spec, 2026-12-13. These rules apply to **every poster template and every workout type**. A template decides the look; these rules decide **what text goes where**. When a template and these rules disagree, these rules win.

Each rule below came from a real poster that broke it. The examples are there to explain the rule; fix the rule, not just the example.

---

## 1. Every fact appears once

A poster has fixed slots, and each kind of fact has exactly one home:

| Slot | Holds | Never holds |
| --- | --- | --- |
| **Type pill** | What the session is: FOR TIME · AMRAP · EMOM · INTERVALS · STRENGTH · ACCESSORY · MOBILITY · SKILL · plus PARTNER as a second pill when it applies. Never a format the session doesn't have (no FOR TIME without a time). Never "METCON", "SETS", "WARM-UP" or "COOL-DOWN": a metcon part takes its format's pill; a part with no kind is STRENGTH if it has weights, otherwise ACCESSORY | Anything else |
| **Title** | The workout's **name** (see 2) | The format again, the rep scheme when the rows show it |
| **Subtitle** | Only information that appears **nowhere else** on the poster (see 3) | A rewording of the title or the pill; anything you can count from the rows |
| **Movement rows** | Each movement, its reps, its weight / distance / calories | The workout name; the structure already in the title |
| **Block header** | Round count for that block ("4×", big), part label ("PART A", "CASH-OUT") | |
| **Hero** | The result (see 5) | |
| **Header line** | EP and date | |
| **Footer** | `wodi.fit` | |

**Check before rendering:** collect every text string the poster will show and normalize it (lowercase, remove spaces, "×"/"x", leading zeros, "rounds"/"sets"). **Expand abbreviations before comparing:** RFT → rounds for time, FT → for time, AMRAP → as many rounds as possible, EMOM → every minute on the minute, E2MOM/E3MOM → every 2/3 minutes. "3 RFT" therefore duplicates both the FOR TIME pill and a "3 ROUNDS" subtitle. If any meaningful string appears twice, remove the copy in the lower-priority slot. Priority: hero > title > block header > rows > subtitle.

Real cases this rule removes:
- "12 ROUNDS" title + "12 ROUNDS" subtitle
- "1:00 ON / 0:10 OFF × 20" title + "20 × EVERY 1:00" subtitle
- "EVERY 03:00 X 4 ROUNDS" in the nav bar, title, subtitle and section label
- "BENCH PRESS 10-8-6-4-3" title + "Bench Press / 10-8-6-4-3 reps" row
- "(together)" on every movement → one PARTNER pill instead
- "3 RFT" title + FOR TIME pill + "3 ROUNDS" subtitle

**Warm-up and cool-down parts are left off the poster.** They stay in the workout details. If a whole session is mobility, the board reader should tag it with a mobility kind so the pill reads MOBILITY (a reader change, separate from posters).

## 2. How the title is chosen

Use the first that exists:
1. **The workout's given name** from the board or the user ("Endurance", "Gorillot – Fit for Life", "Fran"). **Generic words are not names**, even when the AI assigned them: METCON, WOD, WORKOUT, STRENGTH, CONDITIONING, PART 1, BLOCK A. Treat them as no name. The same goes for block labels: a generic label is dropped, and the block shows only its round count.
2. **Single-movement workouts** (most strength sessions): the movement name ("BENCH PRESS"). The rep scheme goes to the subtitle, not the title.
3. **Otherwise, the structure** in its shortest form ("4 × EVERY 3:00", "1:00 ON / 1:00 OFF", "18 MIN AMRAP"). In that case the round count is not repeated in a block header.

The title never contains the format word that the pill already shows, spelled out or abbreviated ("FOR TIME [30-24-20-16]" → title "30-24-20-16"; "3 RFT" → title "3 ROUNDS").

## 3. Subtitle: only when it adds something

Show a subtitle only if it says something that is nowhere else on the poster. Good subtitles:
- The rep scheme of a single-movement strength poster: "10-8-6-4-3"
- A time cap: "35 min cap"
- Structure when the title is a name: "2 parts · 4 rounds each"

**Never** a count you can read off the poster ("5 SETS" next to "10-8-6-4-3"; "4 ROUNDS" next to a "4×" block). If there's nothing to add, there is no subtitle; don't fill the space.

## 4. Movement rows

- **One movement per row.** Never join movements with "·" on one line.
- **Left:** reps + movement name. **Right:** the weight / total, in that movement's natural unit.
- **Weights belong to their movement.** Never a separate "RX" row. Show "Rx 20" under the weight **only when the athlete scaled**, and show only the athlete's own Rx (by their profile), never "Rx 40/60kg".
- **Progressions:** a weight that changes across sets reads "45 → 65 kg". Rep schemes read "10-8-6-4-3".
- **Single-movement posters** (title = movement name): the row doesn't repeat the name. It shows what the title and subtitle don't, e.g. "5 sets · 45 → 65 kg", or per-set weights if they were logged.
- Groups: rows sit under their **block header** ("PART A 4×", "EACH MINUTE ON 5×", "CASH-OUT"). One block → no "PART A" label.
- **Block header = one row**, never a row that is half empty: either a label on the left and the count on the right ("PART A · 12×"), or, with no label, the count on the left ("12× ROUNDS").
- **Totals.** In a round block, each row's numbers column shows that movement's **total across all rounds** ("5 Shoulder to Overhead" in 12 rounds → **60**), in the template's number style, with the weight and Rx small underneath ("40 kg · Rx 60"). The column header **TOTAL** appears once, above the first block's numbers. For partner workouts the total is the **team total**; the athlete's own share, when known, goes under the movement name ("60 MINE"). A single leg shows no total (the row already says it: "1200m Echo Bike"), only its weight if it has one.
- **Highlight line (optional, one line).** Under the last row, one handwritten-style line may add the workout's standout sums: repeated distance and total reps ("3.6 km on the bike · 360 reps"). It replaces any "TOTAL" row listing every movement again. Counts are team totals on partner posters.
- **Round blocks vs single legs.** A **round block** (movements repeated N times) has a header with its count: "12× ROUNDS" (plus a real label like "PART A" only if the board names the parts). A **single leg** (a movement done once, like a 1200m bike between blocks) is a plain row with a divider above it, no header, and is **never placed inside a round block**: inside the block it would read as done every round. No "THEN" labels; order is top to bottom.
- **BUY-IN / CASH-OUT** labels only for the simple shape: one single leg, then the rounds, then one single leg. In a longer sequence (leg → rounds → leg → rounds → leg), the legs are plain rows.
- **Sanity check (belongs to the board reader, a separate change):** multiply each block's movements by its round count. If a total is impossible for the result (12 × 1200m bike in 26 minutes), the structure was read wrong and the reader should re-check the board before the poster is made. The poster itself doesn't do this check.
- **Partner shares:** when the athlete did part of a team total, show the team number in the row and their share as a small line under the movement name ("120 American KB Swings" / "60 MINE"). No "TEAM / ME" column headers.
- **Show only what the athlete did.** When the board offers alternatives ("T2B / Toes Over Hips", "40-60 Double Unders / 60-80 singles"), the poster shows the one the athlete did, never both. If wodi doesn't know which one, it asks while logging.
  - When the athlete did the **scaled option**, the row shows the movement done, a small **SCALED** tag next to the name, and "Rx: [the original]" in small label text under it ("80 Single Unders [SCALED] / Rx: 40–60 DU").
  - A **lighter weight** than Rx needs no tag: the "Rx 32" under the weight already says it ("24 kg · Rx 32").
- **Ranges are resolved.** A range on the board ("16-20 Russian KB Swings") never appears on the poster. The row shows the reps the athlete actually did per round ("20 Russian KB Swings"). If they did different numbers in different rounds, the row drops the per-round number ("Russian KB Swings") and the total column carries the count. If wodi doesn't know the number, it asks while logging.
- **The rep scheme is said once.** When the title is the rep scheme ("21-15-9"), the rows don't repeat it: "Single Arm DB Hang C&J", not "21-15-9 Single Arm DB Hang C&J".
- **No raw parser text on a poster.** Fragments like "you & your partner - 1 blocks", leftover brackets or notes from the board never appear. If a string can't be placed in a slot, it's dropped from the poster (it can stay in the workout details).
- Long lists follow the carousel cut rules: keep title and hero, collapse the middle with "+N MORE".
- **Fixed numbers column.** The right-hand column (totals, weights) has a fixed width and never moves or gets cut. When a row is too long, **the movement name wraps** to a second line; numbers and units never wrap, shrink or run off the card. Nothing may ever extend past the card edge.
- **A word that repeats on every row becomes a column header.** If every row ends in "TOTAL", show "TOTAL" once, small, above the numbers column, and the rows show only "5.40 KM", "300", "120". Same for "REPS", "KG" when every row uses it.
- **Short movement names on posters.** Use the short gym name: DB (dumbbell), KB (kettlebell), C&J (clean and jerk), T2B (toes-to-bar), HSPU, C2B, DU/SU (double-/single-unders, only when space is tight). "40 Single Dumbbell Clean and Jerks" → "40 DB Clean & Jerks". Keep one shared table of short names; the full name stays in the workout details screen.

## 5. The hero is the result, by workout type

| Type | Hero | Label |
| --- | --- | --- |
| FOR TIME | finish time "26:40"; if capped, reps completed (see below) | MY TIME / OUR TIME; CAPPED AT 12:00 |
| AMRAP | rounds + extra reps "5 + 6", or total reps when rounds don't apply | ROUNDS + REPS / ROUNDS / TOTAL REPS |
| EMOM / INTERVALS | total reps, or rounds completed | TOTAL REPS |
| STRENGTH | top set "65 kg × 3" (weight big, reps small) | TOP SET |
| Benchmark with a PR | the result + PR stamp | NEW PR |

- **Finishing at the cap.** If a FOR TIME result equals the time cap exactly, wodi asks while logging: "Did you finish, or hit the cap?" Never show the cap time as if it were a finish time.
  - **Finished:** the normal hero (MY TIME 11:48), totals and highlight line as usual.
  - **Capped:** the hero label reads **"CAPPED AT 12:00"** and the hero is the **reps completed** ("78 REPS"). The numbers column header becomes **DONE** and each row shows reps done out of prescribed ("45/45", "33/45"). Single legs not reached show **NOT REACHED**. No highlight line. The hero equals the sum of the DONE column.
- **AMRAP partial rounds.** When the totals show reps beyond full rounds (36 pull-ups in 5 rounds of 6 = 5 rounds + 6), the hero is **"5 + 6"** with the label **ROUNDS + REPS**. Show just "5" (label ROUNDS) only when the last round was complete. The hero and the totals must always agree.
- **Never a "~" on the hero.** If one count was estimated, mark it in the breakdown line under the hero ("~40 box jumps"), not on the main number.
- A breakdown line under the hero is allowed when it adds detail ("35 deadlifts · 35 front squats · 40 box jumps"). It must not repeat a total shown in the rows.

## 6. Numbers and text format

- Times: "3:00", "1:45", never "03:00". Clock results "26:40".
- **A duration in a title or subtitle is written in minutes ("12 MIN", "36 MIN"), never as a clock ("12:00").** Clock format is only for achieved times and interval lengths ("1:00 ON"), so a title never looks like a result.
- **Always a space between number and unit:** "17.5 kg", "50 lb", "400 m" or "400m" (pick one style per template), "72 cal".
- Rep schemes with plain hyphens "10-8-6-4-3"; ranges with an arrow "45 → 65 kg".
- **Never break a line inside a token.** A rep scheme, a time, a weight with its unit, "1:00 ON" stay whole. Use non-breaking hyphens/spaces in those tokens. If a title doesn't fit: break **between** tokens ("BENCH PRESS" / "10-8-6-4-3"), then shrink the title down to its minimum size, then cut with "…". Never "10-" at the end of a line.
- Date: "DEC 12 '26".
- Plural/singular correct ("1 session", "Max Box Jumps").

## 7. Contrast and decoration

- **Text never sits on a decorative shape** (circles, stripes, stamps) unless it passes contrast **4.5:1** against the shape. If a title is long enough to reach the shape, move the shape or end the title before it.
- Small text (date, labels, units, Rx, breakdown) uses the template's "label" color that passes 4.5:1 on its background. No light grey on cream, no yellow on yellow.
- Units next to big numbers ("kg", "KM", "EP") are bold, at least about 40% of the number's size, in the label color.

## 7b. Template copy

- Stamps and decorative words follow the voice rules: **never "log/logged"** (tagline is "Frame the win"). Hazard's stamp reads **"HAZARD CLEARED"**.

## 8. Layout

- Content is laid out from the top; the hero sits close to the rows. No large empty gap between the rows and the hero: if the card is taller than the content, the extra space goes **below** the hero, above the footer, or the template adds its decoration there.
- Footer is always `wodi.fit` with the yellow dot, on every shareable poster.

---

## 9. Fitting 9:16

Every poster is **9:16** (360 × 640 at 1×, exported 1080 × 1920): the shareable Story size. The template measures the content at normal size; if it doesn't fit, it steps down **in this order** and stops as soon as it fits:

| Step | What changes | Limit |
| --- | --- | --- |
| 0. Clean up | Apply rules 1–4: remove duplicates, one-row block headers, short movement names, drop parser text | |
| 0b. Shrink decoration | The template's decoration gets smaller or goes: Aurum's medal shrinks to the result number plus a small margin (or becomes a flat badge), Hazard's stripe bands go down to about 12px, the cream template with the yellow corner circle (the bench press poster, Dec 12) shrinks its circle and moves it clear of all text; a template with no decoration (e.g. Press, flat background) skips this step | The result's number keeps its size; decoration may disappear entirely before any text shrinks |
| 1. Tighten | Row padding and the gap between blocks down to about 60% | Never under 6pt between rows |
| 2. Smaller text | Rows, block headers and title step down together | Rows ≥ 13pt at 360pt width; title ≥ 26pt |
| 3. Cut | Collapse each block's middle rows into "+N MORE", the longest block first | Never cut the title, block headers, BUY-IN / CASH-OUT or the result |

- **The result never shrinks** at any step.
- **Count every line:** block headers and BUY-IN / CASH-OUT labels are rows too. Rough guide: up to ~8 lines normal, 9–12 compact (steps 1–2), 13+ cut (step 3).
- **In-app poster view** may scroll and show everything. The **shared image** always fits 9:16; step 3 applies only there.
- Space left over goes **below the result**, above the footer. Never a big gap between the rows and the result.

## 10. Test before shipping a template change

Render **every template** with each of these sample workouts and check rules 1–9:

1. For Time, named ("Endurance"), 2 parts × 4 rounds, scaled weight
2. AMRAP, unnamed, partner, with a cash-out and an estimated count
3. EMOM, "1:00 ON / 0:10 OFF × 20"
4. Every-N-minutes, "4 × EVERY 3:00"
5. Strength, single movement, "Bench Press 10-8-6-4-3", 45 → 65 kg
6. Strength, two movements (superset)
7. Named benchmark with a PR ("Fran")
8. A long chipper (15 movements) to test the cut and title fitting
9. A very long workout name to test title fitting
10. "3 RFT" with a long movement name ("40 Single Dumbbell Clean and Jerks"): abbreviation duplicate, numbers column overflow, repeated "TOTAL"
11. Partner WOD: bike → 12 rounds → bike → 12 rounds → bike → swings: single legs between round blocks (not inside them), partner share, no parser text, fits 9:16
12. "[21-15-9] For Time (12 min cap)" with a buy-in run, a cash-out run and a scaling option ("T2B / Toes Over Hips"), rendered twice: finished under the cap, and capped (DONE column, NOT REACHED, hero = sum)
13. "EMOM for 36 minutes (6 rounds)" with ranges ("16-20 Russian KB swings @24/32kg") and a scaling option ("40-60 Double unders / 60-80 singles"): ranges resolved, SCALED tag, weight under Rx
14. "12 min AMRAP: 6 Pull-ups, 8 DB Push Presses, 16 Air Squats" with 5 rounds + 6 reps: hero "5 + 6", title "12 MIN"

For each render, list any string that appears twice (rule 1). The list must be empty.

---

## Example: the strength poster (Dec 12)

**Before:** pill STRENGTH · title "BENCH PRESS 10-" / "8-6-4-3" (broken mid-scheme, partly over the yellow circle) · subtitle "5 SETS" · row "Bench Press / 10-8-6-4-3 reps · 45→65kg" · hero TOP SET 65 kg · large empty gap.

**After, by the rules:**
- Pill: STRENGTH
- Title: **BENCH PRESS** (rule 2.2)
- Subtitle: **10-8-6-4-3** (rule 3; "5 SETS" removed: countable)
- Row: **5 sets · 45 → 65 kg** (rule 4; name not repeated)
- Hero: TOP SET **65 kg × 3** (rule 5)
- Title kept clear of the yellow circle; date readable (rule 7)
- No gap between row and hero (rule 8)

## Example: "3 RFT" (Dec 14), same workout in two templates

**Before:** pill FOR TIME · title "3 RFT" · subtitle "3 ROUNDS" · six rows each ending in "… TOTAL" · "40 Single Dumbbell Clean and Jerks" (on the dark template its "120 TOTAL" and "15kg" run past the card edge and get cut) · "15kg" and the date in faint grey · hero MY TIME 29:00.

**After, by the rules:**
- Pill: FOR TIME
- Title: **3 ROUNDS** (rule 2; "RFT" removed, it repeats the pill)
- Subtitle: none (rule 3; "3 ROUNDS" was the title again)
- Numbers column header: **TOTAL**, once (rule 4)
- Rows: "1.8 km Echo Bike ⇄ Run · 5.40 KM", "100 Single Unders · 300", "40 DB Clean & Jerks · 120 / 15 kg", "30 Sit-ups · 90", "20 Burpee Box Step-ups · 60", "10 cal Bike · 30 CAL" (rule 4: short names, fixed numbers column, names wrap if needed)
- "15 kg" and the date in the label color, readable (rule 7)
- Hero: MY TIME **29:00** (rule 5)

Add this workout to the test list in section 9: it catches the abbreviation duplicate, the overflowing numbers column and the repeated "TOTAL".

## Example: Partner WOD (Dec 26), fitting 9:16

**Before:** pills FOR TIME · PARTNER · title "PARTNER WOD" · subtitle "2 PARTS · 12 ROUNDS EACH" followed by a stray "you & your partner - 1 blocks" · "TEAM / ME" headers · an unlabeled bike row before the parts · "12× ROUNDS" alone on its own row (twice) · "(together)" on three rows · "120 American KB Swings @ 16/24kg" with "60 / 20kg" · card about 1:2, taller than a Story.

**After** (design image: `design/poster-partner-9x16.png`):
- Pills: FOR TIME · PARTNER (rule 1; "PARTNER WOD" title and "(together)" removed)
- Title: **2 × 12 ROUNDS** (rule 2; no subtitle, it would repeat the title)
- 1200m Echo Bike (single leg)
- **12× ROUNDS** (TOTAL header) · 5 Shoulder to Overhead **60** / 40 kg · Rx 60 · 5 Box Jumps **60**
- 1200m Echo Bike (single leg)
- **12× ROUNDS** · 5 Power Cleans **60** / 40 kg · Rx 60 · 5 Burpees over the Bar **60**
- 1200m Echo Bike (single leg)
- 120 American KB Swings / 60 MINE · 20 kg / Rx 24 (single leg; not labeled CASH-OUT because the workout is a longer sequence)
- Highlight line: "3.6 km on the bike · 360 reps"
- Result: OUR TIME **26:00**
- 11 lines → fits 9:16 without shrinking anything.
- An earlier version of this example put the bike legs inside the 12× blocks, which reads as 12 bike legs per block (14.4 km in 26 minutes). That was wrong; the sanity check in rule 4 catches it.

## Example: 21-15-9 with a 12 min cap (Dec 29)

**Before:** pill FOR TIME · title "12 MIN CAP" · subtitle "[21-15-9] FOR TIME (12 MIN CAP)" · rows "21-15-9 Single Arm DB Hang C&J · 50lb" and "21-15-9 T2B / 21 Toes Over Hips" · CASH-OUT with a divider, BUY-IN without · a TOTAL row listing everything again · MY TIME 12:00 (exactly the cap).

**After** (design image: `design/poster-21-15-9.png`, both versions side by side; 11:48 and 87 reps are sample values):
- Pill: FOR TIME
- Title: **21-15-9**; subtitle: **12 MIN CAP** (rules 1–3; brackets and the repeated FOR TIME removed)
- BUY-IN · 400m Run
- TOTAL header · Single Arm DB Hang C&J **45** / 50 lb · T2B **45** (rule 4: scheme said once, only the movement done)
- CASH-OUT · 400m Run (same divider style as BUY-IN)
- Highlight: "800m run · 90 reps"
- **Finished:** MY TIME **11:48**
- **Capped** (with Toes Over Hips, scaled): DONE column "45/45" and "33/45 [SCALED] Rx: T2B", cash-out NOT REACHED, CAPPED AT 12:00 · **78 REPS** (image: `design/poster-reps-and-scaling.png`, right)

## Example: Endurance EMOM with ranges and a scaled option (Dec 29)

Board: "EMOM for 36 minutes (6 rounds): 16-20 Russian KB swings @24/32kg · 12-16 Alt box step up · 40-60 Double unders / 60-80 singles · 12-16 Goblet squats · 8-12 cal echo bike · 40 sec Hollow hold".

Poster (image: `design/poster-reps-and-scaling.png`, left; reps other than the 120 swings at 24 kg are sample values):
- Pill EMOM · title **ENDURANCE** (the board's name) · subtitle "36 MIN · ONE STATION A MINUTE"
- Block header **6× ROUNDS** · TOTAL
- 1 · 20 Russian KB Swings · **120** / 24 kg · Rx 32
- 2 · 16 Alt Box Step-ups · **96**
- 3 · 80 Single Unders [SCALED] / Rx: 40–60 DU · **480**
- 4 · 16 Goblet Squats · **96**
- 5 · 12 cal Echo Bike · **72 cal**
- 6 · 40s Hollow Hold · **4:00**
- Hero: TOTAL REPS **792**. No highlight line: it would repeat totals already in the rows (rule 1).

## Example: 12 min AMRAP (Dec 30)

**Before:** title "12:00" (reads like a result) · totals 36 / 40 / 80 · hero ROUNDS **5** · "17.5kg".

**After:** title **12 MIN** · rows 6 Pull-ups **36** · 8 DB Push Presses **40** / 17.5 kg · 16 Air Squats **80** · hero ROUNDS + REPS **5 + 6** (36 pull-ups = 5 full rounds + 6).

