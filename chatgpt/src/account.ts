import type { Firestore } from 'firebase-admin/firestore';
import type { UserRecord } from 'firebase-admin/auth';
import { surfaceOf, type Arrival } from '../../src/utils/arrival';
import { newAccountFields } from '../../src/utils/newAccount';
import { removeUndefined } from '../../src/utils/firestoreUtils';

/** The browser the athlete connected from. */
export interface ConnectDevice {
  userAgent: string;
  /** Two-letter country the connect page worked out (src/utils/country.ts); checked here, as it came from a browser. */
  country: unknown;
}

const ALREADY_EXISTS = 6;

/**
 * Connecting is also signing up: someone new to Wodi gets their account here, the same one the
 * app would make. An account that already exists is left as it is. `surfaces` and `lastLoginAt`
 * are the app's to write: they say the athlete has opened Wodi itself.
 */
export async function ensureAccount(db: Firestore, user: UserRecord, device: ConnectDevice): Promise<void> {
  const ref = db.doc(`users/${user.uid}`);
  if ((await ref.get()).exists) return;
  const now = new Date();
  const arrival: Arrival = {
    source: 'chatgpt',
    medium: 'connect',
    landing: '/oauth/interaction',
    surface: surfaceOf({ inWodiApp: false, homeScreen: false, userAgent: device.userAgent }),
    at: now.toISOString(),
  };
  const country = typeof device.country === 'string' && /^[A-Z]{2}$/.test(device.country) ? device.country : undefined;
  try {
    await ref.create(removeUndefined({
      ...newAccountFields({ email: user.email, displayName: user.displayName, photoUrl: user.photoURL }),
      arrival, country, createdAt: now,
    }));
  } catch (error) {
    // The app made it in the same moment: that one stands.
    if ((error as { code?: unknown }).code !== ALREADY_EXISTS) throw error;
  }
}
