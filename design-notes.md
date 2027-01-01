# Design notes

Small design decisions made in code that the specs don't cover. One line each: date, screen or template, what changed, why. The designer reviews this file and folds good ones into the specs.

<!-- Example: 2027-01-02 · Hazard poster · row spacing 10px instead of 12px · 12-row workouts fit 9:16 without shrinking text -->
2026-12-31 · Today, first time · "Pick a screenshot" is a small link at the bottom of the Snap tile · the tile itself goes straight to the camera, so the other way in has to be visible
2026-12-31 · Today, first time · a small × beside the headline puts the sample and tiles away · the spec lets people dismiss them but the image shows no way to; after it, Today shows the normal empty "Your posters" card plus the chips
2026-12-31 · Today, first time · the sample is a real Fran drawn by the real Sun skin, not a simplified card · it can never promise a poster Wodi doesn't make; the SAMPLE tag sits higher so it clears the date
2026-12-31 · Today, first time · example chips and "Say it" open the chat, with the words (or the mic already listening) in its message box · typing has always happened in the chat, Today's box is the way in
2026-12-31 · Camera tip · full screen with two buttons, "Open camera" and "Pick a screenshot" · shown once per phone, only before the first poster
2026-12-31 · Message box · mic turns yellow and pulses while listening, the box says "Listening…" · where the phone can't listen, the keyboard opens with "Use the mic on your keyboard instead"
2026-12-31 · Today, first time · headline is "Do the WOD. Get the poster.", line under it "Your first poster takes about a minute." · owner approved; the spec's "Log a workout" breaks the never-say-log rule, please update section 7 and its image
- 2027-01-01 — Ranges in chat: one move at a time, reps and weight together, all sent at Done (owner's call, over wodi-logging-questions.md §1–2). Buttons, unit labels, LAST and the doubles/singles switch follow design/logging-ranges.png.
- 2027-01-01 — Ranges in chat: a move with only one row goes on by itself on a tap; answered moves shrink to a line that opens again; the next card slides in without a fade.
- 2027-01-01 · Poster ranges (owner's decision, overrides "Ranges are resolved" in wodi-poster-content-rules.md): the row keeps the board's range and the athlete's own count follows on a small dark tag, "16-20 Russian KB swings ✓ 20". No tag when the count is unknown or the rounds differed.
- 2027-01-01 · Move-by-move card: each row says what it asks and the board's range ("Reps · board says 16-20", "Weight, kg · Rx 24/32"); an answered move with a gap says "no reps yet".
