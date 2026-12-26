import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode
} from 'react';
import {
  signInWithPopup,
  signInWithCredential,
  signInWithCustomToken,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  getIdTokenResult,
  updateProfile,
  type User as FirebaseUser
} from 'firebase/auth';
import { FirebaseError } from 'firebase/app';
import { httpsCallable } from 'firebase/functions';
import { arrayUnion, doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { auth, googleProvider, appleProvider, db, storage, functions } from '../services/firebase';
import { removeUndefined } from '../utils/firestoreUtils';
import { isHomeScreenApp } from '../utils/homeScreenApp';
import { currentSurface, storedArrival } from '../utils/arrival';
import { deviceCountry } from '../utils/country';
import { askAppToSignIn, credentialFromAppResult, isInWodiApp } from '../utils/wodiApp';
import { primeProfile, upsertPublicProfile } from '../services/feed/publicProfile';
import { toPublicProfile } from '../services/feed/types';
import { readWodiNotes } from '../services/wodiAgent/athleteNotes';
import { readCartoon, readReplayFaceChoice } from '../components/replay/figure/face';
import { readSkinOrder } from '../components/celebration/faces/HandwrittenFace/skinRegistry';
import { identify, track, type SignInFailureReason, type SignInMethod } from '../services/analytics';
import type { User, UserStats, WodiNote } from '../types';

/** A stored list of ids, as written by useRecapSeen; anything else reads as none. */
function readIds(value: unknown): string[] | undefined {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : undefined;
}

/** Backed out of the popup, the browser blocked it, the email code was wrong or stale, or something actually broke. */
function signInFailureReason(errorCode: string): SignInFailureReason {
  if (errorCode === 'auth/popup-closed-by-user' || errorCode === 'auth/cancelled-popup-request') return 'cancelled';
  if (errorCode === 'auth/popup-blocked' || errorCode === 'auth/operation-not-supported-in-this-environment') return 'blocked';
  if (errorCode === 'functions/permission-denied') return 'wrong_code';
  if (errorCode === 'functions/failed-precondition') return 'expired_code';
  return 'error';
}

// Email sign-in runs on the server (functions/src/index.ts): one call emails a 6-digit code, the
// other trades a correct code for a token to that email's account.
const sendLoginCode = httpsCallable<{ email: string }, { sent: true }>(functions, 'sendLoginCode');
const verifyLoginCode = httpsCallable<{ email: string; code: string }, { token: string }>(functions, 'verifyLoginCode');
const deleteAccountOnServer = httpsCallable<void, { deleted: true }>(functions, 'deleteAccount');

export interface UserProfileUpdate {
  displayName?: string;
  birthYear?: number;
  weight?: number;
  sex?: 'male' | 'female' | 'other' | 'prefer_not_to_say';
  onboardingComplete?: boolean;
  /**
   * Community profile. Written as trimmed strings including "" — an empty value
   * is how an athlete clears a field they'd rather not share, so these must not
   * be dropped the way an undefined is.
   */
  gym?: string;
  location?: string;
  instagram?: string;
  /** The whole list, written at once — see services/wodiAgent/athleteNotes.ts. */
  wodiNotes?: WodiNote[];
  recapsOpened?: string[];
  recapsPutAway?: string[];
  skinOrder?: string[];
  /** The unit the athlete lifts in — see User.weightUnit. */
  weightUnit?: 'kg' | 'lb';
  /** See User.cartoon, replayFace, replayCharacter, replayFinish — written by useMiniMe. */
  cartoon?: { url: string; model: string; createdAt: string };
  replayFace?: 'drawn' | 'mine';
  replayCharacter?: string;
  replayFinish?: string;
}

interface AuthContextValue {
  user: User | null;
  firebaseUser: FirebaseUser | null;
  /**
   * Triage affordances (load-from-recent, the test-workout flag, admin delete). Read from the
   * `admin` custom claim on the sign-in token — set server-side by scripts/set-admin-claim.ts —
   * so no address ships in the bundle. Firestore rules check the same claim.
   */
  isAdmin: boolean;
  loading: boolean;
  signInWithGoogle: () => Promise<void>;
  signInWithApple: () => Promise<void>;
  /** Emails a 6-digit sign-in code to this address. */
  sendEmailCode: (email: string) => Promise<void>;
  signInWithEmailCode: (email: string, code: string) => Promise<void>;
  signOut: () => Promise<void>;
  /** Erases the account and everything in it on the server (functions/src/deleteAccount.ts), then signs out. */
  deleteAccount: () => Promise<void>;
  updateUserPhoto: (file: File) => Promise<string>;
  updateUserProfile: (profile: UserProfileUpdate) => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const DEFAULT_STATS: UserStats = {
  totalWorkouts: 0,
  currentStreak: 0,
  longestStreak: 0,
  totalVolume: 0,
};

const USER_CACHE_KEY = 'wodboard_user_cache';

function buildNewUserFromFirebase(fbUser: FirebaseUser): Omit<User, 'id'> {
  return {
    email: fbUser.email || '',
    displayName: fbUser.displayName || 'Athlete',
    photoUrl: fbUser.photoURL || undefined,
    photoUpdatedAt: undefined,
    createdAt: new Date(),
    lastLoginAt: new Date(),
    stats: DEFAULT_STATS,
    addedToHomeScreen: isHomeScreenApp() || undefined,
  };
}

// Retries transient Firestore failures (e.g. a freshly-issued auth token not yet
// propagated for the very first request right after sign-in).
async function withRetry<T>(fn: () => Promise<T>, attempts = 3, delayMs = 600): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt < attempts - 1) {
        await new Promise(resolve => setTimeout(resolve, delayMs * (attempt + 1)));
      }
    }
  }
  throw lastError;
}

