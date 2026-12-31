import { createServer, type Server } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import type { Auth } from 'firebase-admin/auth';
import { createOAuth } from '../src/oauth';
import { SCOPES } from '../src/mcp';

/**
 * Connecting Wodi from ChatGPT, end to end over HTTP, with the database and sign-in held in memory
 * (oauth.e2e.ts runs the same server on the Firebase emulators, which need Java).
 */
type Doc = Record<string, unknown>;

function memoryDb(docs: Map<string, Doc>): Firestore {
  const read = (path: string): unknown => ({ exists: docs.has(path), data: () => docs.get(path), get: (field: string) => docs.get(path)?.[field] });
  const refOf = (path: string): Record<string, unknown> => ({
    path,
    get: async () => read(path),
    set: async (value: Doc, options?: { merge?: boolean }) => { docs.set(path, options?.merge ? { ...docs.get(path), ...value } : value); },
    create: async (value: Doc) => { if (docs.has(path)) throw Object.assign(new Error('exists'), { code: 6 }); docs.set(path, value); },
    update: async (value: Doc) => { docs.set(path, { ...docs.get(path), ...value }); },
    delete: async () => { docs.delete(path); },
  });
  return {
    doc: refOf,
    collection: (name: string) => ({
      doc: (id: string) => refOf(`${name}/${id}`),
      where: (field: string, _op: string, value: unknown) => ({ get: async () => {
        const found = [...docs.keys()].filter(path => path.startsWith(`${name}/`) && docs.get(path)?.[field] === value).map(read);
        return { docs: found, size: found.length };
      } }),
    }),
    runTransaction: async (run: (tx: unknown) => Promise<unknown>) => run({
      get: (ref: { get: () => unknown }) => ref.get(),
      create: (ref: { path: string }, value: Doc) => { docs.set(ref.path, value); },
    }),
  } as unknown as Firestore;
}

const people: Record<string, Doc> = {
  newcomer: { uid: 'newcomer', email: 'new@example.test', displayName: 'New Athlete', emailVerified: true },
  codeOnly: { uid: 'codeOnly', email: 'code@example.test', emailVerified: true },
  regular: { uid: 'regular', email: 'regular@example.test', displayName: 'Google Name', emailVerified: true },
  blocked: { uid: 'blocked', email: 'blocked@example.test', disabled: true },
};
const auth = {
  verifyIdToken: async (token: string) => { if (!people[token]) throw new Error('forged'); return { uid: token }; },
  getUser: async (uid: string) => people[uid],
} as unknown as Auth;
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';

describe('connecting Wodi from ChatGPT', () => {
  const docs = new Map<string, Doc>();
  let server: Server, base: string;
  beforeAll(async () => {
    const app = express();
    server = createServer(app);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    app.use((await createOAuth(memoryDb(docs), auth, { publicUrl: base, firebaseWebConfig: {}, additionalRedirects: [`${base}/callback`] })).router);
  });
  afterAll(() => { server.close(); });

  const connect = async (body: Doc): Promise<{ status: number; back?: URL }> => {
    const query = new URLSearchParams({ client_id: 'wodi-chatgpt', response_type: 'code', redirect_uri: `${base}/callback`, resource: `${base}/mcp`, scope: ['openid', 'offline_access', ...SCOPES].join(' '), state: 's', code_challenge: createHash('sha256').update(randomBytes(32).toString('base64url')).digest('base64url'), code_challenge_method: 'S256' });
    const opened = await fetch(`${base}/oauth/authorize?${query}`, { redirect: 'manual' });
    const page = opened.headers.get('location')!;
    const cookie = opened.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
    const done = await fetch(`${new URL(page, base)}/complete`, { method: 'POST', headers: { Origin: base, Cookie: cookie, 'Content-Type': 'application/json', 'User-Agent': IPHONE }, body: JSON.stringify(body) });
    if (!done.ok) return { status: done.status };
    const { redirectTo } = await done.json() as { redirectTo: string };
    const resumed = await fetch(new URL(redirectTo, base), { redirect: 'manual', headers: { Cookie: cookie } });
    return { status: done.status, back: new URL(resumed.headers.get('location')!, base) };
  };

  it('someone new to Wodi is connected the first time, with an account that says they came from ChatGPT', async () => {
    const { back } = await connect({ idToken: 'newcomer', country: 'US' });
    expect(back?.pathname).toBe('/callback');
    expect(back?.searchParams.get('code')).toBeTruthy();
    const account = docs.get('users/newcomer');
    expect(account).toMatchObject({
      email: 'new@example.test', displayName: 'New Athlete', country: 'US',
      stats: { totalWorkouts: 0, currentStreak: 0, longestStreak: 0, totalVolume: 0 },
      arrival: { source: 'chatgpt', medium: 'connect', surface: 'mobile_web' },
    });
    expect(account?.createdAt).toBeInstanceOf(Date);
    expect(account?.chatgptConnectedAt).toBeInstanceOf(Date);
  });

  it('an emailed code brings no name, and a country that is not a country code is dropped', async () => {
    await connect({ idToken: 'codeOnly', country: { bad: true } });
    expect(docs.get('users/codeOnly')?.displayName).toBe('Athlete');
    expect(docs.get('users/codeOnly')).not.toHaveProperty('country');
  });

  it('an athlete who already has an account keeps it exactly, plus the connection', async () => {
    const before = { displayName: 'My Own Name', sex: 'female', stats: { totalWorkouts: 12 }, arrival: { source: 'direct' } };
    docs.set('users/regular', before);
    const { back } = await connect({ idToken: 'regular', country: 'US' });
    expect(back?.searchParams.get('code')).toBeTruthy();
    expect(docs.get('users/regular')).toEqual({ ...before, chatgptConnectedAt: expect.any(Date) });
  });

  it('declining, a forged sign-in and a disabled account make nothing', async () => {
    const declined = await connect({ deny: true });
    expect(declined.back?.searchParams.get('error')).toBe('access_denied');
    expect((await connect({ idToken: 'forged' })).status).toBe(400);
    expect((await connect({ idToken: 'blocked' })).status).toBe(400);
    expect([...docs.keys()].filter(path => path.startsWith('users/')).sort()).toEqual(['users/codeOnly', 'users/newcomer', 'users/regular']);
  });
});
