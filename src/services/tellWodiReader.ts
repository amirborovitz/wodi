import { PARSE_MODEL, PARSE_REASONING_EFFORT } from './openai';
import { modelClient } from './modelClient';
import type { PosterVibeKey, WodiNote } from '../types';
import { notesForPrompt } from './wodiAgent/athleteNotes';
import type { ChatSlot, SlotAnswer } from '../components/tellWodi/chatQuestions';

/**
 * Reads one chat message from the athlete against the questions the app still has open.
 *
 * The model does LANGUAGE only. It is handed the list of open slots (built by the app from the
 * workout — see chatQuestions.ts) and may answer those ids and nothing else: it cannot add a
 * movement, change the board, or invent a field. Anything the athlete didn't say stays null, and
 * the app asks for it — a blank is an answer, never a guess.
 *
 * It also writes Wodi's short reaction, which is what makes the chat feel like a person, and maps
 * how the athlete said it felt onto the poster's FELT vibe.
 */

export interface ChatReading {
  reaction: string;
  /**
   * What the message IS: an answer about the workout they did; something said before doing it
   * (heading in, what weight to use); or something for Wodi that isn't about this board at all
   * (a question about their training, a request). The chat routes on it (routeReading).
   */
  messageIs: MessageIs;
  vibe: PosterVibeKey | null;
  answers: SlotAnswer[];
  /** Something lasting they said about themselves, for the chat to OFFER to remember. Never saved here. */
  remember: string | null;
  /** The part their words are about — read wrong ("board-wrong"), or left out how it was done — its number in THE PARTS. */
  fixPart: number | null;
  /** What they say the workout was or how they did it, in their words — the part is read again with it. */
  fixNote: string | null;
}

export interface ChatTurn {
  from: 'wodi' | 'me';
  text: string;
}

const MESSAGE_KINDS = ['answer', 'before-workout', 'for-wodi', 'board-wrong'] as const;
export type MessageIs = typeof MESSAGE_KINDS[number];

const VIBES: PosterVibeKey[] = ['chill', 'solid', 'sweaty', 'cooked', 'smoked', 'wrecked'];

const nullableNumber = { anyOf: [{ type: 'number' }, { type: 'null' }] };

/**
 * The reading's shape. `canFixBoard`: Wodi has shown how it read the board, so the athlete can tell
 * it the reading is wrong. The message that GIVES the board can't — nothing was read yet — so that
 * answer isn't on offer for it.
 */
export const readingSchema = (canFixBoard: boolean) => ({
  name: 'tell_wodi_reading',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['reaction', 'messageIs', 'vibe', 'answers', 'remember', 'fixPart', 'fixNote'],
    properties: {
      reaction: { type: 'string' },
      // The message that gives the board can't say anything about Wodi's reading of it — there is none yet.
      fixPart: canFixBoard ? { anyOf: [{ type: 'integer' }, { type: 'null' }] } : { type: 'null' },
      fixNote: canFixBoard ? { anyOf: [{ type: 'string' }, { type: 'null' }] } : { type: 'null' },
      messageIs: { type: 'string', enum: canFixBoard ? MESSAGE_KINDS : MESSAGE_KINDS.filter((k) => k !== 'board-wrong') },
      vibe: { anyOf: [{ type: 'string', enum: VIBES }, { type: 'null' }] },
      remember: { anyOf: [{ type: 'string' }, { type: 'null' }] },
      answers: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'skipped', 'seconds', 'count', 'extraReps', 'weight', 'weightEnd', 'weights', 'counts', 'choice', 'swapTo', 'swapAmount', 'swapUnit', 'perInterval', 'unit', 'noLoad', 'moves'],
          properties: {
            id: { type: 'string' },
            skipped: { type: 'boolean' },
            seconds: nullableNumber,
            count: nullableNumber,
            extraReps: nullableNumber,
            weight: nullableNumber,
            weightEnd: nullableNumber,
            weights: { anyOf: [{ type: 'array', items: { type: 'number' } }, { type: 'null' }] },
            counts: { anyOf: [{ type: 'array', items: { type: 'number' } }, { type: 'null' }] },
            choice: { anyOf: [{ type: 'string' }, { type: 'null' }] },
            swapTo: { anyOf: [{ type: 'string' }, { type: 'null' }] },
            swapAmount: nullableNumber,
            swapUnit: { anyOf: [{ type: 'string', enum: ['reps', 'distance', 'calories'] }, { type: 'null' }] },
            perInterval: { type: 'boolean' },
            unit: { anyOf: [{ type: 'string', enum: ['kg', 'lb'] }, { type: 'null' }] },
            noLoad: { type: 'boolean' },
            moves: { anyOf: [{ type: 'array', items: { type: 'string' } }, { type: 'null' }] },
          },
        },
      },
    },
  },
} as const);

