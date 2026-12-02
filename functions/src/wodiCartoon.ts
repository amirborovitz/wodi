// wodiCartoon — turns the signed-in athlete's own photo into a cartoon head for the Move Replay
// (docs/plans/2026-11-30-cartoon-you.md): their profile photo, or a picture they chose for one
// replay (selfie or gallery). Same OpenAI key as `wodiModel`, never in the app.
//
// It makes and stores the picture, and returns where it is; choosing it ("Love it") is a separate
// step. Counts live with the other AI usage, server-only: `aiUsage/{uid}_{day}.cartoons` (per
// day) and `aiUsage/{uid}_cartoons.count` (ever).

import { randomUUID } from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { logger } from 'firebase-functions';
import { defineSecret } from 'firebase-functions/params';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  cartoonPrompt, CARTOONS_EVER, CARTOONS_PER_DAY, checkCartoonRequest, profilePhotoSource,
} from './cartoonRequest.js';
import { usageDay } from './modelRequest.js';

const OPENAI_API_KEY = defineSecret('OPENAI_API_KEY');

interface ImageEditResponse {
  data?: Array<{ b64_json?: string }>;
  usage?: { input_tokens?: number; output_tokens?: number };
  error?: { message?: string; code?: string | null; type?: string };
}

/** Counts the cartoon against today's and the lifetime limit, or refuses it. Admins aren't limited. */
async function takeCartoon(uid: string, isAdmin: boolean): Promise<FirebaseFirestore.DocumentReference> {
  const db = getFirestore();
  const day = usageDay(new Date());
  const dayRef = db.collection('aiUsage').doc(`${uid}_${day}`);
  const everRef = db.collection('aiUsage').doc(`${uid}_cartoons`);
  await db.runTransaction(async (tx) => {
    const [today, ever] = await Promise.all([tx.get(dayRef), tx.get(everRef)]);
    const madeToday = (today.data()?.cartoons as number | undefined) ?? 0;
    const madeEver = (ever.data()?.count as number | undefined) ?? 0;
    if (!isAdmin && (madeToday >= CARTOONS_PER_DAY || madeEver >= CARTOONS_EVER)) {
      throw new HttpsError('resource-exhausted', 'That\'s enough cartoons for now.', { status: 429, code: 'wodi_cartoon_limit' });
    }
    tx.set(dayRef, { uid, day, cartoons: madeToday + 1, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    tx.set(everRef, { uid, count: madeEver + 1, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  });
  return dayRef;
}

/** A picture the athlete chose for one replay (selfie or gallery), read from their own folder. */
async function readChosenPhoto(path: string): Promise<Blob> {
  const file = getStorage().bucket().file(path);
  const [exists] = await file.exists();
  if (!exists) throw new HttpsError('failed-precondition', 'chosen-photo-missing');
  const [[bytes], [meta]] = await Promise.all([file.download(), file.getMetadata()]);
  const type = typeof meta.contentType === 'string' ? meta.contentType : '';
  if (!type.startsWith('image/')) throw new HttpsError('failed-precondition', 'chosen-photo-unreadable');
  return new Blob([new Uint8Array(bytes)], { type });
}

async function fetchProfilePhoto(uid: string): Promise<Blob> {
  // The same photo the app shows: the one saved on the profile, else the sign-in account's own
  // (AuthContext reads them in that order — a Google account's photo is never copied to the profile).
  const user = await getFirestore().collection('users').doc(uid).get();
  const source = profilePhotoSource(user.data()?.photoUrl) ?? profilePhotoSource((await getAuth().getUser(uid)).photoURL);
  if (!source) throw new HttpsError('failed-precondition', 'no-profile-photo');
  const response = await fetch(source);
  const type = response.headers.get('content-type') ?? '';
  if (!response.ok || !type.startsWith('image/')) throw new HttpsError('failed-precondition', 'profile-photo-unreadable');
  return new Blob([await response.arrayBuffer()], { type });
}

/** Saves the PNG where the replay can load it, with a download token like the app's own uploads. */
async function savePicture(uid: string, model: string, png: Buffer): Promise<{ path: string; url: string }> {
  const bucket = getStorage().bucket();
  const path = `users/${uid}/cartoon/${Date.now()}-${model}.png`;
  const token = randomUUID();
  await bucket.file(path).save(png, {
    contentType: 'image/png',
    metadata: { metadata: { firebaseStorageDownloadTokens: token } },
  });
  const url = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
  return { path, url };
}

export const wodiCartoon = onCall(
  { secrets: [OPENAI_API_KEY], timeoutSeconds: 300, memory: '512MiB' },
  async (request): Promise<{ url: string; path: string; model: string }> => {
    if (!request.auth) throw new HttpsError('unauthenticated', 'sign-in-required');
    const { uid, token } = request.auth;

    const check = checkCartoonRequest(request.data, uid);
    if (!check.ok) throw new HttpsError('invalid-argument', check.reason);

    const photo = check.photoPath ? await readChosenPhoto(check.photoPath) : await fetchProfilePhoto(uid);
    const usageRef = await takeCartoon(uid, token.admin === true);

    const form = new FormData();
    form.append('model', check.model);
    form.append('image[]', photo, photo.type === 'image/png' ? 'photo.png' : 'photo.jpg');
    form.append('prompt', cartoonPrompt(check.style));
    form.append('size', '1024x1024');
    form.append('background', 'transparent');
    form.append('output_format', 'png');
    const response = await fetch('https://api.openai.com/v1/images/edits', {
      method: 'POST',
      headers: { Authorization: `Bearer ${OPENAI_API_KEY.value()}` },
      body: form,
    });
    const body = await response.json() as ImageEditResponse;
    const picture = body.data?.[0]?.b64_json;
    if (!response.ok || !picture) {
      logger.warn('wodiCartoon: OpenAI refused', { uid, model: check.model, status: response.status, code: body.error?.code });
      throw new HttpsError(response.status === 429 ? 'resource-exhausted' : 'unavailable',
        body.error?.message ?? `OpenAI returned ${response.status}`, { status: response.status, code: body.error?.code ?? null });
    }

    await usageRef.set({
      cartoonInputTokens: FieldValue.increment(body.usage?.input_tokens ?? 0),
      cartoonOutputTokens: FieldValue.increment(body.usage?.output_tokens ?? 0),
    }, { merge: true });
    const saved = await savePicture(uid, `${check.style}-${check.model}`, Buffer.from(picture, 'base64'));
    // The chosen picture was only for this cartoon — it is never kept.
    if (check.photoPath) await getStorage().bucket().file(check.photoPath).delete({ ignoreNotFound: true });
    logger.info('wodiCartoon: made', { uid, model: check.model, usage: body.usage });
    return { ...saved, model: check.model };
  },
);
