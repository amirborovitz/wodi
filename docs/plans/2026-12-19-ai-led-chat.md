# Wodi's AI runs the chat — plan (2026-12-19)

Owner, 2026-12-19: *"when we fix asking my way it shouldn't be at the app level — it must go to the
AI. We need to get to the level of chatting with ChatGPT or Claude that will always know what to ask."*

## Where we are

Today one chat turn is split between the AI and the app:

| Step | Who decides today |
|---|---|
| Read the workout, list what to ask (`asks`, a fixed menu of 11 types) | AI |
| Which questions go together, in what order, in what words | **App** (`nextQuestion`, ~600 lines of wording rules) |
| Read the athlete's reply into answers | AI (`tellWodiReader`) |
| What the reply means for the *workout* (a missing round count, a misread) | Only "you read it wrong" → re-read one part |
| Multiply out and save | App |

The failures the owner hit this week all sit in the **App** row or the gap under it:

- "rounds of strict press" (no number): the menu has no "how many rounds and reps?" question, so the
  app asked *"How many strict presses in total?"*, and the reply "4 rounds of 6" became a total of 24,
  not 4 × 6.
- "Which part did I get wrong?" asked before Wodi had shown anything.
- A wrong reading could only be fixed by knowing the right words to type.

A correction to the record: in ChatGPT it isn't ChatGPT choosing the questions either. It asks
Wodi's questions in Wodi's order (`answer_board`). What makes it feel smart is that ChatGPT
*understands* any reply and rewords freely. That's the part we bring in-app.

## The shape we want

**One AI call per athlete turn: "Wodi's turn".** It sees the workout as read, what's answered, what
the save still needs (the open slots — the app's list of what's missing), and the conversation. It
returns:

1. **answers**: what this message answered (today's reader output, unchanged);
2. **workout facts**: anything the message says about the workout itself, either something the
   board left out ("4 rounds of 6") or something read wrong ("it was 5 rounds"). The part is re-read
   with those words as fact (today's `fixPart`, now for missing things too), so the poster shows 4 × 6;
3. **next**: Wodi's next line, in its own words, and which open slots it covers, so it asks what a
   coach would ask, combines what belongs together, and skips what was already said;
4. **reaction / vibe / remember**: as today.

**The app keeps exactly two jobs:**

- **Numbers:** it multiplies out and saves (recipe totals) and accepts only slot ids it offered.
  The AI never writes a total.
- **Drawing:** it shows the input for the slots the AI chose (number pad, weight row, clock,
  buttons). It no longer writes questions.

**Speed:** a number typed on the pad still lands with no AI call. The next question needs one call
(~1 s); a card that covers several slots keeps the number of calls low.

## Steps (each one testable on its own)

1. **Wodi's turn, beside today's chat.** Grow `tellWodiReader` into the turn: add `facts` (part +
   words) and `next` (words + covered slot ids). Record it live on the 61 test boards plus the owner's
   real chats of 2026-12-19 (strict press with no rounds, "x 1800"). Test first: "rounds of strict
   press" + "4 rounds of 6" must save 4 sets × 6 reps. Nothing on screen changes yet.
2. **The chat uses it, behind a switch.** `askNext` shows `next.text` and builds the card from
   `next.covers` (today's card builder, by slot). The owner tries it on wodi.fit with the switch on;
   the old chat stays the default.
3. **Inputs the AI can ask for.** Add a sets × reps input to the dock (the "4 × 6" answer), so
   missing structure is one card, not typed.
4. **One brain for corrections.** "Change workout", "you read it wrong" and missing facts become the
   same path (`facts`). Remove `fixingRef`-style special cases.
5. **Switch over and delete.** Once the owner is happy, the switch goes away and `nextQuestion`'s
   wording rules are deleted (rule 3: no dead code). The ChatGPT plugin returns the same `next`, so
   both chats ask alike.

## Checks at every step

- `npm run corpus`: every board's saved totals unchanged unless the owner's case says otherwise.
- Prompt wording is general CrossFit meaning only. No example taken from one board.
- The poster truth standard: every number is from the board or the athlete.

## Risks

- **Cost:** one model call per turn (today: one per typed reply; card taps cost nothing). Cards
  that cover more keep it to about 2–3 calls per workout.
- **Latency:** ~1 s before each question. "Wodi is typing" covers it; the pad answer itself is instant.
- **Drift:** the AI may combine questions differently on two runs. The corpus pins what's *saved*,
  not the wording.

## Revised 2026-12-20: the AI plans once (owner chose this to keep tokens near today's)

Not one AI call per question. The AI plans every question when it reads the workout (its `asks`,
in its own words and order). After that:

- a tap on the pad uses no AI;
- a typed reply is one reader call (as today), which also says what the words change about the
  workout itself (`fixPart` + `fixNote`). That part is re-read with their words, then the same reply
  is read again against the new questions.

Estimate: ~22–27k tokens per workout (today ~20–25k).

### Step 1, done on `feat/ai-plans-questions` (2026-12-20)

- New ask type **structure**: the part doesn't say how many rounds/sets (and reps). The AI asks it
  first, in its own words. Live: "rounds of strict press" → "How many rounds of Strict Press did you
  do, and how many reps each round?" (2/2).
- The reader returns `fixPart`/`fixNote` on an ordinary answer when the words fill in how a part was
  done. Live: "4 rounds of 6" → part 0 (2/2); "4 rounds of 6, 40 kg" → part 0 + weight 40 (2/2);
  "only did 3 sets, 8 each, 40kg" on a 4-set board → plain answers, no rewrite (2/2).
- The part re-read with "4 rounds of 6 reps" → repeat 4 × 6, only the weight left to ask (2/2).
- Test board `board-structure-left-out`; `structureQuestion.test.ts`.

Next: step 3 (a sets × reps pad input for the structure question), then using the AI's own words
for every card (the app's wording rules go).
