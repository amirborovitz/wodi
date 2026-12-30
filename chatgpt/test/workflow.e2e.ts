import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { getAuth } from 'firebase-admin/auth';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { WodiService } from '../src/service';
import { PosterRenderer } from '../src/renderer';
import { createVerifier } from '../src/auth';
import { createApp } from '../src/http';
import { SCOPES } from '../src/mcp';
import type { ParsedWorkout } from '../../src/types/index';
import { writeFile, mkdir } from 'node:fs/promises';

async function listen(server: Server): Promise<string> {
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address(); assert(address && typeof address !== 'string');
  return `http://127.0.0.1:${address.port}`;
}
// The board reader is the app's own (OpenAI) in production; checks never call OpenAI, so it is
// stubbed here with the shape that reader returns for "Back Squat 3x5".
const squatBoard: ParsedWorkout = {
  title: 'Squat day', type: 'strength', format: 'strength', scoreType: 'load',
  exercises: [{ name: 'Back Squat', type: 'strength', prescription: '3 sets of 5', suggestedSets: 3, suggestedReps: 5, loggingMode: 'strength',
    movements: [{ name: 'Back Squat', reps: 5, inputType: 'weight', equipment: 'barbell' }] }],
} as ParsedWorkout;
const readBoard = async (): Promise<ParsedWorkout> => structuredClone(squatBoard);
test('authenticated MCP → Firestore → original poster skins → Storage → ChatGPT images', { timeout: 240_000 }, async t => {
  assert(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_STORAGE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST, 'Run with firebase emulators:exec; never against production');
  const firebase = initializeApp({ projectId: 'demo-wodi', storageBucket: 'demo-wodi.appspot.com' });
  const db = getFirestore(firebase), auth = getAuth(firebase), renderer = new PosterRenderer();
  const service = new WodiService(db, getStorage(firebase).bucket(), renderer, readBoard, async () => ({ answers: [], fixPart: null, fixNote: null }), async () => { throw new Error('no part re-read in this test'); });
  const suffix = Date.now().toString();
  const uid = `alice-${suffix}`, other = `bob-${suffix}`;
  for (const user of [uid, other]) { await auth.createUser({ uid: user }); await db.doc(`users/${user}`).set({ weight: 75, sex: 'male', weightUnit: 'kg', stats: { totalWorkouts: 0, totalVolume: 0 } }); }
  const keys = await generateKeyPair('RS256');
  const jwk = { ...await exportJWK(keys.publicKey), kid: 'test-key', alg: 'RS256', use: 'sig' };
  const jwks = createServer((_req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ keys: [jwk] })); });
  const jwksUrl = await listen(jwks);
  const issuer = 'https://issuer.example/';
  let publicUrl = '';
  const verifier = (token: string) => createVerifier({ issuer, audience: `${publicUrl}/mcp`, jwksUrl, uidClaim: 'firebase_uid' }, auth)(token);
  const server = createServer(); publicUrl = await listen(server);
  server.on('request', createApp(service, verifier, publicUrl, issuer));
  const token = async (user: string, scopes = SCOPES, audience = `${publicUrl}/mcp`, expired = false): Promise<string> => new SignJWT({ firebase_uid: user, scope: scopes.join(' ') }).setProtectedHeader({ alg: 'RS256', kid: 'test-key' }).setIssuer(issuer).setAudience(audience).setSubject(user).setIssuedAt().setExpirationTime(expired ? '0s' : '5m').sign(keys.privateKey);
  const connect = async (bearer: string): Promise<Client> => {
    const client = new Client({ name: 'e2e', version: '1' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${publicUrl}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${bearer}` } } }));
    return client;
  };
  const clients: Client[] = [];
  try {
    await t.test('discovery, missing token, wrong audience, expired token, malicious origin', async () => {
      const metadata = await fetch(`${publicUrl}/.well-known/oauth-protected-resource/mcp`).then(r => r.json());
      assert.equal(metadata.resource, `${publicUrl}/mcp`);
      for (const bearer of ['', await token(uid, SCOPES, 'wrong'), await token(uid, SCOPES, `${publicUrl}/mcp`, true)]) {
        const response = await fetch(`${publicUrl}/mcp`, { method: 'POST', headers: { Authorization: `Bearer ${bearer}` } });
        assert.equal(response.status, 401); assert.match(response.headers.get('www-authenticate')!, /resource_metadata/);
      }
      assert.equal((await fetch(`${publicUrl}/mcp`, { method: 'POST', headers: { Origin: 'https://evil.example' } })).status, 403);
    });
    const client = await connect(await token(uid)); clients.push(client);
    const call = async (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: args });
    /** Wodi reads the board, asks, takes the athlete's words, and says when it's done. */
    const converse = async (): Promise<string> => {
      const read = await call('read_board', { board_text: 'Back Squat\n3 x 5' });
      assert(!read.isError, JSON.stringify(read));
      let turn = read.structuredContent as { board_id: string; done: boolean; open_questions: { slots: { slot_id: string; kind: string }[] }[] };
      for (let i = 0; !turn.done && i < 5; i++) {
        const answers = turn.open_questions.flatMap((q) => q.slots).map((slot) => (slot.kind === 'weight' ? { slot_id: slot.slot_id, text: '80' } : { slot_id: slot.slot_id, skipped: true }));
        const answered = await call('answer_board', { board_id: turn.board_id, answers });
        assert(!answered.isError, JSON.stringify(answered));
        turn = answered.structuredContent as typeof turn;
      }
      assert.equal(turn.done, true);
      return turn.board_id;
    };
    await t.test('publishes the conversation tools beside the history and poster tools', async () => {
      const { tools } = await client.listTools();
      assert.deepEqual(tools.map(tool => tool.name).sort(), ['answer_board', 'generate_poster', 'get_poster', 'movement_history', 'personal_records', 'read_board', 'save_board', 'workout_history']);
    });
    let workoutId = '';
    await t.test('logs once across concurrent retries, persists app totals and PR', async () => {
      const board = await converse();
      const save = { board_id: board, request_id: 'squat-e2e' };
      const results = await Promise.all([call('save_board', save), call('save_board', save)]);
      assert(!results[0].isError, JSON.stringify(results[0]));
      workoutId = (results[0].structuredContent as { workout_id: string }).workout_id;
      assert.equal((results[1].structuredContent as { workout_id: string }).workout_id, workoutId);
      const workout = await service.workout(uid, workoutId);
      assert.equal(workout.totalReps, 15); assert.equal(workout.totalVolume, 1200);
      assert.equal((await db.doc(`users/${uid}`).get()).get('stats.totalWorkouts'), 1);
      assert.equal((await service.records(uid)).length, 1);
      // The board is spent once saved.
      assert.equal((await call('answer_board', { board_id: board, answers: [{ slot_id: 'x', text: '1' }] })).isError, true);
    });
    let posterId = '';
    await t.test('renders every existing skin as a real 1080px PNG and retrieves images', async () => {
      const skins = ['slab', 'chalk', 'flare', 'stadium', 'press', 'blueprint', 'hazard', 'ink', 'foil', 'aurum', 'sun'];
      for (const skin of skins) {
        const generated = await call('generate_poster', { workout_id: workoutId, skin });
        assert(!generated.isError, JSON.stringify(generated));
        posterId = (generated.structuredContent as { poster_id: string }).poster_id;
        const poster = await call('get_poster', { poster_id: posterId });
        assert(!poster.isError, JSON.stringify(poster));
        const images = (poster.content as { type: string; data?: string }[]).filter(c => c.type === 'image');
        assert.equal(images.length, 1);
        const bytes = Buffer.from(images[0].data!, 'base64');
        assert.equal(bytes.readUInt32BE(16), 1080); assert(bytes.length > 10000);
        await mkdir('test-artifacts', { recursive: true }); await writeFile(`test-artifacts/${skin}.png`, bytes);
        const retry = await call('generate_poster', { workout_id: workoutId, skin });
        assert.equal((retry.structuredContent as { poster_id: string }).poster_id, posterId);
      }
      const resources = await client.listResources();
      const ui = resources.resources.find(r => r.uri.startsWith('ui://'))!;
      const widget = await client.readResource({ uri: ui.uri });
      assert.equal(widget.contents[0].mimeType, 'text/html;profile=mcp-app');
      assert('text' in widget.contents[0] && widget.contents[0].text.includes('data:image/png;base64,'));
    });
    await t.test('rejects cross-user reads, invalid input, and insufficient scopes', async () => {
      const bob = await connect(await token(other)); clients.push(bob);
      assert.equal((await bob.callTool({ name: 'get_poster', arguments: { poster_id: posterId } })).isError, true);
      assert.equal((await bob.callTool({ name: 'generate_poster', arguments: { workout_id: workoutId, skin: 'sun' } })).isError, true);
      const reader = await connect(await token(uid, ['workouts:read'])); clients.push(reader);
      assert.equal((await reader.callTool({ name: 'read_board', arguments: { board_text: 'Back Squat 3x5' } })).isError, true);
      assert.equal((await call('answer_board', { board_id: '00000000-0000-4000-8000-000000000000', answers: [{ slot_id: 'x', weight: -10 }] })).isError, true);
      assert.equal((await call('save_board', { board_id: await converse(), request_id: 'not a valid id!' })).isError, true);
      assert.equal((await call('generate_poster', { workout_id: '../users/alice', skin: 'sun' })).isError, true);
      assert.equal((await call('generate_poster', { workout_id: workoutId, skin: 'invented' })).isError, true);
    });
    await t.test('test logs do not update athlete counters or records', async () => {
      await service.saveBoard(uid, { board_id: await converse(), request_id: 'test-log', is_test: true });
      assert.equal((await db.doc(`users/${uid}`).get()).get('stats.totalWorkouts'), 1);
      assert.equal((await service.records(uid)).length, 1);
    });
    await t.test('deleting a workout revokes cached poster reads', async () => {
      await db.collection('workouts').doc(workoutId).delete();
      assert.equal((await call('get_poster', { poster_id: posterId })).isError, true);
    });
  } finally {
    for (const client of clients) await client.close();
    await renderer.close();
    await new Promise<void>(resolve => server.close(() => resolve()));
    await new Promise<void>(resolve => jwks.close(() => resolve()));
    await db.terminate(); await deleteApp(firebase);
  }
});
