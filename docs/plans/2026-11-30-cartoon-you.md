# Cartoon you — your own character performs the Move Replay

Status: PLAN — waiting for the owner's OK. Nothing built.
Owner's choice (2026-11-30): option 2 — the AI turns the athlete's photo into a cartoon once,
and that character performs today's animation. Video sharing comes after, as its own plan.

## What the athlete sees

1. **Once, an offer.** On their first poster after this ships, under the replay:
   "Want to star in your replays? Wodi can turn your photo into a cartoon of you."
   Below it, small: "Your photo is sent to OpenAI to draw it. You can delete it any time."
   Two taps: **Make my cartoon** · **Not now**. Never asked again after "Not now", except from
   their profile (Me → "Your cartoon").
2. **A few seconds later, their cartoon.** Shown big: "That's you." Choices: **Love it** ·
   **Try again** (up to 2 more) · **Use my photo instead** · **No thanks**.
3. **Every replay from then on** shows their cartoon head on the moving athlete — a bobblehead,
   drawn big on purpose, so the face reads on a phone and in a shared story.
4. **On someone else's poster** (the feed) the replay shows *that* athlete's cartoon if they
   made one — it's part of their poster, like their name.

Athletes without a cartoon:
- with a profile photo and no cartoon → their photo, cropped round, as the head (option 1);
- with neither → today's plain yellow head. Nothing changes for them.

## Why a bobblehead, not a whole cartoon body

The replay's athlete is drawn by the app: limbs as thick yellow lines that bend with each move
(1,200 lines of movement poses — deadlift, box jump, bike…). An AI picture can't be cut into
arms and legs that bend reliably — the joints never line up and the pieces drift from picture to
picture. A cartoon **head** on the drawn body keeps every movement the app already does, costs
one picture per athlete, and is the part people recognise. (A full drawn body per movement is
option 3 — later, if this lands.)

## How the cartoon is made

- **Model:** OpenAI GPT-Image-2.6 "Sunburst" (image editing from a reference photo). First step
  of the build: make the owner's cartoon with both Sunburst and Flare and let the owner pick.
- **Input:** the athlete's profile photo (already in Firebase Storage or from Google sign-in).
  Never a board photo, never anyone else's photo.