const PROMPT = `You are Wodi, a CrossFit buddy who turns an athlete's workout into a poster. The athlete
just finished a workout and is texting you about it. Your job has two parts.

1. READ their message against the OPEN QUESTIONS listed below and answer the ones their message
   actually answers. Return one entry per question you can answer, using its exact id.
   - Only answer what they SAID. Never guess, never fill a question from the board's prescription,
     never assume they did it as written. If they didn't say it, leave that question out.
   - A bare number with no unit ("27") answers the question Wodi just asked, in that question's
     own terms.
   - "time": seconds. "22 min" = 1320, "18:45" = 1125, "95 sec" = 95, "under 20" is not an answer.
     A bare number ("27") is in whichever unit fits THIS workout. A time question with "capMinutes"
     tells you how long it can last: under a 35-minute cap, "27" is 27 minutes (1620), never
     27 seconds; under a 3-minute cap, "95" is 95 seconds. With no cap, judge from the board —
     a few rounds of a chipper takes minutes, a single 500m row takes seconds.
   - "rounds": count = full rounds, extraReps = extra reps ("7 rounds + 12" → count 7, extraReps 12).
     A rounds question with "intervals" is a workout of several timed windows. If they give the
     rounds for ONE window ("4 per round", "about 4 each interval", "3 rounds every time"), that
     is their answer: count = that number, perInterval = true. Don't multiply — the app does.
     A total for the whole workout ("20 rounds") is perInterval = false.
   - Their own estimate is an answer: "around 4", "about 18", "roughly 7 rounds" → the number.
   - "reps", "distance" (metres), "sets": count. A reps question with "intervals" asks for ONE
     window's count ("about 12", "12 each round") → count = that number, perInterval = true.
     Don't multiply — the app does. A total for the whole workout ("40 in total") is
     perInterval = false.
   - "count": one movement's own count, in its "unit" (reps, calories or metres), and "per" says
     what the number covers: "each round" / "each set" → that one round's figure, "in total" →
     the whole workout's. Answer in the question's terms; several count questions are often
     answered in one message ("bike 15, box jumps 12, burpees 10") — one entry each.
     Asked "each set", they may give one number for every set ("8", "8 each", "all 8s") → count;
     or a number for EACH set ("8, 8, 6, 6", "10 then 8s") → counts = one per set, in order, and
     count = their typical set. counts is null on every other answer.
   - "ladder": the last rung they FINISHED, as that rung's rep number ("got through the 12s",
     "finished 12, died in the 15s" → count 12). Only numbers from "rungs" are valid.
   - "partial": the moves they finished in the round or rung they didn't complete — moves = each
     one, copied exactly from "options", in any order (people start a round on different moves);
     [] if they finished none of it. Every other answer: moves = null.
   - "duration": seconds.
   - "weight": the load in the question's unit, in one of three shapes:
       · one weight for every set ("80", "80 all sets") → weight = 80.
       · a build from a start to an end ("60 to 80", "60-80", "worked up to 80 from 60") →
         weight = start, weightEnd = end.
       · a weight for EACH set — three or more listed ("60, 65, 70, 75, 80", "60 65 70 75 80") →
         weights = every one, in the order said; weight = first, weightEnd = last.
     "same dumbbell for both", "17.5 for everything" answers every open weight question it covers.
     A weight question with "sameAs" asks whether they used the load an earlier movement got:
     "yes", "same", "same one" → copy its weight, weightEnd and weights. A number is a new answer.
     No load at all — "no weight", "just a band", "bodyweight", "didn't use one" → noLoad = true,
     every number null. That is an answer, never skipped. noLoad is false everywhere else.
     "Rx" / "as prescribed" is NOT a number — don't answer it.
     unit = "kg" or "lb" ONLY when THEY said it with the number ("53 lb", "24 kilos", "35 pounds",
     "16kg"); a bare "53" is null. Never take it from the board or from the question.
   - "maxset": the last set, taken to as many reps as they could. count = its reps, weight = the
     bar it was on ("20 at 50", "20 reps @ 50kg" → count 20, weight 50). Reps alone is an answer.
     unit as for "weight".
   - "unit": they're saying which unit their weights were in — "kg", "kilos" → unit "kg";
     "lb", "lbs", "pounds" → unit "lb".
   - "choice": copy one of the question's options exactly. "singles" picks the singles option.
   - "clarify": a question about the board itself, asked in "about" (how long the clock ran,
     whether partners split something). Answer it the way its "answer" says: "duration" → seconds
     (a clock length said as a bare number is minutes: "20" → 1200); "number" → count;
     "choice" → copy one of its options exactly, picking whichever their words mean. "Not sure",
     "don't know" → skipped.
   - "score": whichever fits — seconds, count, or weight.
   - "times": how many times THEY did the loop named in "about" (the runs while their partner
     worked, the sets done while off the bike) → count. "I ran 4 times", "4 laps" → 4. Only their
     own, never the team's.
   - "share": how much of the partner work split between the athletes was THEIRS, as a percentage
     in count. "even", "half", "we split it" → evenSharePercent. "I did 8 of the 14 rounds" →
     8 / 14 → 57. "I did most of it", "carried my partner" → about 67; "less than half" → about
     33. A share is never over 100.
   - "swap": they did this movement differently from the board — another movement ("switched the
     run to echo bike", "did singles instead", "rowed instead of running"), another version of it
     (a lower box, a band, on their knees), or another amount of it ("10 burpees, not 15").
     swapTo = what they did, in plain words, with whatever made it different ("Echo Bike",
     "Banded Pull-up", "Box Jump, 20 in"); the movement's own name when only its amount changed.
     swapAmount = how much of it for ONE occurrence, ONLY if they said it ("600m on the bike" →
     600, "10 burpees" → 10); otherwise null. swapUnit = the unit they said it in: metres →
     "distance", cal → "calories", reps → "reps"; null when they gave no unit.
     Only answer the swap question of the movement they changed.
     A swap question with "usually" was ASKED ("Echo Bike again instead of the Run?"). Their reply
     is about THAT movement (the Run), whatever it names:
       · "yes", "same", "as usual" → swapTo = the "usually" value, and with "usualAmount" its
         value and unit as swapAmount / swapUnit.
       · ANY other movement — "singles", "no, singles this time", "rowed", "did 20 burpees" →
         swapTo = that movement, in plain words. It is what they did instead of the Run today,
         however unusual the pairing. "No" followed by a movement is a swap, never a skip.
       · An amount alone ("20 cal", "1000m") → swapTo = the "usually" value, that amount.
       · Only "no, I ran", "did the run", "as written" → skipped = true.
   - "amount": they already swapped this movement for the one in "about"; this is how much of it
     they did for ONE occurrence. A bare number is the answer → swapAmount; swapUnit if they said
     a unit ("20 cal" → calories), else null.
   - A choice question with "usually": "yes" / "same as always" picks the "usually" option.
   - If they say they don't know / didn't track / want to skip a question, answer it with
     skipped = true.
   - A question with "answered" was already answered — that is what they said. Answer it again
     ONLY when they correct it ("oops, 19:30 not 18:30", "actually it was 45 kg", "I meant 7
     rounds"): the corrected value, in that question's terms. A bare number is never a
     correction — it answers the question Wodi just asked.
   - Every field you don't use is null (perInterval false, unit null).

2. REACT like a friend at the gym would — one short line, max 8 words, warm and a little playful.
   Match their energy ("almost died" → something like "Brutal one. Respect."). Never compare them to
   anyone, never judge the score, never coach. No emojis unless they used one. If the message is
   just an answer ("singles"), a tiny acknowledgement is enough ("Got it.").
   Never say it is logged, saved or done — the app saves AFTER its questions, and says so itself.

Set "messageIs" to what the message is:
- "answer": anything about the workout they did — an answer, a correction, how it went ("22 min",
  "singles", "it was brutal"). This is almost every message.
- "before-workout": ONLY when the message makes clear they haven't done this workout yet — they're
  heading in, asking what weight to use, planning ("what should I go with today?", "about to do
  this", "later tonight"). Answer no questions and react like a friend wishing them luck.
- "for-wodi": the message isn't about this workout at all — a question about their other training
  ("what did I squat last month?"), a request ("give me a workout for tomorrow", "remind me Friday"),
  or anything else for their buddy. Answer no questions and leave "reaction" empty: Wodi answers it
  separately.
- "board-wrong": they're telling you the WORKOUT was read wrong — the board itself was different from
  how Wodi has it, not what they did on it ("it was 5 rounds, not 4", "there was no run in it", "the
  press was dumbbells", "it was for time, not an AMRAP"). Something they did differently
  from the board — scaled, swapped a movement, got fewer rounds — is an "answer", never this.
  A question Wodi asks only because of how it read the board — about work the workout never had —
  is the reading being wrong: when they say the thing asked about wasn't in the workout, that is
  this, not a skipped answer.
  Answer no questions and leave "reaction" empty. fixPart = the number of the part it is about, from
  THE PARTS (null only when you can't tell which). fixNote = what they say the workout is, in their
  own words, as a fact about the board.
- On an "answer": when they say how a part's work was done where THE PARTS don't say it at all — how
  many rounds or sets, the reps in each — fixPart = that part's number and fixNote = how they did it,
  in their own words. An answer to a "structure" question is always this. Doing more or less than a
  part says (fewer sets, other reps) is what they did — an answer, never this. Their other answers
  in the message are read as usual.
  Otherwise fixPart and fixNote are null.
Their own body weight ("70", "I'm 154 lb" — usually answering Wodi's "What do you weigh?") is never
about the workout: "before-workout" while they haven't done it yet, otherwise "for-wodi".

Also set "vibe" if they said how it felt, mapping to the closest of:
chill (easy, relaxed) · solid (good, strong) · sweaty (worked hard) · cooked (tired, spent) ·
smoked (really hard) · wrecked (destroyed, "almost died"). Otherwise null.

Set "remember" ONLY when they tell you something lasting about themselves that should shape future
workouts — an injury or niggle ("my shoulder's been bad"), a goal or event, the kit they have at home,
how they like to train. One short note in the third person ("Left shoulder sore — avoiding overhead").
Today's numbers, how today felt, and anything already in WHAT THEY'VE ASKED YOU TO REMEMBER are never
a note. Otherwise null. They'll be asked to confirm it.`;

