# Wodi — Poster Content Rules (all workout types, all templates)

Design spec, 2026-12-13. These rules apply to **every poster template and every workout type**. A template decides the look; these rules decide **what text goes where**. When a template and these rules disagree, these rules win.

Each rule below came from a real poster that broke it. The examples are there to explain the rule; fix the rule, not just the example.

---

## 1. Every fact appears once

A poster has fixed slots, and each kind of fact has exactly one home:

| Slot | Holds | Never holds |
| --- | --- | --- |
| **Type pill** | The format: FOR TIME · AMRAP · EMOM · INTERVALS · STRENGTH · plus PARTNER as a second pill when it applies | Anything else |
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

## 2. How the title is chosen

Use the first that exists:
1. **The workout's given name** from the board or the user ("Endurance", "Gorillot – Fit for Life", "Fran").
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
- Long lists follow the carousel cut rules: keep title and hero, collapse the middle with "+N MORE".
- **Fixed numbers column.** The right-hand column (totals, weights) has a fixed width and never moves or gets cut. When a row is too long, **the movement name wraps** to a second line; numbers and units never wrap, shrink or run off the card. Nothing may ever extend past the card edge.
- **A word that repeats on every row becomes a column header.** If every row ends in "TOTAL", show "TOTAL" once, small, above the numbers column, and the rows show only "5.40 KM", "300", "120". Same for "REPS", "KG" when every row uses it.
- **Short movement names on posters.** Use the short gym name: DB (dumbbell), KB (kettlebell), C&J (clean and jerk), T2B (toes-to-bar), HSPU, C2B, DU/SU (double-/single-unders, only when space is tight). "40 Single Dumbbell Clean and Jerks" → "40 DB Clean & Jerks". Keep one shared table of short names; the full name stays in the workout details screen.

## 5. The hero is the result, by workout type

| Type | Hero | Label |
| --- | --- | --- |
| FOR TIME | finish time "26:40" (or "CAPPED + reps" if capped) | MY TIME / OUR TIME |
| AMRAP | rounds + reps "18+7", or total reps when rounds don't apply | ROUNDS / TOTAL REPS |
| EMOM / INTERVALS | total reps, or rounds completed | TOTAL REPS |
| STRENGTH | top set "65 kg × 3" (weight big, reps small) | TOP SET |
| Benchmark with a PR | the result + PR stamp | NEW PR |

- **Never a "~" on the hero.** If one count was estimated, mark it in the breakdown line under the hero ("~40 box jumps"), not on the main number.
- A breakdown line under the hero is allowed when it adds detail ("35 deadlifts · 35 front squats · 40 box jumps"). It must not repeat a total shown in the rows.

## 6. Numbers and text format

- Times: "3:00", "1:45", never "03:00". Clock results "26:40".
- Rep schemes with plain hyphens "10-8-6-4-3"; ranges with an arrow "45 → 65 kg".
- **Never break a line inside a token.** A rep scheme, a time, a weight with its unit, "1:00 ON" stay whole. Use non-breaking hyphens/spaces in those tokens. If a title doesn't fit: break **between** tokens ("BENCH PRESS" / "10-8-6-4-3"), then shrink the title down to its minimum size, then cut with "…". Never "10-" at the end of a line.
- Date: "DEC 12 '26".
- Plural/singular correct ("1 session", "Max Box Jumps").

## 7. Contrast and decoration

- **Text never sits on a decorative shape** (circles, stripes, stamps) unless it passes contrast **4.5:1** against the shape. If a title is long enough to reach the shape, move the shape or end the title before it.
- Small text (date, labels, units, Rx, breakdown) uses the template's "label" color that passes 4.5:1 on its background. No light grey on cream, no yellow on yellow.
- Units next to big numbers ("kg", "KM", "EP") are bold, at least about 40% of the number's size, in the label color.

## 8. Layout

- Content is laid out from the top; the hero sits close to the rows. No large empty gap between the rows and the hero: if the card is taller than the content, the extra space goes **below** the hero, above the footer, or the template adds its decoration there.
- Footer is always `wodi.fit` with the yellow dot, on every shareable poster.

---

## 9. Test before shipping a template change

Render **every template** with each of these sample workouts and check rules 1–8:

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