- **Style (the prompt — general, no one person):** head and shoulders, bold ink outline, flat
  colour, Wodi yellow (#F5C200) and ink (#0B0C0E), plain transparent background, facing
  three-quarters right (the replay's athlete faces right), friendly, recognisably the person in
  the photo. The exact wording is drafted in step 1 and shown to the owner.
- **Where it runs:** on the server, beside `wodiModel` (functions/), so the OpenAI key never
  ships in the app. A new callable `wodiCartoon`:
  signed-in user only → reads *their own* photo → one image edit → saves the PNG to Storage
  `users/{uid}/cartoon/{timestamp}.png` → writes `users/{uid}.cartoon = { url, model, createdAt }`.
- **Limits:** 3 cartoons per athlete per day, ~10 ever without the owner raising it. Each call
  logged with its cost.
- **Cost:** about 2.5¢ per picture plus the photo going in (OpenAI's guide; the photo part is not
  fully documented) — roughly 5–20¢ per athlete, once.
- **Delete:** Me → Your cartoon → Delete removes the Storage file and the field. The replay goes
  back to photo / plain head at once.

## In the replay

- `figure/render.ts` draws the head as a circle today. With a cartoon (or photo), the circle is
  replaced by an SVG `<image>` clipped round, about 2.3× the head's size, placed at the same
  point every frame — the same 60-fps attribute write the circle uses, so no extra cost.
- The image is preloaded when the poster opens; the replay never waits for it (no picture yet →
  plain head for that play).
- Poster share images are unchanged — the cartoon lives in the replay (and, once it exists,
  the replay video).

## Data and rules

- `User.cartoon?: { url: string; model: string; createdAt: string }` and
  `User.cartoonOffer?: 'declined'` (so "Not now" is remembered).
- `storage.rules`: `users/{uid}/cartoon/**` — the owner of the account writes (server only, via
  the function) and any signed-in user reads (feed replays).
- `firestore.rules`: the `cartoon` field is written by the function only.
- Feed: a poster's replay reads the *author's* `cartoon.url` (already public to followers like
  their photo).

## Steps (each ends with its own checks; nothing deploys without the owner)

1. **Look first** — script that makes the owner's cartoon with Sunburst and Flare from the
   owner's photo (owner OK + key needed; a few cents). Owner picks model + style.
2. **Server** — `wodiCartoon` function, limits, Storage + Firestore rules, tests with a fake
   image model (no OpenAI in tests).
3. **Replay head** — `render.ts` takes an optional head picture; cartoon → photo → plain.
   Test: each of the three heads; the replay never waits on a picture.
4. **The offer + Me screen** — the two cards above, copy in Wodi's voice (never "log").
5. **Feed** — replays of other athletes' posters show their cartoon.

Then: **video sharing** (separate plan) — the replay is drawn as SVG, so each frame can be
painted onto a canvas and recorded on the phone (MediaRecorder) into a 9:16 clip with the
cartoon in it, shared through the same sheet as the poster image.

## Owner's pick (2026-12-01)

Step 1 done: of cartoon·Sunburst, cartoon·Flare and comic·Flare, the owner picked
**cartoon style with GPT-Image-2.6 Sunburst** — smooth, friendly, clearly them (~40 s to make).
The prompt always asks for a flattering picture: no wrinkles, lines or marks, nothing exaggerated.

## Owner's answers (2026-11-30)

1. **Source photo: the profile photo by default; any replay can use a different one.** From a
   replay the athlete can pick another picture — a selfie taken now *or* one chosen from their
   gallery — and it applies **to that replay only** (that workout), not to their other replays.
   With no profile photo, this is the way in. The chosen picture is never saved as the profile
   photo; once the cartoon is made from it, the picture itself is deleted.
2. **Where:** offered from the replay (the card above), and the "use another photo" choice lives
   there too. So a cartoon belongs either to the athlete (made from the profile photo — every
   replay) or to one workout (made from a picture chosen for it — `workout.cartoon`, which wins
   over the athlete's).
3. **Elsewhere:** the cartoon may stand *in place of* the replay on the poster — but it must
   never spoil a screenshot of the poster, since people share that way too. So it sits where the
   replay sits and follows the same rule: nothing over the score, the story or wodi.fit.
4. **Yes to step 1** — the owner's cartoon made with both OpenAI image models,
   GPT-Image-2.6 Sunburst and GPT-Image-2.6 Flare.

## Owner's turn (2026-12-02): a cartoon body, and your face only by choice

The stick figure became a drawn cartoon (owner: "can't we do something much better, like a real
cartoon" → picked a cut-out body on the existing skeleton; preview
https://claude.ai/artifact/YZGDb6XJEP19KB6rSuevaV). No pose changed.

- `figure/puppet.ts` — tapered muscled limbs, Wodi tee, shorts, sneakers, headband, a drawn head
  whose face reacts.
- `figure/motion.ts` — everything lively is read from how the body moves, never from the movement's
  name: squash on take-off/landing, stretch driving up, grit rising / gasp dropping, landing
  dust, speed lines, sweat after 6 s, the plates' bounce. Held by kit (bar, rings, rower…) → no
  squash, no dust.
- **The drawn head is everyone's default.** Profile → "Your replay" → **Drawn / My face**. My
  face draws the cartoon from the profile photo the first time (`wodiCartoon`, Sunburst,
  cartoon style), then saves `users.cartoon` + `users.replayFace = 'mine'`; "Draw me again"
  makes a new one. The profile photo is no longer used as a head on its own (that option is gone).
- Still open from the steps above: the offer card under the replay, a selfie/gallery picture for
  one replay, delete-my-cartoon, the feed showing other athletes' cartoons.