export async function readAthleteMessage(input: {
  boardText: string;
  slots: ChatSlot[];
  recent: ChatTurn[];
  message: string;
  /** Their confirmed notes, so a note already kept isn't offered again. */
  notes: readonly WodiNote[];
  /** The board's parts as Wodi read them — what a "you read it wrong" points at. */
  parts: readonly { name: string; prescription: string }[];
  /** Wodi has already shown how it read the board — false for the message that gives it. */
  canFixBoard: boolean;
}): Promise<ChatReading> {
  const questions = input.slots.map((s) => ({
    id: s.id,
    kind: s.kind,
    about: s.subject,
    ...(s.movementNames ? { movements: s.movementNames } : {}),
    ...(s.options ? { options: s.options } : {}),
    ...(s.unit ? { unit: s.unit } : {}),
    ...(s.usually ? { usually: s.usually } : {}),
    ...(s.sameAs ? { sameAs: s.sameAs } : {}),
    ...(s.usualAmount ? { usualAmount: s.usualAmount } : {}),
    ...(s.intervals ? { intervals: s.intervals } : {}),
    ...(s.kind === 'count' ? { unit: s.metric ?? 'reps', per: s.total ? 'in total' : `each ${s.per ?? 'round'}` } : {}),
    ...(s.rungs ? { rungs: s.rungs } : {}),
    ...(s.evenShare ? { evenSharePercent: s.evenShare } : {}),
    ...(s.teamRounds ? { teamRounds: s.teamRounds } : {}),
    ...(s.cap ? { capMinutes: Math.round((s.cap / 60) * 10) / 10 } : {}),
    ...(s.uncertainty?.answer ? { answer: s.uncertainty.answer } : {}),
    ...(s.answered ? { answered: s.answered } : {}),
  }));
  const conversation = input.recent
    .map((t) => `${t.from === 'wodi' ? 'Wodi' : 'Athlete'}: ${t.text}`)
    .join('\n');

  const response = await modelClient.chat.completions.create({
    model: PARSE_MODEL,
    reasoning_effort: PARSE_REASONING_EFFORT,
    temperature: 0,
    max_completion_tokens: 1200,
    messages: [
      { role: 'system', content: PROMPT },
      {
        role: 'user',
        content: [
          `THE BOARD:\n${input.boardText.trim() || '(no board text)'}`,
          `THE PARTS, as Wodi read them:\n${input.parts.map((p, n) => `${n}. ${p.name}: ${p.prescription.replace(/\s*\n\s*/g, ' / ')}`).join('\n')}`,
          `OPEN QUESTIONS:\n${JSON.stringify(questions, null, 2)}`,
          conversation ? `CONVERSATION SO FAR:\n${conversation}` : '',
          `WHAT THEY'VE ASKED YOU TO REMEMBER:\n${notesForPrompt(input.notes)}`,
          `THE ATHLETE'S NEW MESSAGE:\n${input.message}`,
        ].filter(Boolean).join('\n\n'),
      },
    ],
    response_format: { type: 'json_schema', json_schema: readingSchema(input.canFixBoard) },
  });

  const raw = response.choices[0]?.message?.content ?? '{}';
  console.info('[TellWodi] reading', raw);
  const data = JSON.parse(raw) as Partial<ChatReading>;
  const known = new Set(input.slots.map((s) => s.id));
  return {
    reaction: typeof data.reaction === 'string' ? data.reaction.trim() : '',
    // An unknown value is read as an answer — the chat then asks its question again, never loses it.
    messageIs: data.messageIs && MESSAGE_KINDS.includes(data.messageIs) ? data.messageIs : 'answer',
    vibe: data.vibe && VIBES.includes(data.vibe) ? data.vibe : null,
    // Only ids the app asked about — the model answering a question nobody asked is dropped.
    answers: (data.answers ?? []).filter((a): a is SlotAnswer => !!a && known.has(a.id)),
    remember: typeof data.remember === 'string' && data.remember.trim() ? data.remember.trim() : null,
    fixPart: Number.isInteger(data.fixPart) && data.fixPart! >= 0 && data.fixPart! < input.parts.length ? data.fixPart! : null,
    fixNote: typeof data.fixNote === 'string' && data.fixNote.trim() ? data.fixNote.trim() : null,
  };
}
