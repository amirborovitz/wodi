import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { createOAuth } from './oauth';
import { createApp } from './http';
import { PosterRenderer } from './renderer';
import { WodiService } from './service';
import { readBoard } from '../../src/services/boardReader/readBoard';
import { reparseWorkoutPart } from '../../src/services/openai';
import { readAthleteMessage } from '../../src/services/tellWodiReader';

function required(name: string): string {
  const value = process.env[name]; if (!value) throw new Error(`Missing ${name}`); return value;
}
const publicUrl = required('PUBLIC_URL').replace(/\/$/, '');
if (new URL(publicUrl).protocol !== 'https:') throw new Error('PUBLIC_URL must use HTTPS');
initializeApp({ storageBucket: required('FIREBASE_STORAGE_BUCKET') });
// The app's board reader calls OpenAI directly on a server (services/modelClient.ts).
required('OPENAI_API_KEY');
const renderer = new PosterRenderer();
const service = new WodiService(getFirestore(), getStorage().bucket(), renderer, (board, { sex, weightUnit }) => readBoard(board, { sex, weightUnit }),
  async ({ boardText, slots, message, parts }) => {
    // ChatGPT has shown Wodi's reading of the board by the time the athlete answers, so their words may fix it.
    const reading = await readAthleteMessage({ boardText, slots, recent: [], message, notes: [], parts, canFixBoard: true });
    return { answers: reading.answers, fixPart: reading.fixPart, fixNote: reading.fixNote };
  },
  (partText, kind, note) => reparseWorkoutPart(partText, kind, note));
const oauth = await createOAuth(getFirestore(), getAuth(), { publicUrl, firebaseWebConfig: JSON.parse(required('FIREBASE_WEB_CONFIG_JSON')) as Record<string, unknown>, additionalRedirects: process.env.OAUTH_REDIRECT_URIS?.split(',').filter(Boolean) });
const app = createApp(service, oauth.verify, publicUrl, publicUrl);
app.use(oauth.router);
const listener = app.listen(Number(process.env.PORT ?? 8080), '0.0.0.0');
process.on('SIGTERM', () => { listener.close(); void renderer.close(); });
