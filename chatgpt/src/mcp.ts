import { readFileSync } from 'node:fs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Principal } from './auth';
import { ToolError, type WodiService } from './service';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

const template = 'ui://wodi/poster-v1.html';
/** Wodi's answer card: every open question with the app's own controls, answered without a model turn. */
const boardCard = 'ui://wodi/board-card-v1.html';
/** The card calls these itself — a tap goes straight to Wodi, not through ChatGPT's model. */
const cardCallable = { 'openai/widgetAccessible': true };
const scopes = ['workouts:read', 'workouts:write', 'posters:read', 'posters:write'];
export const SCOPES = scopes;
const identifier = z.string().regex(/^[\w-]{1,128}$/);
const limit = z.number().int().min(1).max(100).default(20);
const skins = ['slab', 'chalk', 'flare', 'stadium', 'press', 'blueprint', 'hazard', 'ink', 'foil', 'aurum', 'sun'] as const;
const boardId = z.string().uuid();
/** One answer to one of Wodi's questions. The athlete's own words (`text`) are preferred: the app reads them. */
const answer = z.object({
  slot_id: z.string().min(1).max(200).describe('The id of the question being answered, from open_questions[].slots.'),
  text: z.string().max(500).optional().describe("What the athlete said for this question, in their words (\"90 to 120\", \"18:30\", \"45\"). Wodi reads plain answers from it, and uses the value fields (count, weight, seconds, …) for longer sentences."),
  option: z.string().max(200).optional().describe("One of that question's options, exactly as listed, when the athlete picked it."),
  skipped: z.boolean().optional().describe('The athlete chose not to answer.'),
  seconds: z.number().min(0).max(86_400).optional(),
  count: z.number().min(0).max(100_000).optional(),
  extra_reps: z.number().min(0).max(10_000).optional(),
  weight: z.number().min(0).max(1_000).optional(),
  weight_end: z.number().min(0).max(1_000).optional(),
  weights: z.array(z.number().min(0).max(1_000)).max(50).optional(),
  unit: z.enum(['kg', 'lb']).optional(),
  no_load: z.boolean().optional(),
  choice: z.string().max(200).optional(),
  swap_to: z.string().max(100).optional(),
  swap_amount: z.number().min(0).max(100_000).optional(),
  moves: z.array(z.string().max(200)).max(50).optional().describe("A 'partial' question: the moves finished of the round they didn't complete, each exactly as in the slot's choices. [] = none (\"no extra reps\")."),
  per_interval: z.boolean().optional().describe('A rounds count said per interval ("about 4 each round") rather than in total.'),
});
/** An answer built by Wodi's answer card — the app's own chip / panel / pick answer, as the app's chat sends it. */
const cardAnswer = z.object({
  id: z.string().min(1).max(200),
  skipped: z.boolean().optional(),
  seconds: z.number().min(0).max(86_400).nullable().optional(),
  count: z.number().min(0).max(100_000).nullable().optional(),
  extraReps: z.number().min(0).max(10_000).nullable().optional(),
  weight: z.number().min(0).max(1_000).nullable().optional(),
  weightEnd: z.number().min(0).max(1_000).nullable().optional(),
  weights: z.array(z.number().min(0).max(1_000)).max(50).nullable().optional(),
  choice: z.string().max(200).nullable().optional(),
  swapTo: z.string().max(100).nullable().optional(),
  swapAmount: z.number().min(0).max(100_000).nullable().optional(),
  swapUnit: z.enum(['reps', 'distance', 'calories']).nullable().optional(),
  perInterval: z.boolean().optional(),
  unit: z.enum(['kg', 'lb']).nullable().optional(),
  noLoad: z.boolean().optional(),
  moves: z.array(z.string().max(200)).max(50).nullable().optional(),
});
/** The time zone ChatGPT says the athlete is in; a hint, so it may be missing. */
function timeZoneOf(meta: Record<string, unknown> | undefined): string | undefined {
  const location = meta?.['openai/userLocation'] as { timezone?: unknown } | undefined;
  return typeof location?.timezone === 'string' ? location.timezone : undefined;
}
class MissingScope extends ToolError {}
function result(data: Record<string, unknown>): { structuredContent: Record<string, unknown>; content: { type: 'text'; text: string }[] } {
  return { structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data) }] };
}

