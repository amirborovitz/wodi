# WodBoard — Agent Map

WodBoard (codename **Wodi**) is a premium CrossFit workout logging app.
**Stack:** React 19 + TypeScript + Vite · Firebase (Auth/Firestore/Storage) · Framer Motion · CSS Modules · OpenAI Vision API
**No Tailwind.** Styles live in `.module.css` files; tokens in `src/styles/variables.css`.

> Deep reference is intentionally NOT duplicated here — it lives where it can't drift:
> - **Types** → `src/types/index.ts` · **File map** → `memory/app-reference.md` (+ Glob)
> - **Design system** → `wodi · Design System.pdf` (authoritative) + `memory/wodi-design-system.md`
> - **Screen flow / architecture notes** → `MEMORY.md` (loaded each session)
> - **EP / stats / calc** → `src/utils/xpCalculations.ts`, `src/utils/statsAggregation.ts`, and their `*.test.ts` golden tests

---

## Agent Operating Norms

- **Handoff: read it first, keep it current.** `C:\Users\aboro\.claude\projects\C--Users-aboro-OneDrive-Documents-myapps-wodboard\memory\handoff.md` says where the last session stopped. Read it at session start; rewrite it after each finished step and before stopping — the laptop crashes on sleep, and anything not written there or on disk is lost. One file: edit it, never start a second one.
- **Read the design system PDF** (`wodi · Design System.pdf`, project root) before any visual, layout, or component-design decision — not just the markdown summary.
- design/ and the design spec files (wodi-*.md) are owned by the designer. Read them, don't edit them. If the build needs a design change, write the question down instead.
- **The user builds, deploys, and tests on production themselves.** Do not run `npm run build`, `npm run dev`, `firebase deploy`, or start dev servers unless explicitly asked. Do not block completion on "verify in browser" — finish the code change and let the user test it live.
- **Merge finished, proven work to `main` without asking; commit, push and deploy only when asked.** (Owner, 2026-12-29: finished work was sitting on a branch waiting for a merge the owner tests live anyway.) Proven means all of: the work is committed, `npm run release:check` is green on exactly what is being merged, a change to routing has a test that pinned the old behaviour first, and a change to the AI's instructions had a full live re-read of every board. It must merge without conflicts and touch no file another session has unsaved. If any of these is missing, don't merge: say what is missing. Then tell the owner it was merged and what to try. Why the conditions: on 2026-08-29 a branch was fast-forwarded onto `main` with a routing regression no test covered, and EMOM logging was broken for two days before the user found it in production.
- **Branch only for significant work — use judgment.** A small, contained fix (one bug, a copy change, a test) goes on the branch you're already on, usually `main`, uncommitted until asked. Open a new branch only for work that is big or risky: anything that changes routing (which screen, which builder, which save shape), a redesign across many files, or a multi-step refactor. Several sessions often share this folder — check `git status` first, never switch branches over another session's uncommitted work, and never commit files you didn't change.
- **A green suite is not evidence a behaviour survived.** That merge reported `tsc -b` clean and 607 tests passing, and its commit message called the change "purely additive" — while no test covered the path it changed. Before altering anything that *routes* (which screen, which builder, which save shape), find the test that pins the current routing. If there isn't one, write it FIRST, watch it pass, then make the change.
- **Never patch with a shortcut written for one case — in code OR in any AI prompt.** A fix that keys on how one board was written (a heading's position, a word, a label, a movement count) instead of what the workout IS, is forbidden. In a prompt that includes a rule or example built from one board: the model copies examples over rules, so a one-board example becomes the rule for every board. On 2026-10-21 "a 'Metcon' heading over A./B. makes them one part" (with that board as its example) was added to fix one board; on 2026-11-25 it merged a 4-set gymnastics block with a separate 24-min AMRAP and the athlete's 9 rounds were saved as 9 reps. **Trust the AI** — ask it what the thing is, in general words, and let it answer. If you can't state the fix as a general truth about CrossFit, you don't have the fix yet: stop and say so.
- **The only live OpenAI key is on Firebase** — the Functions secret `OPENAI_API_KEY`, used by `wodiModel`. The `OPENAI_API_KEY` in `.env.local` is dead; never use it or ask for it to be refreshed (owner, 2026-11-30). A live AI call from a script goes through a Cloud Function as the signed-in owner (`scripts/corpus-rerecord.ts` is the pattern); a new kind of call gets its own function holding the same secret. Offline checks keep a bogus key (`replay-only`).
- **Before a release, run `npm run release:check` — unasked.** When the user says "ship it", "release", "bump the version" or "deploy", run it and report in plain words. One command: types → tests → parse corpus (incl. the AI-trust baseline) → posters → the `parseFlags` dump. Read-only; it never builds, deploys or commits. Green means safe to bump the version and write the CHANGELOG.
- **Verification is cost-aware** — don't run `tsc -b` / `npm test` / `npm run posters` after every edit. Batch to once per completed unit; run only the relevant test file when narrow; skip for display-only changes (and say so); always run for calc/EP/workload/poster changes. See `memory/feedback_test_run_policy.md`.
- **Testing/verification agents may use the browser directly** (Claude in Chrome tools) against the tab the user already has open — navigate, click, read state, screenshot — instead of asking the user to walk through a flow. One exception: **if a step needs a WOD photo uploaded, ask the user to do it** from the tab you're working in, then continue.
- **Report in plain words. Every agent, every time.** Say what you did and what it means for the app, the way you'd tell a teammate. File paths, function names, symbol dumps and diffs are *evidence* — they go after the plain sentence, or not at all. "The app was asking 'how many rounds?' on workouts that don't have rounds. It doesn't any more" beats "gated `ScoreRoundsInput` on `resolveBlockScore`". Same rule for plans and status updates: lead with the thing a person can picture. If a sentence only makes sense to someone who has the file open, rewrite it.

---

## Code Architecture — Non-Negotiable Rules for Every Agent

These rules apply to **every file you touch**. No exceptions, no "I'll clean it up later."

### 1 — Hooks own logic, components render

All computation (data transformation, derived state, business logic) lives in hooks.
Components receive data and call handlers. They do not calculate, build data structures, or fetch.

```
✅ const data = useCelebrationData(workout, rewardData);
✅ return <CelebrationPoster data={data} />;

❌ const artifact = useMemo(() => buildRewardArtifactSections(...), [...]);  // inside component
```

The celebration screen is the canonical example: **all** computation is in `useCelebrationData` (→ `CelebrationData`), never in `WorkoutScreen`'s render. See `memory/celebration-screen-architecture.md`.

### 2 — One path per concern

Before adding a second code path, delete the first one or unify them. One artifact builder, not two; one sticker system, not four; one layout per workout format, not five. If you feel the need to add a parallel path, stop and refactor the existing one instead.

### 2b — Branch on what a thing IS, never on an incidental property

A strength block is: a set count, a rep scheme, a load that is fixed or progressive, one or more movements, and optionally a clock. Those are **independent properties**. None of them may select a different component, save shape, or poster builder.

If movement count, cadence, or "did the AI fill this field in" decides which code runs, **the model is wrong** — go fix the model. Do not add the branch.

Concretely, all three of these were the same bug wearing different clothes:

- *on a clock?* → `kind` became `intervals` → a whole different logging screen
- *one movement or several?* → the prescription showed reps **or** the weight
- *one movement or several?* → `LoadInput` vs `SupersetInput` → and then two different SAVE shapes

One movement is not a different kind of training from two. Two paths for one concern always drift, and the one with less traffic rots unnoticed — see rule 2.

**No exceptions, no plasters.** If a fix reads `X === 'foo' && Y !== 'bar' ? … : …` to keep one case out of a rule, you are patching a model defect. Say so and fix the model instead — a stopgap you label as a stopgap is still a stopgap, and it is what future sessions will copy.

### 2c — Silence from the AI is not an answer

`parseSchema.ts` sends the parse as an OpenAI **strict** structured output: `required: Object.keys(properties)`, optional expressed as nullable. The model therefore **answers every field, every time**.

So `if (the AI mentioned X)` is not a test for "X is relevant" — it is always true. Read the **value**, never the presence.

This shipped in v0.1.30 and broke two things at once, both of which had been correct for six months *because the model used to stay quiet*:

- `scoredKindFromAI(ex) ?? <clock>` — the `??` stopped running, and every EMOM changed logging screens
- `implementCount != null && > 0` — the strict schema stamps `1` on Run, Echo Bike, Box Jump and Front Squat, so a barbell got asked "1× or 2×"

53 fields became always-answered. When you touch one, check what reads it.

### 3 — No dead code

When you replace a code path, **delete the old one**. No unreachable fallback branches, no commented-out alternatives, no cascade CSS overrides that fight an earlier rule (update the base rule). Every function, hook, CSS class, and type must have a caller. If you can't find one, delete it.

A path that is *reachable but starved* is worse than dead code, because nothing warns you. `SupersetInput`'s stylesheet went untouched from March to August while traffic quietly stopped reaching it — then one routing change pointed at it again and shipped a five-month-old screen. If a component only renders for a narrow case, it is a merge candidate, not a survivor.

### 4 — CSS: one rule wins, clearly

Never write two rules for the same selector fighting via cascade order. To change a value, find the existing rule and change it there. No `!important` — if you need it, the specificity structure is wrong; fix that.

### 5 — Explicit TypeScript

- No `any`. Use `unknown` + type guard if the shape is truly unknown.
- Explicit return types on all hooks and non-trivial functions.
- Colocate types with the code that uses them. `src/types/index.ts` is for shared domain types only.
- Prefer `interface` for objects, `type` for unions and aliases.
- Verify with `npx tsc -b` (not `--noEmit` — it misses `noUnusedLocals` under project references).

### 6 — Modern React patterns

- `useMemo` / `useCallback` for expensive derived values and stable callbacks — not for every line.
- Prefer extracting a custom hook over 10+ `useMemo` calls inside a component.
- Keep state as close to where it's used as possible.
- Avoid `useEffect` for derived state — compute it during render or in a memo.

---

## AI Parser — Trust Rules

**The AI (gpt-5.5 since 2026-09-12 — one constant, `PARSE_MODEL` in `openai.ts`) is the authority on what the board says.** Since 2026-11-20 each part is read as a **recipe** (`src/services/recipe/`): nested repeats of movements, both columns of every women/men pair, plus the AI's own totals. There is no post-processor — nothing re-reads or corrects the AI's answer.

- **The AI says what the board means; the app multiplies.** Saved totals are the recipe multiplied out (`recipe/totals.ts`, `recipe/loggedTotals.ts`). The AI's stated totals are the check: a mismatch is re-read once, and a mismatch that survives keeps the recipe's arithmetic and is recorded (`recordTotalsOverruled`) — never shown to the athlete.
- **The recipe prompt (`recipe/prompt.ts`) states general meaning and naming only.** Never a rule or example that exists to make the app's arithmetic come out right or that describes one box's board. When a board is misread, write a clearer general statement of meaning.
- **A blank is an answer.** The read is a strict structured output: the model fills every field, so `null` means "there is none", not "it didn't say". Never backfill a field the model answered.
- `recipe/toParsedWorkout.ts` only translates the recipe into the shape today's screens read — never infers. See `memory/feedback_trust_ai_over_regex.md`, `memory/feedback_ai_prompt_philosophy.md`.
- **`npm run corpus` fails on a new overrule.** `fixtures/parse-baseline.json` freezes how often each board's own totals disagree with its recipe. `npm run corpus:baseline` banks a change and the commit says why.
- **A name heuristic may produce a NAME, nothing else.** Kind, input type and quantities come from the model. `isRowErgName` (`utils/movementNameMatch.ts`) is the shape to copy: one predicate, one owner, no bare `'row'` scattered through pattern lists.

---

## Recap Screen (WorkoutScreen) Rules

The recap is a **social artifact** — optimized for pride and shareability, not analytics. `mode="reward"` (post-log) and `mode="detail"` (history) are the **same visual artifact**.

- **`isReward` above `return()` is fine** (data normalization). **`isReward` below `return()` as a layout gate is forbidden.** See `memory/feedback_workout_screen_unified_layout.md`.
- **Workout Story is mandatory** — the poster must show, in order: (1) **Prescription** (structure, so an outside viewer understands the WOD), (2) **What I did** (actual weights/times/rounds), (3) **Totals**. Rendered via `artifactSections`; must not be hidden inside `.posterFrame`.
- **Poster truth standard**: show only coach-written + user-entered numbers; render derived totals only when confidently computed (omit when unsure, never guess). See `memory/feedback_poster_truth_standard.md`.
- Hero-result priority and per-format nuances live in `memory/project_hero_result_rules.md`. Poster snapshot harness: `npm run posters` (25 fixtures — extend when touching poster code; `posters:update` after an intentional change).

---

## How Wodi Talks About Itself — never "log"

Public address: **https://wodi.fit** (every canonical/og/sitemap URL uses it; `index.html` sends the old Firebase addresses there). Tagline: **"Your CrossFit training buddy."** Every poster signs off **"wodi.fit"** (the one `Wordmark` in `PosterComponents.tsx`) so a shared poster says where to find us. Public benchmark-WOD pages (`/wods/…`) and the ONE sitemap are generated at build from `site/` — add a workout in `site/benchmarkWods.ts`, never a hand-written page or a sitemap in `public/`.

**Never use "log", "logging", "logbook" or "tracker" in anything a person reads about Wodi** — page title, meta/og descriptions, the sign-in/landing page, manifest, store listings, onboarding, Wodi's own lines, marketing copy, button labels ("Get started", not "Start logging").
**Why (owner, 2026-11-22):** "log sounds like old logging apps. We are looking for something different." Wodi is a buddy that reads your board, remembers, cheers and makes your poster — say what it *does* for you: *snap, reads, remembers, keeps, poster, buddy*.
Code identifiers (`loggingMode`, `loggedTotals`, …) are not copy — don't rename them for this.
**One exception — search text (owner, 2026-11-29):** people searching type "workout log", "WOD tracker", "CrossFit app". The page title, meta/og descriptions and `public/llms.txt` may name those words *to set Wodi apart* ("The CrossFit app that's not another workout log") — never to call Wodi one. In-app copy and the `/wods/` pages stay log-free (`site/wodPages.test.ts` pins that).

## Domain Rules (short — details in code/memory)

- **EP** is derived, never persisted. `computeWorkoutEP(workout)` (`xpCalculations.ts`) is the **single source of truth**; every consumer (recap, weekly, career) must use it or `statsAggregation.ts`. Golden tests pin the formula (`*.test.ts`).
- **Partner**: `partnerFactor = 1 / teamSize`, applied only to AI-prescribed (team-total) values — never to user-entered personal numbers. Full system in `memory/project_partner_split_architecture.md`.
- **PRs** only for weightlifting movements + named benchmarks. Weighted accessories (step-ups, lunges, weighted runs) are **not** PR-worthy.
- **Rx prefill**: `user.sex` drives `createBlankResult()` weight + `rxCalories` prefill. Cardio machines use `calories`/`distance`, **never `reps`**.
- **Admin**: the `admin` custom claim (granted by `scripts/set-admin-claim.ts`) gates "Load from Recent", the test flag and admin delete — read as `useAuth().isAdmin`, and by `isAdmin()` in `firestore.rules`. Never put an address in client code; it ships in the public bundle.

---

## Known Interaction Bug

- **Stepper scroll tap** (`StepperInput.tsx`): scrolling the logging sheet on mobile accidentally triggers `+`/`-`. Needs a scroll-safe redesign. See `memory/feedback_stepper_scroll_accidental_tap.md`.
