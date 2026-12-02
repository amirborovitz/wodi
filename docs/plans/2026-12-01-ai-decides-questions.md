# The AI decides what Wodi asks

**Owner, 2026-12-01:** "If we won't let the AI handle how we log, ask questions etc we keep getting those issues, since the number of ways to write a CrossFit workout is infinite."

## In plain words

Today the AI reads the board and gets it right. Then the app decides on its own what to ask you, using about 2,000 lines of hand-written rules: one weight per lift, one count per station, and so on. Whenever a board doesn't fit those rules, the app asks the wrong thing, even though the AI understood. The latest example: a clean complex was asked three weights, although the AI had marked it as a complex.

After this change, **the AI that reads the board also says what to ask you and what each answer covers.** The app only shows the question, reads your answer, does the arithmetic and saves. The app's own question rules are deleted.

## What stays the app's job, and what moves to the AI

| | Today | After |
|---|---|---|
| What the board says (recipe, totals) | AI | AI (unchanged) |
| **Which questions, and what each answer covers** | **app rules** (`openSlots`) | **AI** (`asks` in the same read) |
| How a question looks (card, chips, steppers, "last time") | app | app (unchanged) |
| Reading your answer ("18:30", "60 → 80") | app, AI only for sentences | unchanged |
| Writing the answer into the workout, totals, poster | app | app; the answer is written to exactly the movements the AI named |
| Things about *you*, not the board: kg/lb, your usual swap, your share of partner work | app | app (these are about the athlete, not the board) |

## The menu of answers the AI chooses from

The AI picks one type per question. The menu is fixed, because each type has one way of being saved. The AI decides *which* type and *what it covers*; it never makes up a new type.

| Type | Example on a board | What you answer | Covers |
|---|---|---|---|
| `time` | 3 RFT, 15 min cap | 12:40, or "capped" | the part |
| `rounds_reps` | AMRAP 20 | 7 rounds + 12 reps (moves done in the unfinished round) | the part |
| `ladder_rung` | 21-15-9… "how far did you get" | the last rung finished, plus how far into the next | the part |
| `reps` | max push-ups in 1:00 | one number | one movement, or the part |
| `count` | stations, "max cal", max dips each set | a number per round / per set / in total (the AI says which) | one movement |
| `weight` | 5x5 back squat; the complex | one weight, or start → top | **one or more movements: the complex is one question covering three lifts** |
| `max_set` | "4 sets, the 5th max reps" | reps @ weight | one movement |
| `distance` | 30 min row for distance | metres / km | one movement |
| `hold` | max plank | seconds | one movement |
| `choice` | "50 DU / 80 singles" | which side | one movement and its alternative |
| `times` | partners: runner's laps as far as you get | how many times you did it | one block of the recipe |
| `free` | anything that fits nothing above | what you scored, in your own words | the part |

Each ask the AI returns has:
- `type`: one of the menu
- `covers`: which movements (by their place in the recipe, not by name) or which block
- `per`: for a count, whether the number is per round, per set, or a total
- `question`: the words to show. The app may still put the board's numbers (Rx weights, the cap, "8/10 cal") on the card, because those are facts from the recipe, not decisions.
- `optional`: asked only if it matters (for example a set count the athlete can confirm)

## How it is built (own branch: `feat/ai-decides-questions`)

1. **Pin today's behaviour first.** `fixtures/chat-decisions.txt` already freezes what the chat asks on every corpus board (50+ real boards). It stays the record. Every change to it gets read and explained.
2. **Teach the read.** Extend the recipe's `asks` with `type`, `covers`, `per`, `optional`. Add one short section to the recipe prompt in general words: what an athlete has to tell afterwards, and that lifts done on one bar share one weight. No example from any one board.
3. **Shadow run.** Read every corpus board live once (about $1–2 on your AI quota, through your signed-in tab like the November re-record). Put the AI's questions next to today's for every board. Every difference is either:
   - the AI is right and the rules were wrong (like the complex): keep it, or
   - the AI is wrong: write a clearer *general* sentence in the prompt and re-read.
   I bring you that side-by-side before switching anything.
4. **Switch.** The chat builds its questions from the AI's asks. Answers are written to the movements the ask covers, so the "which lifts does this weight go to" decision is never made by app code again. Saving, totals and the poster are untouched.
5. **Delete.** The deciding half of `chatQuestions.ts` (`openSlots` and its helpers: `loadGroups`, `distinctLoadMovements`, station and ladder detection…) goes. Showing and reading answers stays.
6. **ChatGPT.** The ChatGPT server uses the same chat session code, so it switches at the same time. Only a redeploy is needed.
7. **`npm run release:check`** is green, and the chat-decisions record is re-banked with a commit message that says why each board changed.

## The risk, said plainly

- **The save still uses the app's older idea of a part** (`kind`: time / rounds / load…, set from the logging mode). If the AI asks for something that kind doesn't hold, the answer has nowhere to go. The shadow run (step 3) shows every such case before we switch. Where it happens, the save learns the answer type. It never means dropping the AI's question.
- **The AI can be wrong too.** The difference: its mistakes are misreadings, fixed with clearer general wording. Rule bugs are fixed with more rules, and that's the loop we're in now.
- **Cost and speed:** none added. The asks come in the same AI call as the recipe.

## Decisions for the owner

1. **Boards read before this change** (an unfinished poster you open later) have no asks. Recommended: re-read them once with the AI when opened, which costs one call. The alternative, keeping the old rules for old boards, means two rule books, and that's what this plan removes.
2. **OK to spend about $1–2 of the AI quota** on the shadow run (step 3)?
3. **The complex fix** (`fix/complex-one-bar-question`, ready, not committed): commit it now so the complex works until this lands? Recommended: yes. It gets deleted in step 5 with the rest of the rules.

## Status — 2026-12-01 (branch `feat/ai-decides-questions`, not committed)

Owner answered yes to all three decisions.

Done:
- Step 2: the reading returns questions (`asks`: type, covers, per, optional, question). A reading without them is "needs reading again".
- Step 3: all 59 real boards read live, then 5 general wording fixes, with 14 + 5 boards re-read. The AI's questions match or beat the old rules on nearly every board.
- Step 4: the chat's questions come only from the AI's asks (`openSlots` in `chatQuestions.ts`). The questions about the athlete (partner share, usual swaps, kg/lb, board clarifications) stay the app's. Weight cards show the AI's own wording. A saved workout keeps its asks. A saved board read before this change is read again when opened, from Saved or from the chat thread.
- Step 5: the old deciding code is deleted; what's left only shows cards and writes answers.
- Checks: tsc clean, 1,581 tests, corpus 59/59, 74 posters.

Known limits, each a follow-up:
- **"Different weights" on a grouped weight card** is not built yet (needs a card control, so the design system comes first). Until then one weight covers every movement the AI grouped.
- **A time for each set** ("5 sets for time") is asked as one total time, because the save has no per-set times.
- **Questions are matched to movements by name.** Two loads on the same lift in different blocks (a heavy single, then back-off sets) become one question.
- **Counts:** whether a number is per round or a total follows the save, not the AI's `per`.
- **Runner laps** on partner AMRAPs are now optional (the AI's call), so they're not asked out loud.
- **ChatGPT server:** needs a redeploy from committed main once this is merged.
