// Delete my account — everything Wodi keeps about one athlete, then the sign-in itself.
//
// Apple requires an app that lets people sign up to let them delete their account from inside
// it (App Review 5.1.1(v)), and the privacy page promises it. One callable, run as the athlete:
// it can only ever erase the caller's own data.
//
// What an athlete owns (keep this list in step with firestore.rules and storage.rules):
//   users/{uid} and its subcollections (wodiThread, devices)
//   workouts, personalRecords, savedWods, feedPosts (+ their flames), feedReports, agentGaps,
//   chatgptDrafts, chatgptPosters — every doc whose `userId` / `reporterId` is the athlete
//   publicProfiles/{uid}, wodiNudges/{uid}, aiUsage/{uid}_{day}, loginCodes/{sha256(email)}
//   flames/{uid} the athlete left on anyone's feed post
//   Storage: users/{uid}/, feedPhotos/{uid}/, chatgpt-posters/{uid}/
// Last, the Firebase Auth user — so a half-finished run can simply be run again.

import { createHash } from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import { FieldPath, getFirestore, type DocumentReference, type Query } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { logger } from 'firebase-functions';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

/** Collections whose docs belong to the athlete named in one field. */
export const OWNED_BY_FIELD: ReadonlyArray<readonly [collection: string, field: string]> = [
  ['workouts', 'userId'],
  ['personalRecords', 'userId'],
  ['savedWods', 'userId'],
  ['feedPosts', 'userId'],
  ['feedReports', 'reporterId'],
  ['agentGaps', 'userId'],
  ['chatgptDrafts', 'userId'],
  ['chatgptPosters', 'userId'],
];

/** Storage folders that hold only the athlete's files. */
export function ownedStoragePrefixes(uid: string): string[] {
  return [`users/${uid}/`, `feedPhotos/${uid}/`, `chatgpt-posters/${uid}/`];
}

/** aiUsage ids are `${uid}_${day}`: every id from "uid_" up to "uid_". */
export function aiUsageIdRange(uid: string): [from: string, to: string] {
  return [`${uid}_`, `${uid}_`];
}

async function deleteMatching(query: Query): Promise<number> {
  const db = getFirestore();
  const snap = await query.get();
  await Promise.all(snap.docs.map((doc) => db.recursiveDelete(doc.ref)));
  return snap.size;
}

async function deleteFlamesLeftBy(uid: string): Promise<void> {
  const db = getFirestore();
  const posts = await db.collection('feedPosts').select().get();
  const flames: DocumentReference[] = posts.docs.map((post) => post.ref.collection('flames').doc(uid));
  await Promise.all(flames.map((ref) => ref.delete()));
}

export const deleteAccount = onCall({ timeoutSeconds: 300 }, async (request): Promise<{ deleted: true }> => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in to delete your account.');

  const db = getFirestore();
  const auth = getAuth();
  const email = (await auth.getUser(uid).catch(() => null))?.email?.trim().toLowerCase();

  const counts: Record<string, number> = {};
  for (const [collection, field] of OWNED_BY_FIELD) {
    counts[collection] = await deleteMatching(db.collection(collection).where(field, '==', uid));
  }
  const [from, to] = aiUsageIdRange(uid);
  counts.aiUsage = await deleteMatching(
    db.collection('aiUsage').where(FieldPath.documentId(), '>=', from).where(FieldPath.documentId(), '<=', to),
  );
  await deleteFlamesLeftBy(uid);
  await Promise.all([
    db.recursiveDelete(db.collection('users').doc(uid)),
    db.collection('publicProfiles').doc(uid).delete(),
    db.collection('wodiNudges').doc(uid).delete(),
    email ? db.collection('loginCodes').doc(createHash('sha256').update(email).digest('hex')).delete() : Promise.resolve(),
  ]);

  const bucket = getStorage().bucket();
  await Promise.all(ownedStoragePrefixes(uid).map((prefix) => bucket.deleteFiles({ prefix })));

  await auth.deleteUser(uid);
  logger.info('Account deleted', { uid, counts });
  return { deleted: true };
});