function getCachedUser(): User | null {
  try {
    const cached = localStorage.getItem(USER_CACHE_KEY);
    if (cached) {
      const parsed = JSON.parse(cached);
      parsed.createdAt = new Date(parsed.createdAt);
      if (parsed.lastLoginAt) parsed.lastLoginAt = new Date(parsed.lastLoginAt);
      return parsed;
    }
  } catch {
    // Ignore cache errors
  }
  return null;
}

function setCachedUser(user: User | null) {
  try {
    if (user) {
      localStorage.setItem(USER_CACHE_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(USER_CACHE_KEY);
    }
  } catch {
    // Ignore cache errors
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const cachedUser = getCachedUser();
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [user, setUser] = useState<User | null>(cachedUser);
  const [isAdmin, setIsAdmin] = useState(false);
  // If we have cached user, don't show loading - render immediately
  const [loading, setLoading] = useState(!cachedUser);


  // Listen to auth state changes
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      identify(fbUser?.uid ?? null);
      setIsAdmin(false);
      if (fbUser) {
        getIdTokenResult(fbUser)
          .then(token => setIsAdmin(token.claims.admin === true))
          .catch(() => setIsAdmin(false));
      }

      if (fbUser) {
        // Check cache first for instant load
        const cached = getCachedUser();
        if (cached && cached.id === fbUser.uid) {
          setUser(cached);
          setLoading(false);
          // Refresh from Firestore in background
          refreshUserData(fbUser);
        } else {
          // No cache, fetch from Firestore
          await fetchAndSetUser(fbUser);
          setLoading(false);
        }
      } else {
        // Firebase says no user - clear cache and show login
        setUser(null);
        setCachedUser(null);
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, []);

  // Single source of truth for turning a Firestore user doc (or its absence) into a `User`.
  // Used by both the cold-start fetch and the background cache refresh so the two paths
  // can't drift apart again — a doc missing entirely or missing individual fields (e.g.
  // a partial doc created by a stats-increment write before account creation ever landed)
  // is backfilled the same way regardless of which caller hit it.
  const loadOrCreateUserDoc = async (fbUser: FirebaseUser): Promise<User> => {
    const userRef = doc(db, 'users', fbUser.uid);
    const userSnap = await withRetry(() => getDoc(userRef));

    if (!userSnap.exists()) {
      const newUser = buildNewUserFromFirebase(fbUser);
      await withRetry(() => setDoc(userRef, removeUndefined({
        ...newUser,
        // Where they came from and what they signed up on (utils/arrival.ts). Written once.
        arrival: storedArrival() ?? null,
        surfaces: [currentSurface()],
        country: deviceCountry(),
        createdAt: serverTimestamp(),
        lastLoginAt: serverTimestamp(),
      })));
      return { id: fbUser.uid, ...newUser };
    }

    const data = userSnap.data();
    const cached = getCachedUser();
    const cachedPhotoNewer = cached?.photoUpdatedAt && (!data.photoUpdatedAt || cached.photoUpdatedAt > data.photoUpdatedAt);

    // TEMP MIGRATION (2026-06-19): heals users/{uid} docs left partial by the
    // now-fixed `photoUpdatedAt: undefined` setDoc bug (see firestoreUtils.ts).
    // That bug is fixed, so no new doc should ever need this. Safe to delete this
    // block once the one known affected user reopens the app and their doc shows
    // email/displayName/createdAt in the Firebase Console.
    const backfill: Record<string, unknown> = {};
    if (!data.email && fbUser.email) backfill.email = fbUser.email;
    if (!data.displayName && fbUser.displayName) backfill.displayName = fbUser.displayName;
    if (!data.createdAt) backfill.createdAt = serverTimestamp();
    if (Object.keys(backfill).length > 0) {
      setDoc(userRef, backfill, { merge: true }).catch(() => {});
    }

    // Stamp the start of this session. Fire-and-forget on purpose: a failed
    // stamp must never keep an athlete out of the app. This is the ONE place it
    // happens — both the cold-start fetch and the background cache refresh come
    // through here, so the two can't drift or double-write.
    // The home-screen stamp rides along: it only ever flips false → true, and only from
    // inside the home-screen app, so it is one extra field on a write that happens anyway.
    const loginAt = new Date();
    const fromHomeScreen = isHomeScreenApp();
    setDoc(userRef, {
      lastLoginAt: serverTimestamp(),
      // Every surface this account has used: iPhone app, home-screen icon, phone or computer browser.
      surfaces: arrayUnion(currentSurface()),
      // Accounts made before the country was kept get it on their next visit; set once, never moved.
      ...(data.country ? {} : removeUndefined({ country: deviceCountry() })),
      ...(fromHomeScreen ? { addedToHomeScreen: true } : {}),
    }, { merge: true }).catch(() => {});

    return {
      id: fbUser.uid,
      email: data.email || fbUser.email || '',
      displayName: data.displayName || fbUser.displayName || 'Athlete',
      photoUrl: (cachedPhotoNewer ? cached?.photoUrl : data.photoUrl) || fbUser.photoURL || undefined,
      photoUpdatedAt: cachedPhotoNewer ? cached?.photoUpdatedAt : data.photoUpdatedAt || undefined,
      cartoon: readCartoon(data.cartoon),
      replayFace: readReplayFaceChoice(data.replayFace),
      replayCharacter: typeof data.replayCharacter === 'string' ? data.replayCharacter : undefined,
      replayFinish: typeof data.replayFinish === 'string' ? data.replayFinish : undefined,
      createdAt: data.createdAt?.toDate() || new Date('2026-01-01'),
      // The value we just wrote, not the one we read: the doc and this object
      // must agree on when the current session started.
      lastLoginAt: loginAt,
      stats: { ...DEFAULT_STATS, ...data.stats },
      birthYear: data.birthYear ?? data.age,
      weight: data.weight,
      sex: data.sex,
      onboardingComplete: data.onboardingComplete,
      // Community profile. Read back here or it exists only until the next
      // load: this is the one doc→User mapping, so anything it skips is
      // silently dropped from `user` — and from the author block the feed
      // freezes onto every post.
      gym: data.gym,
      location: data.location,
      instagram: data.instagram,
      addedToHomeScreen: data.addedToHomeScreen === true || fromHomeScreen,
      wodiNotes: readWodiNotes(data.wodiNotes),
      recapsOpened: readIds(data.recapsOpened),
      recapsPutAway: readIds(data.recapsPutAway),
      // Kept as stored; orderSkins drops any skin that no longer exists.
      skinOrder: readSkinOrder(data.skinOrder, data.favoriteSkin),
      weightUnit: data.weightUnit === 'lb' || data.weightUnit === 'kg' ? data.weightUnit : undefined,
    };
  };

  const fetchAndSetUser = async (fbUser: FirebaseUser) => {
    try {
      const userData = await loadOrCreateUserDoc(fbUser);
      setUser(userData);
      setCachedUser(userData);
    } catch (error) {
      console.error('Error fetching user data:', error);
      // Still set basic user info even if Firestore fails
      const fallbackUser: User = { id: fbUser.uid, ...buildNewUserFromFirebase(fbUser) };
      setUser(fallbackUser);
      setCachedUser(fallbackUser);
    }
  };

  const refreshUserData = async (fbUser: FirebaseUser) => {
    try {
      const userData = await loadOrCreateUserDoc(fbUser);
      setUser(userData);
      setCachedUser(userData);
    } catch (error) {
      console.error('Error refreshing user data:', error);
    }
  };

  // ── Public identity ────────────────────────────────────────────────────────
  // /publicProfiles/{uid} is the only part of an athlete other people can read,
  // and it is derived entirely from `user` — so it is published HERE, from the
  // one place that owns that object, rather than by each screen that edits a
  // field. A screen that forgets to call something is how the public copy goes
  // stale; an effect on the value itself cannot forget.
  //
  // The fingerprint keeps this to one write per session per actual change:
  // reopening the app republishes once (which also heals a doc that drifted),
  // and re-renders that don't touch the public fields write nothing.
  const publishedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!user) {
      publishedRef.current = null;
      return;
    }
    const profile = toPublicProfile(user);
    const fingerprint = JSON.stringify(profile);
    if (publishedRef.current === fingerprint) return;
    publishedRef.current = fingerprint;
    // Seeded before the write so the viewer's own card renders from the object
    // the app just built, never from a read that hasn't come back yet.
    primeProfile(profile);
    upsertPublicProfile(profile).catch((error) => {
      console.error('Error publishing public profile:', error);
    });
  }, [user]);

  const updateUserPhoto = async (file: File) => {
    if (!user || !firebaseUser) {
      throw new Error('No user logged in');
    }

    try {
      const extension = file.type.includes('png') ? 'png' : 'jpg';
      const storageRef = ref(storage, `users/${firebaseUser.uid}/avatar-${Date.now()}.${extension}`);
      await uploadBytes(storageRef, file);
      const photoUrl = await getDownloadURL(storageRef);
      const photoUpdatedAt = Date.now();

      const updatedUser = { ...user, photoUrl, photoUpdatedAt };
      setUser(updatedUser);
      setCachedUser(updatedUser);

      const userRef = doc(db, 'users', firebaseUser.uid);
      await setDoc(userRef, { photoUrl, photoUpdatedAt }, { merge: true });

      try {
        await updateProfile(firebaseUser, { photoURL: photoUrl });
      } catch (error) {
        console.warn('Unable to update auth profile photo', error);
      }

      return photoUrl;
    } catch (error) {
      console.error('Error updating user photo:', error);
      throw error;
    }
  };

  const updateUserProfile = async (profile: UserProfileUpdate) => {
    if (!user || !firebaseUser) {
      throw new Error('No user logged in');
    }

    try {
      const userRef = doc(db, 'users', firebaseUser.uid);
      await setDoc(userRef, removeUndefined(profile), { merge: true });

      const updatedUser = { ...user, ...profile };
      setUser(updatedUser);
      setCachedUser(updatedUser);
    } catch (error) {
      console.error('Error updating user profile:', error);
      throw error;
    }
  };

  const refreshUser = async () => {
    if (firebaseUser) {
      await fetchAndSetUser(firebaseUser);
    }
  };

  const trackedSignIn = async (method: SignInMethod, signIn: () => Promise<unknown>): Promise<void> => {
    try {
      await signIn();
      track('login', { method });
    } catch (error) {
      const errorCode = error instanceof FirebaseError ? error.code : 'unknown';
      track('sign_in_failed', { method, reason: signInFailureReason(errorCode), error_code: errorCode });
      console.error(`Error signing in with ${method}:`, error);
      throw error;
    }
  };

  // Inside the iPhone app the popup can't open, so the app signs in natively and hands
  // back a token (utils/wodiApp.ts); in a browser it is Firebase's popup.
  const signInWithProvider = (method: 'google' | 'apple'): Promise<void> => {
    track('sign_in_tapped', { method });
    return trackedSignIn(method, async () => {
      if (isInWodiApp()) {
        const result = await askAppToSignIn(method);
        return signInWithCredential(auth, credentialFromAppResult(method, result));
      }
      return signInWithPopup(auth, method === 'google' ? googleProvider : appleProvider);
    });
  };

  const signInWithGoogle = () => signInWithProvider('google');
  const signInWithApple = () => signInWithProvider('apple');

  const sendEmailCode = async (email: string): Promise<void> => {
    await sendLoginCode({ email });
  };

  const signInWithEmailCode = (email: string, code: string): Promise<void> =>
    trackedSignIn('email', async () => {
      const { data } = await verifyLoginCode({ email, code });
      await signInWithCustomToken(auth, data.token);
    });

  const signOut = async () => {
    try {
      setCachedUser(null);
      await firebaseSignOut(auth);
    } catch (error) {
      console.error('Error signing out:', error);
      throw error;
    }
  };

  const deleteAccount = async (): Promise<void> => {
    await deleteAccountOnServer();
    track('account_deleted', {});
    // The sign-in is already gone on the server; this clears it on the device.
    await signOut();
  };

  return (
    <AuthContext.Provider value={{
      user,
      firebaseUser,
      isAdmin,
      loading,
      signInWithGoogle,
      signInWithApple,
      sendEmailCode,
      signInWithEmailCode,
      signOut,
      deleteAccount,
      updateUserPhoto,
      updateUserProfile,
      refreshUser,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
