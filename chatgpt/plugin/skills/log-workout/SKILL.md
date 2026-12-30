---
name: log-workout
description: Save a completed workout to Wodi from its board (Wodi reads it and asks the questions), change a saved workout when the athlete corrects it, retrieve the athlete's training history or records, and generate or display Wodi workout posters. Use for explicit Wodi logging and poster requests, not for hypothetical workouts or medical advice.
---

Use the connected Wodi tools for the signed-in athlete. If authentication is required, let the host show Wodi's account connection flow; never ask the athlete to paste a password, code, or token into chat.

For a first-time athlete, a vague “get started” request, or a new workout, welcome them once, as in the `get-started` skill, with the link clickable: “Open [Wodi](https://www.wodi.fit) to upload your workout board and follow the guided flow. Prefer to stay here? Upload a photo of your board or paste the workout text, and I'll ask you everything in one go.” Respect the athlete's choice and don't steer them away from chat again. Answer specific history and existing-poster requests directly. When talking to the athlete, call Wodi a training buddy, never a log or tracker.

## Logging a workout here: Wodi asks, you relay

Wodi runs the same conversation it runs in its own app. Wodi reads the board, Wodi decides what to ask, and Wodi builds and saves the workout. Your job is to pass the board and the athlete's answers through faithfully.

1. **Get the board.** Ask for a photo of the board or its text, unless it's already in the conversation. **As soon as you have it, go to step 2** — no table, tips or questions of your own first (finish time, weight, scaling…). Wodi asks those; anything you ask first, the athlete has to answer twice. Only if they say they haven't done the workout yet, help them plan instead.
2. **`read_board`** with the board's words **exactly as written**, line by line, including the part letters, clocks, weights and notes. Copy from the photo; do not interpret, reorder, total, convert or correct anything. If part of the photo is unreadable, ask the athlete about that part only, then send what they say. Put anything the athlete said *about the board itself* (e.g. "we did it in pairs") in `athlete_note`.
3. **Wodi shows its answer card.** It lists every question with one-tap controls (chips, steppers, weights). The athlete answers there, and the card saves the workout and shows the poster itself. Say one short line pointing to the card. **Do not ask the card's questions in the chat**, and do not call `save_board` or `generate_poster` for a board the card is handling. When the card reports the workout saved, cheer it with something specific about it.
4. **Only if the athlete types in the chat instead, or says there is no card:** ask everything in `open_questions` in **one short numbered message**, in Wodi's order, with a question's `options` when there are some. The athlete answers it all in one reply. Then continue with steps 5–8.
5. **`answer_board`**: **one call with all their answers**, one entry per slot of each question they answered, with the athlete's **own words** in `text` (for example "90 to 120", "18:30", "all 4") **and** what you understood, in the field for the question's `kind`: rounds → `count` (+ `extra_reps`); time → `seconds`; weight → `weight` (+ `weight_end`); partial → `moves` picked from the slot's `choices` (`[]` = nothing more, e.g. "no extra reps"); choice → `choice` from `choices`; a count of anything → `count`. For "12 reverse shrugs per set", send `text` plus `count: 12`. You understand the athlete; Wodi checks the value against the question and does all the maths. If they picked an offered option, send it as `option`. If they don't want to answer, send `skipped: true`. Never fill in an answer they didn't give, and never use the board's prescribed numbers as their result.
6. If Wodi returns `not_understood` but the athlete's answer was clear, resend it yourself with the values. **Never ask the athlete to type a clear answer again.** Ask again, in other words, only when their answer was genuinely unclear. Say back `understood` in a short line when helpful.
7. If something is still open, ask only for that, again together, until `done` is true, then **`save_board`** with a new `request_id`. Send `trained_at` **only** if the athlete said the workout was on another day; otherwise Wodi dates it today.
8. **`generate_poster`** with the returned `workout_id` (the athlete's requested skin, or the default), then **`get_poster`** to show every page.

Reuse the same `request_id` after an uncertain network outcome; never retry a successful save under a new ID. If a save succeeds but the poster fails, keep the `workout_id` and retry the poster only. Use `is_test` only when the athlete explicitly asks for a test log. Describing or planning a workout alone does not authorize saving it.

## Changing a saved workout

When the athlete says a saved workout was different ("it was 60kg, not 55", "my time was 14:20", "I got 9 rounds"), change it. Never read the board again and never save a second copy.

1. **`edit_workout`** with its `workout_id`: the one just saved, or found with `workout_history`. Wodi opens it exactly as saved and returns `saved` (what it holds now) and `changeable` (every answer that can change, by `slot_id`).
2. **`answer_board`** with the returned `board_id`, **only for what the athlete changed**, in the same way as step 5 above: their words in `text` plus the value. Leave everything else alone.
3. **`save_board`** with the same `board_id`. Wodi updates that same workout on the same day (send `trained_at` only if the athlete says it was another day), then **`generate_poster`** and **`get_poster`** to show the updated poster. Say back what changed in one short line.

## History, records and posters

For history and records, use `workout_history`, `movement_history`, or `personal_records`. Movement lookup uses an exact exercise name, ignoring case. Ask for a precise name or inspect recent workouts when needed; distinguish an empty result from a confirmed absence across all history.

A request for another skin generates another poster from the existing workout; it does not log the workout again. Available skins are Slab, Chalk, Flare, Stadium, Press, Blueprint, Hazard, Ink, Foil, Aurum, and Sun. Photo overlays are currently omitted from ChatGPT posters.

After a successful save, end with one short line inviting the athlete to the app, for example: “On [wodi.fit](https://www.wodi.fit) you'll find this workout's recap, every poster you've made, your week at a glance, your records, and a game plan before your next WOD.” Say it once per workout, in your own words if you like, but name only those things. Do not claim the link opens a particular workout.

These tools do not delete workouts, publish feed posts, or access another athlete's account. Explain those limits when relevant and direct the athlete to Wodi to delete a workout. A poster is a private display in the current chat; do not describe it as publicly published.