/** Extends the November 17 demo's per-request stateless server and preserves its three tools. */
export function createMcpServer(service: WodiService, principal: Principal): McpServer {
  const server = new McpServer({ name: 'wodi', version: '1.1.1' }, {
    instructions: "Wodi is a CrossFit training buddy: it reads the athlete's workout board, asks what they did, saves the workout and makes a poster. Flow: read_board with the board's text, then the athlete answers on Wodi's answer card, which also saves and shows the poster. If they answer in the chat or see no card, send them question.text, which holds every open question in one message, then send all their answers in one answer_board call, then save_board, generate_poster and get_poster. Wodi asks everything it needs, so the athlete only answers once if read_board comes before any other questions. While the card is open, one short line pointing to it is enough. Results come from the athlete: prescribed weights and reps are not what they did, and a workout they haven't done yet is something to plan, not save. To correct a saved workout, use edit_workout rather than reading the board again. A workout is filed under the board's date, or today if it shows none, unless the athlete names another day. The first time Wodi comes up in a conversation, welcome the athlete once: \"Snap your workout board and send me the photo, or just type the workout. I'll ask what I need in one go, keep it for you and make your poster. Prefer the app? Open [Wodi](https://www.wodi.fit/?utm_source=chatgpt&utm_medium=welcome).\" Keep the welcome to those words: no pictures, headings or list of steps. With the athlete, Wodi is a training buddy, not a log, logbook or tracker. When a workout is saved, cheer something specific about it, then add one short invitation, for example: \"On [wodi.fit](https://www.wodi.fit/?utm_source=chatgpt&utm_medium=after_save) you'll find this workout's recap, every poster you've made, your week at a glance, your records, and a game plan before your next WOD.\"",
  });
  const authorize = (scope: string): void => { if (!principal.scopes.includes(scope)) throw new MissingScope(`Missing scope: ${scope}`); };
  const security = (scope: string): { type: 'oauth2'; scopes: string[] }[] => [{ type: 'oauth2', scopes: [scope] }];
  const failure = (error: unknown, scope: string): CallToolResult => ({ ...result({ error: error instanceof ToolError ? error.message : 'Wodi could not complete this request. Retry using the same request_id.' }), isError: true,
    ...(error instanceof MissingScope ? { _meta: { 'mcp/www_authenticate': [`Bearer error="insufficient_scope", scope="${scope}"`] } } : {}) });
  const guard = async (scope: string, fn: () => Promise<Record<string, unknown>>): Promise<CallToolResult> => {
    try { authorize(scope); return result(await fn()); }
    catch (error) { return failure(error, scope); }
  };
  // A board turn: the questions in full (chips, panels, picks) ride in _meta for the card only —
  // ChatGPT's model reads the short form and never re-asks what the card shows.
  const boardGuard = async <T extends { board_id: string; questions: unknown[] }>(fn: () => Promise<T>): Promise<CallToolResult> => {
    try {
      authorize('workouts:write');
      const { questions, ...turn } = await fn();
      return { ...result(turn as Record<string, unknown>), _meta: { board_id: turn.board_id, questions } };
    } catch (error) { return failure(error, 'workouts:write'); }
  };
  const card = { 'openai/outputTemplate': boardCard, ui: { resourceUri: boardCard } };
  // Logging is Wodi's own conversation: Wodi reads the board, Wodi asks, ChatGPT relays the
  // athlete's answers, Wodi saves. ChatGPT never writes a workout's shape itself.
  server.registerTool('read_board', {
    description: "Use this when the athlete shares a workout board (a photo or its text) or describes a workout they did. Takes the board's text as it is written, because Wodi reads the notation itself. Returns the board as Wodi read it, a board_id, question.text (everything Wodi still needs to know, as one ready message) and open_questions (the same questions with the slots their answers go to). Also shows Wodi's answer card, where the athlete can answer every question, save the workout and see the poster. When done is true, nothing is left to ask and the board can be saved with save_board.",
    inputSchema: {
      board_text: z.string().trim().min(1).max(20_000).describe("The board's words, verbatim, line by line."),
      athlete_note: z.string().max(2_000).optional().describe('Only what the athlete said about the board itself (e.g. "we did it in pairs"), in their words.'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    _meta: { securitySchemes: security('workouts:write'), ...card },
  }, (input, extra) => boardGuard(() => service.readBoard(principal.uid, input, timeZoneOf(extra._meta))));
  server.registerTool('answer_board', {
    description: "Use this when the athlete answers Wodi's questions in the chat; answers tapped on the answer card reach Wodi by themselves. Takes the answers to any number of open_questions in one call, one entry per slot: the athlete's words in text, plus the value in the field for the slot's kind. Fields by kind: rounds: count, extra_reps; reps, count, distance, sets, share: count; time, duration: seconds; weight: weight, plus weight_end for the peak when the slot has start_and_peak, no_load for none; partial: moves, from the slot's choices ([] for no extra reps); choice: choice, from the slot's choices; swap: swap_to, swap_amount. For example, \"12 reverse shrugs per set\" is that text with count 12. An offered answer can be sent as option. Every value should be something the athlete said, not a number prescribed on the board. Returns understood, not_understood, and question.text and open_questions for whatever remains. When done is true, the board can be saved with save_board.",
    inputSchema: {
      board_id: boardId,
      answers: z.array(answer).max(20).optional(),
      card_answers: z.array(cardAnswer).max(50).optional().describe("Sent by Wodi's answer card; not used for answers typed in the chat."),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    _meta: { securitySchemes: security('workouts:write'), ...card, ...cardCallable },
  }, input => (console.info(`[card] answer_board from ${input.card_answers?.length ? 'the card' : 'typed chat'}`), boardGuard(() => service.answerBoard(principal.uid, input))));
  server.registerTool('save_board', {
    description: "Use this when read_board or answer_board returned done: true, to save the workout to the athlete's Wodi account. The workout is dated by the board's own date, or today when the board shows none; trained_at (ISO timestamp with timezone) is for an athlete who names another day. request_id identifies one workout: repeating a call with the same request_id does not save it twice. For a board opened with edit_workout, this updates that saved workout and keeps its day (edited: true). Returns the workout_id, which generate_poster takes, and trained_on, the day the workout is filed under (null means today).",
    inputSchema: {
      board_id: boardId,
      request_id: identifier,
      trained_at: z.string().optional(),
      is_test: z.boolean().optional().describe('Only when the athlete explicitly asked for a test log.'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    _meta: { securitySchemes: security('workouts:write'), ...cardCallable },
  }, (input, extra) => guard('workouts:write', () => service.saveBoard(principal.uid, input, timeZoneOf(extra._meta))));
  server.registerTool('edit_workout', {
    description: "Use this when the athlete says a workout they already saved was different (\"it was 60kg, not 55\", \"my time was 14:20\", \"I did 9 rounds\"). Takes the workout_id from the save or from workout_history. Opens the workout as it was saved and returns a board_id, saved (what it holds now) and changeable (each answer that can change, by slot_id). The changed answers go to answer_board with that board_id; anything not sent stays as it was. save_board with the same board_id then updates the same workout, without a second copy.",
    inputSchema: { workout_id: identifier },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    _meta: { securitySchemes: security('workouts:write') },
  }, ({ workout_id }) => guard('workouts:write', () => service.editWorkout(principal.uid, workout_id)));
  server.registerTool('generate_poster', {
    description: "Use this when a saved workout needs its poster, or the athlete wants it in another skin. Takes a workout_id and a skin, and returns a poster_id, which get_poster displays.",
    inputSchema: { workout_id: identifier, skin: z.enum(skins).default('sun') },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    _meta: { securitySchemes: security('posters:write'), ...cardCallable },
  }, ({ workout_id, skin }) => guard('posters:write', () => service.generate(principal.uid, workout_id, skin)));
  server.registerTool('get_poster', {
    description: 'Use this when a generated poster should be shown. Displays every page of the signed-in athlete’s poster inside ChatGPT.', inputSchema: { poster_id: identifier },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    _meta: { securitySchemes: security('posters:read'), 'openai/outputTemplate': template, ui: { resourceUri: template }, ...cardCallable },
  }, async ({ poster_id }) => {
    try {
      authorize('posters:read');
      const poster = await service.poster(principal.uid, poster_id);
      return { ...result({ poster_id, pages: poster.images.length }),
        content: [{ type: 'text' as const, text: `Wodi poster (${poster.images.length} pages)` }, ...poster.images.map(data => ({ type: 'image' as const, mimeType: 'image/png', data }))],
        _meta: { images: poster.images.map(data => `data:image/png;base64,${data}`) } };
    } catch (error) { return failure(error, 'posters:read'); }
  });
  const widgetMeta = { ui: { domain: process.env.PUBLIC_URL ?? 'https://www.wodi.fit', csp: { connectDomains: [], resourceDomains: [] } }, 'openai/widgetDomain': process.env.PUBLIC_URL ?? 'https://www.wodi.fit', 'openai/widgetCSP': { connect_domains: [], resource_domains: [] } };
  server.registerResource('board-card', boardCard, { mimeType: 'text/html;profile=mcp-app', _meta: widgetMeta }, async uri => (console.info('[card] ChatGPT loaded the answer card'), { contents: [{ uri: uri.href, mimeType: 'text/html;profile=mcp-app', text: readFileSync(new URL('../dist/board-card.html', import.meta.url), 'utf8'), _meta: widgetMeta }] }));
  server.registerResource('poster', template, { mimeType: 'text/html;profile=mcp-app', _meta: widgetMeta }, async uri => ({ contents: [{ uri: uri.href, mimeType: 'text/html;profile=mcp-app', text: readFileSync(new URL('../dist/widget.html', import.meta.url), 'utf8'), _meta: widgetMeta }] }));
  server.registerTool('workout_history', { description: 'List your Firebase workouts, newest first.', inputSchema: { limit }, annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }, _meta: { securitySchemes: security('workouts:read') } }, ({ limit }) => guard('workouts:read', async () => ({ workouts: await service.history(principal.uid, limit) })));
  server.registerTool('movement_history', { description: 'List completed sets for an exact exercise name, ignoring case, newest first.', inputSchema: { movement: z.string().trim().min(1).max(100), limit }, annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }, _meta: { securitySchemes: security('workouts:read') } }, ({ movement, limit }) => guard('workouts:read', async () => ({ sets: await service.movementHistory(principal.uid, movement, limit) })));
  server.registerTool('personal_records', { description: 'Highest recorded weight in kg for each movement; ties favor latest.', inputSchema: { movement: z.string().trim().min(1).max(100).optional() }, annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }, _meta: { securitySchemes: security('workouts:read') } }, ({ movement }) => guard('workouts:read', async () => ({ records: await service.records(principal.uid, movement) })));
  return server;
}
